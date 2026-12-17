//! Manettes PlayStation (DualShock 4, DualSense) lues directement en HID.
//!
//! - Pavé tactile : déplace la souris de Windows ; appuyer dessus fait un clic gauche.
//! - Touche PS, ou Create/Share + Options : retour à l'accueil.
//!
//! Ni XInput ni l'API Gamepad des navigateurs ne donnent la position du doigt, d'où la lecture HID.

use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use hidapi::{BusType, HidApi, HidDevice};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEINPUT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN};

const SONY: u16 = 0x054c;

/// Vitesse de la souris en %, réglable dans le lanceur.
pub static SPEED: AtomicU32 = AtomicU32::new(100);

#[derive(Clone, Copy, Debug, PartialEq)]
enum Model {
    DualShock4,
    DualSense,
}

fn model(pid: u16) -> Option<Model> {
    match pid {
        0x05c4 | 0x09cc | 0x0ba0 => Some(Model::DualShock4),
        0x0ce6 | 0x0df2 => Some(Model::DualSense),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Finger {
    id: u8,
    x: i32,
    y: i32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Report {
    /// Touche PS, ou Create/Share + Options.
    home: bool,
    /// Pavé tactile enfoncé.
    click: bool,
    finger: Option<Finger>,
}

fn parse(model: Model, bluetooth: bool, b: &[u8]) -> Option<Report> {
    // Positions : (octet Create/Options, octet PS/pavé, premier octet du doigt).
    let (menu, ps, touch) = match (model, *b.first()?, bluetooth) {
        (Model::DualSense, 0x01, false) => (9, 10, Some(33)),
        (Model::DualSense, 0x31, true) => (10, 11, Some(34)),
        (Model::DualShock4, 0x01, false) => (6, 7, Some(35)),
        (Model::DualShock4, 0x11, true) => (8, 9, Some(37)),
        // Bluetooth, mode réduit : pas encore de pavé tactile.
        (_, 0x01, true) => (6, 7, None),
        _ => return None,
    };
    let (menu, ps) = (*b.get(menu)?, *b.get(ps)?);
    let finger = match touch {
        Some(t) => {
            let f = b.get(t..t + 4)?;
            (f[0] & 0x80 == 0).then(|| Finger {
                id: f[0] & 0x7f,
                x: f[1] as i32 | ((f[2] as i32 & 0x0f) << 8),
                y: (f[2] as i32 >> 4) | ((f[3] as i32) << 4),
            })
        }
        None => None,
    };
    Some(Report { home: ps & 1 != 0 || menu & 0x30 == 0x30, click: ps & 2 != 0, finger })
}

/// Transforme les positions du doigt en déplacements de souris.
#[derive(Default)]
struct Pointer {
    last: Option<Finger>,
    rest: (f32, f32),
}

impl Pointer {
    fn step(&mut self, finger: Option<Finger>, scale: f32) -> (i32, i32) {
        let prev = std::mem::replace(&mut self.last, finger);
        let (Some(f), Some(p)) = (finger, prev) else {
            self.rest = (0.0, 0.0);
            return (0, 0);
        };
        if f.id != p.id {
            return (0, 0); // Nouveau contact : pas de saut.
        }
        let (dx, dy) = ((f.x - p.x) as f32, (f.y - p.y) as f32);
        // Lent = précis, rapide = traverse l'écran.
        let gain = scale * (0.7 + (dx.hypot(dy) / 12.0).min(1.6));
        let (x, y) = (self.rest.0 + dx * gain, self.rest.1 + dy * gain);
        self.rest = (x.fract(), y.fract());
        (x.trunc() as i32, y.trunc() as i32)
    }
}

fn mouse(dx: i32, dy: i32, flags: u32) {
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    };
    unsafe { SendInput(1, &input, std::mem::size_of::<INPUT>() as i32) };
}

fn open(api: &HidApi) -> Option<(HidDevice, Model, bool)> {
    api.device_list()
        .filter(|d| d.vendor_id() == SONY && d.usage_page() == 1 && d.usage() == 5)
        .find_map(|d| {
            let model = model(d.product_id())?;
            let bluetooth = matches!(d.bus_type(), BusType::Bluetooth);
            let dev = d.open_device(api).ok()?;
            if bluetooth {
                // Lire ce rapport fait passer la manette en mode complet (avec pavé tactile).
                let mut buf = [0u8; 64];
                buf[0] = if model == Model::DualSense { 0x05 } else { 0x02 };
                let _ = dev.get_feature_report(&mut buf);
            }
            Some((dev, model, bluetooth))
        })
}

/// Lit une manette jusqu'à sa déconnexion.
fn run(dev: &HidDevice, model: Model, bluetooth: bool, on_home: &dyn Fn()) {
    let scale = unsafe { GetSystemMetrics(SM_CXSCREEN) } as f32 / 1920.0;
    let mut pointer = Pointer::default();
    let mut prev = Report::default();
    let mut click_changed: Option<Instant> = None;
    let mut buf = [0u8; 128];
    while let Ok(n) = dev.read_timeout(&mut buf, 500) {
        let Some(r) = parse(model, bluetooth, &buf[..n]) else { continue };
        if r.home && !prev.home {
            on_home();
        }
        if r.click != prev.click {
            click_changed = Some(Instant::now());
            mouse(0, 0, if r.click { MOUSEEVENTF_LEFTDOWN } else { MOUSEEVENTF_LEFTUP });
        }
        let (dx, dy) = pointer.step(r.finger, scale * SPEED.load(Ordering::Relaxed) as f32 / 100.0);
        // Appuyer fait glisser le doigt : on fige le curseur un instant pour ne pas rater la cible.
        let frozen = click_changed.is_some_and(|t| t.elapsed() < Duration::from_millis(150));
        if (dx, dy) != (0, 0) && !frozen {
            mouse(dx, dy, MOUSEEVENTF_MOVE);
        }
        prev = r;
    }
    if prev.click {
        mouse(0, 0, MOUSEEVENTF_LEFTUP);
    }
}

pub fn spawn(on_home: impl Fn() + Send + 'static) {
    thread::spawn(move || {
        let mut api = match HidApi::new() {
            Ok(a) => a,
            Err(e) => return eprintln!("[playstation] {e}"),
        };
        loop {
            if let Some((dev, model, bluetooth)) = open(&api) {
                eprintln!("[playstation] {model:?} connectée ({})", if bluetooth { "Bluetooth" } else { "USB" });
                run(&dev, model, bluetooth, &on_home);
                eprintln!("[playstation] déconnectée");
            }
            thread::sleep(Duration::from_secs(2));
            let _ = api.refresh_devices();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report(id: u8, menu: (usize, u8), ps: (usize, u8), touch: usize) -> [u8; 78] {
        let mut b = [0u8; 78];
        b[0] = id;
        b[menu.0] = menu.1;
        b[ps.0] = ps.1;
        // Doigt n° 5 en x = 0x123, y = 0x456.
        b[touch..touch + 4].copy_from_slice(&[5, 0x23, 0x61, 0x45]);
        b
    }

    #[test]
    fn lit_le_doigt_sur_les_quatre_formats() {
        let finger = Some(Finger { id: 5, x: 0x123, y: 0x456 });
        for (m, bt, b) in [
            (Model::DualSense, false, report(0x01, (9, 0), (10, 2), 33)),
            (Model::DualSense, true, report(0x31, (10, 0), (11, 2), 34)),
            (Model::DualShock4, false, report(0x01, (6, 0), (7, 2), 35)),
            (Model::DualShock4, true, report(0x11, (8, 0), (9, 2), 37)),
        ] {
            assert_eq!(parse(m, bt, &b), Some(Report { home: false, click: true, finger }), "{m:?} bt={bt}");
        }
    }

    #[test]
    fn accueil_avec_ps_ou_create_et_options() {
        let home = |menu, ps| parse(Model::DualSense, false, &report(0x01, (9, menu), (10, ps), 33)).unwrap().home;
        assert!(home(0, 1));
        assert!(home(0x30, 0));
        assert!(!home(0x10, 0));
    }

    #[test]
    fn rapport_trop_court_ou_inconnu() {
        assert_eq!(parse(Model::DualSense, false, &[]), None);
        assert_eq!(parse(Model::DualSense, false, &[0x01, 0, 0]), None);
        assert_eq!(parse(Model::DualSense, true, &[0x77; 78]), None);
    }

    #[test]
    fn pas_de_saut_quand_on_repose_le_doigt() {
        let f = |id, x| Some(Finger { id, x, y: 0 });
        let mut p = Pointer::default();
        assert_eq!(p.step(f(1, 100), 1.0), (0, 0));
        assert!(p.step(f(1, 120), 1.0).0 > 20);
        assert_eq!(p.step(None, 1.0), (0, 0));
        assert_eq!(p.step(f(2, 1500), 1.0), (0, 0));
    }
}

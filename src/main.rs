#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Couched : lanceur plein écran + services pilotables à la manette.
//!
//! - apps.rs : les services, gardés ouverts en arrière-plan, et le menu rapide.
//! - ce fichier : le démarrage, le lanceur et les raccourcis globaux de la manette.
//!
//! Menu rapide partout : Menu (Xbox), touche PS ou Options (PlayStation).

mod apps;
mod extensions;
mod films;
mod migrate;
mod pictures;
mod playstation;
mod splash;
mod startup;
mod stream;

use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use gilrs::{Button, Gilrs};
use tauri::{AppHandle, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Le lanceur est affiché.
static READY: AtomicBool = AtomicBool::new(false);

// ---------------------------------------------------------------- commandes

/// Appelée par le lanceur quand il est prêt : remplace l'écran de chargement.
/// Le lanceur apparaît en fondu dès que cette commande rend la main.
#[tauri::command]
async fn launcher_ready(app: AppHandle) {
    reveal(&app);
}

/// Vitesse de la souris du pavé tactile, en %.
#[tauri::command]
async fn set_pointer_speed(percent: u32) {
    playstation::SPEED.store(percent.clamp(10, 400), Ordering::Relaxed);
}

#[tauri::command]
async fn quit_app(app: AppHandle) {
    apps::quit(&app);
}

// ---------------------------------------------------------------- lanceur

/// Le lanceur reste caché jusqu'à ce qu'il soit prêt (voir `reveal`).
fn open_launcher(app: &AppHandle) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Couched")
        .fullscreen(true)
        .decorations(false)
        .background_color(apps::BACKGROUND)
        .visible(false)
        .initialization_script(apps::language_script())
        .build()?;
    apps::without_transitions(&w);
    Ok(())
}

fn reveal(app: &AppHandle) {
    if READY.swap(true, Ordering::Relaxed) {
        return;
    }
    splash::finish();
    show(app);
    // Laisse au lanceur le temps de se dessiner sous l'écran de chargement.
    thread::sleep(Duration::from_millis(150));
    splash::close();
    let app = app.clone();
    thread::spawn(move || {
        // Après le fondu d'ouverture, pour ne pas le saccader.
        thread::sleep(Duration::from_millis(1200));
        if let Err(e) = apps::create_menu(&app) {
            eprintln!("[menu] {e}");
        }
    });
}

/// Remet Couched au premier plan sans fermer le service en cours.
fn show(app: &AppHandle) {
    if READY.load(Ordering::Relaxed) {
        apps::focus(app);
    }
}

/// Bouton « menu » de la manette. Sur son propre thread : il attend parfois les fenêtres.
fn menu(app: &AppHandle, ps: bool) {
    if READY.load(Ordering::Relaxed) {
        let app = app.clone();
        thread::spawn(move || apps::toggle(&app, Some(ps)));
    }
}

// ---------------------------------------------------------------- manette globale

/// Lit la manette en arrière-plan (XInput) : marche même quand une autre fenêtre a le focus.
fn spawn_gamepad_thread(app: AppHandle) {
    thread::spawn(move || {
        let mut gilrs = match Gilrs::new() {
            Ok(g) => g,
            Err(e) => {
                eprintln!("[manette] {e}");
                return;
            }
        };
        let mut combo_down = false;
        loop {
            // Dort jusqu'au prochain appui, au lieu de regarder la manette 60 fois par seconde.
            if gilrs.next_event_blocking(Some(Duration::from_secs(5))).is_none() {
                continue;
            }
            while gilrs.next_event().is_some() {}
            let combo = gilrs
                .gamepads()
                .any(|(_, p)| p.is_pressed(Button::Select) && p.is_pressed(Button::Start));
            if combo && !combo_down {
                menu(&app, false);
            }
            combo_down = combo;
        }
    });
}

/// Ouvre dans le navigateur la page d'une version trouvée par ui/update.js, et rien d'autre.
#[tauri::command]
fn open_release(url: String) -> Result<(), String> {
    let releases = concat!(env!("CARGO_PKG_REPOSITORY"), "/releases/");
    let safe = url.strip_prefix(releases).is_some_and(|rest| {
        !rest.contains("..") && rest.chars().all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c))
    });
    if !safe {
        return Err("not a release page".into());
    }
    std::process::Command::new("explorer").arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        // Deux Couched en même temps liraient la manette en double : le second réveille le premier.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let app = app.clone();
            thread::spawn(move || show(&app));
        }))
        .invoke_handler(tauri::generate_handler![
            launcher_ready,
            apps::open_service,
            apps::close_service,
            apps::close_current,
            apps::go_home_command,
            apps::toggle_menu,
            apps::close_menu,
            apps::set_prefs,
            quit_app,
            set_pointer_speed,
            pictures::list_pictures,
            pictures::read_picture,
            startup::get_startup,
            startup::set_startup,
            open_release,
            films::list_dirs,
            films::list_films,
            films::open_external,
            stream::media_info
        ])
        // Films personnels : http://media.localhost/<chemin> (voir films.rs).
        .register_asynchronous_uri_scheme_protocol("media", |_ctx, req, responder| {
            thread::spawn(move || responder.respond(films::serve(&req)));
        })
        .setup(|app| {
            splash::open();
            migrate::run(&app.config().identifier);
            stream::init(app.handle());
            open_launcher(app.handle())?;
            let handle = app.handle().clone();
            thread::spawn(move || {
                // Secours : si la page ne répond pas, on montre quand même la fenêtre.
                thread::sleep(Duration::from_secs(12));
                reveal(&handle);
            });
            spawn_gamepad_thread(app.handle().clone());
            if std::env::args().any(|a| a == startup::FLAG) {
                // À l'ouverture de session, le bureau s'affiche parfois par-dessus : on repasse devant.
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(4));
                    show(&handle);
                });
            }
            let handle = app.handle().clone();
            playstation::spawn(move || menu(&handle, true));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("démarrage de Tauri")
        .run(|app, ev| {
            if let RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } = ev {
                api.prevent_close();
                apps::close_requested(app, &label);
            }
        });
}

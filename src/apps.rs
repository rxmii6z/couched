//! Les services (Netflix, YouTube…) et le menu rapide.
//!
//! Chaque service garde sa propre fenêtre, créée cachée puis affichée sans animation par-dessus le
//! lanceur : à l'écran, tout semble se passer dans une seule fenêtre. Quitter un service pour un
//! autre le met en pause et le cache, sans le fermer. Le menu rapide est une fenêtre transparente
//! posée au-dessus : elle fonctionne aussi par-dessus les vidéos protégées.

use std::ffi::c_void;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use tauri::webview::{Color, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, Webview, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;
use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED};

use crate::{extensions, splash};

const I18N_JS: &str = include_str!("../ui/i18n.js");
const KEYBOARD_JS: &str = include_str!("../ui/keyboard.js");
const NAV_JS: &str = include_str!("../ui/nav.js");
/// YouTube TV traite un vieux téléviseur comme un appareil lent : ni animations ni fonds flous, texte sur
/// pavés noirs. Un Chromecast avec Google TV reçoit l'interface complète.
const TV_UA: &str = "Mozilla/5.0 (Linux armeabi-v7a; Android 12) Cobalt/25.lts.30.1034943-gold (unlike Gecko) v8/8.8.278.17-jit gles Starboard/15, Google_ATV_sabrina_2020/STTE.231215.005 (google, Chromecast) com.google.android.youtube.tv/5.30.301";
/// Fond des fenêtres tant que la page n'a rien dessiné (blanc par défaut dans WebView2).
pub const BACKGROUND: Color = Color(splash::BACKGROUND[0], splash::BACKGROUND[1], splash::BACKGROUND[2], 255);

const MAIN: &str = "main";
const MENU: &str = "menu";
/// La fenêtre d'un service s'appelle « app-<id> » (voir capabilities/services.json).
const PREFIX: &str = "app-";
/// Un service lent est affiché tel quel après ce délai.
const LOAD_TIMEOUT: Duration = Duration::from_secs(12);
/// Un même appui peut arriver par la page, XInput et HID : on n'en compte qu'un.
const DEBOUNCE: Duration = Duration::from_millis(500);

struct Service {
    /// Adresse web, ou page de ui/ si `local`.
    url: &'static str,
    local: bool,
    /// User-agent à présenter (celui de WebView2 par défaut).
    ua: Option<&'static str>,
    /// Voir ui/nav.js.
    mode: &'static str,
    extensions: bool,
}

fn service(id: &str) -> Option<Service> {
    Some(match id {
        "youtube" => Service { url: "https://www.youtube.com/tv", local: false, ua: Some(TV_UA), mode: "keys", extensions: true },
        "netflix" => Service { url: "https://www.netflix.com/browse", local: false, ua: None, mode: "spatial", extensions: false },
        "prime" => Service { url: "https://www.primevideo.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "twitch" => Service { url: "https://www.twitch.tv/", local: false, ua: None, mode: "spatial", extensions: false },
        "disney" => Service { url: "https://www.disneyplus.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "crunchyroll" => Service { url: "https://www.crunchyroll.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "canal" => Service { url: "https://www.canalplus.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "hbomax" => Service { url: "https://play.hbomax.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "appletv" => Service { url: "https://tv.apple.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "paramount" => Service { url: "https://www.paramountplus.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "adn" => Service { url: "https://animationdigitalnetwork.com/", local: false, ua: None, mode: "spatial", extensions: false },
        "films" => Service { url: "films.html", local: true, ua: None, mode: "spatial", extensions: false },
        _ => return None,
    })
}

/// Réglages du lanceur utiles aussi dans les autres fenêtres (voir ui/settings.js).
#[derive(Clone, serde::Deserialize, serde::Serialize)]
pub struct Prefs {
    accent: String,
    cursor: u32,
    motion: u32,
    keyboard: String,
    buttons: String,
    lang: String,
}

struct State {
    /// Service à l'écran. Aucun : le lanceur.
    current: Option<String>,
    /// Service en cours de chargement, encore caché.
    pending: Option<String>,
    /// Dernier service utilisé, pour le resélectionner au retour.
    last: Option<String>,
    prefs: Option<Prefs>,
    menu_ready: bool,
    toggled: Option<Instant>,
}

static STATE: Mutex<State> =
    Mutex::new(State { current: None, pending: None, last: None, prefs: None, menu_ready: false, toggled: None });

/// À ne jamais garder pendant un appel à une fenêtre : le thread principal peut aussi l'attendre.
fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

// ---------------------------------------------------------------- outils

fn window(app: &AppHandle, id: &str) -> Option<WebviewWindow> {
    app.get_webview_window(&format!("{PREFIX}{id}"))
}

fn services(app: &AppHandle) -> Vec<(String, WebviewWindow)> {
    let mut all: Vec<_> =
        app.webview_windows().into_iter().filter_map(|(l, w)| Some((l.strip_prefix(PREFIX)?.to_string(), w))).collect();
    all.sort_by(|a, b| a.0.cmp(&b.0));
    all
}

/// Ce que le lanceur et le menu rapide affichent.
fn snapshot(app: &AppHandle) -> serde_json::Value {
    let running: Vec<String> = services(app).into_iter().map(|(id, _)| id).collect();
    let s = state();
    serde_json::json!({ "running": running, "current": s.current, "last": s.last })
}

fn eval(app: &AppHandle, label: &str, js: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.eval(js);
    }
}

/// Langue d'affichage de Windows, pour ui/i18n.js.
pub fn language_script() -> String {
    const LANG_FRENCH: u16 = 0x0c;
    let lang = if unsafe { GetUserDefaultUILanguage() } & 0x3ff == LANG_FRENCH { "fr" } else { "en" };
    format!("window.__COUCHED_OS_LANG = {lang:?};\n")
}

fn prefs_script() -> String {
    let prefs = serde_json::to_string(&state().prefs).unwrap_or_else(|_| "null".into());
    format!("window.__COUCHED_PREFS = {prefs};\n")
}

/// Pas d'animation d'ouverture ou de fermeture de fenêtre par Windows.
pub fn without_transitions(w: &WebviewWindow) {
    if let Ok(hwnd) = w.hwnd() {
        let on: i32 = 1;
        unsafe {
            DwmSetWindowAttribute(hwnd.0 as _, DWMWA_TRANSITIONS_FORCEDISABLED as u32, &on as *const i32 as *const c_void, 4);
        }
    }
}

/// Donne le focus à la fenêtre et à sa page : sans lui, la page ignore la manette.
fn give_focus(w: &WebviewWindow) {
    let _ = w.set_focus();
    let webview: &Webview = w.as_ref();
    let _ = webview.set_focus();
}

/// Windows refuse souvent de donner le focus depuis l'arrière-plan : passer un instant
/// « toujours au-dessus » contourne ça.
fn bring_to_front(w: &WebviewWindow) {
    let _ = w.show();
    let _ = w.set_always_on_top(true);
    give_focus(w);
    let _ = w.set_always_on_top(false);
}

// ---------------------------------------------------------------- services

/// Extensions Chromium décompressées, à côté de l'exécutable (un sous-dossier par extension).
/// La compilation et l'installateur y copient uBlock Origin (« resources » dans tauri.conf.json).
fn extensions_dir() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.join("extensions");
    dir.is_dir().then_some(dir)
}

fn create(app: &AppHandle, id: &str, service: Service) -> Result<(), String> {
    let extensions = service.extensions.then(extensions_dir).flatten();
    let (first, url) = if service.local {
        (WebviewUrl::App(service.url.into()), None)
    } else {
        let url: Url = service.url.parse().map_err(|e| format!("{e}"))?;
        // Avec des extensions, la page ne s'ouvre qu'une fois celles-ci chargées (voir extensions.rs).
        let first = if extensions.is_some() { "about:blank".parse().unwrap() } else { url.clone() };
        (WebviewUrl::External(first), Some(url))
    };
    let script = format!("window.__COUCHED_MODE = {:?};\n{}{I18N_JS}\n{KEYBOARD_JS}\n{NAV_JS}", service.mode, prefs_script());
    let main = app.get_webview_window(MAIN).ok_or("launcher not found")?;
    let (handle, name) = (app.clone(), id.to_string());
    let mut b = WebviewWindowBuilder::new(app, format!("{PREFIX}{id}"), first)
        .title("Couched")
        .owner(&main)
        .map_err(|e| e.to_string())?
        .skip_taskbar(true)
        .fullscreen(true)
        .decorations(false)
        .background_color(BACKGROUND)
        .visible(false)
        .focused(false)
        .on_page_load(move |w, page| {
            if page.event() != PageLoadEvent::Finished || page.url().scheme() == "about" {
                return;
            }
            let (app, id) = (handle.clone(), name.clone());
            thread::spawn(move || {
                ready(&app, &id);
                // Une page sans couleur de fond compte sur du blanc : on le rend une fois affichée.
                thread::sleep(Duration::from_secs(1));
                let _ = w.set_background_color(Some(Color(255, 255, 255, 255)));
            });
        })
        .initialization_script(script);
    if let Some(ua) = service.ua {
        b = b.user_agent(ua);
    }
    if extensions.is_some() {
        // WebView2 refuse de mélanger, dans un même dossier de données, des fenêtres
        // avec et sans extensions : celle-ci a donc son propre dossier.
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?.join("webview-ext");
        b = b.browser_extensions_enabled(true).data_directory(data);
    }
    let w = b.build().map_err(|e| e.to_string())?;
    without_transitions(&w);
    if let (Some(dir), Some(url)) = (extensions, url) {
        extensions::load_then_open(&w, dir, url);
    }
    focus_visible(app); // pour pouvoir annuler avec B pendant le chargement
    Ok(())
}

/// Affiche un service, en fondu depuis un écran sombre.
fn enter(w: &WebviewWindow) {
    let _ = w.eval("window.__couched?.cover()");
    thread::sleep(Duration::from_millis(60));
    let _ = w.show();
    give_focus(w);
    let _ = w.eval("window.__couched?.enter()");
}

/// Met un service en pause et le cache, sans le fermer.
fn leave(app: &AppHandle, id: &str) {
    if let Some(w) = window(app, id) {
        let _ = w.eval("window.__couched?.leave()");
        let _ = w.hide();
    }
}

/// La page d'un service vient de se charger : on remplace l'écran de chargement.
fn ready(app: &AppHandle, id: &str) {
    {
        let mut s = state();
        if s.pending.as_deref() != Some(id) {
            return;
        }
        s.pending = None;
        s.current = Some(id.to_string());
        s.last = s.current.clone();
    }
    if let Some(w) = window(app, id) {
        enter(&w);
    }
    thread::sleep(Duration::from_millis(300));
    eval(app, MAIN, &format!("window.__couchedLauncher.update({})", snapshot(app)));
}

/// Passe à un service déjà ouvert.
fn switch_to(app: &AppHandle, id: &str, w: &WebviewWindow) {
    let previous = {
        let mut s = state();
        s.last = Some(id.to_string());
        s.current.replace(id.to_string())
    };
    if previous.as_deref() == Some(id) {
        give_focus(w);
        return;
    }
    // Le nouveau passe devant avant de cacher l'ancien : le lanceur ne se voit pas entre les deux.
    enter(w);
    if let Some(p) = previous {
        leave(app, &p);
        // Cacher une fenêtre fait choisir à Windows laquelle activer : on redonne le focus à la bonne.
        thread::sleep(Duration::from_millis(50));
        focus_visible(app);
    }
}

fn open(app: &AppHandle, id: &str) -> Result<(), String> {
    let Some(service) = service(id) else { return Err(format!("unknown service: {id}")) };
    if state().pending.is_some() {
        return Ok(());
    }
    if let Some(w) = window(app, id) {
        hide_menu(app);
        switch_to(app, id, &w);
        return Ok(());
    }
    let previous = {
        let mut s = state();
        s.pending = Some(id.to_string());
        s.current.take()
    };
    eval(app, MAIN, &format!("window.__couchedLauncher.loading({id:?}, {})", previous.is_some()));
    if let Some(p) = previous {
        thread::sleep(Duration::from_millis(150)); // le temps de dessiner l'écran de chargement
        leave(app, &p);
    }
    hide_menu(app);
    if let Err(e) = create(app, id, service) {
        state().pending = None;
        eval(app, MAIN, &format!("window.__couchedLauncher.home({}, {e:?})", snapshot(app)));
        return Err(e);
    }
    let (app, id) = (app.clone(), id.to_string());
    thread::spawn(move || {
        thread::sleep(LOAD_TIMEOUT);
        ready(&app, &id);
    });
    Ok(())
}

/// Retour au lanceur. Le service reste ouvert, en pause.
pub fn go_home(app: &AppHandle) {
    let (current, pending) = {
        let mut s = state();
        (s.current.take(), s.pending.take())
    };
    if let Some(id) = current {
        leave(app, &id);
    }
    if let Some(id) = pending {
        destroy(app, &id);
    }
    if let Some(w) = app.get_webview_window(MENU) {
        let _ = w.hide();
    }
    if let Some(main) = app.get_webview_window(MAIN) {
        bring_to_front(&main);
        let _ = main.eval(format!("window.__couchedLauncher?.home({})", snapshot(app)));
    }
}

/// Windows ferme la fenêtre un peu plus tard : on attend, pour que la suite voie le bon état.
fn destroy(app: &AppHandle, id: &str) {
    let Some(w) = window(app, id) else { return };
    let _ = w.destroy();
    for _ in 0..50 {
        if window(app, id).is_none() {
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
}

/// Ferme un service pour de bon.
fn close(app: &AppHandle, id: &str) {
    let on_screen = {
        let s = state();
        s.current.as_deref() == Some(id) || s.pending.as_deref() == Some(id)
    };
    if on_screen {
        go_home(app);
    }
    destroy(app, id);
    eval(app, MAIN, &format!("window.__couchedLauncher.update({})", snapshot(app)));
}

/// Ferme tout Couched.
pub fn quit(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        for (_, w) in services(&app) {
            let _ = w.destroy();
        }
        app.exit(0);
        // Secours : un service qui tarde à se fermer ne doit pas laisser Couched ouvert, invisible.
        thread::sleep(Duration::from_millis(1500));
        std::process::exit(0);
    });
}

/// Alt+F4 ou fermeture demandée par Windows sur une de nos fenêtres.
pub fn close_requested(app: &AppHandle, label: &str) {
    let (app, label) = (app.clone(), label.to_string());
    thread::spawn(move || match label.strip_prefix(PREFIX) {
        Some(id) => close(&app, id),
        None if label == MENU => {
            hide_menu(&app);
            focus_visible(&app);
        }
        None => quit(&app),
    });
}

/// Redonne le focus au service à l'écran, sinon au lanceur.
fn focus_visible(app: &AppHandle) {
    let current = state().current.clone();
    if let Some(w) = current.and_then(|id| window(app, &id)).or_else(|| app.get_webview_window(MAIN)) {
        give_focus(&w);
    }
}

/// Remet Couched au premier plan, là où on en était.
pub fn focus(app: &AppHandle) {
    let current = state().current.clone();
    if let Some(w) = current.and_then(|id| window(app, &id)).or_else(|| app.get_webview_window(MAIN)) {
        bring_to_front(&w);
    }
}

// ---------------------------------------------------------------- menu rapide

/// Prépare le menu à l'avance, caché : il s'ouvre ensuite instantanément.
pub fn create_menu(app: &AppHandle) -> tauri::Result<()> {
    let Some(main) = app.get_webview_window(MAIN) else { return Ok(()) };
    let w = WebviewWindowBuilder::new(app, MENU, WebviewUrl::App("menu.html".into()))
        .title("Couched")
        .owner(&main)?
        .skip_taskbar(true)
        .fullscreen(true)
        .decorations(false)
        .shadow(false)
        .transparent(true)
        .always_on_top(true)
        .visible(false)
        .focused(false)
        .initialization_script(language_script() + &prefs_script())
        .on_page_load(|_, page| {
            if page.event() == PageLoadEvent::Finished {
                state().menu_ready = true;
            }
        })
        .build()?;
    without_transitions(&w);
    // Même cachée, une nouvelle page prend le focus : on le rend.
    focus_visible(app);
    Ok(())
}

fn hide_menu(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MENU) {
        let _ = w.hide();
    }
}

/// Ouvre ou ferme le menu rapide. `ps` : type de la manette utilisée, si on le connaît.
pub fn toggle(app: &AppHandle, ps: Option<bool>) {
    let (current, menu_ready) = {
        let mut s = state();
        if s.pending.is_some() || s.toggled.is_some_and(|t| t.elapsed() < DEBOUNCE) {
            return;
        }
        s.toggled = Some(Instant::now());
        (s.current.clone(), s.menu_ready)
    };
    let menu = app.get_webview_window(MENU).filter(|_| menu_ready);
    let Some(menu) = menu.filter(|_| !services(app).is_empty()) else {
        // Rien à proposer : simple retour au lanceur.
        return go_home(app);
    };
    if menu.is_visible().unwrap_or(false) {
        let _ = menu.eval("window.__couchedMenu.close()");
        return;
    }
    // Le menu est transparent : s'assurer que c'est bien Couched qu'on voit derrière.
    let behind = current.and_then(|id| window(app, &id)).or_else(|| app.get_webview_window(MAIN));
    if let Some(w) = behind.filter(|w| !w.is_focused().unwrap_or(false)) {
        bring_to_front(&w);
    }
    let _ = menu.eval(format!("window.__couchedMenu.open({}, {})", snapshot(app), serde_json::json!(ps)));
    let _ = menu.show();
    give_focus(&menu);
}

// ---------------------------------------------------------------- commandes

#[tauri::command]
pub async fn open_service(app: AppHandle, id: String) -> Result<(), String> {
    open(&app, &id)
}

#[tauri::command]
pub async fn close_service(app: AppHandle, id: String) -> serde_json::Value {
    close(&app, &id);
    snapshot(&app)
}

/// Pour les pages des services : chacune ne peut fermer qu'elle-même.
#[tauri::command]
pub async fn close_current(window: WebviewWindow) {
    if let Some(id) = window.label().strip_prefix(PREFIX) {
        close(window.app_handle(), id);
    }
}

#[tauri::command(rename = "go_home")]
pub async fn go_home_command(app: AppHandle) {
    go_home(&app);
}

#[tauri::command]
pub async fn toggle_menu(app: AppHandle) {
    toggle(&app, None);
}

#[tauri::command]
pub async fn close_menu(app: AppHandle) {
    hide_menu(&app);
    focus_visible(&app);
}

/// Appelée par le lanceur à chaque réglage modifié : s'applique aussi aux services déjà ouverts.
#[tauri::command]
pub async fn set_prefs(app: AppHandle, prefs: Prefs) {
    let json = serde_json::to_string(&prefs).unwrap_or_else(|_| "{}".into());
    state().prefs = Some(prefs);
    let js = format!("window.__couched?.setPrefs({json})");
    for (label, w) in app.webview_windows() {
        if label != MAIN {
            let _ = w.eval(&js);
        }
    }
}

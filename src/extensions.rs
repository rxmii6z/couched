//! Charge les extensions (uBlock) puis ouvre la page, dans cet ordre.
//!
//! L'option `extensions_path` de Tauri fait l'inverse : la page part d'abord, puis l'extension est
//! réinstallée pendant son chargement. Les requêtes que uBlock retenait à ce moment-là n'aboutissent
//! jamais, et YouTube restait bloqué environ une fois sur deux.

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::thread;
use std::time::Duration;

use tauri::{Url, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, ICoreWebView2Controller, ICoreWebView2Profile7, ICoreWebView2_13,
};
use webview2_com::ProfileAddBrowserExtensionCompletedHandler;
use windows_core::{Interface, Result, HSTRING};

/// Au-delà, on ouvre la page même si une extension n'a pas répondu.
const TIMEOUT: Duration = Duration::from_secs(6);

/// `dir` contient un sous-dossier par extension. La fenêtre doit être sur about:blank.
pub fn load_then_open(w: &WebviewWindow, dir: PathBuf, url: Url) {
    let target = url.clone();
    let _ = w.with_webview(move |platform| {
        if let Err(e) = unsafe { load(&platform.controller(), &dir, &target) } {
            eprintln!("[extensions] {e}");
        }
    });
    let w = w.clone();
    thread::spawn(move || {
        thread::sleep(TIMEOUT);
        if w.url().is_ok_and(|u| u.scheme() == "about") {
            let _ = w.navigate(url);
        }
    });
}

unsafe fn load(controller: &ICoreWebView2Controller, dir: &Path, url: &Url) -> Result<()> {
    let webview: ICoreWebView2 = controller.CoreWebView2()?;
    let profile: ICoreWebView2Profile7 = webview.cast::<ICoreWebView2_13>()?.Profile()?.cast()?;
    let url = HSTRING::from(url.as_str());
    let folders: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| entries.flatten().map(|e| e.path()).filter(|p| p.join("manifest.json").is_file()).collect())
        .unwrap_or_default();
    if folders.is_empty() {
        return webview.Navigate(&url);
    }
    let remaining = Rc::new(Cell::new(folders.len()));
    for folder in folders {
        let (webview, url, remaining) = (webview.clone(), url.clone(), remaining.clone());
        let done = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |result, _| {
            if let Err(e) = result {
                eprintln!("[extensions] {e}");
            }
            remaining.set(remaining.get() - 1);
            if remaining.get() == 0 {
                webview.Navigate(&url)?;
            }
            Ok(())
        }));
        profile.AddBrowserExtension(&HSTRING::from(folder.as_path()), &done)?;
    }
    Ok(())
}

//! Charge les extensions (uBlock) puis ouvre la page, dans cet ordre.
//!
//! L'option `extensions_path` de Tauri fait l'inverse : la page part d'abord, puis l'extension est
//! réinstallée pendant son chargement. Les requêtes que uBlock retenait à ce moment-là n'aboutissent
//! jamais, et YouTube restait bloqué environ une fois sur deux.

use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::thread;
use std::time::Duration;

use tauri::{Url, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, ICoreWebView2BrowserExtension, ICoreWebView2BrowserExtensionList, ICoreWebView2Controller,
    ICoreWebView2Profile7, ICoreWebView2_13,
};
use webview2_com::{
    take_pwstr, BrowserExtensionRemoveCompletedHandler, ProfileAddBrowserExtensionCompletedHandler,
    ProfileGetBrowserExtensionsCompletedHandler,
};
use windows_core::{Interface, Result, HSTRING, PWSTR};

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
    let loaded = Rc::new(RefCell::new(Vec::new()));
    for folder in folders {
        let (webview, url, remaining, loaded, all) =
            (webview.clone(), url.clone(), remaining.clone(), loaded.clone(), profile.clone());
        let done = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |result, extension| {
            match (result, extension) {
                (Err(e), _) => eprintln!("[extensions] {e}"),
                (_, Some(extension)) => loaded.borrow_mut().push(identity(&extension)?),
                _ => {}
            }
            remaining.set(remaining.get() - 1);
            if remaining.get() == 0 {
                remove_old_copies(&all, loaded.take(), webview.clone(), url.clone())?;
            }
            Ok(())
        }));
        profile.AddBrowserExtension(&HSTRING::from(folder.as_path()), &done)?;
    }
    Ok(())
}

/// Nom et identifiant. WebView2 calcule l'identifiant à partir du chemin du dossier.
unsafe fn identity(extension: &ICoreWebView2BrowserExtension) -> Result<(String, String)> {
    let (mut name, mut id) = (PWSTR::null(), PWSTR::null());
    extension.Name(&mut name)?;
    extension.Id(&mut id)?;
    Ok((take_pwstr(name), take_pwstr(id)))
}

/// Si Couched a changé de dossier, WebView2 garde aussi l'extension de l'ancien emplacement : on la
/// retire, puis on ouvre la page. Les extensions intégrées à WebView2 ont d'autres noms.
unsafe fn remove_old_copies(
    profile: &ICoreWebView2Profile7,
    loaded: Vec<(String, String)>,
    webview: ICoreWebView2,
    url: HSTRING,
) -> Result<()> {
    let done = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |_, list| {
        let old = list.map(|list| old_copies(&list, &loaded)).transpose()?.unwrap_or_default();
        if old.is_empty() {
            return webview.Navigate(&url);
        }
        let remaining = Rc::new(Cell::new(old.len()));
        for extension in old {
            let (webview, url, remaining) = (webview.clone(), url.clone(), remaining.clone());
            let done = BrowserExtensionRemoveCompletedHandler::create(Box::new(move |_| {
                remaining.set(remaining.get() - 1);
                if remaining.get() == 0 {
                    webview.Navigate(&url)?;
                }
                Ok(())
            }));
            extension.Remove(&done)?;
        }
        Ok(())
    }));
    profile.GetBrowserExtensions(&done)
}

unsafe fn old_copies(
    list: &ICoreWebView2BrowserExtensionList,
    loaded: &[(String, String)],
) -> Result<Vec<ICoreWebView2BrowserExtension>> {
    let mut count = 0;
    list.Count(&mut count)?;
    let mut old = Vec::new();
    for i in 0..count {
        let extension = list.GetValueAtIndex(i)?;
        let (name, id) = identity(&extension)?;
        if loaded.iter().any(|(n, _)| *n == name) && !loaded.iter().any(|(_, i)| *i == id) {
            old.push(extension);
        }
    }
    Ok(old)
}

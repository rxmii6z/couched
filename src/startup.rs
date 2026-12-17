//! Lancement de Couched à l'ouverture de session Windows (clé « Run » de l'utilisateur).
//!
//! Aucun droit administrateur n'est nécessaire. Windows garde à part les programmes que
//! l'utilisateur a désactivés dans le Gestionnaire des tâches (clé « StartupApproved »).

use std::ffi::c_void;
use std::ptr::null_mut;

use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
use windows_sys::Win32::System::Registry::{
    RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_BINARY, RRF_RT_REG_SZ,
};

/// Ajouté à la commande de démarrage, pour que Couched passe au premier plan.
pub const FLAG: &str = "--startup";

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const NAME: &str = "Couched";

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn read(key: &str, name: &str, flags: u32) -> Option<Vec<u8>> {
    let (key, name) = (wide(key), wide(name));
    let mut buf = vec![0u8; 4096];
    let mut len = buf.len() as u32;
    let code = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), flags, null_mut(), buf.as_mut_ptr() as *mut c_void, &mut len)
    };
    (code == ERROR_SUCCESS).then(|| {
        buf.truncate(len as usize);
        buf
    })
}

fn delete(key: &str, name: &str) -> Result<(), String> {
    let (key, name) = (wide(key), wide(name));
    match unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr()) } {
        ERROR_SUCCESS | ERROR_FILE_NOT_FOUND => Ok(()),
        code => Err(format!("Windows registry, error {code}")),
    }
}

fn command() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(format!("\"{}\" {FLAG}", exe.display()))
}

/// Désactivé par l'utilisateur dans le Gestionnaire des tâches (premier octet impair).
fn disabled(name: &str) -> bool {
    read(APPROVED, name, RRF_RT_REG_BINARY).is_some_and(|b| b.first().is_some_and(|f| f & 1 == 1))
}

/// Remplace l'inscription de l'ancienne version, nommée « Salon » (voir migrate.rs).
pub fn migrate() {
    const OLD: &str = "Salon";
    if read(RUN, OLD, RRF_RT_REG_SZ).is_some() && (disabled(OLD) || register().is_ok()) {
        let _ = delete(RUN, OLD);
        let _ = delete(APPROVED, OLD);
    }
}

/// Vrai si Windows lancera bien cet exécutable-ci.
#[tauri::command]
pub async fn get_startup() -> bool {
    let expected = command().map(|c| wide(&c)).unwrap_or_default();
    let registered = read(RUN, NAME, RRF_RT_REG_SZ)
        .is_some_and(|b| b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).eq(expected));
    registered && !disabled(NAME)
}

#[tauri::command]
pub async fn set_startup(enabled: bool) -> Result<(), String> {
    if enabled {
        register()
    } else {
        delete(RUN, NAME)
    }
}

fn register() -> Result<(), String> {
    let (key, name, value) = (wide(RUN), wide(NAME), wide(&command()?));
    let code = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ptr(),
            REG_SZ,
            value.as_ptr() as *const c_void,
            (value.len() * 2) as u32,
        )
    };
    if code != ERROR_SUCCESS {
        return Err(format!("Windows registry, error {code}"));
    }
    delete(APPROVED, NAME)
}

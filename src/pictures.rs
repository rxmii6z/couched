//! Images du dossier « Images » de Windows, proposées comme fond d'écran du lanceur.
//!
//! Seul le lanceur a le droit d'appeler ces commandes (voir capabilities/) : les sites des
//! services ne peuvent pas lire les photos de l'utilisateur.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

const MAX_COUNT: usize = 48;
const MAX_BYTES: u64 = 40 * 1024 * 1024;

fn is_picture(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| ["jpg", "jpeg", "png", "webp", "bmp"].contains(&e.to_ascii_lowercase().as_str()))
}

fn scan(root: &Path, dir: &Path, depth: u8, out: &mut Vec<(SystemTime, String)>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let (path, Ok(meta)) = (e.path(), e.metadata()) else { continue };
        if meta.is_dir() {
            if depth > 0 {
                scan(root, &path, depth - 1, out);
            }
        } else if is_picture(&path) && meta.len() <= MAX_BYTES {
            if let Some(name) = path.strip_prefix(root).ok().and_then(|p| p.to_str()) {
                out.push((meta.modified().unwrap_or(SystemTime::UNIX_EPOCH), name.to_string()));
            }
        }
    }
}

/// Chemin réel d'une image, refusé s'il sort du dossier Images.
fn resolve(root: &Path, name: &str) -> Option<PathBuf> {
    let root = root.canonicalize().ok()?;
    let path = root.join(name).canonicalize().ok()?;
    (path.starts_with(&root) && is_picture(&path) && path.metadata().ok()?.len() <= MAX_BYTES).then_some(path)
}

/// Les images les plus récentes (dossier Images et ses sous-dossiers directs).
#[tauri::command]
pub async fn list_pictures(app: AppHandle) -> Vec<String> {
    let mut found = vec![];
    if let Ok(root) = app.path().picture_dir() {
        scan(&root, &root, 1, &mut found);
    }
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().take(MAX_COUNT).map(|(_, name)| name).collect()
}

#[tauri::command]
pub async fn read_picture(app: AppHandle, name: String) -> Result<Response, String> {
    let root = app.path().picture_dir().map_err(|e| e.to_string())?;
    let path = resolve(&root, &name).ok_or("picture not found")?;
    std::fs::read(path).map(Response::new).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reste_dans_le_dossier_images() {
        let base = std::env::temp_dir().join(format!("couched-test-{}", std::process::id()));
        let root = base.join("Images");
        std::fs::create_dir_all(root.join("Vacances")).unwrap();
        for f in ["Images/a.JPG", "Images/notes.txt", "Images/Vacances/b.png", "secret.png"] {
            std::fs::write(base.join(f), b"x").unwrap();
        }
        let mut found = vec![];
        scan(&root, &root, 1, &mut found);
        let results = (
            found.len(),
            resolve(&root, "a.JPG").is_some(),
            resolve(&root, "Vacances\\b.png").is_some(),
            resolve(&root, "notes.txt").is_some(),
            resolve(&root, "..\\secret.png").is_some(),
            resolve(&root, base.join("secret.png").to_str().unwrap()).is_some(),
        );
        std::fs::remove_dir_all(&base).unwrap();
        assert_eq!(results, (2, true, true, false, false, false));
    }
}

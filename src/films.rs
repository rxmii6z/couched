//! Films personnels : choix du dossier à la manette, liste des vidéos et lecture dans Couched.
//!
//! Les fichiers sont servis par le protocole `media` (http://media.localhost/<chemin> sous Windows),
//! avec les requêtes partielles (Range) dont la balise <video> a besoin pour avancer dans un film.
//! Seules les vidéos du dossier choisi sont servies.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::http::{header, Request, Response, StatusCode};

const VIDEO: &[&str] = &["mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "ts", "m2ts"];
/// Profondeur maximale de recherche (dossier d'un film, d'une saga…).
const DEPTH: usize = 4;
/// Taille maximale d'une réponse : la balise <video> redemande la suite.
const CHUNK: u64 = 4 << 20;

/// Dossier de films autorisé, fixé par `list_films`.
static ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);

#[derive(serde::Serialize)]
pub struct Folder {
    name: String,
    path: String,
}

#[derive(serde::Serialize)]
pub struct Film {
    path: String,
    /// Nom du fichier, sans extension.
    file: String,
    /// Nom du dossier qui le contient.
    folder: String,
    size: u64,
}

fn is_video(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| VIDEO.contains(&e.to_ascii_lowercase().as_str()))
}

fn hidden(name: &str) -> bool {
    name.starts_with('.') || name.starts_with('$') || name.eq_ignore_ascii_case("System Volume Information")
}

/// Lecteurs (sans chemin) ou sous-dossiers d'un dossier, triés par nom.
#[tauri::command]
pub async fn list_dirs(path: Option<String>) -> Result<Vec<Folder>, String> {
    let Some(path) = path.filter(|p| !p.is_empty()) else {
        return Ok(('A'..='Z')
            .map(|l| format!("{l}:\\"))
            .filter(|d| Path::new(d).is_dir())
            .map(|d| Folder { name: d.trim_end_matches('\\').to_string(), path: d })
            .collect());
    };
    let mut dirs: Vec<Folder> = std::fs::read_dir(&path)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            (!hidden(&name)).then(|| Folder { name, path: e.path().to_string_lossy().into_owned() })
        })
        .collect();
    dirs.sort_by_key(|d| d.name.to_lowercase());
    Ok(dirs)
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<Film>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let (path, name) = (e.path(), e.file_name().to_string_lossy().into_owned());
        let Ok(kind) = e.file_type() else { continue };
        if hidden(&name) {
            continue;
        }
        if kind.is_dir() && depth > 0 {
            walk(&path, depth - 1, out);
        } else if kind.is_file() && is_video(&path) {
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            // Les bandes-annonces et bonus rangés à côté d'un film ne sont pas des films.
            if size < 50 << 20 {
                continue;
            }
            out.push(Film {
                file: path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
                folder: dir.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
                path: path.to_string_lossy().into_owned(),
                size,
            });
        }
    }
}

/// Vidéos du dossier et de ses sous-dossiers. Ce dossier devient le seul que `media` sert.
#[tauri::command]
pub async fn list_films(dir: String) -> Result<Vec<Film>, String> {
    let root = std::fs::canonicalize(&dir).map_err(|e| e.to_string())?;
    let mut films = Vec::new();
    // Chemins tels que l'utilisateur les connaît (canonicalize les préfixe de \\?\).
    walk(Path::new(&dir), DEPTH, &mut films);
    films.sort_by_key(|f| f.file.to_lowercase());
    *ROOT.lock().unwrap_or_else(|e| e.into_inner()) = Some(root);
    Ok(films)
}

/// Le fichier, s'il s'agit d'une vidéo du dossier de films.
fn allowed(path: &str) -> Option<PathBuf> {
    let root = ROOT.lock().unwrap_or_else(|e| e.into_inner()).clone()?;
    let p = std::fs::canonicalize(path).ok()?;
    (p.starts_with(&root) && p.is_file() && is_video(&p)).then_some(p)
}

/// Ouvre le film avec le lecteur de Windows (formats que WebView2 ne lit pas).
#[tauri::command]
pub async fn open_external(path: String) -> Result<(), String> {
    let p = allowed(&path).ok_or("not a movie")?;
    std::process::Command::new("explorer").arg(p).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = |c: u8| (c as char).to_digit(16);
        match (b[i], b.get(i + 1).copied().and_then(hex), b.get(i + 2).copied().and_then(hex)) {
            (b'%', Some(h), Some(l)) => {
                out.push((h * 16 + l) as u8);
                i += 3;
            }
            (c, ..) => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        Some("mkv") => "video/x-matroska",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        _ => "application/octet-stream",
    }
}

/// « bytes=début-fin » → (début, fin incluse), bornés à la taille du fichier.
fn range(h: Option<&str>, len: u64) -> Option<(u64, u64)> {
    let spec = h?.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    let (start, end) = match (a.parse::<u64>().ok(), b.parse::<u64>().ok()) {
        (Some(s), Some(e)) => (s, e.min(len.saturating_sub(1))),
        (Some(s), None) => (s, len.saturating_sub(1)),
        (None, Some(n)) => (len.saturating_sub(n), len.saturating_sub(1)),
        (None, None) => return None,
    };
    (start <= end && start < len).then_some((start, end))
}

/// Seule la page des films peut lire les octets (les autres pages peuvent seulement afficher la vidéo).
const PAGE: &str = "http://tauri.localhost";

fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(code).header(header::ACCESS_CONTROL_ALLOW_ORIGIN, PAGE).body(Vec::new()).unwrap()
}

/// Protocole `media` : une vidéo du dossier de films, par morceaux.
pub fn serve(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = decode(req.uri().path().trim_start_matches('/'));
    let Some(p) = allowed(&path) else { return status(StatusCode::NOT_FOUND) };
    let Ok(mut f) = File::open(&p) else { return status(StatusCode::NOT_FOUND) };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let asked = req.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    let (start, end) = match (asked, range(asked, len)) {
        (Some(_), None) => {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{len}"))
                .body(Vec::new())
                .unwrap()
        }
        (_, r) => r.unwrap_or((0, len.saturating_sub(1))),
    };
    let end = end.min(start + CHUNK - 1);
    let mut body = vec![0; (end + 1 - start) as usize];
    if f.seek(SeekFrom::Start(start)).and_then(|_| f.read_exact(&mut body)).is_err() {
        return status(StatusCode::INTERNAL_SERVER_ERROR);
    }
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, PAGE)
        .header(header::CONTENT_TYPE, mime(&p))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))
        .header(header::CONTENT_LENGTH, body.len())
        .body(body)
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(range(Some("bytes=0-"), 100), Some((0, 99)));
        assert_eq!(range(Some("bytes=10-19"), 100), Some((10, 19)));
        assert_eq!(range(Some("bytes=90-200"), 100), Some((90, 99)));
        assert_eq!(range(Some("bytes=-10"), 100), Some((90, 99)));
        assert_eq!(range(Some("bytes=100-"), 100), None);
        assert_eq!(range(Some("items=0-"), 100), None);
    }

    #[test]
    fn decodes_paths() {
        assert_eq!(decode("D:/Films/L%27%C3%A9t%C3%A9%20meurtrier.mkv"), "D:/Films/L'été meurtrier.mkv");
        assert_eq!(decode("50%"), "50%");
    }
}

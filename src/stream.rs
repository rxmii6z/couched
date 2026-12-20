//! Films que WebView2 ne lit pas tels quels (AVI, Xvid, HEVC, AC-3, DTS…) : FFmpeg les convertit à la volée.
//!
//! `media_info` examine le fichier. S'il est lisible, la page le lit directement (protocole `media`).
//! Sinon elle reçoit l'adresse d'un petit serveur local (127.0.0.1, port au hasard, jeton secret dans
//! l'adresse) qui envoie la sortie de FFmpeg en MP4 fragmenté, à partir de la position demandée
//! (`?t=secondes`). La vidéo est copiée quand c'est possible et seul le son est converti ; sinon
//! l'image est réencodée en H.264, par la carte graphique si elle sait le faire.
//!
//! Un seul film converti à la fois : une nouvelle demande arrête la précédente.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::thread;

use tauri::{AppHandle, Manager};

/// Pas de fenêtre de console pour FFmpeg.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

static FFMPEG: OnceLock<PathBuf> = OnceLock::new();
static SERVER: OnceLock<(u16, String)> = OnceLock::new();
static JOBS: Mutex<Vec<Job>> = Mutex::new(Vec::new());
static RUNNING: Mutex<Option<Child>> = Mutex::new(None);
static ENCODER: OnceLock<&'static [&'static str]> = OnceLock::new();

#[derive(Clone)]
struct Job {
    path: PathBuf,
    /// Index FFmpeg des flux choisis.
    video: Option<usize>,
    audio: Option<usize>,
    copy_video: bool,
    copy_audio: bool,
    hevc: bool,
}

/// FFmpeg fourni avec Couched (resources/ffmpeg), sinon celui du PATH.
pub fn init(app: &AppHandle) {
    let bundled = app.path().resource_dir().ok().map(|d| d.join("ffmpeg").join("ffmpeg.exe"));
    let path = bundled.filter(|p| p.is_file()).unwrap_or_else(|| PathBuf::from("ffmpeg"));
    let _ = FFMPEG.set(path);
}

fn ffmpeg() -> Command {
    let mut c = Command::new(FFMPEG.get().map(PathBuf::as_path).unwrap_or(Path::new("ffmpeg")));
    c.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null());
    c
}

// ---------------------------------------------------------------- analyse

#[derive(Debug, Default)]
struct Stream {
    index: usize,
    kind: String,
    codec: String,
    /// Profil, langue, défaut… : le reste de la ligne, en minuscules.
    detail: String,
    lang: String,
}

#[derive(Debug, Default)]
struct Probe {
    duration: f64,
    streams: Vec<Stream>,
}

/// Lit ce que `ffmpeg -i` écrit sur le fichier (durée, puis une ligne par flux).
fn parse(text: &str) -> Probe {
    let mut probe = Probe::default();
    for line in text.lines().map(str::trim) {
        if let Some(rest) = line.strip_prefix("Duration: ") {
            let hms = rest.split(',').next().unwrap_or("");
            let parts: Vec<f64> = hms.split(':').filter_map(|x| x.trim().parse().ok()).collect();
            if parts.len() == 3 {
                probe.duration = parts[0] * 3600.0 + parts[1] * 60.0 + parts[2];
            }
        } else if let Some(rest) = line.strip_prefix("Stream #0:") {
            // « 1(fre): Audio: ac3, 48000 Hz… » ou « 0[0x1](und): Video: h264 (High)… »
            let Some((id, body)) = rest.split_once(": ") else { continue };
            let index = id.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(usize::MAX);
            let lang = id.split_once('(').and_then(|(_, l)| l.split(')').next()).unwrap_or("").to_string();
            let Some((kind, desc)) = body.split_once(": ") else { continue };
            let codec = desc.split([' ', ',']).next().unwrap_or("").to_lowercase();
            probe.streams.push(Stream { index, kind: kind.to_lowercase(), codec, detail: desc.to_lowercase(), lang });
        }
    }
    probe
}

fn probe(path: &Path) -> Result<Probe, String> {
    let out = ffmpeg().args(["-hide_banner", "-i"]).arg(path).stdout(Stdio::null()).stderr(Stdio::piped()).output();
    let out = out.map_err(|e| format!("ffmpeg: {e}"))?;
    Ok(parse(&String::from_utf8_lossy(&out.stderr)))
}

/// Ce que WebView2 sait décoder.
fn video_ok(s: &Stream, hevc: bool) -> bool {
    match s.codec.as_str() {
        // Le H.264 10 bits (Hi10P) n'est pas décodé par les cartes graphiques.
        "h264" => !s.detail.contains("high 10") && !s.detail.contains("10le"),
        "hevc" => hevc,
        "vp8" | "vp9" | "av1" => true,
        _ => false,
    }
}
fn audio_ok(codec: &str) -> bool {
    matches!(codec, "aac" | "mp3" | "opus" | "vorbis" | "flac")
}
const DIRECT: &[&str] = &["mp4", "m4v", "mkv", "webm", "mov"];

/// Piste son dans la langue de l'interface s'il y en a une, sinon celle marquée par défaut, sinon la première.
fn pick_audio<'a>(streams: &'a [Stream], lang: &str) -> Option<&'a Stream> {
    let codes: &[&str] = if lang == "fr" { &["fre", "fra", "fr"] } else { &["eng", "en"] };
    let audio: Vec<&Stream> = streams.iter().filter(|s| s.kind == "audio").collect();
    audio
        .iter()
        .find(|s| codes.contains(&s.lang.as_str()))
        .or_else(|| audio.iter().find(|s| s.detail.contains("(default)")))
        .or(audio.first())
        .copied()
}

#[derive(serde::Serialize)]
pub struct Info {
    /// Lecture directe du fichier, ou flux converti (`url`).
    direct: bool,
    url: Option<String>,
    duration: f64,
}

/// `hevc` : la page sait décoder le HEVC (extension de Windows installée).
/// `force` : la lecture directe a échoué, on convertit.
#[tauri::command]
pub async fn media_info(path: String, hevc: bool, force: bool, lang: String) -> Result<Info, String> {
    let file = crate::films::allowed(&path).ok_or("not a movie")?;
    let file = plain(&file);
    let p = probe(&file)?;
    let video = p.streams.iter().find(|s| s.kind == "video" && !s.detail.contains("attached pic"));
    let audio = pick_audio(&p.streams, &lang);
    let ext = file.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let first_audio = p.streams.iter().find(|s| s.kind == "audio").map(|s| s.index);
    let readable = video.is_none_or(|v| video_ok(v, hevc));
    let copy_audio = audio.is_none_or(|a| audio_ok(&a.codec));
    // Lecture directe : le navigateur ne choisit pas la piste son, il prend la première.
    if !force && DIRECT.contains(&ext.as_str()) && readable && copy_audio && audio.map(|a| a.index) == first_audio {
        return Ok(Info { direct: true, url: None, duration: p.duration });
    }
    if video.is_none() && audio.is_none() {
        return Err("no stream".into());
    }
    let job = Job {
        path: file,
        video: video.map(|s| s.index),
        audio: audio.map(|s| s.index),
        // Après un échec de lecture directe, seul le H.264 8 bits est encore copié tel quel.
        copy_video: video.is_none_or(|v| if force { v.codec == "h264" && video_ok(v, false) } else { readable }),
        copy_audio,
        hevc: video.is_some_and(|v| v.codec == "hevc"),
    };
    let (port, token) = server()?;
    let mut jobs = JOBS.lock().unwrap_or_else(|e| e.into_inner());
    jobs.push(job);
    let id = jobs.len() - 1;
    Ok(Info { direct: false, url: Some(format!("http://127.0.0.1:{port}/{token}/{id}")), duration: p.duration })
}

/// Sans le préfixe « \\?\ » ajouté par `canonicalize`.
fn plain(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        p.to_path_buf()
    }
}

// ---------------------------------------------------------------- encodeur

/// Premier encodeur H.264 matériel qui fonctionne (NVIDIA, Intel, AMD), sinon x264.
fn encoder() -> &'static [&'static str] {
    ENCODER.get_or_init(|| {
        const CANDIDATES: &[&[&str]] = &[
            &["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "23"],
            &["-c:v", "h264_qsv", "-global_quality", "23"],
            &["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", "22", "-qp_p", "24"],
        ];
        for c in CANDIDATES {
            let ok = ffmpeg()
                .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=s=640x360:d=0.2", "-pix_fmt", "yuv420p"])
                .args(*c)
                .args(["-f", "null", "-"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|s| s.success());
            if ok {
                return c;
            }
        }
        &["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]
    })
}

fn args(job: &Job, start: f64) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin"].map(String::from).to_vec();
    if start > 0.0 {
        a.extend(["-ss".into(), format!("{start:.3}")]);
    }
    // genpts : les AVI n'ont pas toujours d'horodatage sur chaque image.
    a.extend(["-fflags".into(), "+genpts".into(), "-i".into(), job.path.to_string_lossy().into_owned()]);
    if let Some(v) = job.video {
        a.extend(["-map".into(), format!("0:{v}")]);
        if job.copy_video {
            a.extend(["-c:v", "copy"].map(String::from));
            if job.hevc {
                a.extend(["-tag:v", "hvc1"].map(String::from));
            }
        } else {
            // 1080p au plus : assez pour un téléviseur, et l'encodage suit le rythme.
            a.extend(["-vf", "scale='min(1920,iw)':-2,format=yuv420p"].map(String::from));
            a.extend(encoder().iter().map(|s| s.to_string()));
            a.extend(["-g", "50"].map(String::from));
        }
    }
    if let Some(i) = job.audio {
        a.extend(["-map".into(), format!("0:{i}")]);
        if job.copy_audio {
            a.extend(["-c:a", "copy"].map(String::from));
        } else {
            a.extend(["-c:a", "aac", "-b:a", "192k", "-ac", "2"].map(String::from));
        }
    }
    a.extend(["-sn", "-dn", "-movflags", "frag_keyframe+empty_moov+default_base_moof", "-f", "mp4", "pipe:1"].map(String::from));
    a
}

// ---------------------------------------------------------------- serveur

fn server() -> Result<(u16, String), String> {
    if let Some((port, token)) = SERVER.get() {
        return Ok((*port, token.clone()));
    }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let token = random_token();
    thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            thread::spawn(move || {
                let _ = serve(conn);
            });
        }
    });
    let _ = SERVER.set((port, token));
    Ok(SERVER.get().map(|(p, t)| (*p, t.clone())).unwrap_or_default())
}

fn random_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    // Deux graines aléatoires du système (RandomState), assez pour qu'une autre page ne devine pas l'adresse.
    (0..2).map(|_| format!("{:016x}", RandomState::new().build_hasher().finish())).collect()
}

fn serve(mut conn: TcpStream) -> std::io::Result<()> {
    let mut reader = BufReader::new(conn.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    // Le reste de l'en-tête ne sert pas.
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h)? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
    }
    let target = line.split_whitespace().nth(1).unwrap_or("");
    let Some(job) = lookup(target) else {
        return conn.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    };
    let (job, start) = job;
    // Un seul film converti à la fois.
    if let Some(mut old) = RUNNING.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = old.kill();
        let _ = old.wait();
    }
    let mut child = ffmpeg().args(args(&job, start)).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
    let Some(mut out) = child.stdout.take() else { return Ok(()) };
    let pid = child.id();
    *RUNNING.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
    conn.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: http://tauri.localhost\r\nConnection: close\r\n\r\n",
    )?;
    let mut buf = vec![0u8; 256 << 10];
    let result = loop {
        match out.read(&mut buf) {
            Ok(0) => break Ok(()),
            Ok(n) => {
                if let Err(e) = conn.write_all(&buf[..n]) {
                    break Err(e);
                }
            }
            Err(e) => break Err(e),
        }
    };
    // Page fermée ou film suivant : on arrête FFmpeg s'il tourne encore pour cette demande.
    let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    if running.as_ref().is_some_and(|c| c.id() == pid) {
        if let Some(mut c) = running.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
    result
}

/// « /<jeton>/<n>?t=<secondes> »
fn lookup(target: &str) -> Option<(Job, f64)> {
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let mut parts = path.trim_start_matches('/').split('/');
    let (token, id) = (parts.next()?, parts.next()?.parse::<usize>().ok()?);
    if Some(token) != SERVER.get().map(|(_, t)| t.as_str()) {
        return None;
    }
    let q: HashMap<&str, &str> = query.split('&').filter_map(|kv| kv.split_once('=')).collect();
    let start = q.get("t").and_then(|t| t.parse::<f64>().ok()).filter(|t| t.is_finite() && *t >= 0.0).unwrap_or(0.0);
    JOBS.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned().map(|j| (j, start))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "Input #0, matroska,webm, from 'x.mkv':
  Duration: 01:58:12.34, start: 0.000000, bitrate: 15562 kb/s
  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv), 3840x2160, 23.98 fps (default)
  Stream #0:1(eng): Audio: dts (DTS-HD MA), 48000 Hz, 5.1(side), s32p (24 bit)
  Stream #0:2(fre): Audio: ac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)
  Stream #0:3(fre): Subtitle: subrip";

    #[test]
    fn parses_ffmpeg_output() {
        let p = parse(SAMPLE);
        assert!((p.duration - 7092.34).abs() < 0.01);
        assert_eq!(p.streams.len(), 4);
        assert_eq!((p.streams[0].kind.as_str(), p.streams[0].codec.as_str()), ("video", "hevc"));
        assert_eq!(pick_audio(&p.streams, "fr").map(|s| s.index), Some(2));
        assert_eq!(pick_audio(&p.streams, "en").map(|s| s.index), Some(1));
        let mp4 = parse("  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p");
        assert_eq!((mp4.streams[0].index, mp4.streams[0].codec.as_str()), (0, "h264"));
    }

    #[test]
    fn strips_long_path_prefix() {
        assert_eq!(plain(Path::new(r"\\?\C:\Films\a.mkv")), PathBuf::from(r"C:\Films\a.mkv"));
        assert_eq!(plain(Path::new(r"\\?\UNC\nas\films\a.mkv")), PathBuf::from(r"\\nas\films\a.mkv"));
    }
}

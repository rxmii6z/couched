//! Écran de chargement affiché pendant que WebView2 démarre.
//!
//! Il est dessiné directement par Windows, sur son propre thread : il apparaît tout de suite et
//! reste fluide, alors qu'une page web n'existe pas encore à ce moment-là.

use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicU8, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{CreateSolidBrush, DeleteObject, FillRect, GetDC, ReleaseDC, HDC};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetSystemMetrics, PeekMessageW, RegisterClassW,
    SetCursor, SetForegroundWindow, MSG, PM_REMOVE, SM_CXSCREEN, SM_CYSCREEN, WM_CLOSE, WM_SETCURSOR, WNDCLASSW,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE,
};

/// Même couleur que le fond de ui/index.html : le passage de l'un à l'autre ne se voit pas.
pub const BACKGROUND: [u8; 3] = [0x0b, 0x0d, 0x14];
const TRACK: [u8; 3] = [0x26, 0x2b, 0x3a];
const BAR: [u8; 3] = [0xff, 0xff, 0xff];

const FILL: f32 = 0.22; // s : la barre finit de se remplir
const FADE: f32 = 0.16; // s : puis elle s'efface
const TIMEOUT: f32 = 15.0; // s : ne jamais bloquer l'écran si quelque chose se passe mal

const LOADING: u8 = 0;
const FINISHING: u8 = 1;
const CLOSED: u8 = 2;
static STATE: AtomicU8 = AtomicU8::new(LOADING);

/// Affiche l'écran de chargement.
pub fn open() {
    thread::spawn(|| unsafe { run() });
}

/// Termine la barre et l'efface. Rend la main une fois l'écran uni.
pub fn finish() {
    if STATE.compare_exchange(LOADING, FINISHING, Ordering::Relaxed, Ordering::Relaxed).is_ok() {
        thread::sleep(Duration::from_secs_f32(FILL + FADE + 0.04));
    }
}

/// Retire l'écran de chargement.
pub fn close() {
    STATE.store(CLOSED, Ordering::Relaxed);
}

/// Durée inconnue : la barre avance vite, puis ralentit sans jamais atteindre le bout.
fn loading_progress(t: f32) -> f32 {
    0.92 * (1.0 - (-t / 0.9).exp())
}

fn mix(a: [u8; 3], b: [u8; 3], t: f32) -> [u8; 3] {
    std::array::from_fn(|i| (a[i] as f32 + (b[i] as f32 - a[i] as f32) * t.clamp(0.0, 1.0)).round() as u8)
}

fn colorref(c: [u8; 3]) -> u32 {
    u32::from_le_bytes([c[0], c[1], c[2], 0])
}

unsafe fn fill(dc: HDC, rect: RECT, color: [u8; 3]) {
    let brush = CreateSolidBrush(colorref(color));
    FillRect(dc, &rect, brush);
    DeleteObject(brush);
}

unsafe extern "system" fn window_proc(w: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        WM_CLOSE => 0,
        WM_SETCURSOR => {
            SetCursor(null_mut());
            1
        }
        _ => DefWindowProcW(w, msg, wp, lp),
    }
}

unsafe fn run() {
    let class: Vec<u16> = "CouchedSplash\0".encode_utf16().collect();
    let instance = GetModuleHandleW(null());
    let wc = WNDCLASSW {
        style: 0,
        lpfnWndProc: Some(window_proc),
        cbClsExtra: 0,
        cbWndExtra: 0,
        hInstance: instance,
        hIcon: null_mut(),
        hCursor: null_mut(),
        hbrBackground: CreateSolidBrush(colorref(BACKGROUND)),
        lpszMenuName: null(),
        lpszClassName: class.as_ptr(),
    };
    RegisterClassW(&wc);
    let (sw, sh) = (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
    let w = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
        class.as_ptr(),
        class.as_ptr(),
        WS_POPUP | WS_VISIBLE,
        0, 0, sw, sh,
        null_mut(), null_mut(), instance, null(),
    );
    if w.is_null() {
        return;
    }
    SetForegroundWindow(w);

    let (bw, bh) = (sw * 14 / 100, (sh / 220).max(3));
    let (x, y) = ((sw - bw) / 2, (sh - bh) / 2);
    let start = Instant::now();
    let mut finishing: Option<(Instant, f32)> = None;
    while STATE.load(Ordering::Relaxed) != CLOSED && start.elapsed().as_secs_f32() < TIMEOUT {
        let mut msg: MSG = std::mem::zeroed();
        while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
            DispatchMessageW(&msg);
        }
        let t = start.elapsed().as_secs_f32();
        if finishing.is_none() && STATE.load(Ordering::Relaxed) == FINISHING {
            finishing = Some((Instant::now(), loading_progress(t)));
        }
        let (progress, fade) = match finishing {
            None => (loading_progress(t), 1.0 - t / 0.25), // la barre apparaît aussi en fondu
            Some((at, from)) => {
                let t = at.elapsed().as_secs_f32();
                (from + (1.0 - from) * (t / FILL).min(1.0), (t - FILL) / FADE)
            }
        };
        let split = x + (bw as f32 * progress) as i32;
        let dc = GetDC(w);
        fill(dc, RECT { left: x, top: y, right: split, bottom: y + bh }, mix(BAR, BACKGROUND, fade));
        fill(dc, RECT { left: split, top: y, right: x + bw, bottom: y + bh }, mix(TRACK, BACKGROUND, fade));
        ReleaseDC(w, dc);
        thread::sleep(Duration::from_millis(12));
    }
    DestroyWindow(w);
}

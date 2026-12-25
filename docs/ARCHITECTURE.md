# Architecture

This document explains how Couched works and how to extend it. For installation and controls, see the [README](../README.md).

Code comments are in French. On-screen text is available in English and French.

## Overview

Couched looks like a single window but uses several, all full screen:

- The **launcher** (`main`) is a local page that stays open.
- Each **service** has its own window (`app-<id>`), shown on top of the launcher. Leaving a service hides its window without closing it.
- The **quick menu** (`menu`) is a transparent local page shown on top of everything.

```mermaid
flowchart TD
    Pad[Controller] --> Scripts
    Pad --> Rust
    subgraph App[Couched]
        Rust[Rust process]
        Launcher[Launcher window]
        Menu[Quick menu window]
        Service[Service windows, one per app]
        Scripts[Injected scripts: nav.js, keyboard.js]
    end
    Launcher -- open_service --> Rust
    Menu -- open_service, close_service --> Rust
    Rust -- creates, shows and hides --> Service
    Scripts -- run inside --> Service
    Scripts -- toggle_menu, go_home --> Rust
    Rust -- touchpad --> Mouse[Windows mouse]
```

| File | Role |
|---|---|
| `src/main.rs` | Starts Couched, opens the launcher, watches for the global controller shortcuts |
| `src/apps.rs` | Opens, hides, resumes and closes services, and runs the quick menu |
| `src/playstation.rs` | Reads DualShock 4 and DualSense controllers: touchpad mouse and PS button |
| `src/pictures.rs` | Lists and reads images from the Pictures folder for the wallpaper picker |
| `src/startup.rs` | Starts Couched with Windows |
| `src/extensions.rs` | Loads browser extensions before opening the page |
| `src/migrate.rs` | Moves the data of early versions, which were named "Salon" |
| `src/splash.rs` | The loading screen shown while WebView2 starts |
| `ui/index.html` | The launcher and its quit dialog |
| `ui/menu.html` | The quick menu |
| `ui/apps.js` | The list of apps and the favorites, shared by the launcher and the quick menu |
| `ui/settings.js` | The settings panel, saving and applying settings |
| `ui/i18n.js` | The translations |
| `ui/update.js` | Checks GitHub for a newer release |
| `ui/background.js` | The animated backgrounds |
| `ui/nav.js` | Controller input, navigation, video controls, going back |
| `ui/keyboard.js` | The on-screen keyboard |
| `capabilities/` | What each window is allowed to ask the Rust process to do |
| `scripts/build-installer.ps1` | Creates the installer |
| `build.rs` | Declares the commands so that Tauri generates their permissions |

## Two ways to control a page

`apps.rs` picks a mode for each service and injects `i18n.js`, `keyboard.js` and `nav.js` before the page loads.

**`spatial`** is for ordinary websites (Netflix, Prime Video) and the launcher. `nav.js` finds the visible links, buttons and fields, then picks the closest one in the direction pressed. It does this from element positions rather than site-specific selectors, so it tolerates most redesigns.

**`keys`** is for pages already designed for a remote (YouTube TV). Each button is turned into a key press, such as an arrow or Enter. The controller is hidden from the page so that a press is not counted twice.

YouTube only serves its TV interface to televisions, so that window uses a smart TV user agent. The other services have no public TV website, which is why they need `spatial` mode.

YouTube TV pauses after an hour without input and asks whether to continue; answering often leaves a black screen. While a video plays, `nav.js` refreshes `window._lact`, the time of the last input that YouTube reads, so the question never appears.

The styles added by `nav.js` use a constructed stylesheet (`adoptedStyleSheets`). Some sites, including YouTube, block `<style>` elements with their Content Security Policy.

## Switching between apps

`apps.rs` keeps track of the service on screen (`current`) and the one still loading (`pending`).

- **Opening a service.** The launcher shows a loading screen while the service loads in a hidden window. When the page has loaded, or after 12 seconds, the window is shown under a dark cover that fades out. Window animations are turned off, so no window is seen opening.
- **Leaving a service.** Its videos are paused and its window is hidden. They resume when it is shown again. Only the videos that were playing are resumed.
- **Switching.** The new window is shown before the old one is hidden, so the launcher is not visible in between.

The quick menu is created shortly after the launcher appears, so that it opens at once. It is a separate transparent window because Windows can then blend it over protected video, which a page inside the service could not do reliably.

The same button press can reach Couched through the page, XInput and HID. `toggle` ignores repeats within half a second.

Creating, showing or hiding a window can move the keyboard focus, and a page without focus ignores the controller. After each of these, `apps.rs` gives the focus back to the page on screen.

## Controller input

Input comes from three places, because none of them covers everything:

| Source | Used for | Why |
|---|---|---|
| Gamepad API, in the page | Navigation, video controls, keyboard | Supports Xbox and PlayStation controllers. Only works in the focused page |
| XInput, in Rust | View + Menu to open the quick menu | Works whichever window has focus. Xbox controllers only |
| Raw HID, in Rust | Touchpad, PS button, Create/Share + Options | The other two do not report the finger position |

A page ignores the controller when it does not have focus. Without this, the launcher would react behind the open service.

### Touchpad

`playstation.rs` decodes the controller's reports over USB and Bluetooth. Finger movement becomes relative mouse movement: slow movement is precise, and fast movement crosses the screen. The pointer freezes for 150 ms around a click, because pressing the pad makes the finger slide.

Users can change the pointer speed in the settings. The base speed and acceleration are on the `gain` line in `Pointer::step`.

The large pointer is a CSS cursor. Chromium rejects cursors above 128 physical pixels, so the chosen size is reduced on scaled displays when needed.

## Going back

B / ○ always takes one step back:

1. Close the on-screen keyboard.
2. Close an open dialog. If the dialog is still there on a second press within 5 seconds, it is ignored. Some cookie banners cannot be closed this way.
3. Go to the previous page.
4. Close the app and return to the launcher if there is no previous page.
5. In the launcher, ask whether to quit.

Browsers do not always reveal whether a previous page exists. When in doubt, Couched tries to go back, then closes the app if nothing happens within 1.5 seconds.

Holding B / ○ for 0.9 seconds returns to the launcher and keeps the app open. On YouTube, B is sent to the page as Esc. When YouTube TV tries to close itself, Couched closes it and returns to the launcher.

## On-screen keyboard

The keyboard lives in a shadow root, so the page's styles cannot affect it. It is built without `innerHTML`, which some sites forbid.

Text is inserted with `document.execCommand("insertText")`, so the page receives the same input events as with real typing. If that fails, the value is set directly and an `input` event is sent.

To add a layout, add it to `LAYOUTS` at the top of `keyboard.js`, then to the `keyboard` setting in `settings.js`.

## Settings

`settings.js` describes every setting in one table, `SECTIONS`. Each entry has a key, a label, a type, a default value and its options. The panel is generated from that table.

To add a setting, add a line to `SECTIONS`, then use its value in `apply()`.

Settings are stored in the launcher's `localStorage`. Unknown or invalid values are replaced by the default when Couched starts.

Service pages cannot read the launcher's storage. The six settings they need (`accent`, `cursor`, `motion`, `keyboard`, `buttons`, `lang`) are sent to the Rust process with `set_prefs`, which applies them to the open pages at once. New pages receive them as `window.__COUCHED_PREFS`.

The animated backgrounds stop when the launcher loses focus, so they cost nothing during a video.

## Languages

Text is written in French in the code, and that text is also the key of its translation: `t("Fermer")` returns "Close" in English. Missing translations fall back to French. In HTML, add `data-t` to translate an element's text, or `data-t-label="…"` for its accessible name.

Rust reads the Windows display language and passes it to the pages. `ui/i18n.js` uses it unless the user picks a language in the settings. Any language without a dictionary falls back to English.

To add a language:

1. Add a dictionary to `LANGS` in `ui/i18n.js`, using `en` as the model.
2. Add it to the options of the `lang` setting in `ui/settings.js`.
3. Make `language_script()` in `src/apps.rs` return its two-letter code. It currently reports only French or English.
4. Check that the settings panel still fits, since labels vary in length.

## Loading screen

WebView2 takes a moment to start and shows white until a page is drawn. To hide this, the launcher window is created hidden and `splash.rs` draws a dark screen with a progress bar.

1. `splash.rs` opens a plain Win32 window on its own thread, so it appears at once and stays smooth. The loading time is unknown, so the bar slows down as it advances.
2. When the launcher and its wallpaper are ready, `index.html` calls `launcher_ready`.
3. The bar fills up and fades, the launcher window appears behind it, and the splash closes.
4. The page removes its `boot` class and fades in.

If the page does not answer, the launcher is shown anyway after 12 seconds. Keep `splash::BACKGROUND` equal to the page background in `index.html`.

Service windows also start dark. They return to white once the first page has loaded, because pages without a background color expect it.

## Starting with Windows

`startup.rs` adds a `Couched` value to the current user's `Run` registry key, which needs no administrator rights. Windows itself is the source of truth: the setting is read from the registry and is not stored with the others. It shows as off if Couched was disabled in Task Manager, or if another copy of the executable is registered.

The registered command includes `--startup`. With this flag, Couched brings itself to the front after 4 seconds, in case the desktop appears on top while Windows is loading.

Only one copy of Couched can run at a time. Opening a second one brings the first to the front.

## Security model

Service pages are remote content, so they get as little access as possible:

| Window | Allowed commands |
|---|---|
| Launcher | `launcher_ready`, `open_service`, `close_service`, `toggle_menu`, `set_prefs`, `go_home`, `quit_app`, `set_pointer_speed`, `list_pictures`, `read_picture`, `get_startup`, `set_startup`, and Tauri's core defaults |
| Quick menu | `open_service`, `close_service`, `go_home`, `toggle_menu`, `close_menu` |
| Service pages | `go_home`, `toggle_menu` and `close_current`, only from the domains listed in `capabilities/services.json` |
| Movies page | `go_home`, `toggle_menu`, `close_current`, `list_films`, `open_external` |

The worst a service page can do through this link is open the quick menu, return you to the launcher or close itself. `read_picture` only returns image files located inside the Pictures folder. Paths that lead outside it are refused.

The launcher can also call `list_dirs`, which lists drives and folders for the folder picker.

Movie files are served by the `media` protocol (`http://media.localhost/<path>`, `src/films.rs`), with byte ranges so the player can seek. It only serves video files inside the folder last passed to `list_films`. Only the Movies page may read the bytes; other pages could at most display a video whose exact path they know.

Files WebView2 cannot decode go through `src/stream.rs`. `media_info` runs `ffmpeg -i` on the file and reads the codecs, the duration and the audio languages. If the file can be played as is, the page uses the `media` protocol. Otherwise it gets the address of a local server (`127.0.0.1`, random port, random token in the path) that streams FFmpeg's fragmented MP4 output from `?t=<seconds>`. The video is copied when the browser can decode it, otherwise encoded to H.264 with the first hardware encoder that works (NVENC, Quick Sync, AMF) or x264. Only one conversion runs at a time. Such a stream cannot seek, so the player keeps its own timeline: each seek reloads the stream from the new position. If direct playback fails anyway (no picture, or no sound), the player switches to the converted stream at the same position.

Declaring the commands in `build.rs` is required: without it, Tauri rejects every call from a remote page.

## Browser extensions

Only the YouTube window loads extensions. WebView2 cannot share one data folder between windows with and without extensions, so that window has its own whenever the `extensions/` folder exists. This is why its cookies are separate.

`extensions.rs` opens the window on `about:blank`, installs the extensions, then opens the page. When uBlock is among them, a script in the blank page first requests a YouTube ad address and a normal one, until the ad is blocked twice in a row while the normal one still answers, for up to 12 seconds. Checking the normal address tells a blocked request apart from a network that is not ready yet. Without this wait, ads played while uBlock was still loading its filter lists, mainly on the first launch after an install. If an extension does not answer, the page opens anyway after 16 seconds. Do not use Tauri's `extensions_path` option instead: it opens the page first and reinstalls the extension while the page loads, which left YouTube stuck about half the time.

Loading errors are printed to the console in debug builds. If an extension seems inactive, check that its `manifest.json` is directly inside its subfolder.

Couched loads the `extensions/` folder next to the executable. The build copies `extensions/ublock` there, as listed under `resources` in `tauri.conf.json`, and the installer includes it.

WebView2 derives an extension's ID from its folder. When Couched moves, for example after being installed, the copy from the old folder stays registered. `extensions.rs` removes it before opening the page.

## Installer

`scripts/build-installer.ps1` runs the Tauri bundler, which creates an NSIS installer from the `bundle` section of `tauri.conf.json`. It installs for the current user only. The uninstaller also removes the `Run` registry value that starts Couched with Windows.

To release a new version, change the number in both `Cargo.toml` and `tauri.conf.json`, build the installer, then publish a GitHub release whose tag is that number, such as `v0.2.0`, with the installer attached. Drafts and pre-releases are ignored by the update check.

`ui/update.js` reads `releases/latest` from the GitHub API from the launcher page, 8 seconds after startup, then every 24 hours, or 1 hour after an error. It only shows a button. `open_release` in `main.rs` opens the release page in the default browser, and refuses any address outside the repository's releases. The check only works once the repository is public. The icons are generated from `icons/icon.svg` with `npx @tauri-apps/cli icon`.

## Adding a service

Twitch was added this way.

1. **Open it.** Add a line to the `service` function in `src/apps.rs`:

   ```rust
   "twitch" => site("https://www.twitch.tv/"),
   ```

   `ua` is the user agent (`None` for the default).

2. **Show it.** Add an entry to `APPS` in `ui/apps.js`: its id, name, tile background, quick-menu background and logo. The launcher and the quick menu both build their tiles from this list. The new app appears in **All apps**; users add it to their favorites with Y / △. To make it a favorite by default, add its id to `DEFAULT`, which only applies to people who have never changed their favorites.

3. **Allow it to return home and open the quick menu.** Add its domain, such as `"https://*.twitch.tv"`, to the `urls` in `capabilities/services.json`.

4. **Check the video player.** By default, any video covering more than half the screen switches to the video controls. If the site plays large previews in the background, add a rule to `bigVideo()` in `ui/nav.js`, as Netflix and Prime Video do.

The HTML and JavaScript files are embedded in the executable, so rebuild after each change.

## Testing

```powershell
cargo test
```

The unit tests cover the controller data formats, the home shortcuts, the pointer and access to the Pictures folder. There are no automated tests for the interface.

To inspect a page while Couched is running, start it with WebView2 remote debugging enabled:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"
cargo run
```

Then open `edge://inspect` or `chrome://inspect` in a browser. The YouTube window runs in a separate browser process, so it may not be reachable on the same port. Do not leave this option on: any program on your PC could then control your signed-in sessions.

## Ideas for later

- Confirm protected playback, then tune the player controls
- Restart after a crash
- Plex support
- Volume, sleep and shutdown from the quick menu
- Support for the Xbox button
- English interface
- Installer and automatic updates

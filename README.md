# Couched

Couched turns a Windows PC into a living-room media box you can control entirely with a game controller. It opens Netflix, Prime Video, YouTube, Disney+, Crunchyroll, Canal+, HBO Max, Apple TV, Paramount+, ADN and Twitch full screen, and adds controller navigation, an on-screen keyboard and a touchpad mouse on top of them.

It is built with Rust, [Tauri 2](https://tauri.app) and WebView2.

![The Couched launcher](docs/images/launcher.png)

> **Status: early prototype.** The launcher, navigation and keyboard work. Video playback on Netflix and Prime Video has not been confirmed yet. See [Known limitations](#known-limitations).

## Features

- **Full-screen launcher** in the style of Android TV: your favorite apps on top, every app below.
- **Controller navigation on ordinary websites.** Couched moves a highlight between links and buttons, so you can browse Netflix and Prime Video without a mouse.
- **YouTube's TV interface**, with the controller translated into remote-control keys.
- **On-screen keyboard** (AZERTY or QWERTY) for searching and signing in.
- **Customizable launcher**: wallpaper, animated backgrounds, colors, tiles, sounds and more.
- **Touchpad mouse** for DualShock 4 and DualSense controllers, with a large pointer you can see from the couch.
- **A way home from any page**: press the PS button, or hold B / ○.
- **Your own movies**: choose a folder, and Couched shows your movies with their poster, title and summary from Wikipedia, and plays them.
- **No "Continue watching?" on YouTube**: videos keep playing, even after an hour without touching the controller.
- **No ads on YouTube**, thanks to the included [uBlock Origin](https://github.com/gorhill/uBlock).
- **English and French interface**, chosen from your Windows language.

## Requirements

- Windows 10 or 11, any edition, including Home (developed and tested on Windows 11)
- [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) (already included in Windows 11)
- An Xbox (XInput), DualShock 4 or DualSense controller

## Installation

If a version is available on the [Releases page](https://github.com/rxmii6z/couched/releases), download `Couched_<version>_x64-setup.exe` and run it. Otherwise, [build the installer yourself](#building-from-source).

- It is in English or French, depending on your Windows language, and does not need administrator rights.
- uBlock Origin is included. If WebView2 is missing, the installer downloads it from Microsoft.
- It is not code-signed, so Windows SmartScreen may show a warning. Select **More info**, then **Run anyway** if you trust the file.
- Couched tells you when a new version is published: a yellow button appears under the clock and opens its download page. To update, run the newer installer. Your settings and sign-ins are kept.
- To uninstall, use the Windows settings. You can choose to delete your Couched data too.

To start Couched when you sign in to Windows, turn on **Auto start** in the **Home** tab of the settings. Couched registers the executable you are running, so turn the setting on again if you move the file. To reach the launcher without typing a password, set up automatic sign-in in Windows.

## Building from source

You need [Rust](https://rustup.rs) 1.92 or later and the Visual Studio Build Tools with the C++ workload. From the folder that contains `Cargo.toml`:

```powershell
cargo run
```

The first build takes a minute or two. `cargo build --release` creates an optimized `target\release\couched.exe` without a console window.

To create the installer, you also need [Node.js](https://nodejs.org):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

The result is in `target\release\bundle\nsis`. The script uses the Tauri CLI, which downloads NSIS the first time. It also downloads [FFmpeg](https://www.gyan.dev/ffmpeg/builds/) 9.1 once into `ffmpeg\` and checks its SHA-256. `cargo run` uses the FFmpeg in your `PATH`, if any. It also keeps your Windows user name out of the executable, where the compiler would otherwise write it.

## Controls

| Xbox | PlayStation | Action |
|---|---|---|
| D-pad / left stick | D-pad / left stick | Move the highlight |
| A | ✕ | Select. On a text field, opens the keyboard |
| B | ○ | Go back one step: dialog, previous page, then close the app. In the launcher: "Quit Couched?" |
| Menu, or View + Menu | PS button, or Options | Open or close the quick menu |
| Hold B | Hold ○ | Return to the launcher and keep the app open |
| X | □ | In the launcher and quick menu: close the highlighted app |
| Y | △ | In the launcher: add the highlighted app to your favorites, or remove it |
| LB / RB | L1 / R1 | Scroll up / down |
| – | Touchpad | Move the mouse. Press the pad to click |

### Favorites

The launcher shows only your favorite apps. **All apps** peeks out at the bottom of the screen: press down to open it, and up or B / ○ to go back. Press Y / △ on an app to add it to your favorites or remove it. Favorites have a star in **All apps**. The quick menu shows your favorites, plus any other app that is open.

### Quick menu

![The quick menu](docs/images/menu.png)

The quick menu slides over whatever you are watching, as on a game console. Use it to switch to another app or go back to the launcher.

Apps stay open when you leave them. Their video is paused, then resumes when you come back. Each open app uses memory, so close the ones you no longer need with X / □.

The Xbox button itself is reserved by Windows, so Couched uses the Menu button instead.

### During a video (Netflix and Prime Video)

| Xbox | PlayStation | Action |
|---|---|---|
| A or X | ✕ or □ | Play / pause |
| ← / → | ← / → | Skip 10 seconds back / forward |
| LB / RB | L1 / R1 | Skip 60 seconds back / forward |
| ↑ / ↓ | ↑ / ↓ | Volume |
| Y | △ | Show the position, the DRM in use and the video resolution |
| B | ○ | Leave the player |

The same controls work in **Movies**, your own films.

### Your movies

Open the **Movies** app, or go to **Settings → Home → Movies folder** and select **Browse**. Pick a drive, open folders, then select **Choose**. B / ○ goes up one folder. Each drive shows its name and type: disk, USB, network or DVD.

- Couched finds video files up to four folders deep and skips files under 50 MB, such as trailers and extras.
- It guesses each title and year from the file name, or from the folder name when the file is called `movie.mkv` or similar, then looks the movie up on Wikipedia. The summary is in French when the French article exists.
- Couched remembers where you stopped, even if you switch apps or close Couched. **Resume** picks up a few seconds before that point, and **Start over** plays from the beginning.
- The player is made for the controller:

  | Xbox | PlayStation | Action |
  |---|---|---|
  | A or X | ✕ or □ | Play / pause |
  | Left / right | Left / right | Go back / forward 10 seconds. Keep pressing to move by 30, then 60 seconds; playback jumps when you stop |
  | LB / RB | L1 / R1 | Go back / forward 1 minute |
  | Down | Down | Move to the buttons: start over, back, play, forward, quit |
  | Y | △ | Show the position and the resolution |
  | B | ○ | Hide the controls, then quit the player |
- Couched plays MP4, MKV and WebM files with H.264, VP9 or AV1 video and AAC, MP3 or Opus sound directly. Other files, such as AVI, Xvid, HEVC, MPEG-2, AC-3, DTS or TrueHD, are converted while you watch by the included [FFmpeg](https://ffmpeg.org): the sound only when the picture can be played as is, otherwise the picture too, with your graphics card when it can (NVIDIA, Intel or AMD). Converted movies are shown in 1080p at most, with stereo sound. **Other player** still opens the movie in the Windows default player.
- When a movie has several audio tracks, Couched picks the one in the interface language, otherwise the default one.
- External subtitles (`.srt`) are not supported yet.

### On-screen keyboard

![The on-screen keyboard](docs/images/keyboard.png)

| Xbox | PlayStation | Action |
|---|---|---|
| A | ✕ | Type the highlighted key |
| X | □ | Delete |
| Y | △ | Space |
| LB | L1 | Shift: once for one letter, twice for caps lock |
| RB | R1 | Switch between letters and accents / symbols |
| Menu | Options | Submit |
| B | ○ | Close |

Passwords are hidden unless you select the **Show** key. Typing on a physical keyboard closes the on-screen one. YouTube uses its own keyboard.

## Settings

Select the gear at the bottom right of the launcher. Changes apply immediately and are saved automatically.

![The settings panel](docs/images/settings.png)

| Tab | What you can change |
|---|---|
| **Background** | Wallpaper, dimming, blur |
| **Animations** | Animated background (stars by default, aurora, bubbles, snow, or none), its speed, the effect on the selected tile, transition speed |
| **Appearance** | Highlight color, tile style, tile size, corners |
| **Home** | Language, auto start, title, clock, date, button hints, update check, the folder that holds your movies |
| **Controls** | Navigation sounds, touchpad mouse speed, pointer size, Xbox or PlayStation button symbols, AZERTY or QWERTY keyboard |

LB / RB (L1 / R1) switch tabs, and B / ○ closes the panel. **Reset everything** restores the defaults, except for starting with Windows.

For the wallpaper, choose a built-in one or one of your own pictures. Couched lists the 48 most recent images in your Windows Pictures folder and its direct subfolders.

By default, Couched follows the display language of Windows: French if Windows is in French, English otherwise. You can also choose the language yourself. With the automatic keyboard setting, French uses AZERTY and English uses QWERTY. The language of Netflix, Prime Video and YouTube is set on each site, not by Couched.

The button symbols match the controller you are using unless you choose a set. The language, highlight color, pointer size, transition speed, button symbols and keyboard layout also apply inside Netflix and Prime Video. Animated backgrounds pause while a service is open.

### With a physical keyboard

In the launcher, use the arrow keys, Enter and Esc. `Ctrl+Shift+H`, or the Home key on a media remote, returns to the launcher from any service.

## Ad blocking on YouTube

Couched comes with [uBlock Origin](https://github.com/gorhill/uBlock) 1.77.4, which is active in the YouTube window only. There is nothing to install. YouTube opens only once uBlock is blocking, which takes about 5 seconds the first time and 3 seconds afterwards, and at most 12 seconds.

This version was tested with WebView2 159. It loaded, and no ads appeared on YouTube during testing.

- **To update it**, replace the contents of `extensions/ublock`, in the source code, with those of `uBlock0_<version>.chromium.zip` from its [releases page](https://github.com/gorhill/uBlock/releases), so that the manifest stays at `extensions/ublock/manifest.json`. Then build Couched again. uBlock does not update itself here.
- **To remove it**, delete the `extensions` folder next to `couched.exe`. YouTube then uses the same data folder as the other services, so you will need to sign in again.
- **To add another extension**, put any unpacked Chromium extension in its own subfolder of the `extensions` folder next to `couched.exe`.

If you move `couched.exe`, copy the `extensions` folder next to it.

## Known limitations

- **Protected playback is unconfirmed.** WebView2 supports Widevine and PlayReady, including hardware PlayReady (SL3000), which Netflix needs for its higher resolutions. Couched presents itself as Edge, so Netflix should choose PlayReady, but playing a Netflix or Prime Video title has not been verified. During a video, press Y / △ to see which DRM is in use and the current resolution. The video controls for both services are untested too.
- **The touchpad has had little real-world testing.** A DualSense is detected over USB, and unit tests cover the USB and Bluetooth data formats of both controllers. Pointer speed may need tuning.
- **Embedded frames are out of reach.** The highlight and keyboard do not work inside content from another site, such as a CAPTCHA. Use the touchpad mouse there.
- **The touchpad moves the Windows mouse whenever Couched is running**, even if another window is in front.
- **Other controller tools can interfere.** Steam Input may also react to the PS button or touchpad. DS4Windows or HidHide may hide the controller from Couched.
- **Website changes can break things.** The player controls rely on details of each site that may change without notice.

## Troubleshooting

| Problem | What to try |
|---|---|
| `LNK1104` while building | The path is too long for the linker. Move the project to a shorter path, or set `$env:CARGO_TARGET_DIR = "C:\couched-target"` before building |
| The build cannot replace `couched.exe` | Couched is still running. Quit it first |
| The controller does nothing | Press any button once after the page loads. Browsers hide controllers until then |
| The touchpad does nothing | Close Steam, DS4Windows and HidHide, then reconnect the controller |
| Netflix shows an `M7xxx` error | Include the exact code when you open an issue |

## Privacy

Couched has no telemetry and no server of its own.

**Update check (on by default).** At startup and then once a day, Couched asks GitHub (`api.github.com`) for the number of the latest release. GitHub sees your IP address, as with any website. Nothing else is sent, and nothing is downloaded or installed automatically. Turn it off in **Settings → Home → Check for updates**.

**Movies (only once you choose a folder).** To find a poster and a summary, Couched sends the title and year it guessed from each file name to Wikipedia (`en.wikipedia.org` and `fr.wikipedia.org`), once per movie. The results are kept on your PC. Your video files never leave your PC.

**Streaming services.** You sign in directly on each service's website. Cookies and sessions are stored by WebView2 on your PC, in two folders:

- `%LOCALAPPDATA%\dev.couched.launcher` (launcher, Netflix, Prime Video)
- `%APPDATA%\dev.couched.launcher` (YouTube)

Before deleting Couched, turn off starting with Windows in the settings. Delete both folders to sign out everywhere and reset Couched, including its settings.

The wallpaper picker reads images from your Pictures folder to show them in the launcher. They never leave your PC, and the streaming sites cannot access them.

## How it works

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, the security model, and guides to adding a service or a language.

## Disclaimer

Couched is an independent project. It is not affiliated with or endorsed by Netflix, Amazon, Google, Sony or Microsoft, and their names are used only to identify their services and products. You need your own subscriptions.

Couched does not bypass DRM. It does identify itself as a TV to get YouTube's TV interface. You are responsible for following the terms of the services you use.

## License

Copyright (C) 2026 the Couched contributors.

Couched is free software, released under the [GNU General Public License, version 3](LICENSE). You may use, modify and share it. If you distribute a modified version, you must release its source code under the same license. It comes with no warranty.

### Third-party software

`extensions/ublock` is an unmodified copy of the official Chromium build of [uBlock Origin 1.77.4](https://github.com/gorhill/uBlock/releases/tag/1.77.4), by Raymond Hill and contributors. It is also licensed under the [GNU GPL version 3](extensions/ublock/LICENSE.txt), and its source code is [available here](https://github.com/gorhill/uBlock/tree/1.77.4). The filter lists and libraries it contains have their own licenses, named in their files.

Couched is not affiliated with or endorsed by the uBlock Origin project.

The installer includes `ffmpeg.exe` from the [FFmpeg 9.1 "essentials" build by gyan.dev](https://www.gyan.dev/ffmpeg/builds/), licensed under the GNU GPL version 3 (its license is installed as `ffmpeg\LICENSE.txt`). Its source code is [available from FFmpeg](https://ffmpeg.org/download.html#releases) and the build configuration from gyan.dev. Couched runs it as a separate program.

The Netflix and YouTube logos come from [Simple Icons](https://simpleicons.org) (CC0). They are trademarks of their owners and are used only to identify the services.

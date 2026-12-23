# Vigía del Campus (VigilaCampus)

[Español](README.md) · **English**

App for **Windows, Linux, or 24/7 in the cloud** that keeps an eye on the UCLM Virtual Campus and notifies you about new, removed or renamed course material, new or updated grades, forum announcements and upcoming deadlines, with **full remote control via Telegram**.
It uses no AI and spends no tokens: it runs with your own campus session (on your PC or on your own Linux server), whether your campus is set to Spanish or English.

> **Note:** the app's interface is in Spanish. Below, button and menu names are given as they appear in the app, with an English translation next to them.

## Download and install

[![Latest release](https://img.shields.io/github/v/release/Miguelas00/VigilaCampus?label=latest%20release&style=flat-square&color=3A7BD5&logo=github)](https://github.com/Miguelas00/VigilaCampus/releases/latest)

Everything is in the [latest release](https://github.com/Miguelas00/VigilaCampus/releases/latest), under "Assets". Pick what you need:

| Use | What to download |
|---|---|
| **Windows only** | [Windows installer (`.exe`)](https://github.com/Miguelas00/VigilaCampus/releases/latest) |
| **Linux only** | [AppImage (any distribution)](https://github.com/Miguelas00/VigilaCampus/releases/latest) or [Arch / Omarchy package (`.pkg.tar.zst`)](https://github.com/Miguelas00/VigilaCampus/releases/latest) |
| **Windows and Linux on the same PC (dual boot)** | [Both installers](https://github.com/Miguelas00/VigilaCampus/releases/latest) (Windows and Linux), then [keep them in sync](#dual-boot-windows-and-linux-in-sync) |
| **24/7 in the cloud (no PC turned on)** | Free Ubuntu server (e.g. Azure for Students) + [`scripts/instalar-nube.sh`](scripts/instalar-nube.sh) — see [step-by-step guide](CLOUD.md) |

### Windows only

Run `Vigia-del-Campus-*-win-x64-Instalador.exe`. The app is not signed, so if you see "Windows protected your PC", click "More info" → "Run anyway". It installs for your user only, without administrator rights. To update, install the new version on top: your session, settings and courses are kept.

### Linux only

- **AppImage (any distribution):** make it executable (`chmod +x Vigia-del-Campus-*.AppImage`) and open it.
- **Arch Linux / Omarchy:** `sudo pacman -U ./vigia-del-campus-*.pkg.tar.zst` (or build it from [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD) with `makepkg -si`).
- **Debian / Ubuntu (`.deb`):** build it from source with `npm run dist:linux:deb` and install it with `sudo apt install ./dist/Vigia-del-Campus-*.deb`.
- Notes: on Wayland/Hyprland it uses native Ozone, `gnome-keyring`, and starts with `systemd --user` when the session is managed by UWSM, as in Omarchy (on GNOME/KDE/XFCE it uses `~/.config/autostart`; GNOME needs the "AppIndicator" extension for the tray icon). On Hyprland or Sway without UWSM, to make it start on login add `exec-once = vigia-del-campus --hidden --al-encender` to your config (with the AppImage, use its path).

### Dual boot: Windows and Linux in sync

If you have Windows and Linux on the same PC, install the app on both (as above) and let them share what they have already seen. Otherwise, when you switch systems the other app doesn't know what it already told you and repeats the notifications.

1. **On Windows**, turn off "Fast startup" (Control Panel → Power Options → "Choose what the power buttons do"). With it on, Linux can only read the Windows partition, not write to it.
2. **On Linux**, mount the Windows partition at boot (for example at `/mnt/windows`, with a line in `/etc/fstab`).
3. In the **Windows** app: Settings → "Sincronizar con el otro sistema" (*Sync with the other system*) → **Elegir carpeta…** (*Choose folder…*), for example `C:\Users\<you>\Documents\Vigia`.
4. In the **Linux** app: the same, choosing **that same folder** as seen from Linux, for example `/mnt/windows/Users/<you>/Documents/Vigia`.

From then on, each app writes a `vigia-sync.json` file to that folder and, on startup, picks up what the other one left:
- Shared: the campus snapshot, updates, reminders and summaries already sent, "Marcar como leído" (*Mark as read*) and settings (courses, check interval, quiet hours, reminders and ntfy topic).
- Not shared: the campus session and the Telegram bot token, because each system encrypts them with its own key. Log in, paste the bot token and click "Detectar mi chat" once on each system.
- Settings shows when it was last saved and whether the other system's data was picked up. If something goes wrong (for example, the partition is not mounted or is read-only), it shows up there in red.

### 24/7 in the cloud (without keeping your PC on)

If you want notifications and full Telegram remote control around the clock without keeping your computer turned on, you can host it for free on an Ubuntu VM (for example with **Azure for Students** using your `@alu.uclm.es` email). The [`scripts/instalar-nube.sh`](scripts/instalar-nube.sh) script sets everything up automatically with SHA-256 verification and a local-only SSH-tunneled viewer. Follow the **[full guide in `CLOUD.md`](CLOUD.md)**.

## Getting started

1. Open the app, click **Iniciar sesión** (*Log in*) and sign in with your UCLM account (the app never sees or stores your password).
2. Tick your courses in **Asignaturas vigiladas** (*Watched courses*). The first check saves the reference snapshot.
3. **Telegram (recommended):** open **@BotFather**, create a bot with `/newbot`, paste its token in Settings (gear icon, top right), send your bot the 6-digit code shown in Settings and click **Detectar mi chat** (*Detect my chat*) → **Enviar prueba al móvil** (*Send test to phone*).
4. **ntfy (optional):** install the ntfy app, click **Crear tema** (*Create topic*) in Settings and subscribe to that topic on your phone.

## Main features

- **Automatic checks:** checks the campus every hour (configurable), including collapsed sections and scheduled material, with a direct link to each update and a preview in forum notifications.
- **Deadlines and weekly summary:** reminds you before every pending assignment or quiz (by default 1 day and 2 hours before, configurable; it also catches assignments whose date is only in the title or description) and sends a weekly summary on Sundays.
- **"Mi curso" (*My course*, GITT Cuenca):** downloads the School's course guides and schedule every day ([`datos/gitt-cuenca-2026-27.json`](datos/gitt-cuenca-2026-27.json); how to update it in [`datos/README.md`](datos/README.md)). You can add your own data in a `curso.json` file (format in [`src/curso.js`](src/curso.js)) inside the data folder.
- **Quiet hours and health check:** mutes phone notifications during the hours you choose (sending what piled up when they end) and warns you if it hasn't been able to check the campus for 1 h 15 min.
- **Telegram commands and remote control:** message your bot `/revisar` (or `/revisar redes`), `/entregas`, `/notas`, `/evaluacion`, `/horario` (or `/horario semana`), `/estado`, `/historial`, `/intervalo`, `/pausar`, `/reanudar`, `/silencio`, `/asignaturas`, `/recordatorios` and `/ayuda` to query or control the app from your phone.
- **Background and autostart:** when you close the window it keeps watching from the system tray, and it can start hidden when you turn on your computer.
- **24/7 cloud mode (optional):** you can also run it around the clock on a free Linux VM (such as Azure for Students) and control it from Telegram without turning on your PC ([step-by-step guide](CLOUD.md)).
- **Customisable interface:** light, dark or automatic theme, and panels you can move and resize.
- **Windows and Linux on the same PC:** with dual boot, both apps can share what they already notified and their settings ([how](#dual-boot-windows-and-linux-in-sync)).

## Privacy

- Your session, settings and history are stored only on your computer — or on your own private server if you use cloud mode — (`%APPDATA%\Vigía del Campus` on Windows, `~/.config/Vigía del Campus` on Linux) and are kept when you uninstall.
- The Telegram bot token is stored encrypted by the system (DPAPI on Windows, `gnome-keyring`/`libsecret` on Linux; on Linux without a keyring it is stored unencrypted). Don't share it: anyone with it can post as your bot.
- With ntfy, notifications go through the public `ntfy.sh` server, and anyone who knows the topic name could read them. **Crear tema** generates a random, hard-to-guess one: don't share it.
- Apart from the campus and Telegram/ntfy (if you enable them), it only connects to GitHub and Planea (UCLM) to read public data.

## For developers

`npm install`, `npm start` and `npm test`.

- **Linux:** `npm run dist:linux:appimage`, `npm run dist:linux:deb` (on Arch it needs `libxcrypt-compat`), `npm run dist:linux` or `cd packaging/arch && makepkg -si`.
- **Windows:**
  1. `npx electron-builder --win nsis --x64 --config.electronDist=node_modules/electron/dist` (prepares `dist/win-unpacked` even though it ends with an NSIS error).
  2. `makensis build/installer.nsi` (from `%LOCALAPPDATA%\electron-builder\Cache\nsis-…`; [`build/installer.nsi`](build/installer.nsi) must be saved as UTF-8 with BOM).

Changelog and downloads in [Releases](https://github.com/Miguelas00/VigilaCampus/releases). MIT License.

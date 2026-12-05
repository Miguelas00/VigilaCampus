const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DESKTOP_ID = 'vigia-del-campus.desktop';
const SERVICE_NAME = 'vigia-del-campus.service';
const DEFAULT_AUTOSTART_ARGS = ['--hidden', '--al-encender'];
const WLROOTS_DESKTOPS = new Set(['hyprland', 'sway', 'river', 'niri', 'wayfire', 'labwc']);

// Detecta el tipo de sesión y escritorio en Linux a partir de las variables de entorno.
function detectLinuxEnv(env = process.env) {
  const e = env || {};
  const rawDesktops = [e.XDG_CURRENT_DESKTOP, e.DESKTOP_SESSION]
    .filter(Boolean)
    .flatMap(v => String(v).split(':'))
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  const desktops = [...new Set(rawDesktops)];

  const rawSession = String(e.XDG_SESSION_TYPE || '').trim().toLowerCase();
  const isWayland = rawSession === 'wayland' || Boolean(e.WAYLAND_DISPLAY);
  const sessionType = rawSession || (isWayland ? 'wayland' : (e.DISPLAY ? 'x11' : 'unknown'));

  const isHyprland = Boolean(e.HYPRLAND_INSTANCE_SIGNATURE) || desktops.includes('hyprland');
  const isSway = Boolean(e.SWAYSOCK) || desktops.includes('sway');
  const isWlroots = isHyprland || isSway || desktops.some(d => WLROOTS_DESKTOPS.has(d));
  const isGnome = desktops.includes('gnome');
  const isKde = desktops.includes('kde') || desktops.includes('plasma');

  return {
    sessionType,
    isWayland,
    desktops,
    isHyprland,
    isSway,
    isWlroots,
    isGnome,
    isKde,
    // En compositores wlroots (Hyprland, Sway...) ~/.config/autostart no siempre se ejecuta solo;
    // systemd --user ligado a graphical-session.target es el método más fiable.
    prefersSystemdAutostart: isWlroots,
  };
}

function hasSwitch(argv, name) {
  const prefix = `--${name}`;
  return (argv || []).some(a => a === prefix || String(a).startsWith(prefix + '='));
}

// Flags de Chromium/Electron recomendados en Linux antes de app.whenReady().
// Respeta siempre los argumentos o variables de entorno que haya puesto el usuario.
function linuxChromiumSwitches(env = process.env, argv = process.argv) {
  const e = env || {};
  const args = argv || [];
  const info = detectLinuxEnv(e);
  const switches = [];

  if (
    info.isWayland
    && !e.ELECTRON_OZONE_PLATFORM_HINT
    && !hasSwitch(args, 'ozone-platform-hint')
    && !hasSwitch(args, 'ozone-platform')
  ) {
    switches.push(['ozone-platform-hint', 'auto']);
  }

  // En Hyprland/wlroots Chromium cae a basic_text aunque gnome-keyring-daemon esté activo en D-Bus
  // porque XDG_CURRENT_DESKTOP no es GNOME ni KDE. Pedir gnome-libsecret habilita el cifrado de safeStorage
  // (y si no hubiera llavero en el sistema, Chromium vuelve a basic_text sin fallar).
  if (info.isWlroots && !info.isGnome && !info.isKde && !hasSwitch(args, 'password-store')) {
    switches.push(['password-store', 'gnome-libsecret']);
  }

  return switches;
}

// Escapado de argumentos entrecomillados en Exec= según la especificación Freedesktop Desktop Entry.
function escapeDesktopExec(value) {
  if (typeof value !== 'string' || !value || /[\r\n\0]/.test(value)) return null;
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`')
    .replace(/%/g, '%%');
}

// Escapado de argumentos entrecomillados en ExecStart= según systemd.syntax(7).
function escapeSystemdArg(value) {
  if (typeof value !== 'string' || !value || /[\r\n\0]/.test(value)) return null;
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/%/g, '%%');
}

function buildDesktopEntry(exe, args = DEFAULT_AUTOSTART_ARGS) {
  const safeExe = escapeDesktopExec(exe);
  if (!safeExe) return null;
  const safeArgs = [];
  for (const arg of args) {
    const escaped = escapeDesktopExec(arg);
    if (!escaped) return null;
    safeArgs.push(escaped);
  }
  const execLine = [`"${safeExe}"`, ...safeArgs].join(' ');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Vigía del Campus',
    'Comment=Vigila el Campus Virtual de la UCLM y avisa de novedades',
    'Icon=vigia-del-campus',
    `Exec=${execLine}`,
    'Terminal=false',
    'StartupNotify=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

function buildSystemdService(exe, args = DEFAULT_AUTOSTART_ARGS) {
  const safeExe = escapeSystemdArg(exe);
  if (!safeExe) return null;
  const safeArgs = [];
  for (const arg of args) {
    const escaped = escapeSystemdArg(arg);
    if (!escaped) return null;
    safeArgs.push(escaped);
  }
  const execLine = [`"${safeExe}"`, ...safeArgs].join(' ');
  return [
    '[Unit]',
    'Description=Vigía del Campus',
    'PartOf=graphical-session.target',
    'After=graphical-session.target network-online.target',
    '',
    '[Service]',
    'Type=simple',
    `ExecStart=${execLine}`,
    'Restart=on-failure',
    'RestartSec=10',
    '',
    '[Install]',
    'WantedBy=graphical-session.target',
    '',
  ].join('\n');
}

function autostartPaths(home, env = process.env) {
  const e = env || {};
  const configHome = e.XDG_CONFIG_HOME || path.join(home, '.config');
  return {
    configHome,
    desktopFile: path.join(configHome, 'autostart', DESKTOP_ID),
    serviceFile: path.join(configHome, 'systemd', 'user', SERVICE_NAME),
    // Lo crea "systemctl --user enable" (WantedBy=graphical-session.target): indica que el servicio está habilitado
    wantsLink: path.join(configHome, 'systemd', 'user', 'graphical-session.target.wants', SERVICE_NAME),
  };
}

function defaultRunSystemctl(args) {
  execFileSync('systemctl', args, { stdio: 'ignore', timeout: 5000 });
}

// Configura o desactiva el arranque automático en Linux:
// - En GNOME/KDE/XFCE usa ~/.config/autostart/vigia-del-campus.desktop.
// - En Hyprland/Sway/wlroots usa systemd --user (graphical-session.target) si esa sesión está activa, que es lo que
//   pasa con un gestor de sesión como UWSM (Omarchy). En un Hyprland o Sway lanzado a secas graphical-session.target
//   no se activa nunca y el servicio no arrancaría: entonces usa .desktop y deja en el registro cómo añadirlo a mano.
//   También cae a .desktop si systemctl falla.
// - Se llama en cada arranque (applyOpenAtLogin): si el servicio ya está instalado y habilitado igual, no se toca
//   (systemctl es síncrono y bloquearía el arranque hasta 5 s por llamada).
// - Al desactivar limpia ambos sitios para no dejar restos al cambiar de escritorio.
function applyLinuxAutostart({
  enabled,
  exe,
  home,
  env = process.env,
  args = DEFAULT_AUTOSTART_ARGS,
  fsImpl = fs,
  runSystemctl = defaultRunSystemctl,
  log = null,
}) {
  const paths = autostartPaths(home, env);
  const info = detectLinuxEnv(env);

  const disableSystemdIfPresent = () => {
    if (!fsImpl.existsSync(paths.serviceFile)) return;
    try { runSystemctl(['--user', 'disable', SERVICE_NAME]); } catch { /* puede no haber systemd --user */ }
    fsImpl.rmSync(paths.serviceFile, { force: true });
    try { runSystemctl(['--user', 'daemon-reload']); } catch { /* ignorar */ }
  };

  if (!enabled) {
    fsImpl.rmSync(paths.desktopFile, { force: true });
    disableSystemdIfPresent();
    return { ...paths, systemdUsed: false };
  }

  const desktopContent = buildDesktopEntry(exe, args);
  const serviceContent = buildSystemdService(exe, args);
  if (!desktopContent || !serviceContent) {
    return { ...paths, systemdUsed: false };
  }

  if (info.prefersSystemdAutostart) {
    const readOrNull = f => { try { return fsImpl.readFileSync(f, 'utf8'); } catch { return null; } };
    if (readOrNull(paths.serviceFile) === serviceContent && fsImpl.existsSync(paths.wantsLink)) {
      fsImpl.rmSync(paths.desktopFile, { force: true });
      return { ...paths, systemdUsed: true };
    }
    let sessionActive = false;
    try {
      runSystemctl(['--user', 'is-active', '--quiet', 'graphical-session.target']);
      sessionActive = true;
    } catch {
      if (typeof log === 'function') {
        log('graphical-session.target no está activo (¿Hyprland/Sway sin UWSM?): se usa ~/.config/autostart. '
          + 'Si tu escritorio no lo procesa, añade a su configuración: exec-once = ' + [exe, ...args].join(' '));
      }
    }
    if (sessionActive) {
      try {
        fsImpl.mkdirSync(path.dirname(paths.serviceFile), { recursive: true });
        fsImpl.writeFileSync(paths.serviceFile, serviceContent, { mode: 0o644 });
        runSystemctl(['--user', 'daemon-reload']);
        runSystemctl(['--user', 'enable', SERVICE_NAME]);
        // Evita doble arranque si el compositor (p. ej. UWSM) también procesa ~/.config/autostart
        fsImpl.rmSync(paths.desktopFile, { force: true });
        return { ...paths, systemdUsed: true };
      } catch (e) {
        fsImpl.rmSync(paths.serviceFile, { force: true });
        if (typeof log === 'function') log('No se pudo activar el servicio systemd de usuario, se usa XDG autostart: ' + e.message);
      }
    }
  }

  fsImpl.mkdirSync(path.dirname(paths.desktopFile), { recursive: true });
  fsImpl.writeFileSync(paths.desktopFile, desktopContent, { mode: 0o644 });
  disableSystemdIfPresent();
  return { ...paths, systemdUsed: false };
}

// Si una segunda instancia se lanza con --al-encender (arranque automático duplicado), no abre la ventana encima.
function shouldShowOnSecondInstance(argv = []) {
  return !Array.isArray(argv) || !argv.includes('--al-encender');
}

function linuxUserDataPaths(userDataDir) {
  return {
    dir: userDataDir,
    stateFile: path.join(userDataDir, 'estado.json'),
    courseFile: path.join(userDataDir, 'curso.json'),
    logFile: path.join(userDataDir, 'registro.log'),
  };
}

module.exports = {
  DESKTOP_ID,
  SERVICE_NAME,
  DEFAULT_AUTOSTART_ARGS,
  detectLinuxEnv,
  linuxChromiumSwitches,
  escapeDesktopExec,
  escapeSystemdArg,
  buildDesktopEntry,
  buildSystemdService,
  autostartPaths,
  applyLinuxAutostart,
  shouldShowOnSecondInstance,
  linuxUserDataPaths,
};

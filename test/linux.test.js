const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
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
} = require('../src/linux');

// systemctl --user simulado: apunta las llamadas y, como el de verdad, "enable" crea el enlace del .wants
// y "disable" lo quita. sessionActive = false imita un Hyprland sin UWSM (graphical-session.target inactivo).
function fakeSystemctl(calls, configHome, { sessionActive = true } = {}) {
  const link = path.join(configHome, 'systemd', 'user', 'graphical-session.target.wants', 'vigia-del-campus.service');
  return args => {
    calls.push(args);
    if (args[1] === 'is-active' && !sessionActive) throw new Error('inactive');
    if (args[1] === 'enable') { fs.mkdirSync(path.dirname(link), { recursive: true }); fs.writeFileSync(link, ''); }
    if (args[1] === 'disable') fs.rmSync(link, { force: true });
  };
}
const IS_ACTIVE = ['--user', 'is-active', '--quiet', 'graphical-session.target'];

test('detectLinuxEnv identifica Wayland + Hyprland (Omarchy)', () => {
  const info = detectLinuxEnv({
    XDG_SESSION_TYPE: 'wayland',
    WAYLAND_DISPLAY: 'wayland-1',
    XDG_CURRENT_DESKTOP: 'Hyprland',
    DESKTOP_SESSION: 'omarchy',
    HYPRLAND_INSTANCE_SIGNATURE: 'abc123',
  });
  assert.strictEqual(info.sessionType, 'wayland');
  assert.strictEqual(info.isWayland, true);
  assert.strictEqual(info.isHyprland, true);
  assert.strictEqual(info.isWlroots, true);
  assert.strictEqual(info.prefersSystemdAutostart, true);
});

test('detectLinuxEnv identifica Sway, GNOME Wayland y KDE X11', () => {
  const sway = detectLinuxEnv({ WAYLAND_DISPLAY: 'wayland-0', SWAYSOCK: '/run/user/1000/sway.sock' });
  assert.strictEqual(sway.isWayland, true);
  assert.strictEqual(sway.isSway, true);
  assert.strictEqual(sway.isWlroots, true);
  assert.strictEqual(sway.prefersSystemdAutostart, true);

  const gnome = detectLinuxEnv({ XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' });
  assert.strictEqual(gnome.isWayland, true);
  assert.strictEqual(gnome.isWlroots, false);
  assert.strictEqual(gnome.prefersSystemdAutostart, false);

  const kde = detectLinuxEnv({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'KDE' });
  assert.strictEqual(kde.sessionType, 'x11');
  assert.strictEqual(kde.isWayland, false);
  assert.strictEqual(kde.isWlroots, false);
  assert.strictEqual(kde.prefersSystemdAutostart, false);
});

test('linuxChromiumSwitches aplica ozone y password-store según el entorno y respeta argumentos del usuario', () => {
  const hyprEnv = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-1', XDG_CURRENT_DESKTOP: 'Hyprland' };
  assert.deepStrictEqual(linuxChromiumSwitches(hyprEnv, ['electron', '.']), [
    ['ozone-platform-hint', 'auto'],
    ['password-store', 'gnome-libsecret'],
  ]);

  // Si el usuario ya pasa los flags o variable de entorno, no se duplican ni pisan
  assert.deepStrictEqual(
    linuxChromiumSwitches(
      { ...hyprEnv, ELECTRON_OZONE_PLATFORM_HINT: 'x11' },
      ['electron', '.', '--password-store=basic'],
    ),
    [],
  );
  assert.deepStrictEqual(
    linuxChromiumSwitches(hyprEnv, ['electron', '.', '--ozone-platform=wayland']),
    [['password-store', 'gnome-libsecret']],
  );

  // GNOME en Wayland: solo ozone-platform-hint (Chromium detecta gnome-libsecret solo)
  const gnomeEnv = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'GNOME' };
  assert.deepStrictEqual(linuxChromiumSwitches(gnomeEnv, ['electron']), [
    ['ozone-platform-hint', 'auto'],
  ]);

  // KDE en X11: ningún flag extra
  const kdeEnv = { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'KDE' };
  assert.deepStrictEqual(linuxChromiumSwitches(kdeEnv, ['electron']), []);
});

test('escapeDesktopExec y escapeSystemdArg escapan caracteres especiales y rechazan saltos de línea', () => {
  assert.strictEqual(escapeDesktopExec('/opt/Vigía "App"/run$1%f'), '/opt/Vigía \\"App\\"/run\\$1%%f');
  assert.strictEqual(escapeDesktopExec('/usr/bin/app\nExec=mal'), null);
  assert.strictEqual(escapeDesktopExec(''), null);

  assert.strictEqual(escapeSystemdArg('/opt/App "1"/%u\\bin'), '/opt/App \\"1\\"/%%u\\\\bin');
  assert.strictEqual(escapeSystemdArg('/usr/bin/app\r\n'), null);
  assert.strictEqual(escapeSystemdArg(''), null);
});

test('buildDesktopEntry y buildSystemdService generan archivos válidos', () => {
  const desktop = buildDesktopEntry('/usr/bin/vigia-del-campus');
  assert.ok(desktop.includes('[Desktop Entry]'));
  assert.ok(desktop.includes('Name=Vigía del Campus'));
  assert.ok(desktop.includes('Exec="/usr/bin/vigia-del-campus" --hidden --al-encender'));
  assert.ok(desktop.includes('Icon=vigia-del-campus'));
  assert.ok(desktop.includes('X-GNOME-Autostart-enabled=true'));
  assert.strictEqual(buildDesktopEntry('/bad\npath'), null);

  const service = buildSystemdService('/usr/bin/vigia-del-campus');
  assert.ok(service.includes('[Unit]'));
  assert.ok(service.includes('PartOf=graphical-session.target'));
  assert.ok(service.includes('ExecStart="/usr/bin/vigia-del-campus" --hidden --al-encender'));
  assert.ok(service.includes('WantedBy=graphical-session.target'));
  assert.strictEqual(buildSystemdService('/bad\0path'), null);
});

test('autostartPaths respeta XDG_CONFIG_HOME', () => {
  const def = autostartPaths('/home/ana', {});
  assert.strictEqual(def.desktopFile, path.join('/home/ana', '.config', 'autostart', 'vigia-del-campus.desktop'));
  assert.strictEqual(def.serviceFile, path.join('/home/ana', '.config', 'systemd', 'user', 'vigia-del-campus.service'));

  const custom = autostartPaths('/home/ana', { XDG_CONFIG_HOME: '/tmp/xdg' });
  assert.strictEqual(custom.desktopFile, path.join('/tmp/xdg', 'autostart', 'vigia-del-campus.desktop'));
  assert.strictEqual(custom.serviceFile, path.join('/tmp/xdg', 'systemd', 'user', 'vigia-del-campus.service'));
});

test('applyLinuxAutostart usa XDG en GNOME y limpia al desactivar', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-xdg-'));
  try {
    const calls = [];
    const env = { XDG_CONFIG_HOME: tmp, XDG_CURRENT_DESKTOP: 'GNOME', XDG_SESSION_TYPE: 'wayland' };
    const res = applyLinuxAutostart({
      enabled: true,
      exe: '/usr/bin/vigia-del-campus',
      home: tmp,
      env,
      runSystemctl: args => { calls.push(args); },
    });
    assert.strictEqual(res.systemdUsed, false);
    assert.strictEqual(fs.existsSync(res.desktopFile), true);
    assert.strictEqual(fs.existsSync(res.serviceFile), false);
    assert.strictEqual(calls.length, 0);

    const off = applyLinuxAutostart({
      enabled: false,
      exe: '/usr/bin/vigia-del-campus',
      home: tmp,
      env,
      runSystemctl: args => { calls.push(args); },
    });
    assert.strictEqual(fs.existsSync(off.desktopFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyLinuxAutostart usa systemd --user en Hyprland y cae a XDG si systemctl falla', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-hypr-'));
  try {
    const calls = [];
    const env = { XDG_CONFIG_HOME: tmp, XDG_CURRENT_DESKTOP: 'Hyprland', WAYLAND_DISPLAY: 'wayland-1' };
    const res = applyLinuxAutostart({
      enabled: true,
      exe: '/usr/bin/vigia-del-campus',
      home: tmp,
      env,
      runSystemctl: fakeSystemctl(calls, tmp),
    });
    assert.strictEqual(res.systemdUsed, true);
    assert.strictEqual(fs.existsSync(res.serviceFile), true);
    assert.strictEqual(fs.existsSync(res.desktopFile), false);
    assert.deepStrictEqual(calls, [
      IS_ACTIVE,
      ['--user', 'daemon-reload'],
      ['--user', 'enable', 'vigia-del-campus.service'],
    ]);

    // En los siguientes arranques, con el servicio igual y habilitado, no se llama a systemctl
    calls.length = 0;
    const again = applyLinuxAutostart({ enabled: true, exe: '/usr/bin/vigia-del-campus', home: tmp, env, runSystemctl: fakeSystemctl(calls, tmp) });
    assert.strictEqual(again.systemdUsed, true);
    assert.deepStrictEqual(calls, []);

    // Al desactivar: deshabilita y borra el servicio
    calls.length = 0;
    applyLinuxAutostart({
      enabled: false,
      exe: '/usr/bin/vigia-del-campus',
      home: tmp,
      env,
      runSystemctl: fakeSystemctl(calls, tmp),
    });
    assert.strictEqual(fs.existsSync(res.serviceFile), false);
    assert.deepStrictEqual(calls, [
      ['--user', 'disable', 'vigia-del-campus.service'],
      ['--user', 'daemon-reload'],
    ]);

    // Si systemctl falla (p. ej. sin systemd --user), cae a XDG autostart
    const fallback = applyLinuxAutostart({
      enabled: true,
      exe: '/usr/bin/vigia-del-campus',
      home: tmp,
      env,
      runSystemctl: () => { throw new Error('systemd no disponible'); },
    });
    assert.strictEqual(fallback.systemdUsed, false);
    assert.strictEqual(fs.existsSync(fallback.desktopFile), true);
    assert.strictEqual(fs.existsSync(fallback.serviceFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyLinuxAutostart en Hyprland sin UWSM (graphical-session.target inactivo) usa XDG y explica cómo añadirlo', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-nouwsm-'));
  try {
    const calls = [], logs = [];
    const env = { XDG_CONFIG_HOME: tmp, XDG_CURRENT_DESKTOP: 'Hyprland', WAYLAND_DISPLAY: 'wayland-1' };
    const res = applyLinuxAutostart({
      enabled: true, exe: '/usr/bin/vigia-del-campus', home: tmp, env,
      runSystemctl: fakeSystemctl(calls, tmp, { sessionActive: false }), log: m => logs.push(m),
    });
    assert.strictEqual(res.systemdUsed, false);
    assert.strictEqual(fs.existsSync(res.desktopFile), true);
    assert.strictEqual(fs.existsSync(res.serviceFile), false);
    assert.deepStrictEqual(calls, [IS_ACTIVE]); // ni daemon-reload ni enable
    assert.strictEqual(logs.length, 1);
    assert.ok(logs[0].includes('exec-once = /usr/bin/vigia-del-campus --hidden --al-encender'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('shouldShowOnSecondInstance oculta lanzamientos duplicados de arranque automático', () => {
  assert.strictEqual(shouldShowOnSecondInstance(['vigia-del-campus']), true);
  assert.strictEqual(shouldShowOnSecondInstance(['vigia-del-campus', '--hidden']), true);
  assert.strictEqual(shouldShowOnSecondInstance(['vigia-del-campus', '--hidden', '--al-encender']), false);
});

test('linuxUserDataPaths devuelve las rutas de estado, curso y registro', () => {
  const p = linuxUserDataPaths('/home/ana/.config/Vigía del Campus');
  assert.strictEqual(p.stateFile, path.join('/home/ana/.config/Vigía del Campus', 'estado.json'));
  assert.strictEqual(p.courseFile, path.join('/home/ana/.config/Vigía del Campus', 'curso.json'));
  assert.strictEqual(p.logFile, path.join('/home/ana/.config/Vigía del Campus', 'registro.log'));
});

test('detectLinuxEnv maneja entorno vacío y applyLinuxAutostart ignora rutas inseguras', () => {
  const empty = detectLinuxEnv({});
  assert.strictEqual(empty.sessionType, 'unknown');
  assert.strictEqual(empty.isWayland, false);
  assert.strictEqual(empty.prefersSystemdAutostart, false);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-bad-'));
  try {
    const res = applyLinuxAutostart({
      enabled: true,
      exe: '/usr/bin/app\nExec=mal',
      home: tmp,
      env: { XDG_CONFIG_HOME: tmp, XDG_CURRENT_DESKTOP: 'GNOME' },
      runSystemctl: () => { throw new Error('no debería llamarse'); },
    });
    assert.strictEqual(fs.existsSync(res.desktopFile), false);
    assert.strictEqual(fs.existsSync(res.serviceFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyLinuxAutostart limpia servicio systemd previo al cambiar a escritorio XDG', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-switch-'));
  try {
    const calls = [];
    const hypr = { XDG_CONFIG_HOME: tmp, XDG_CURRENT_DESKTOP: 'Hyprland', WAYLAND_DISPLAY: 'wayland-1' };
    const gnome = { XDG_CONFIG_HOME: tmp, XDG_CURRENT_DESKTOP: 'GNOME', WAYLAND_DISPLAY: 'wayland-0' };
    const r1 = applyLinuxAutostart({
      enabled: true,
      exe: '/home/ana/App Images/Vigia del Campus.AppImage',
      home: tmp,
      env: hypr,
      runSystemctl: fakeSystemctl(calls, tmp),
    });
    assert.strictEqual(r1.systemdUsed, true);
    assert.ok(fs.readFileSync(r1.serviceFile, 'utf8').includes('ExecStart="/home/ana/App Images/Vigia del Campus.AppImage" --hidden --al-encender'));

    calls.length = 0;
    const r2 = applyLinuxAutostart({
      enabled: true,
      exe: '/home/ana/App Images/Vigia del Campus.AppImage',
      home: tmp,
      env: gnome,
      runSystemctl: args => { calls.push(args); },
    });
    assert.strictEqual(r2.systemdUsed, false);
    assert.strictEqual(fs.existsSync(r2.desktopFile), true);
    assert.strictEqual(fs.existsSync(r2.serviceFile), false);
    assert.deepStrictEqual(calls, [
      ['--user', 'disable', 'vigia-del-campus.service'],
      ['--user', 'daemon-reload'],
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, powerMonitor, net, nativeImage, shell, session, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { discoverCourses, scrapeCourses } = require('./scraper');
const { diffAll, formatMessage, formatTelegram, esc } = require('./diff');
const { parseVersion, isNewer } = require('./update');
const { isQuiet } = require('./quiet');

const CAMPUS = 'https://campusvirtual.uclm.es';
const RELEASES = 'https://github.com/Miguelas00/VigilaCampus/releases';
const MY_URL = CAMPUS + '/my/';
const PARTITION = 'persist:campus';
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const startHidden = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return; // ya hay otra abierta: esta no debe revisar ni escribir el estado
}

// ---------- Estado guardado en disco ----------
const STATE_FILE = path.join(app.getPath('userData'), 'estado.json');
let state = {
  config: {
    courses: null, intervalMin: 60, ntfyTopic: '', tgToken: '', tgChatId: '', tgChatName: '', openAtLogin: true,
    quietFrom: null, quietTo: 8, // horario de silencio en el móvil (null = sin silencio)
  },
  knownCourses: [], snapshot: null, history: [],
  lastCheck: null, lastError: null, needsLogin: false, running: false,
  update: null, // versión nueva publicada en GitHub ("1.2.0"), si la hay
  pending: [], // avisos al móvil guardados durante el horario de silencio: {title, message, groups}
};
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  Object.assign(state, saved, { config: { ...state.config, ...saved.config } }); // ajustes nuevos con su valor por defecto
} catch { /* primera vez */ }
state.running = false;

// El código del bot se guarda cifrado con el sistema (DPAPI en Windows, llavero en Linux).
// Si el sistema no puede cifrar (Linux sin llavero), se guarda como antes.
function toDisk() {
  const config = { ...state.config };
  if (config.tgToken && safeStorage.isEncryptionAvailable()) {
    config.tgTokenEnc = safeStorage.encryptString(config.tgToken).toString('base64');
    config.tgToken = '';
  }
  return { ...state, config };
}

function save() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  // Primero a un archivo temporal y luego se renombra: si el equipo se apaga a mitad, estado.json sigue entero
  fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(toDisk(), null, 1));
  fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('state', publicState());
}
const publicState = () => ({ ...state, snapshot: undefined, nextCheck: nextCheckAt });

// ---------- Avisos ----------
function desktopNotify(title, body) {
  const n = new Notification({ title, body, icon: ICON });
  n.on('click', showWindow);
  n.show();
}

async function sendNtfy(title, message) {
  const r = await net.fetch('https://ntfy.sh/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: state.config.ntfyTopic, title, message: message.slice(0, 3800), tags: ['mortar_board'] }),
  });
  if (!r.ok) throw new Error(`ntfy respondió ${r.status}`);
}

async function telegram(method, body) {
  const r = await net.fetch(`https://api.telegram.org/bot${state.config.tgToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.ok) throw new Error(r.status === 401 || r.status === 404 ? 'el código del bot no es válido' : `Telegram respondió ${r.status}`);
  return data.result;
}

// Sin vista previa de los enlaces: sería la página de inicio de sesión del campus.
// Con html (cambios enlazados) usa el formato HTML de Telegram; si no cabe en un mensaje, se envía el texto plano.
function sendTelegram(title, message, html) {
  const send = (text, parse_mode) => telegram('sendMessage', {
    chat_id: state.config.tgChatId, text, parse_mode, link_preview_options: { is_disabled: true },
  });
  const rich = html && `<b>${esc(title)}</b>\n\n${html}`;
  return rich && rich.length <= 4000 ? send(rich, 'HTML') : send(`${title}\n\n${message}`.slice(0, 4000));
}

// Envía a todos los canales del móvil configurados. Devuelve los errores (vacío si todo fue bien).
async function pushNotify(title, message, html) {
  const errors = [];
  const c = state.config;
  if (c.ntfyTopic) await sendNtfy(title, message).catch(e => errors.push('ntfy: ' + e.message));
  if (c.tgToken && c.tgChatId) await sendTelegram(title, message, html).catch(e => errors.push('Telegram: ' + e.message));
  return errors;
}

// Con groups, el móvil recibe los enlaces (texto en ntfy, HTML en Telegram); sin groups, solo el texto
async function sendPush(title, message, groups) {
  const errors = groups
    ? await pushNotify(title, formatMessage(groups, CAMPUS), formatTelegram(groups, CAMPUS))
    : await pushNotify(title, message);
  if (errors.length) state.lastError = 'No se pudo enviar el aviso al móvil (' + errors.join('; ') + ')';
  return errors;
}

// Canales del móvil configurados (para saber si un envío no llegó a ninguno)
const pushChannels = () => (state.config.ntfyTopic ? 1 : 0) + (state.config.tgToken && state.config.tgChatId ? 1 : 0);

const quietNow = () => isQuiet(new Date().getHours(), state.config.quietFrom, state.config.quietTo);

// El escritorio avisa siempre; al móvil, en el horario de silencio, se guarda para enviarlo al acabar
async function notifyAll(title, message, groups) {
  desktopNotify(title, message.slice(0, 250));
  if (quietNow()) state.pending.push({ title, message, groups });
  else await sendPush(title, message, groups);
}

// Al acabar el silencio envía lo guardado: todas las novedades juntas en un aviso, y los demás avisos aparte.
// Si un envío no llega a ningún canal (por ejemplo, sin conexión), se vuelve a guardar y se reintenta a los 5 min.
// Si llega a alguno, no se repite, para no enviarlo dos veces por el canal que sí funcionó.
let flushing = false;
async function flushPending() {
  if (flushing || !state.pending.length || quietNow()) return;
  flushing = true;
  const items = state.pending;
  state.pending = [];
  const failed = [];
  const lost = errors => errors.length > 0 && errors.length === pushChannels();
  try {
    const withGroups = items.filter(i => i.groups);
    const groups = withGroups.flatMap(i => i.groups);
    if (groups.length) {
      const total = groups.reduce((n, g) => n + g.changes.length, 0);
      const errors = await sendPush(`Campus: ${total} novedad${total > 1 ? 'es' : ''} (durante el silencio)`, formatMessage(groups), groups);
      if (lost(errors)) failed.push(...withGroups);
    }
    for (const i of items) if (!i.groups && lost(await sendPush(i.title, i.message))) failed.push(i);
  } finally {
    state.pending = failed.concat(state.pending); // lo que se haya guardado mientras tanto va detrás
    flushing = false;
    save();
  }
}

// ---------- Versión nueva ----------
// Mira en GitHub si hay una versión más nueva. Solo lo avisa en la ventana: no descarga ni instala nada.
async function checkUpdate() {
  try {
    const r = await net.fetch('https://api.github.com/repos/Miguelas00/VigilaCampus/releases/latest',
      { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return;
    const latest = parseVersion((await r.json()).tag_name);
    state.update = latest && isNewer(latest, app.getVersion()) ? latest : null;
    save();
  } catch { /* sin conexión: se vuelve a mirar al día siguiente o al reiniciar */ }
}

// ---------- Revisión del campus ----------
const waitFor = ms => new Promise(r => setTimeout(r, ms));
// Dominio exacto: "https://campusvirtual.uclm.es.otro-sitio.com" no cuenta como campus
const onCampus = url => { try { return new URL(url).origin === CAMPUS; } catch { return false; } };
const onLogin = url => onCampus(url) && url.includes('/login/');
const loggedIn = url => onCampus(url) && !url.includes('/login/');

// Espera hasta 20 s a que la ventana esté dentro del campus con la sesión iniciada
async function waitForCampus(win) {
  for (let i = 0; i < 40; i++) {
    if (loggedIn(win.webContents.getURL())) return true;
    await waitFor(500);
  }
  return false;
}

// Si la sesión del campus caducó pero la de la cuenta UCLM sigue viva, pulsar el botón de la cuenta
// UCLM basta para volver a entrar. Nunca se escriben usuario ni contraseña.
async function trySso(win) {
  if (!onLogin(win.webContents.getURL())) return false;
  const href = await win.webContents.executeJavaScript(
    `(document.querySelector('.login-identityproviders a, .potentialidp a, a[href*="saml"]') || {}).href || ''`);
  if (!onCampus(href)) return false;
  await win.loadURL(href).catch(() => {});
  return waitForCampus(win);
}

// Avisa una sola vez de que hay que volver a iniciar sesión
async function sessionExpired() {
  if (!state.needsLogin) await notifyAll('Vigía del Campus', 'La sesión del campus ha caducado. Abre la app y pulsa "Iniciar sesión".');
  state.needsLogin = true;
}

async function check(manual = false) {
  if (state.running) return;
  state.running = true; state.lastError = null; save();
  const win = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, sandbox: true } });
  try {
    await win.loadURL(MY_URL);
    // Sin sesión, el campus manda al SSO de la UCLM (RedIRIS). Si allí la sesión sigue viva, vuelve solo al campus.
    if (!(await waitForCampus(win)) && !(await trySso(win))) return await sessionExpired();
    if (!win.webContents.getURL().startsWith(MY_URL)) await win.loadURL(MY_URL);
    state.needsLogin = false;

    state.knownCourses = await win.webContents.executeJavaScript(`(${discoverCourses})()`);
    if (!state.config.courses && state.knownCourses.length) state.config.courses = defaultCourses(state.knownCourses);
    if (!state.config.courses) throw new Error('no se encontraron asignaturas en "Mis cursos"');

    // Hilos que ya se conocían: de los demás (los nuevos) se lee el principio del mensaje para el aviso
    const knownForums = {};
    for (const [id, c] of Object.entries(state.snapshot || {})) knownForums[id] = Object.keys(c.forums);
    const res = await win.webContents.executeJavaScript(
      `(${scrapeCourses})(${JSON.stringify(state.config.courses)}, ${JSON.stringify(knownForums)})`);
    if (res.login) return await sessionExpired();

    const firstRun = !state.snapshot;
    const snapshot = { ...(state.snapshot || {}) };
    for (const [id, c] of Object.entries(res.result)) {
      // Página vacía (mantenimiento, error del campus): no se toma como "todo eliminado"
      const prevCount = snapshot[id] ? Object.keys(snapshot[id].items).length : 0;
      if (prevCount && !Object.keys(c.items).length) { res.errors[id] = `${c.name || id} apareció vacía`; delete res.result[id]; continue; }
      snapshot[id] = c; // si una falla, se queda su foto anterior
    }
    const groups = firstRun ? [] : diffAll(state.snapshot, res.result);
    state.snapshot = snapshot;

    const errs = Object.entries(res.errors);
    if (errs.length) state.lastError = `No se pudieron leer ${errs.length} asignatura(s): ${errs.map(e => e[1]).join('; ')}`;

    if (firstRun) {
      state.history.unshift({ at: new Date().toISOString(), groups: [], note: 'Primera revisión: foto de referencia guardada.' });
    } else if (groups.length) {
      state.history.unshift({ at: new Date().toISOString(), groups });
      const total = groups.reduce((n, g) => n + g.changes.length, 0);
      await notifyAll(`Campus: ${total} novedad${total > 1 ? 'es' : ''}`, formatMessage(groups), groups);
    } else if (manual) {
      state.history.unshift({ at: new Date().toISOString(), groups: [], note: 'Sin novedades.' });
    }
    state.history = state.history.slice(0, 200);
  } catch (e) {
    state.lastError = /ERR_(INTERNET|NAME|TUNNEL|CONNECTION|NETWORK|PROXY|TIMED)/.test(e.message)
      ? 'No se pudo conectar con el campus. Comprueba la conexión a Internet; se volverá a intentar en la próxima revisión.'
      : 'La revisión falló: ' + e.message;
  } finally {
    win.destroy();
    state.running = false;
    state.lastCheck = new Date().toISOString();
    save();
  }
}

// Por defecto: las asignaturas del curso académico más reciente que aparezca en "Mis cursos".
function defaultCourses(list) {
  const years = list.map(c => c.year).filter(Boolean).sort();
  const latest = years[years.length - 1];
  return list.filter(c => !latest || c.year === latest).map(c => c.id);
}

// ---------- Programación ----------
let timer = null, nextCheckAt = null;
function schedule() {
  clearTimeout(timer);
  const ms = state.config.intervalMin * 60000;
  nextCheckAt = new Date(Date.now() + ms).toISOString();
  timer = setTimeout(async () => { await check(); schedule(); save(); }, ms);
}

// ---------- Inicio con el sistema ----------
function applyOpenAtLogin() {
  const on = state.config.openAtLogin;
  if (!app.isPackaged) return; // en desarrollo no se toca el inicio del sistema
  if (process.platform === 'linux') {
    const file = path.join(app.getPath('home'), '.config', 'autostart', 'vigia-del-campus.desktop');
    if (!on) { fs.rmSync(file, { force: true }); return; }
    const exe = process.env.APPIMAGE || process.execPath;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Vigía del Campus\nExec="${exe}" --hidden\nX-GNOME-Autostart-enabled=true\n`);
  } else {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  }
}

// ---------- Ventanas ----------
let mainWin = null, loginWin = null, tray = null;

function showWindow() {
  if (!mainWin || mainWin.isDestroyed()) {
    mainWin = new BrowserWindow({
      width: 1000, height: 680, minWidth: 720, minHeight: 480, icon: ICON, title: 'Vigía del Campus',
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    mainWin.loadFile(path.join(__dirname, 'ui', 'index.html'));
    mainWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWin.webContents.on('will-navigate', e => e.preventDefault());
    // Al cerrarla se destruye de verdad para liberar memoria; la app sigue en la bandeja y se vuelve a crear al abrirla
    mainWin.on('closed', () => { mainWin = null; });
  }
  mainWin.show(); mainWin.focus();
}

function openLogin() {
  if (loginWin && !loginWin.isDestroyed()) { loginWin.focus(); return; } // ya está abierta
  const win = loginWin = new BrowserWindow({
    width: 520, height: 720, title: 'Iniciar sesión en el Campus Virtual', parent: mainWin || undefined,
    autoHideMenuBar: true, webPreferences: { partition: PARTITION, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { win.loadURL(url); return { action: 'deny' }; });
  win.webContents.on('did-navigate', (_e, url) => {
    if (loggedIn(url) && !url.includes('/auth/')) { win.close(); state.needsLogin = false; check(true); }
  });
  win.loadURL(MY_URL);
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 22, height: 22 }));
  tray.setToolTip('Vigía del Campus');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir', click: showWindow },
    { label: 'Revisar ahora', click: () => check(true) },
    { type: 'separator' },
    { label: 'Salir', click: () => app.quit() },
  ]));
  tray.on('click', showWindow);
}

// ---------- Comunicación con la interfaz ----------
ipcMain.handle('get-state', () => publicState());
ipcMain.handle('check-now', () => check(true));
ipcMain.handle('login', () => openLogin());
ipcMain.handle('new-topic', () => 'vigia-' + crypto.randomBytes(12).toString('hex'));
ipcMain.handle('test-push', () => pushNotify('Vigía del Campus', 'Prueba: los avisos llegarán así.'));
ipcMain.handle('open-ntfy', () => shell.openExternal('https://ntfy.sh/'));
ipcMain.handle('open-botfather', () => shell.openExternal('https://t.me/BotFather'));
ipcMain.handle('open-update', () => shell.openExternal(`${RELEASES}/latest`));
// Abre una página del campus en el navegador: solo rutas sencillas que empiezan por "/" y nunca otra web
ipcMain.handle('open-campus', (_e, path) => {
  if (typeof path === 'string' && /^\/(?!\/)[\w/.?=&-]*$/.test(path) && onCampus(CAMPUS + path)) shell.openExternal(CAMPUS + path);
});
// Busca el último chat que escribió al bot (el usuario le manda cualquier mensaje antes de pulsar el botón).
ipcMain.handle('tg-detect', async () => {
  const c = state.config;
  if (!c.tgToken) return { error: 'Primero pega el código del bot.' };
  try {
    const updates = await telegram('getUpdates', { limit: 100, allowed_updates: ['message'] });
    const chat = updates.map(u => u.message && u.message.chat).filter(Boolean).pop();
    if (!chat) return { error: 'El bot no ha recibido mensajes. Ábrelo en Telegram, escríbele "hola" y vuelve a pulsar.' };
    c.tgChatId = String(chat.id);
    c.tgChatName = chat.first_name || chat.title || chat.username || '';
    save();
    return { state: publicState() };
  } catch (e) { return { error: 'No se pudo comprobar el bot: ' + e.message }; }
});
ipcMain.handle('save-config', (_e, cfg) => {
  const c = state.config;
  if (Array.isArray(cfg.courses)) {
    c.courses = cfg.courses.map(String).filter(id => /^\d+$/.test(id));
    // Se olvida la foto de las desmarcadas: si se vuelven a marcar, empiezan con una foto nueva y no salen avisos viejos
    if (state.snapshot) for (const id of Object.keys(state.snapshot)) if (!c.courses.includes(id)) delete state.snapshot[id];
  }
  // El temporizador y el inicio con el sistema solo se tocan si cambia su ajuste
  if ([15, 30, 60, 120, 180, 360].includes(cfg.intervalMin) && cfg.intervalMin !== c.intervalMin) {
    c.intervalMin = cfg.intervalMin;
    schedule();
  }
  if (typeof cfg.ntfyTopic === 'string') c.ntfyTopic = cfg.ntfyTopic.trim().replace(/[^\w-]/g, '').slice(0, 64);
  if (typeof cfg.tgToken === 'string') {
    const t = cfg.tgToken.trim();
    if (t !== c.tgToken) { c.tgChatId = ''; c.tgChatName = ''; } // bot distinto: hay que volver a detectar el chat
    c.tgToken = /^\d+:[\w-]{20,}$/.test(t) ? t : '';
  }
  if (typeof cfg.openAtLogin === 'boolean' && cfg.openAtLogin !== c.openAtLogin) {
    c.openAtLogin = cfg.openAtLogin;
    applyOpenAtLogin();
  }
  const hour = h => Number.isInteger(h) && h >= 0 && h < 24;
  if ('quietFrom' in cfg && (cfg.quietFrom === null || hour(cfg.quietFrom))) c.quietFrom = cfg.quietFrom;
  if (hour(cfg.quietTo)) c.quietTo = cfg.quietTo;
  save();
  flushPending(); // si se quita o acorta el silencio, lo guardado se envía ya
  return publicState();
});

// ---------- Arranque ----------
app.on('second-instance', showWindow);
app.on('window-all-closed', e => e.preventDefault()); // sigue en la bandeja

app.whenReady().then(() => {
  // safeStorage solo funciona con la app lista. Si no se puede descifrar (otro usuario u otro PC), hay que volver a pegarlo.
  if (state.config.tgTokenEnc) {
    try { state.config.tgToken = safeStorage.decryptString(Buffer.from(state.config.tgTokenEnc, 'base64')); }
    catch { state.config.tgChatId = ''; state.config.tgChatName = ''; } // sin código, la app pedirá configurarlo otra vez
    delete state.config.tgTokenEnc;
  }
  // Las páginas del campus y del SSO no necesitan cámara, micrófono, ubicación…: se deniega todo
  session.fromPartition(PARTITION).setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  if (process.platform === 'win32') {
    const AUMID = 'io.github.vigiadelcampus';
    app.setAppUserModelId(AUMID);
    // Windows solo muestra notificaciones si el acceso directo del menú Inicio lleva este mismo id
    if (app.isPackaged) {
      try {
        shell.writeShortcutLink(
          path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Vigía del Campus.lnk'),
          { target: process.execPath, appUserModelId: AUMID, icon: path.join(path.dirname(process.execPath), 'icon.ico'), iconIndex: 0 });
      } catch { /* sin el acceso directo la app funciona igual; solo podrían no verse las notificaciones */ }
    }
  }
  buildTray();
  applyOpenAtLogin();
  if (!startHidden) showWindow();
  schedule();
  check();
  checkUpdate();
  setInterval(checkUpdate, 24 * 3600000); // una vez al día
  flushPending();
  setInterval(flushPending, 5 * 60000); // lo guardado durante el silencio sale como mucho 5 min después de acabar
  powerMonitor.on('resume', async () => {
    if (!state.lastCheck || Date.now() - new Date(state.lastCheck) > state.config.intervalMin * 60000) {
      await waitFor(15000); // al despertar, el Wi-Fi tarda unos segundos en reconectar
      check(); schedule();
    }
  });
});

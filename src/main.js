const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, powerMonitor, net, nativeImage, nativeTheme, shell, session, safeStorage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { DESKTOP_ID, linuxChromiumSwitches, applyLinuxAutostart, shouldShowOnSecondInstance } = require('./linux');
const { discoverCourses, scrapeCourses, upcomingEvents } = require('./scraper');
const { diffAll, formatMessage, formatTelegram, esc, singlePath } = require('./diff');
const { parseVersion, isNewer } = require('./update');
const { SYNC_FILE, validSync, syncPayload, syncFile, mergeSync } = require('./sync');
const { isQuiet } = require('./quiet');
const { addAwake, isStale, staleLimit, formatDuration, addLog } = require('./health');
const { courseView } = require('./curso');
const { guideCode, fetchGuide, partsKey } = require('./guias');
const { schoolUrl, validSchool, schoolCourse } = require('./escuela');
const {
  COMMANDS, INTERVALS, parseCommand, findPairChat, matchCourses,
  parseIntervalArg, parseQuietArg, parseCourseToggleArg, parseRemindersArg,
  formatInterval, formatHour, formatReminderHours,
  formatDeadlinesReply, formatGradesReply, formatEvaluationReply, formatScheduleReply, formatStatusReply,
  formatCoursesReply, formatRemindersReply, formatHistoryReply, formatHelpReply,
} = require('./tgbot');
const {
  pickDeadlines, dateChanges, dueReminders, whenRange, weeklySummary, toGroups, undatedDeadlines,
  isUrgentReminder, DEFAULT_REMINDERS, REMINDER_HOURS,
} = require('./deadlines');

const CAMPUS = 'https://campusvirtual.uclm.es';
const RELEASES = 'https://github.com/Miguelas00/VigilaCampus/releases';
const MY_URL = CAMPUS + '/my/';
const PARTITION = 'persist:campus';
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const startHidden = process.argv.includes('--hidden');
// Solo el inicio con el sistema lleva --al-encender (applyOpenAtLogin); --hidden a secas es abrirla oculta a mano
const atBoot = process.argv.includes('--al-encender');

// Sin aceleración gráfica: la app casi siempre está oculta y su ventana es muy sencilla. Medido el 3 dic 2026 en la
// bandeja: 152 MB sin esto y 73 MB con esto (el proceso de la GPU baja de 94 a 16 MB); la revisión tarda lo mismo.
app.disableHardwareAcceleration();

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return; // ya hay otra abierta: esta no debe revisar ni escribir el estado
}

if (process.platform === 'linux') {
  for (const [flag, value] of linuxChromiumSwitches()) {
    if (value != null) app.commandLine.appendSwitch(flag, value);
    else app.commandLine.appendSwitch(flag);
  }
  if (typeof app.setDesktopName === 'function') app.setDesktopName(DESKTOP_ID);
}

// ---------- Registro de errores ----------
// registro.log junto al estado: arranques, revisiones que fallan y errores inesperados. Sirve para saber qué pasó
// cuando la app no revisa (el 3 dic 2026 arrancó con el PC y no llegó a revisar, sin dejar rastro).
const LOG_FILE = path.join(app.getPath('userData'), 'registro.log');
function logEvent(msg) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 200000) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    // Un error de red podría llevar la dirección de Telegram, con el código del bot dentro: se tapa
    const text = String(msg).replace(/bot\d+:[\w-]+/g, 'bot[oculto]');
    fs.appendFileSync(LOG_FILE, `${new Date().toLocaleString('es-ES')}  ${text}${os.EOL}`, { mode: 0o600 });
  } catch { /* sin registro la app funciona igual */ }
}
process.on('uncaughtException', e => logEvent('Error inesperado: ' + (e && e.stack || e)));
process.on('unhandledRejection', e => logEvent('Error inesperado (promesa): ' + (e && e.stack || e)));

// ---------- Estado guardado en disco ----------
const STATE_FILE = path.join(app.getPath('userData'), 'estado.json');
let state = {
  config: {
    courses: null, intervalMin: 60, ntfyTopic: '', tgToken: '', tgChatId: '', tgChatName: '', openAtLogin: true,
    quietFrom: null, quietTo: 8, // horario de silencio en el móvil (null = sin silencio)
    reminders: DEFAULT_REMINDERS.slice(), // horas antes de cada entrega (hasta 2 avisos; vacío = desactivados)
    weeklySummary: true, // resumen semanal de entregas el domingo por la tarde
    paused: false, // pausa remota (Telegram): detiene revisiones automáticas y avisos de entregas
    syncDir: '', // carpeta compartida con el otro sistema en arranque dual (src/sync.js); vacío = sin sincronizar
  },
  knownCourses: [], snapshot: null, history: [],
  lastCheck: null, lastError: null, needsLogin: false, running: false,
  update: null, // versión nueva publicada en GitHub ("1.2.0"), si la hay
  pending: [], // avisos al móvil guardados durante el horario de silencio: {title, message, groups}
  deadlines: [], // entregas próximas del calendario: {id, name, course, courseId, path, at, done}
  reminded: {}, // recordatorios ya enviados de cada entrega: {id: ['1d', '2h']}
  lastWeekly: null, // lunes ("YYYY-MM-DD") de la última semana con resumen enviado
  checkLog: [], // últimas revisiones: {at, secs, status, manual?, detail?, next?}
  seenAt: null, // hora de "Marcar como leído" en Novedades
  guides: {}, // guía docente de cada asignatura vigilada: {id: {code, year, name, parts, criteria, fetchedAt}}
  school: null, // horario y exámenes del grado (src/escuela.js): {year, data, fetchedAt}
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

// Si no se puede escribir (por ejemplo, el antivirus tiene el archivo abierto justo al arrancar), se apunta y se
// sigue: antes el error cortaba check() con running en true y la app ya no volvía a revisar.
function save() {
  exportSync(); // antes que estado.json, para que guarde el número de revisión escrito
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    // Primero a un archivo temporal y luego se renombra: si el equipo se apaga a mitad, estado.json sigue entero
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(toDisk(), null, 1), { mode: 0o600 });
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) { logEvent('No se pudo guardar el estado: ' + e.message); }
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('state', publicState());
}
// ---------- Sincronización con el otro sistema (arranque dual; src/sync.js) ----------
// Hasta leer el archivo al arrancar no se escribe: se pisaría lo que dejó el otro sistema.
let syncReady = false;
let syncAdopt = true; // hasta la primera revisión de esta sesión, una foto del otro sistema es más reciente que la nuestra
let lastSyncJson = null; // lo último escrito, para no reescribir el archivo si nada ha cambiado
const syncPath = () => (state.config.syncDir ? path.join(state.config.syncDir, SYNC_FILE) : null);
const OS_NAME = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };
function importSync(adopt = syncAdopt) {
  syncReady = true;
  const f = syncPath();
  if (!f) return false;
  let data;
  try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return false; // todavía no lo ha escrito nadie (o la carpeta aún no está montada)
    state.syncError = 'No se pudo leer el archivo de sincronización: ' + e.message;
    logEvent(state.syncError);
    return false;
  }
  if (!validSync(data)) {
    state.syncError = 'El archivo de sincronización no es válido: se sustituirá por el de este sistema.';
    logEvent(state.syncError);
    return false;
  }
  if (data.rev <= (state.syncRev || 0)) return false; // lo escribió esta app: no hay nada nuevo
  Object.assign(state, mergeSync(state, data, { adopt }));
  state.syncRev = data.rev;
  state.syncFrom = OS_NAME[data.os] || String(data.os).slice(0, 20);
  logEvent(`Sincronizado con ${state.syncFrom} (revisión ${data.rev}${adopt ? '' : ', solo historial y avisos'})`);
  return true;
}
function exportSync() {
  const f = syncPath();
  if (!f || !syncReady) return;
  const json = JSON.stringify(syncPayload(state));
  if (json === lastSyncJson) return;
  // Si el otro sistema escribió después de lo último que vimos (no se pudo leer al arrancar), primero se junta
  if (importSync()) return exportSync();
  try {
    const rev = (state.syncRev || 0) + 1;
    fs.writeFileSync(f + '.tmp', JSON.stringify(syncFile(state, rev, process.platform)), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
    Object.assign(state, { syncRev: rev, syncAt: new Date().toISOString(), syncError: null });
    lastSyncJson = json;
  } catch (e) {
    const msg = 'No se pudo escribir el archivo de sincronización: ' + e.message;
    if (state.syncError !== msg) logEvent(msg);
    state.syncError = msg;
  }
}

// "Mi curso": horario, fechas y evaluación de cada asignatura, en curso.json junto al estado. No lo escribe la app:
// se prepara a mano a partir de las planificaciones y presentaciones de los profesores. Se relee si cambia.
const COURSE_FILE = path.join(app.getPath('userData'), 'curso.json');
let courseInfo = { mtime: 0, data: null };
function loadCourseInfo() {
  try {
    const mtime = fs.statSync(COURSE_FILE).mtimeMs;
    if (mtime !== courseInfo.mtime) courseInfo = { mtime, data: JSON.parse(fs.readFileSync(COURSE_FILE, 'utf8')) };
  } catch { courseInfo = { mtime: 0, data: null }; } // sin archivo o mal escrito: no hay panel
  return courseInfo.data;
}

// Código que hay que escribirle al bot para conectar el chat ("Detectar mi chat"). Solo en memoria y de un solo uso
const newPairCode = () => String(crypto.randomInt(100000, 1000000));
let pairCode = newPairCode();

// undated: tareas sin fecha en el campus y sin entregar, para "Próximas entregas" (sin recordatorios)
const publicState = () => {
  const inCalendar = new Set(state.deadlines.map(d => d.path));
  const undated = undatedDeadlines(state.snapshot, Date.now()).filter(d => !inCalendar.has(d.path));
  const config = { ...state.config, tgToken: '', hasTgToken: Boolean(state.config.tgToken) };
  return { ...state, config, snapshot: undefined, nextCheck: nextCheckAt, pairCode, undated, courseInfo: courseView(loadCourseInfo(), Date.now(), state.guides, schoolView()) };
};

// ---------- Avisos ----------
// Abre una página del campus en el navegador: solo rutas sencillas que empiezan por "/" y nunca otra web
function openCampus(relPath) {
  if (typeof relPath === 'string' && /^\/(?!\/)[\w/.?=&-]*$/.test(relPath) && onCampus(CAMPUS + relPath)) {
    shell.openExternal(CAMPUS + relPath);
    return true;
  }
  return false;
}

// Límite de tiempo para Telegram, ntfy y GitHub: sin él, una petición colgada podía bloquear la app
const NET_TIMEOUT = 20000;
function desktopNotify(title, body, relPath) {
  if (typeof Notification.isSupported === 'function' && !Notification.isSupported()) return;
  try {
    const n = new Notification({ title, body, icon: ICON });
    n.on('click', () => { if (!openCampus(relPath)) showWindow(); });
    n.show();
  } catch (e) {
    logEvent('No se pudo mostrar la notificación: ' + e.message);
  }
}

async function sendNtfy(title, message) {
  const r = await net.fetch('https://ntfy.sh/', {
    method: 'POST', signal: AbortSignal.timeout(NET_TIMEOUT),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: state.config.ntfyTopic, title, message: message.slice(0, 3800), tags: ['mortar_board'] }),
  });
  if (!r.ok) throw new Error(`ntfy respondió ${r.status}`);
}

async function telegram(method, body, signal) {
  const r = await net.fetch(`https://api.telegram.org/bot${state.config.tgToken}/${method}`, {
    method: 'POST', signal: signal || AbortSignal.timeout(NET_TIMEOUT),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.ok) {
    const err = new Error(r.status === 401 || r.status === 404 ? 'el código del bot no es válido' : `Telegram respondió ${r.status}`);
    err.status = r.status;
    throw err;
  }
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
  if (errors.length) {
    state.lastError = 'No se pudo enviar el aviso al móvil (' + errors.join('; ') + ')';
  } else if (pushChannels() && state.lastError && state.lastError.startsWith('No se pudo enviar el aviso al móvil')) {
    state.lastError = null;
  }
  return errors;
}

// Canales del móvil configurados (para saber si un envío no llegó a ninguno)
const pushChannels = () => (state.config.ntfyTopic ? 1 : 0) + (state.config.tgToken && state.config.tgChatId ? 1 : 0);

const quietNow = () => isQuiet(new Date().getHours(), state.config.quietFrom, state.config.quietTo);

// Guarda un aviso para el móvil; flushPending() lo envía después (como mucho los 100 últimos)
function keepPending(item) {
  state.pending.push({ ...item, savedAt: Date.now() });
  if (state.pending.length > 100) state.pending = state.pending.slice(-100);
}

// El escritorio avisa siempre; al móvil, en el horario de silencio, se guarda para enviarlo al acabar. También se
// guarda (failed) si no llega a ningún canal, para reintentarlo. lateGroups: los mismos cambios con la fecha explícita,
// porque "hoy" o "mañana" pueden dejar de ser verdad mientras espera.
async function notifyAll(title, message, groups, { lateGroups, ...opts } = {}) {
  desktopNotify(title, message.slice(0, 250), singlePath(groups));
  if (!pushChannels()) return;
  if (quietNow()) { keepPending({ title, message, groups, ...opts }); return; }
  const errors = await sendPush(title, message, groups);
  if (errors.length && errors.length === pushChannels()) {
    keepPending({ title, message: lateGroups ? formatMessage(lateGroups) : message, groups: lateGroups || groups, ...opts, failed: true });
  }
}

// Al acabar el silencio (o al volver la conexión) envía lo guardado, salvo en pausa: las novedades del campus juntas en un aviso, y el resto aparte
// (recordatorios ya vencidos se descartan). Si un envío no llega a ningún canal (sin conexión), se mantiene
// en state.pending y se reintenta a los 5 min. Solo se quita de state.pending tras enviarse (así un cierre
// brusco a mitad de envío no pierde avisos pendientes).
let flushing = false;
async function flushPending() {
  if (flushing || !state.pending.length || quietNow() || state.config.paused) return;
  flushing = true;
  // Lo que lleva 3 días sin poder enviarse (p. ej. bot borrado) se deja: las novedades siguen en la ventana
  const before = state.pending.length;
  state.pending = state.pending.filter(i => !(i.failed && Date.now() - i.savedAt > 3 * 864e5));
  const batch = state.pending.slice();
  const retry = i => { i.failed = true; i.savedAt = i.savedAt || Date.now(); };
  const done = new Set();
  const errBefore = state.lastError;
  const lost = errors => errors.length > 0 && errors.length === pushChannels();
  try {
    const isNews = i => i.kind === 'news' || (!i.kind && i.groups); // entradas antiguas no llevaban kind
    const news = batch.filter(isNews);
    const groups = news.flatMap(i => i.groups);
    if (groups.length) {
      const total = groups.reduce((n, g) => n + g.changes.length, 0);
      const errors = await sendPush(`Campus: ${total} novedad${total > 1 ? 'es' : ''} (${news.some(i => i.failed) ? 'con retraso' : 'durante el silencio'})`, '', groups);
      news.forEach(i => (lost(errors) ? retry(i) : done.add(i)));
    } else {
      news.forEach(i => done.add(i));
    }
    const now = Date.now();
    for (const i of batch) {
      if (isNews(i)) continue;
      if (i.expiresAt && i.expiresAt <= now) { done.add(i); continue; } // entrega ya vencida durante el silencio
      if (lost(await sendPush(i.title, i.message, i.groups))) retry(i);
      else done.add(i);
    }
  } finally {
    if (done.size) state.pending = state.pending.filter(i => !done.has(i));
    flushing = false;
    if (done.size || state.pending.length !== before || state.lastError !== errBefore) save();
  }
}

// ---------- Versión nueva ----------
// Mira en GitHub si hay una versión más nueva. Solo lo avisa en la ventana: no descarga ni instala nada.
async function checkUpdate() {
  try {
    const r = await net.fetch('https://api.github.com/repos/Miguelas00/VigilaCampus/releases/latest',
      { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(NET_TIMEOUT) });
    if (!r.ok) return;
    const latest = parseVersion((await r.json()).tag_name);
    const next = latest && isNewer(latest, app.getVersion()) ? latest : null;
    if (next !== state.update) { state.update = next; save(); }
  } catch { /* sin conexión: se vuelve a mirar al día siguiente o al reiniciar */ }
}

// ---------- Guías docentes ----------
// Cómo se evalúa cada asignatura vigilada, sacado de su guía docente (src/guias.js). Al arrancar y una vez al día:
// así sale sola la del cuatrimestre siguiente, y si un profesor cambia los porcentajes de la guía, se avisa.
async function getJson(url) {
  const r = await net.fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(NET_TIMEOUT) });
  if (!r.ok) throw new Error(`Planea respondió ${r.status}`);
  return r.json();
}
let fetchingGuides = false, queuedGuides = false;
async function updateGuides() {
  if (fetchingGuides) { queuedGuides = true; return; }
  fetchingGuides = true;
  try {
    const watched = state.config.courses || [];
    const guides = {}, changed = [];
    for (const c of state.knownCourses) {
      const code = watched.includes(c.id) && c.year && guideCode(c.name);
      if (!code) continue;
      const old = state.guides[c.id];
      try {
        const g = await fetchGuide(getJson, code, c.year);
        if (!g) continue; // guía sin publicar
        if (old && old.year === g.year && partsKey(old) !== partsKey(g)) changed.push(g.name);
        guides[c.id] = { ...g, fetchedAt: new Date().toISOString() };
      } catch { if (old) guides[c.id] = old; } // sin conexión: se queda la que había
    }
    state.guides = guides;
    save();
    if (changed.length) {
      await notifyAll('Vigía del Campus', `Ha cambiado la evaluación en la guía docente de ${changed.join(', ')}. Míralo en "Mi curso".`);
      save();
    }
  } finally {
    fetchingGuides = false;
    if (queuedGuides) { queuedGuides = false; setTimeout(updateGuides, 0); }
  }
}

// ---------- Horario y exámenes de la Escuela ----------
// datos/gitt-cuenca-<curso>.json del repositorio (src/escuela.js), del curso más reciente de las vigiladas.
// Una vez al día, como las guías: si la Escuela cambia un examen, basta con actualizar ese archivo.
function watchedCodes() {
  const watched = state.config.courses || [];
  const out = {};
  for (const c of state.knownCourses) {
    const code = watched.includes(c.id) && c.year && guideCode(c.name);
    if (code) (out[c.year] = out[c.year] || {})[c.id] = code;
  }
  return out;
}
function schoolView() {
  const s = state.school;
  return s && s.data ? schoolCourse(s.data, watchedCodes()[s.year], Date.now()) : null;
}
let fetchingSchool = false, queuedSchool = false;
async function updateSchool() {
  if (fetchingSchool) { queuedSchool = true; return; }
  const year = Object.keys(watchedCodes()).sort().pop();
  if (!year || !/^\d{4}-\d{2}$/.test(year)) return;
  fetchingSchool = true;
  try {
    const r = await net.fetch(schoolUrl(year), { signal: AbortSignal.timeout(NET_TIMEOUT) });
    if (r.status === 404 && state.school !== null) { state.school = null; save(); } // no hay datos de ese curso
    else if (r.ok) {
      const data = validSchool(await r.json());
      if (data) { state.school = { year, data, fetchedAt: new Date().toISOString() }; save(); }
    }
  } catch { /* sin conexión: se queda lo que había */ } finally {
    fetchingSchool = false;
    if (queuedSchool) { queuedSchool = false; setTimeout(updateSchool, 0); }
  }
}
const updateCourseData = () => { updateGuides(); updateSchool(); };
let firstCourseData = false;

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

const CHECK_TIMEOUT = 5 * 60000; // una revisión normal tarda unos 30 s
const RETRY_MS = 5 * 60000;      // tras un fallo de red o de tiempo, se reintenta a los 5 min y no a la hora
const REFRESH_TIMEOUT = 25000;   // comprobación rápida del calendario antes de avisos de última hora (<= 3 h)
const FRESH_MS = 5 * 60000;      // si el calendario se leyó hace menos de 5 min, no hace falta releerlo
let deadlinesFreshAt = 0;

// La revisión en sí, en la ventana oculta. Si se pasa de tiempo, ctx.cancelled pasa a true
// y lo que quede de ella ya no cambia la foto ni avisa.
async function runCheck(win, manual, ctx) {
    await win.loadURL(MY_URL);
    // Sin sesión, el campus manda al SSO de la UCLM (RedIRIS). Si allí la sesión sigue viva, vuelve solo al campus.
    if (!(await waitForCampus(win)) && !(await trySso(win))) return ctx.cancelled ? undefined : await sessionExpired();
    if (ctx.cancelled) return;
    if (!win.webContents.getURL().startsWith(MY_URL)) await win.loadURL(MY_URL);
    if (ctx.cancelled) return;
    state.needsLogin = false;

    const known = await win.webContents.executeJavaScript(`(${discoverCourses})()`);
    if (ctx.cancelled) return;
    state.knownCourses = known;
    if (!state.config.courses && state.knownCourses.length) state.config.courses = defaultCourses(state.knownCourses);
    if (!state.config.courses) throw new Error('no se encontraron asignaturas en "Mis cursos"');
    // Primera vez (aún no se conocían las asignaturas): no esperar al día siguiente
    if (!firstCourseData && (!Object.keys(state.guides).length || !state.school)) { firstCourseData = true; updateCourseData(); }

    // Hilos que ya se conocían: de los demás (los nuevos) se lee el principio del mensaje para el aviso
    // Y las tareas sin fecha ya entregadas (o con fecha ya leída de la descripción), para no volver a abrir ni perderla
    const knownForums = {}, knownDone = [], knownDue = {};
    for (const [id, c] of Object.entries(state.snapshot || {})) {
      knownForums[id] = Object.keys(c.forums);
      for (const [mod, it] of Object.entries(c.items)) {
        if (it.done) knownDone.push(mod);
        if (it.dueText) knownDue[mod] = it.dueText;
      }
    }
    const res = await win.webContents.executeJavaScript(
      `(${scrapeCourses})(${JSON.stringify(state.config.courses)}, ${JSON.stringify(knownForums)}, ${JSON.stringify(knownDone)}, ${JSON.stringify(knownDue)})`);
    if (ctx.cancelled) return;
    if (res.login) return await sessionExpired();

    const firstRun = !state.snapshot;
    const snapshot = { ...(state.snapshot || {}) };
    const activeCourses = state.config.courses || [];
    for (const [id, c] of Object.entries(res.result)) {
      // Si el usuario desmarcó la asignatura durante la lectura, no se vuelve a guardar ni avisa
      if (!activeCourses.includes(id)) { delete res.result[id]; continue; }
      // Página vacía (mantenimiento, error del campus): no se toma como "todo eliminado"
      const prevCount = snapshot[id] ? Object.keys(snapshot[id].items).length : 0;
      if (prevCount && !Object.keys(c.items).length) { res.errors[id] = `${c.name || id} apareció vacía`; delete res.result[id]; continue; }
      snapshot[id] = c; // si una falla, se queda su foto anterior
    }
    ctx.readAny = Object.keys(res.result).length > 0;
    const groups = firstRun ? [] : diffAll(state.snapshot, res.result);
    const undatedBefore = datedUndated();
    state.snapshot = snapshot;
    // El profesor cambió la fecha escrita en la tarea: se avisa igual que si cambia en el calendario
    await notifyDateChanges(dateChanges(undatedBefore, datedUndated(), Date.now()), Date.now());
    if (ctx.cancelled) return;

    const errs = Object.entries(res.errors).filter(([id]) => activeCourses.includes(id));
    if (errs.length) state.lastError = `No se pudieron leer ${errs.length} asignatura(s): ${errs.map(e => e[1]).join('; ')}`;

    if (firstRun) {
      state.history.unshift({ at: new Date().toISOString(), groups: [], note: 'Primera revisión: foto de referencia guardada.' });
    } else if (groups.length) {
      state.history.unshift({ at: new Date().toISOString(), groups });
      const total = groups.reduce((n, g) => n + g.changes.length, 0);
      ctx.news = true;
      await notifyAll(`Campus: ${total} novedad${total > 1 ? 'es' : ''}`, formatMessage(groups), groups, { kind: 'news' });
    } else if (manual) {
      state.history.unshift({ at: new Date().toISOString(), groups: [], note: 'Sin novedades.' });
    }
    state.history = state.history.slice(0, 200);

    if (ctx.cancelled) return;
    // Entregas del calendario. Si no se pueden leer, se quedan las de la revisión anterior.
    try {
      const events = await win.webContents.executeJavaScript(`(${upcomingEvents})()`);
      if (ctx.cancelled) return;
      await applyDeadlines(events);
    } catch (e) {
      if (ctx.cancelled) return;
      state.lastError = (state.lastError ? state.lastError + ' ' : '') + 'No se pudieron leer las entregas del calendario: ' + e.message;
    }
}

// Tareas sin fecha en el campus que la llevan en el título o en la descripción (y no están en el calendario).
// Tienen recordatorios, resumen semanal y aviso de cambio de fecha como las del calendario (ids "m<módulo>").
function datedUndated(now = Date.now()) {
  const inCalendar = new Set(state.deadlines.map(d => d.path));
  return undatedDeadlines(state.snapshot, now).filter(d => d.at && !inCalendar.has(d.path));
}
const allDeadlines = (now = Date.now()) => state.deadlines.concat(datedUndated(now));

// Aviso de entregas que cambian de fecha. Sus recordatorios vuelven a empezar.
async function notifyDateChanges(changed, now) {
  if (!changed.length) return;
  for (const d of changed) delete state.reminded[d.id];
  // Si la nueva fecha ya entra en el plazo de un recordatorio, este aviso de cambio cuenta por él (evita doble aviso)
  for (const r of dueReminders(changed, {}, now, state.config.quietFrom, state.config.quietTo, state.config.reminders)) {
    state.reminded[r.deadline.id] = r.kinds;
  }
  const ref = quietNow() ? null : now; // si se guarda hasta mañana, fecha explícita para que "mañana" no quede desfasado
  const groupsAt = t => toGroups(changed.map(d => ({ deadline: d, text: `${d.name}: cambia la fecha, ahora vence ${whenRange(d.at, d.opensAt, t)}` })));
  const groups = groupsAt(ref);
  const expiresAt = Math.max(...changed.map(d => d.at));
  await notifyAll(changed.length > 1 ? `Cambian ${changed.length} fechas de entrega` : 'Cambia una fecha de entrega',
    formatMessage(groups), groups, { kind: 'deadline', expiresAt, lateGroups: groupsAt(null) });
}

// Actualiza state.deadlines con los eventos leídos del calendario y avisa si cambia alguna fecha.
async function applyDeadlines(events) {
  const now = Date.now();
  deadlinesFreshAt = now;
  const fresh = pickDeadlines(events, state.config.courses || [], CAMPUS, now);
  const changed = dateChanges(state.deadlines, fresh, now);
  state.deadlines = fresh;
  // Se olvidan los recordatorios de lo que ya no está (las tareas con fecha en la descripción siguen)
  const keep = new Set(allDeadlines(now).map(d => d.id));
  state.reminded = Object.fromEntries(Object.entries(state.reminded).filter(([id]) => keep.has(id)));
  await notifyDateChanges(changed, now);
}

// Lee el calendario del campus (una petición, sin releer las asignaturas) con límite de 25 s.
// Devuelve los eventos o null si falla, caducó la sesión o se pasa de tiempo (nunca toca lastError).
async function fetchUpcomingEvents() {
  if (!state.config.courses) return null;
  const win = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, sandbox: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const ctx = { cancelled: false };
  let timer;
  try {
    const work = (async () => {
      await win.loadURL(MY_URL);
      if (ctx.cancelled) return null;
      if (!(await waitForCampus(win)) && !(await trySso(win))) return null;
      if (ctx.cancelled) return null;
      if (!win.webContents.getURL().startsWith(MY_URL)) await win.loadURL(MY_URL);
      if (ctx.cancelled) return null;
      const events = await win.webContents.executeJavaScript(`(${upcomingEvents})()`);
      return ctx.cancelled ? null : events;
    })();
    work.catch(() => {});
    return await Promise.race([
      work,
      new Promise(r => { timer = setTimeout(() => { ctx.cancelled = true; r(null); }, REFRESH_TIMEOUT); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    win.destroy();
  }
}

// Recordatorios de entregas (plazos configurables, adelantados 15 min antes del silencio). Se mira cada minuto.
// Se marcan como enviados antes de enviar: si falla el envío, no se repite cada minuto.
let reminding = false;
async function remindDeadlines(skipRefresh = false) {
  if (reminding || state.running) return;
  reminding = true;
  try {
    let now = Date.now();
    let due = dueReminders(allDeadlines(now), state.reminded, now, state.config.quietFrom, state.config.quietTo, state.config.reminders);
    if (!due.length) return;

    // Antes de un aviso de última hora (<= 3 h), comprueba si ya se ha entregado (salvo calendario reciente o sin red)
    if (!skipRefresh && due.some(r => r.kinds.some(isUrgentReminder)) && !state.needsLogin && now - deadlinesFreshAt > FRESH_MS) {
      const freshBefore = deadlinesFreshAt;
      const events = await fetchUpcomingEvents();
      if (state.running) return; // empezó una revisión manual mientras tanto: al acabar volverá a comprobar
      if (events && deadlinesFreshAt === freshBefore) {
        await applyDeadlines(events);
        save();
      }
      // Recalcula siempre tras la espera (pudo terminar un check(), cambiar ajustes o vencer la entrega)
      now = Date.now();
      due = dueReminders(allDeadlines(now), state.reminded, now, state.config.quietFrom, state.config.quietTo, state.config.reminders);
      if (!due.length) return;
    }

    for (const r of due) state.reminded[r.deadline.id] = [...(state.reminded[r.deadline.id] || []), ...r.kinds];
    save();
    const ref = quietNow() ? null : now;
    const groupsAt = t => toGroups(due.map(r => ({ deadline: r.deadline, text: `${r.deadline.name}: ${r.deadline.opensAt && r.deadline.opensAt > now ? whenRange(r.deadline.at, r.deadline.opensAt, t) : `vence ${whenRange(r.deadline.at, r.deadline.opensAt, t)}`}` })));
    const groups = groupsAt(ref);
    const expiresAt = Math.max(...due.map(r => r.deadline.at));
    await notifyAll(due.length > 1 ? `Recordatorio: ${due.length} entregas` : 'Recordatorio de entrega',
      formatMessage(groups), groups, { kind: 'reminder', expiresAt, lateGroups: groupsAt(null) });
    save();
  } finally {
    reminding = false;
  }
}

// Resumen semanal de entregas: domingo desde las 18:00 (o lunes mañana si el PC estuvo apagado el domingo).
// Solo avisa si hay entregas pendientes esa semana y tras haber leído el calendario recientemente.
let sendingWeekly = false;
async function sendWeeklySummary() {
  if (sendingWeekly || state.running || !state.config.weeklySummary || !state.snapshot || quietNow()) return;
  const now = Date.now();
  if (!deadlinesFreshAt || now - deadlinesFreshAt > 7 * 3600000) return;
  const w = weeklySummary(allDeadlines(now), state.lastWeekly, now);
  if (!w) return;
  sendingWeekly = true;
  try {
    state.lastWeekly = w.key;
    save();
    if (!w.list.length) return;
    const groupsAt = t => toGroups(w.list.map(d => ({ deadline: d, text: `${d.name}: ${d.opensAt && d.opensAt > now ? whenRange(d.at, d.opensAt, t) : `vence ${whenRange(d.at, d.opensAt, t)}`}` })));
    const groups = groupsAt(now);
    const expiresAt = Math.max(...w.list.map(d => d.at));
    await notifyAll(w.list.length > 1 ? `Resumen semanal: ${w.list.length} entregas` : 'Resumen semanal: 1 entrega',
      formatMessage(groups), groups, { kind: 'weekly', expiresAt, lateGroups: groupsAt(null) });
    save();
  } finally {
    sendingWeekly = false;
  }
}

async function runDeadlineTasks(offline = false) {
  await remindDeadlines(offline);
  if (!offline) await sendWeeklySummary();
}

// Una revisión con límite de tiempo: si una petición se queda colgada (Wi-Fi que va y viene al arrancar
// o al despertar el PC), se cancela y la app queda libre. Antes se quedaba "revisando" para siempre
// y se saltaba todas las revisiones siguientes.
// Revisión al encender: la primera que sale bien avisa en el escritorio aunque no haya novedades
// (con novedades ya llega su aviso), para saber que ha revisado. Solo al arrancar con el sistema (--al-encender).
let startupNotice = atBoot, runningSince = 0;
let activeCheck = null; // {ctx, win} de la revisión en marcha, para poder cancelarla si se atasca (tick) o en relogin
function cancelActiveCheck() {
  if (!activeCheck) return;
  activeCheck.ctx.cancelled = true;
  if (!activeCheck.win.isDestroyed()) activeCheck.win.destroy();
  activeCheck = null;
  state.running = false;
}
const prevCheckAt = state.lastCheck;
function sinceText(iso) {
  if (!iso) return '';
  const d = new Date(iso), today = new Date();
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('es-ES', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return ` desde hoy a las ${time}`;
  const y = new Date(today); y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return ` desde ayer a las ${time}`;
  return ` desde el ${d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })} a las ${time}`;
}

async function check(manual = false) {
  syncAdopt = false;
  if (state.running) return { status: 'busy' };
  state.running = true; state.lastError = null; runningSince = Date.now(); save();
  const win = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, sandbox: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const ctx = { cancelled: false, readAny: false };
  const me = { ctx, win };
  activeCheck = me;
  const started = Date.now();
  let watchdog, retrySoon = false, status = 'ok', released = false;
  try {
    const work = runCheck(win, manual, ctx);
    work.catch(() => {}); // si se pasó de tiempo, su error posterior ya no importa
    await Promise.race([work, new Promise((_, reject) => { watchdog = setTimeout(() => reject(new Error('TIMEOUT')), CHECK_TIMEOUT); })]);
  } catch (e) {
    if (activeCheck !== me) return; // ya cancelada desde tick() o relogin: no contaminar lastError
    retrySoon = true;
    if (e.message === 'TIMEOUT') {
      ctx.cancelled = true;
      status = 'timeout';
      state.lastError = 'La revisión tardó demasiado y se canceló (¿conexión lenta?). Se volverá a intentar en 5 minutos.';
    } else if (/ERR_(INTERNET|NAME|TUNNEL|CONNECTION|NETWORK|PROXY|TIMED)|timed? ?out|aborted/i.test(e.message)) {
      state.lastError = 'No se pudo conectar con el campus. Comprueba la conexión a Internet; se volverá a intentar en 5 minutos.';
      status = 'offline';
    } else {
      retrySoon = false;
      status = 'error';
      state.lastError = 'La revisión falló: ' + e.message;
    }
  } finally {
    clearTimeout(watchdog);
    if (!win.isDestroyed()) win.destroy();
    // Si tick() ya la dio por atascada y liberó la app, no se toca nada: puede haber otra revisión en marcha
    released = activeCheck !== me;
    if (!released) {
      activeCheck = null;
      state.running = false;
      state.lastCheck = new Date().toISOString();
      if (state.config.paused) nextCheckAt = null;
      else scheduleNext(retrySoon ? RETRY_MS : undefined);
      if (status === 'ok') status = state.needsLogin ? 'login' : (state.lastError ? 'partial' : 'ok');
      logCheck(status, started, manual);
      if (status === 'ok' || (status === 'partial' && ctx.readAny)) healthy();
      if (status !== 'ok') logEvent(`Revisión ${status}: ${state.lastError || ''}`);
      save();
    }
  }
  if (released) return { status: 'cancelled' };
  if (startupNotice && ['ok', 'partial'].includes(status) && ctx.readAny) {
    startupNotice = false;
    if (!ctx.news) desktopNotify('Vigía del Campus', `Revisado al encender: no hay nada nuevo en el campus${sinceText(prevCheckAt)}.`);
  }
  if (!state.config.paused) runDeadlineTasks(retrySoon);
  return { status, news: Boolean(ctx.news), error: state.lastError };
}

// Revisa una única asignatura vigilada (para /revisar <asignatura> desde Telegram).
async function checkSingleCourse(course) {
  if (state.running) return { status: 'busy' };
  state.running = true; runningSince = Date.now(); save();
  const win = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, sandbox: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const ctx = { cancelled: false };
  const me = { ctx, win };
  activeCheck = me;
  let watchdog, status = 'ok', groups = [], error = null, released = false;
  try {
    const work = (async () => {
      await win.loadURL(MY_URL);
      if (!(await waitForCampus(win)) && !(await trySso(win))) {
        if (!ctx.cancelled) await sessionExpired();
        status = 'login';
        return;
      }
      if (ctx.cancelled) return;
      if (!win.webContents.getURL().startsWith(MY_URL)) await win.loadURL(MY_URL);
      if (ctx.cancelled) return;
      state.needsLogin = false;

      const prev = state.snapshot && state.snapshot[course.id];
      const knownForums = prev ? { [course.id]: Object.keys(prev.forums || {}) } : {};
      const knownDone = [], knownDue = {};
      if (prev && prev.items) {
        for (const [mod, it] of Object.entries(prev.items)) {
          if (it.done) knownDone.push(mod);
          if (it.dueText) knownDue[mod] = it.dueText;
        }
      }
      const res = await win.webContents.executeJavaScript(
        `(${scrapeCourses})(${JSON.stringify([course.id])}, ${JSON.stringify(knownForums)}, ${JSON.stringify(knownDone)}, ${JSON.stringify(knownDue)})`);
      if (ctx.cancelled) return;
      if (res.login) { await sessionExpired(); status = 'login'; return; }
      if (res.errors && res.errors[course.id]) { status = 'error'; error = `No se pudo leer ${course.name}: ${res.errors[course.id]}`; return; }
      const c = res.result && res.result[course.id];
      if (!c) { status = 'error'; error = `No se pudo leer ${course.name}.`; return; }
      const prevCount = prev ? Object.keys(prev.items || {}).length : 0;
      if (prevCount && !Object.keys(c.items || {}).length) { status = 'error'; error = `${c.name || course.name} apareció vacía.`; return; }

      const firstRun = !state.snapshot;
      const snapshot = { ...(state.snapshot || {}), [course.id]: c };
      groups = firstRun ? [] : diffAll(state.snapshot, { [course.id]: c });
      const undatedBefore = datedUndated();
      state.snapshot = snapshot;
      await notifyDateChanges(dateChanges(undatedBefore, datedUndated(), Date.now()), Date.now());
      if (ctx.cancelled) return;
      if (groups.length) {
        state.history.unshift({ at: new Date().toISOString(), groups });
        state.history = state.history.slice(0, 200);
      }
    })();
    work.catch(() => {});
    await Promise.race([work, new Promise((_, reject) => { watchdog = setTimeout(() => reject(new Error('TIMEOUT')), CHECK_TIMEOUT); })]);
  } catch (e) {
    if (activeCheck !== me) return { status: 'cancelled' };
    if (e.message === 'TIMEOUT') { ctx.cancelled = true; status = 'timeout'; error = 'La revisión tardó demasiado y se canceló.'; }
    else { status = 'error'; error = 'La revisión falló: ' + e.message; }
  } finally {
    clearTimeout(watchdog);
    if (!win.isDestroyed()) win.destroy();
    released = activeCheck !== me;
    if (!released) {
      activeCheck = null;
      state.running = false;
      save();
    }
  }
  return released ? { status: 'cancelled' } : { status, groups, error };
}

// ---------- Bot interactivo de Telegram ----------
// Long polling de getUpdates solo cuando hay tgToken y tgChatId. Solo responde al chat configurado.
let tgPollAbort = null, tgPollTimer = null, tgOffset = 0, tgBotGen = 0, tgCommandsToken = '', tgBotStartedAt = 0, tgFails = 0;

// Devuelve true si llegó
function replyTelegram(html, plain) {
  if (!state.config.tgToken || !state.config.tgChatId) return Promise.resolve(false);
  const text = String(html);
  const rich = text.length <= 4000;
  const body = rich
    ? { chat_id: state.config.tgChatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }
    : { chat_id: state.config.tgChatId, text: String(plain || text.replace(/<[^>]*>/g, '')).slice(0, 4000), link_preview_options: { is_disabled: true } };
  return telegram('sendMessage', body).then(() => true, e => { logEvent('El bot no pudo responder: ' + e.message); return false; });
}

async function handleTgCommand(text) {
  const parsed = parseCommand(text);
  if (!parsed) return;
  const { cmd, arg } = parsed;
  if (cmd === 'ayuda' || cmd === 'start') return replyTelegram(formatHelpReply());
  if (cmd === 'estado') return replyTelegram(formatStatusReply(state, nextCheckAt, Date.now()));
  if (cmd === 'horario') return replyTelegram(formatScheduleReply(courseView(loadCourseInfo(), Date.now(), state.guides, schoolView()), Date.now(), arg));
  if (cmd === 'evaluacion') return replyTelegram(formatEvaluationReply(courseView(loadCourseInfo(), Date.now(), state.guides, schoolView()), arg));
  if (cmd === 'entregas') {
    const now = Date.now();
    const inCal = new Set(state.deadlines.map(d => d.path));
    const undated = undatedDeadlines(state.snapshot, now).filter(d => !inCal.has(d.path));
    return replyTelegram(formatDeadlinesReply(state.deadlines, undated, now, CAMPUS, arg));
  }
  if (cmd === 'notas') {
    return replyTelegram(formatGradesReply(state.snapshot, state.knownCourses, state.config.courses, CAMPUS, arg));
  }
  if (cmd === 'historial') {
    const n = arg ? Number(arg.trim()) : 8;
    return replyTelegram(formatHistoryReply(state.checkLog, Date.now(), Number.isInteger(n) && n > 0 ? n : 8));
  }
  if (cmd === 'intervalo') {
    if (!arg) {
      return replyTelegram(`Revisión actual: cada <b>${esc(formatInterval(state.config.intervalMin || 60))}</b>.\n`
        + `<i>Cambiar: /intervalo 15 (valores: ${INTERVALS.join(', ')} min, o 1h, 2h, 3h, 6h)</i>`);
    }
    const min = parseIntervalArg(arg);
    if (!min) {
      return replyTelegram(`Intervalo no válido. Valores permitidos: <b>${INTERVALS.join(', ')}</b> minutos (ej. /intervalo 15 o /intervalo 1h).`);
    }
    state.config.intervalMin = min;
    syncAdopt = false;
    if (!state.config.paused) scheduleNext();
    save();
    return replyTelegram(`Intervalo cambiado a <b>cada ${esc(formatInterval(min))}</b>.`
      + (state.config.paused ? ' (La vigilancia sigue en pausa.)' : ''));
  }
  if (cmd === 'pausar') {
    if (state.config.paused) return replyTelegram('La vigilancia ya estaba en pausa. Usa /reanudar para reactivarla.');
    state.config.paused = true;
    nextCheckAt = null;
    syncAdopt = false;
    save();
    return replyTelegram('Vigilancia <b>pausada</b>. No haré revisiones automáticas ni avisos de entrega hasta que escribas /reanudar.');
  }
  if (cmd === 'reanudar') {
    if (!state.config.paused) return replyTelegram('La vigilancia ya estaba en marcha.');
    state.config.paused = false;
    lastTickAt = Date.now();
    healthy();
    scheduleNext();
    syncAdopt = false;
    save();
    flushPending();
    return replyTelegram(`Vigilancia <b>reanudada</b> (cada ${esc(formatInterval(state.config.intervalMin || 60))}). Escribe /revisar si quieres revisar ahora mismo.`);
  }
  if (cmd === 'silencio') {
    if (!arg) {
      const q = state.config.quietFrom == null
        ? 'desactivado'
        : `de <b>${esc(formatHour(state.config.quietFrom))}</b> a <b>${esc(formatHour(state.config.quietTo ?? 8))}</b>`;
      return replyTelegram(`Silencio en el móvil: ${q}.\n<i>Cambiar: /silencio 23 8 o /silencio off</i>`);
    }
    const parsedQuiet = parseQuietArg(arg);
    if (!parsedQuiet) return replyTelegram('Formato no válido. Usa <code>/silencio 23 8</code> (horas de 0 a 23, distintas) o <code>/silencio off</code>.');
    if (parsedQuiet.off) {
      state.config.quietFrom = null;
      syncAdopt = false;
      save();
      flushPending();
      return replyTelegram('Silencio <b>desactivado</b>. Los avisos llegarán a cualquier hora.');
    }
    state.config.quietFrom = parsedQuiet.from;
    state.config.quietTo = parsedQuiet.to;
    syncAdopt = false;
    save();
    flushPending();
    return replyTelegram(`Silencio configurado de <b>${esc(formatHour(parsedQuiet.from))}</b> a <b>${esc(formatHour(parsedQuiet.to))}</b>.`);
  }
  if (cmd === 'asignaturas') {
    if (!arg) return replyTelegram(formatCoursesReply(state.knownCourses, state.config.courses));
    const toggle = parseCourseToggleArg(arg);
    if (!toggle) return replyTelegram('Usa <code>/asignaturas +nombre</code> para activar o <code>/asignaturas -nombre</code> para desactivar (también <code>activar</code>/<code>desactivar</code>).');
    const known = Array.isArray(state.knownCourses) ? state.knownCourses : [];
    if (!known.length) return replyTelegram('Todavía no se han cargado las asignaturas del campus.');
    const watched = Array.isArray(state.config.courses) ? state.config.courses.slice() : [];
    const pool = toggle.action === 'add'
      ? known.filter(c => !watched.includes(c.id))
      : known.filter(c => watched.includes(c.id));
    const matches = matchCourses(pool, toggle.query);
    if (!matches.length) {
      const other = matchCourses(known, toggle.query);
      if (other.length === 1) {
        return replyTelegram(toggle.action === 'add'
          ? `<b>${esc(other[0].name)}</b> ya estaba vigilada.`
          : `<b>${esc(other[0].name)}</b> ya estaba desactivada.`);
      }
      return replyTelegram(`No encuentro "${esc(toggle.query)}" entre las asignaturas ${toggle.action === 'add' ? 'desactivadas' : 'vigiladas'}.`);
    }
    if (matches.length > 1) {
      return replyTelegram(`Varias asignaturas coinciden con "${esc(toggle.query)}". Especifica un poco más:\n`
        + matches.map(c => `• ${esc(c.name)}`).join('\n'));
    }
    const target = matches[0];
    if (toggle.action === 'add') {
      state.config.courses = [...watched, target.id];
      setTimeout(updateCourseData, 0);
      syncAdopt = false;
      save();
      return replyTelegram(`Ahora vigilo <b>${esc(target.name)}</b>. Su foto se guardará en la próxima revisión.`);
    }
    state.config.courses = watched.filter(id => id !== target.id);
    if (state.snapshot) delete state.snapshot[target.id];
    state.deadlines = state.deadlines.filter(d => d.courseId !== target.id);
    setTimeout(updateCourseData, 0);
    syncAdopt = false;
    save();
    return replyTelegram(`Dejo de vigilar <b>${esc(target.name)}</b>.`);
  }
  if (cmd === 'recordatorios') {
    if (!arg) return replyTelegram(formatRemindersReply(state.config));
    const parsedRem = parseRemindersArg(arg);
    if (!parsedRem) {
      return replyTelegram('Formato no válido.\n'
        + '• Avisos (hasta 2): <code>/recordatorios 1d 2h</code> o <code>/recordatorios off</code>\n'
        + '• Plazos válidos: 3d, 2d, 1d, 12h, 6h, 3h, 2h, 1h\n'
        + '• Resumen semanal: <code>/recordatorios semanal on</code> o <code>off</code>');
    }
    if ('weekly' in parsedRem) {
      state.config.weeklySummary = parsedRem.weekly;
      syncAdopt = false;
      save();
      return replyTelegram(`Resumen semanal de entregas: <b>${parsedRem.weekly ? 'activado (domingo tarde)' : 'desactivado'}</b>.`);
    }
    state.config.reminders = parsedRem.reminders;
    syncAdopt = false;
    save();
    const label = parsedRem.reminders.length
      ? parsedRem.reminders.map(h => `${formatReminderHours(h)} antes`).join(' y ')
      : 'desactivados';
    return replyTelegram(`Recordatorios de entregas: <b>${esc(label)}</b>.`);
  }
  if (cmd === 'revisar') {
    if (state.running) return replyTelegram('Ya hay una revisión en marcha.');
    if (!arg) {
      await replyTelegram('Revisando el campus…');
      const r = await check(true);
      if (!r || r.status === 'cancelled') return;
      if (r.status === 'busy') return replyTelegram('Ya hay una revisión en marcha.');
      if (r.status === 'login') return replyTelegram('La sesión del campus ha caducado. Abre la app y pulsa "Iniciar sesión".');
      if (r.error && !r.news) return replyTelegram(esc(r.error));
      if (!r.news) return replyTelegram('Sin novedades.');
      if (quietNow()) return replyTelegram('Hay novedades (guardadas por el horario de silencio).');
      return; // check() ya envió las novedades por Telegram
    }
    const watchedIds = state.config.courses || [];
    const watched = watchedIds.map(id => {
      const k = state.knownCourses.find(c => c.id === id);
      const s = state.snapshot && state.snapshot[id];
      return { id, name: (k && k.name) || (s && s.name) || id };
    });
    const matches = matchCourses(watched, arg);
    if (!matches.length) {
      const list = watched.length ? '\n' + watched.map(c => `• ${esc(c.name)}`).join('\n') : '';
      return replyTelegram(`No encuentro "${esc(arg)}" entre tus asignaturas vigiladas.${list}`);
    }
    if (matches.length > 1) {
      return replyTelegram(`Varias asignaturas coinciden con "${esc(arg)}". Especifica un poco más:\n`
        + matches.map(c => `• ${esc(c.name)}`).join('\n'));
    }
    const course = matches[0];
    await replyTelegram(`Revisando <b>${esc(course.name)}</b>…`);
    const r = await checkSingleCourse(course);
    if (!r || r.status === 'cancelled') return;
    if (r.status === 'busy') return replyTelegram('Ya hay una revisión en marcha.');
    if (r.status === 'login') return replyTelegram('La sesión del campus ha caducado. Abre la app y pulsa "Iniciar sesión".');
    if (r.error) return replyTelegram(esc(r.error));
    if (r.groups && r.groups.length) {
      if (await replyTelegram(formatTelegram(r.groups, CAMPUS), formatMessage(r.groups, CAMPUS))) return;
      keepPending({ title: 'Campus', message: formatMessage(r.groups), groups: r.groups, kind: 'news', failed: true });
      save();
      return;
    }
    return replyTelegram(`Sin novedades en <b>${esc(course.name)}</b>.`);
  }
}

function stopTgBot() {
  tgBotGen++;
  if (tgPollTimer) { clearTimeout(tgPollTimer); tgPollTimer = null; }
  if (tgPollAbort) { tgPollAbort.abort(); tgPollAbort = null; }
}

function startTgBot() {
  stopTgBot();
  const token = state.config.tgToken, chatId = state.config.tgChatId;
  if (!token || !chatId) return;
  const gen = ++tgBotGen;
  tgBotStartedAt = Date.now();
  tgFails = 0;
  if (tgCommandsToken && tgCommandsToken !== token) tgOffset = 0; // bot distinto: reinicia offset
  if (tgCommandsToken !== token) {
    telegram('setMyCommands', { commands: COMMANDS }).then(() => { tgCommandsToken = token; }, () => {});
  }
  const poll = async () => {
    if (gen !== tgBotGen || !state.config.tgToken || !state.config.tgChatId) return;
    const ctrl = new AbortController();
    tgPollAbort = ctrl;
    let delay = 0;
    try {
      const sig = AbortSignal.any([ctrl.signal, AbortSignal.timeout(40000)]);
      const updates = await telegram('getUpdates', { offset: tgOffset, timeout: 25, allowed_updates: ['message'] }, sig);
      if (tgPollAbort === ctrl) tgPollAbort = null;
      if (gen !== tgBotGen || ctrl.signal.aborted) return;
      if (tgFails >= 3) logEvent('El bot de Telegram vuelve a recibir comandos');
      tgFails = 0;
      for (const u of Array.isArray(updates) ? updates : []) {
        if (typeof u.update_id === 'number') tgOffset = Math.max(tgOffset, u.update_id + 1);
        const msg = u && u.message;
        if (!msg || !msg.chat || !msg.text) continue;
        if (String(msg.chat.id) !== String(state.config.tgChatId)) continue; // solo el chat configurado
        if (msg.chat.type !== 'private') continue; // en un grupo podría dar órdenes cualquier miembro
        if (msg.date && msg.date * 1000 < tgBotStartedAt - 60000) continue;  // descarta mensajes viejos al arrancar
        handleTgCommand(msg.text).catch(e => logEvent('Falló un comando del bot: ' + e.message));
      }
    } catch (e) {
      if (tgPollAbort === ctrl) tgPollAbort = null;
      if (gen !== tgBotGen || ctrl.signal.aborted) return;
      if (++tgFails === 3) logEvent('El bot de Telegram no recibe comandos: ' + e.message); // una vez por corte
      delay = e && e.status === 409 ? 60000 : 10000; // pausa suave
    }
    if (gen === tgBotGen) tgPollTimer = setTimeout(poll, delay);
  };
  poll();
}

// ---------- Salud de la vigilancia ----------
// Registro de las últimas revisiones (se ve en Ajustes) para comprobar que revisa cada hora y, si falla, cuándo y por qué
function logCheck(status, started, manual) {
  const failed = !['ok', 'partial', 'login'].includes(status);
  state.checkLog = addLog(state.checkLog, {
    at: state.lastCheck, secs: Math.round((Date.now() - started) / 1000), status,
    ...(manual && { manual: true }),
    ...(status !== 'ok' && state.lastError && { detail: state.lastError.slice(0, 200) }),
    ...(failed && { next: nextCheckAt }),
  });
}

// Tiempo con el PC despierto desde la última revisión buena (lo suma tick() cada minuto).
// Si pasa de 3 horas, avisa una vez; vuelve a poder avisar tras la siguiente revisión buena.
let awakeSinceOk = 0, lastTickAt = Date.now(), staleNotified = false;
function healthy() {
  awakeSinceOk = 0;
  staleNotified = false;
  state.pending = state.pending.filter(i => i.kind !== 'stale'); // si se arregló durante el silencio, ya no hace falta avisar
}
function watchHealth() {
  const now = Date.now();
  if (state.config.paused) { lastTickAt = now; return; }
  awakeSinceOk = addAwake(awakeSinceOk, now - lastTickAt);
  lastTickAt = now;
  // Con la sesión caducada ya hay otro aviso: no se repite
  if (staleNotified || state.needsLogin || !isStale(awakeSinceOk, state.config.intervalMin)) return;
  staleNotified = true;
  const label = formatDuration(staleLimit(state.config.intervalMin));
  const why = state.running ? 'una revisión se ha quedado atascada.' : (state.lastError || 'no se sabe por qué.');
  notifyAll('Vigía del Campus', `Llevo más de ${label} sin poder revisar el campus. Último error: ${why} `
    + 'Si sigue así, cierra la app desde la bandeja y vuelve a abrirla.', undefined, { kind: 'stale' }).then(save, () => {});
}

// Por defecto: las asignaturas del curso académico más reciente que aparezca en "Mis cursos".
function defaultCourses(list) {
  const years = list.map(c => c.year).filter(Boolean).sort();
  const latest = years[years.length - 1];
  return list.filter(c => !latest || c.year === latest).map(c => c.id);
}

// ---------- Programación ----------
// Cada minuto se mira si ya toca revisar. Antes había una sola cuenta atrás de una hora, que una suspensión
// del PC (también el "modo de espera moderno") o una revisión colgada podían dejar sin cumplirse durante horas.
let nextCheckAt = null, resumeUntil = 0;
function scheduleNext(ms = state.config.intervalMin * 60000) {
  nextCheckAt = new Date(Date.now() + ms).toISOString();
}
function tick() {
  watchHealth();
  // Por si una revisión se quedara marcada como en marcha sin estarlo (no debería: check() tiene límite de 5 min)
  // Se cancela del todo (ctx.cancelled y su ventana oculta) para que no se solape con la siguiente
  if (state.running && Date.now() - runningSince > CHECK_TIMEOUT + 2 * 60000) {
    logEvent('Revisión atascada: se cancela y se libera');
    cancelActiveCheck();
    state.running = false;
    scheduleNext(RETRY_MS); // y se vuelve a intentar a los 5 min, como tras un fallo de red
    save();
  }
  if (state.running || state.config.paused || Date.now() < resumeUntil) return; // espera a que acabe check(), esté en pausa o reconecte el Wi-Fi tras despertar
  // Sin hora programada (la primera revisión no llegó a empezar), toca ya
  if (!nextCheckAt || Date.now() >= Date.parse(nextCheckAt)) { check(); return; }
  runDeadlineTasks();
}

// ---------- Inicio con el sistema ----------
function applyOpenAtLogin() {
  const on = state.config.openAtLogin;
  if (!app.isPackaged) return; // en desarrollo no se toca el inicio del sistema
  if (process.platform === 'linux') {
    applyLinuxAutostart({
      enabled: on,
      exe: process.env.APPIMAGE || process.execPath,
      home: app.getPath('home'),
      env: process.env,
      log: logEvent,
    });
  } else {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden', '--al-encender'] });
  }
}

// ---------- Ventanas ----------
let mainWin = null, loginWin = null, tray = null, lastThemeDark = null;

function showWindow() {
  if (!mainWin || mainWin.isDestroyed()) {
    const dark = nativeTheme.shouldUseDarkColors;
    lastThemeDark = dark;
    const titleBar = process.platform === 'win32'
      ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: dark ? '#f5f5f7' : '#1d1d1f', height: 40 } }
      : (process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {});
    mainWin = new BrowserWindow({
      width: 1000, height: 680, minWidth: 720, minHeight: 480, icon: ICON, title: 'Vigía del Campus',
      backgroundColor: dark ? '#0a0a0c' : '#f2f2f7',
      autoHideMenuBar: true, ...titleBar,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    mainWin.loadFile(path.join(__dirname, 'ui', 'index.html'));
    mainWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWin.webContents.on('will-navigate', e => e.preventDefault());
    // Al cerrarla se destruye de verdad para liberar memoria; la app sigue en la bandeja y se vuelve a crear al abrirla
    mainWin.on('closed', () => { mainWin = null; lastThemeDark = null; });
  }
  mainWin.show(); mainWin.focus();
}

function openLogin() {
  if (loginWin && !loginWin.isDestroyed()) { loginWin.focus(); return; } // ya está abierta
  const win = loginWin = new BrowserWindow({
    width: 520, height: 720, title: 'Iniciar sesión en el Campus Virtual', parent: mainWin || undefined,
    autoHideMenuBar: true, webPreferences: { partition: PARTITION, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try { if (new URL(url).protocol === 'https:') win.loadURL(url); } catch { /* URL inválida */ }
    return { action: 'deny' };
  });
  win.webContents.on('did-navigate', (_e, url) => {
    if (loggedIn(url) && !url.includes('/auth/')) { win.close(); state.needsLogin = false; check(true); }
  });
  win.on('closed', () => { loginWin = null; });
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
// "Marcar como leído": apaga la marca naranja de las asignaturas con novedades hasta la siguiente novedad
ipcMain.handle('mark-read', () => { state.seenAt = new Date().toISOString(); save(); return publicState(); });
ipcMain.handle('login', () => openLogin());
// "Volver a iniciar sesión" (Ajustes): cancela cualquier revisión en curso, borra la sesión y cachés de
// persist:campus y abre la ventana de inicio de sesión, que con la sesión abierta se cerraría sola al cargar
let relogging = false;
ipcMain.handle('relogin', async () => {
  if (relogging) return;
  relogging = true;
  try {
    cancelActiveCheck();
    if (loginWin && !loginWin.isDestroyed()) loginWin.destroy();
    const ses = session.fromPartition(PARTITION);
    await Promise.all([
      ses.clearStorageData().catch(e => logEvent('clearStorageData falló: ' + e.message)),
      ses.clearCache().catch(e => logEvent('clearCache falló: ' + e.message)),
      ses.clearAuthCache().catch(e => logEvent('clearAuthCache falló: ' + e.message)),
    ]);
    logEvent('Sesión del campus cerrada a mano para volver a entrar');
    state.needsLogin = true;
    save();
    openLogin();
  } finally {
    relogging = false;
  }
});
// Adapta el color de los botones nativos de ventana (minimizar/maximizar/cerrar) al tema claro/oscuro en Windows
ipcMain.handle('set-theme', (_e, dark) => {
  const isDark = Boolean(dark);
  if (process.platform !== 'win32' || !mainWin || mainWin.isDestroyed() || isDark === lastThemeDark) return;
  try {
    mainWin.setTitleBarOverlay({ color: '#00000000', symbolColor: isDark ? '#f5f5f7' : '#1d1d1f', height: 40 });
    lastThemeDark = isDark;
  } catch { /* sin soporte en versiones antiguas */ }
});
ipcMain.handle('new-topic', () => 'vigia-' + crypto.randomBytes(12).toString('hex'));
ipcMain.handle('test-push', () => pushNotify('Vigía del Campus', 'Prueba: los avisos llegarán así.'));
ipcMain.handle('open-ntfy', () => shell.openExternal('https://ntfy.sh/'));
ipcMain.handle('open-botfather', () => shell.openExternal('https://t.me/BotFather'));
ipcMain.handle('open-update', () => shell.openExternal(`${RELEASES}/latest`));
ipcMain.handle('open-campus', (_e, relPath) => { openCampus(relPath); });
// Busca el chat privado que le ha escrito al bot el código que sale en Ajustes (findPairChat).
ipcMain.handle('tg-detect', async () => {
  const c = state.config;
  if (!c.tgToken) return { error: 'Primero pega el código del bot.' };
  stopTgBot(); // evita chocar con HTTP 409 mientras se usa getUpdates aquí
  try {
    const updates = await telegram('getUpdates', { offset: -100, limit: 100, allowed_updates: ['message'] }); // los 100 últimos
    const chat = findPairChat(updates, pairCode);
    if (!chat) return { error: `El bot no ha recibido el código. Ábrelo en Telegram, escríbele ${pairCode} y vuelve a pulsar.` };
    pairCode = newPairCode();
    c.tgChatId = String(chat.id);
    c.tgChatName = chat.first_name || chat.title || chat.username || '';
    save();
    return { state: publicState() };
  } catch (e) { return { error: 'No se pudo comprobar el bot: ' + e.message }; } finally {
    startTgBot();
  }
});
// Carpeta compartida con el otro sistema (arranque dual). Al elegirla se recoge lo que haya dejado el otro.
ipcMain.handle('choose-sync-dir', async () => {
  const r = await dialog.showOpenDialog(mainWin && !mainWin.isDestroyed() ? mainWin : undefined, {
    title: 'Carpeta que ven Windows y Linux', properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return publicState();
  const interval = state.config.intervalMin;
  Object.assign(state, { syncError: null, syncAt: null, syncFrom: null });
  state.config.syncDir = r.filePaths[0];
  lastSyncJson = null;
  importSync(true);
  if (state.config.intervalMin !== interval) scheduleNext();
  save();
  return publicState();
});
ipcMain.handle('clear-sync-dir', () => {
  state.config.syncDir = '';
  Object.assign(state, { syncError: null, syncAt: null, syncFrom: null });
  save();
  return publicState();
});

ipcMain.handle('save-config', (_e, cfg) => {
  if (!cfg || typeof cfg !== 'object') return publicState();
  const c = state.config;
  if (Array.isArray(cfg.courses)) {
    const before = JSON.stringify(c.courses);
    c.courses = cfg.courses.map(String).filter(id => /^\d+$/.test(id));
    // Se olvida la foto de las desmarcadas: si se vuelven a marcar, empiezan con una foto nueva y no salen avisos viejos
    if (state.snapshot) for (const id of Object.keys(state.snapshot)) if (!c.courses.includes(id)) delete state.snapshot[id];
    state.deadlines = state.deadlines.filter(d => c.courses.includes(d.courseId));
    if (JSON.stringify(c.courses) !== before) setTimeout(updateCourseData, 0); // guía y horario de las recién marcadas
  }
  // El temporizador y el inicio con el sistema solo se tocan si cambia su ajuste
  if ([15, 30, 60, 120, 180, 360].includes(cfg.intervalMin) && cfg.intervalMin !== c.intervalMin) {
    c.intervalMin = cfg.intervalMin;
    if (!c.paused) scheduleNext();
  }
  if (typeof cfg.ntfyTopic === 'string') c.ntfyTopic = cfg.ntfyTopic.trim().replace(/[^\w-]/g, '').slice(0, 64);
  const prevTg = `${c.tgToken}|${c.tgChatId}`;
  if (cfg.clearTgToken === true) {
    c.tgToken = ''; c.tgChatId = ''; c.tgChatName = '';
  } else if (typeof cfg.tgToken === 'string') {
    const t = cfg.tgToken.trim();
    if (t) {
      if (t !== c.tgToken) { c.tgChatId = ''; c.tgChatName = ''; } // bot distinto: hay que volver a detectar el chat
      c.tgToken = /^\d+:[\w-]{20,}$/.test(t) ? t : '';
    }
  }
  if (`${c.tgToken}|${c.tgChatId}` !== prevTg) startTgBot(); // detiene el polling anterior y arranca solo si hay token y chat
  if (typeof cfg.openAtLogin === 'boolean' && cfg.openAtLogin !== c.openAtLogin) {
    c.openAtLogin = cfg.openAtLogin;
    applyOpenAtLogin();
  }
  const hour = h => Number.isInteger(h) && h >= 0 && h < 24;
  if ('quietFrom' in cfg && (cfg.quietFrom === null || hour(cfg.quietFrom))) c.quietFrom = cfg.quietFrom;
  if (hour(cfg.quietTo)) c.quietTo = cfg.quietTo;
  if (Array.isArray(cfg.reminders)) {
    const valid = [...new Set(cfg.reminders.map(Number).filter(h => REMINDER_HOURS.includes(h)))];
    c.reminders = valid.sort((a, b) => b - a).slice(0, 2);
  }
  if (typeof cfg.weeklySummary === 'boolean') c.weeklySummary = cfg.weeklySummary;
  syncAdopt = false; // ajustes cambiados aquí: no los pisa un archivo que llegue tarde
  save();
  flushPending(); // si se quita o acorta el silencio, lo guardado se envía ya
  return publicState();
});

// ---------- Arranque ----------
app.on('second-instance', (_e, argv) => {
  if (shouldShowOnSecondInstance(argv)) showWindow();
});
app.on('window-all-closed', e => e.preventDefault()); // sigue en la bandeja
app.on('before-quit', () => { stopTgBot(); cancelActiveCheck(); });

let shuttingDown = false;
function handleShutdownSignal(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  logEvent(`Cierre solicitado (${sig})`);
  stopTgBot();
  cancelActiveCheck();
  app.quit();
}
if (process.platform !== 'win32') {
  process.on('SIGTERM', () => handleShutdownSignal('SIGTERM'));
  process.on('SIGINT', () => handleShutdownSignal('SIGINT'));
}

app.whenReady().then(() => {
  logEvent(`Arranque ${app.getVersion()}${atBoot ? ' (al encender el ordenador)' : startHidden ? ' (oculta)' : ''}`);
  setInterval(tick, 60000); // lo primero: si algo de lo siguiente fallara, la revisión de cada minuto sigue
  if (state.update && !isNewer(state.update, app.getVersion())) state.update = null;
  // safeStorage solo funciona con la app lista. Si no se puede descifrar (otro usuario u otro PC), hay que volver a pegarlo.
  if (process.platform === 'linux' && !safeStorage.isEncryptionAvailable()) {
    const backend = typeof safeStorage.getSelectedStorageBackend === 'function'
      ? safeStorage.getSelectedStorageBackend() : 'desconocido';
    logEvent(`Aviso: el llavero del sistema no está disponible (${backend}); el código del bot se guardará sin cifrar.`);
  }
  if (state.config.tgTokenEnc) {
    try { state.config.tgToken = safeStorage.decryptString(Buffer.from(state.config.tgTokenEnc, 'base64')); }
    catch (e) {
      logEvent('No se pudo descifrar el código del bot de Telegram; habrá que configurarlo de nuevo: ' + e.message);
      state.config.tgChatId = ''; state.config.tgChatName = '';
    }
    delete state.config.tgTokenEnc;
  }
  importSync(); // lo que dejó el otro sistema (arranque dual), antes de la primera revisión
  // Las páginas del campus y del SSO no necesitan cámara, micrófono, ubicación ni descargas: se deniega todo
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', e => e.preventDefault());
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
  try { buildTray(); } catch (e) { logEvent('No se pudo crear el icono de la bandeja: ' + e.message); }
  try { applyOpenAtLogin(); } catch (e) { logEvent('No se pudo configurar el inicio con el sistema: ' + e.message); }
  if (!startHidden) showWindow();
  if (!state.config.paused) check(); // al terminar, programa la siguiente
  checkUpdate();
  setInterval(checkUpdate, 24 * 3600000); // una vez al día
  updateCourseData();
  setInterval(updateCourseData, 24 * 3600000);
  flushPending();
  setInterval(flushPending, 5 * 60000); // lo guardado durante el silencio sale como mucho 5 min después de acabar
  startTgBot();
  // Al despertar, si ya tocaba revisar, se revisa a los 15 s (el Wi-Fi tarda en reconectar).
  // Si el PC no avisa al despertar (modo de espera moderno), el aviso de cada minuto lo recoge igual.
  powerMonitor.on('resume', () => {
    resumeUntil = Date.now() + 15000; // al despertar, da margen al Wi-Fi antes de enviar avisos o revisar
    if (!state.running && !state.config.paused && (!nextCheckAt || Date.now() >= Date.parse(nextCheckAt))) {
      scheduleNext(15000);
      save();
    }
  });
});

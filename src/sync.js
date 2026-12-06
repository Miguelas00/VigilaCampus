// Sincronización entre la app de Windows y la de Linux en un mismo PC con arranque dual (nunca funcionan a la vez).
// Cada una escribe vigia-sync.json en una carpeta que las dos ven (por ejemplo, en la partición de Windows) y, al
// arrancar, recoge lo que dejó la otra. Así la foto del campus y lo ya avisado son los mismos en los dos sistemas y
// no se repiten los avisos al cambiar de sistema.
// - rev: número que sube en cada escritura. Si el archivo tiene uno mayor que el último que vio esta app, lo escribió
//   la otra después: su foto es la más reciente. No se usan horas porque en arranque dual el reloj puede ir 1 h mal.
// - Se comparten: foto, asignaturas conocidas, historial, recordatorios enviados, resumen semanal, "Marcar como leído"
//   y los ajustes comunes. No se comparten: la sesión del campus ni el código del bot (cada sistema los cifra con su
//   clave), el inicio con el sistema, los avisos guardados por el silencio (los envía quien los guardó) ni el registro.

const SYNC_FILE = 'vigia-sync.json';
const SHARED_CONFIG = ['courses', 'intervalMin', 'ntfyTopic', 'tgChatId', 'tgChatName', 'quietFrom', 'quietTo', 'reminders', 'weeklySummary'];
const MAX_HISTORY = 200;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// El archivo viene de otro sistema: se comprueba la forma antes de usarlo
function validSync(d) {
  return isObj(d) && d.app === 'vigia-del-campus' && d.v === 1 && Number.isSafeInteger(d.rev) && d.rev > 0
    && isObj(d.config) && (d.snapshot === null || isObj(d.snapshot)) && Array.isArray(d.knownCourses)
    && Array.isArray(d.history) && d.history.every(h => isObj(h) && typeof h.at === 'string')
    && isObj(d.reminded) && Object.values(d.reminded).every(k => Array.isArray(k) && k.every(x => typeof x === 'string'))
    && (d.lastWeekly === null || typeof d.lastWeekly === 'string') && (d.seenAt === null || typeof d.seenAt === 'string');
}

// Lo que se escribe en el archivo (sin rev ni sistema: así se puede comparar para no escribir si nada cambió)
function syncPayload(state) {
  const config = {};
  for (const k of SHARED_CONFIG) config[k] = state.config[k];
  return { config, knownCourses: state.knownCourses || [], snapshot: state.snapshot || null, history: state.history || [],
    reminded: state.reminded || {}, lastWeekly: state.lastWeekly || null, seenAt: state.seenAt || null };
}
const syncFile = (state, rev, os) => ({ app: 'vigia-del-campus', v: 1, rev, os, ...syncPayload(state) });

// Ajustes comunes del archivo, solo los que tienen un valor con sentido
function sharedConfig(c) {
  const out = {};
  const hour = h => Number.isInteger(h) && h >= 0 && h < 24;
  if (c.courses === null || (Array.isArray(c.courses) && c.courses.every(id => /^\d+$/.test(id)))) out.courses = c.courses;
  if ([15, 30, 60, 120, 180, 360].includes(c.intervalMin)) out.intervalMin = c.intervalMin;
  if (typeof c.ntfyTopic === 'string' && /^[\w-]{0,64}$/.test(c.ntfyTopic)) out.ntfyTopic = c.ntfyTopic;
  if (typeof c.tgChatId === 'string' && /^-?\d*$/.test(c.tgChatId)) out.tgChatId = c.tgChatId;
  if (typeof c.tgChatName === 'string') out.tgChatName = c.tgChatName.slice(0, 100);
  if (c.quietFrom === null || hour(c.quietFrom)) out.quietFrom = c.quietFrom;
  if (hour(c.quietTo)) out.quietTo = c.quietTo;
  if (Array.isArray(c.reminders) && c.reminders.length <= 2 && c.reminders.every(h => Number.isInteger(h) && h > 0)) out.reminders = c.reminders;
  if (typeof c.weeklySummary === 'boolean') out.weeklySummary = c.weeklySummary;
  return out;
}

const later = (a, b) => (!a ? b : !b ? a : (a > b ? a : b)); // fechas ISO o "YYYY-MM-DD": se comparan como texto

// Junta el estado local con un archivo más reciente (validSync y rev mayor ya comprobados).
// Del archivo: foto, asignaturas y ajustes comunes. De los dos: historial, recordatorios enviados y fechas.
// adopt = false: esta app ya revisó en esta sesión (el archivo no se pudo leer al arrancar, p. ej. porque Linux aún no
// había montado la partición) y su foto es la más reciente de verdad: se queda la suya y solo se juntan las listas.
function mergeSync(state, file, { adopt = true } = {}) {
  const seen = new Set();
  const history = [...file.history, ...(state.history || [])]
    .filter(h => { const k = h.at + JSON.stringify(h.groups || h.note || ''); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, MAX_HISTORY);
  const reminded = { ...(state.reminded || {}) };
  for (const [id, kinds] of Object.entries(file.reminded)) reminded[id] = [...new Set([...(reminded[id] || []), ...kinds])];
  const dates = { history, reminded, lastWeekly: later(state.lastWeekly, file.lastWeekly), seenAt: later(state.seenAt, file.seenAt) };
  if (!adopt) return dates;
  const shared = sharedConfig(file.config);
  const config = { ...state.config, ...shared };
  // Si el otro sistema aún no tiene el bot configurado, su archivo trae tgChatId vacío: no borra el de este sistema
  if (!shared.tgChatId && state.config.tgToken && state.config.tgChatId) {
    config.tgChatId = state.config.tgChatId;
    config.tgChatName = state.config.tgChatName;
  } else if (config.tgChatId !== state.config.tgChatId && !state.config.tgToken) {
    config.tgChatId = '';
    config.tgChatName = '';
  }
  return { ...dates, config, knownCourses: file.knownCourses, snapshot: file.snapshot };
}

module.exports = { SYNC_FILE, SHARED_CONFIG, validSync, syncPayload, syncFile, sharedConfig, mergeSync };

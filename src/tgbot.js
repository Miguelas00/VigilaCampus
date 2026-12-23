// Comandos interactivos del bot de Telegram (sin dependencias externas).
// Convierte comandos y ajustes remotos en respuestas HTML seguras.
const { esc } = require('./diff');
const { whenRange, REMINDER_HOURS } = require('./deadlines');

const MAX_LEN = 3950; // margen por debajo del límite de 4000 caracteres de Telegram
const INTERVALS = [15, 30, 60, 120, 180, 360];

const COMMANDS = [
  { command: 'revisar', description: 'Revisa el campus ahora (o una asignatura: /revisar redes)' },
  { command: 'entregas', description: 'Próximas entregas pendientes (opcional: /entregas redes)' },
  { command: 'notas', description: 'Calificaciones guardadas (opcional: /notas redes)' },
  { command: 'evaluacion', description: 'Cómo se evalúan las asignaturas (opcional: /evaluacion redes)' },
  { command: 'horario', description: 'Horario de hoy/mañana, semana (/horario semana) o un día' },
  { command: 'estado', description: 'Estado de la vigilancia y de la sesión' },
  { command: 'historial', description: 'Últimas revisiones realizadas y su resultado' },
  { command: 'intervalo', description: 'Ver o cambiar cada cuánto revisa (ej. /intervalo 15)' },
  { command: 'pausar', description: 'Pausa las revisiones automáticas y avisos de entrega' },
  { command: 'reanudar', description: 'Reanuda las revisiones automáticas' },
  { command: 'silencio', description: 'Horario de silencio (ej. /silencio 23 8 o /silencio off)' },
  { command: 'asignaturas', description: 'Ver, activar o desactivar asignaturas vigiladas' },
  { command: 'recordatorios', description: 'Ver o cambiar recordatorios y resumen semanal' },
  { command: 'ayuda', description: 'Lista de comandos disponibles' },
];

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Extrae { cmd, arg } de "/revisar", "/revisar@MiBot" o "/revisar redes". null si no es un comando.
function parseCommand(text) {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(/^\/([a-z0-9_]+)(?:@[a-z0-9_]+)?(?:\s+([\s\S]*))?$/i);
  if (!m) return null;
  return { cmd: m[1].toLowerCase(), arg: (m[2] || '').trim() };
}

// Chat privado que ha escrito el código de emparejamiento al bot (el último, si hay varios). El nombre de un bot es
// público y cualquiera puede escribirle: sin el código, "Detectar mi chat" podría conectar el de otra persona.
function findPairChat(updates, code) {
  if (!/^\d{6}$/.test(String(code || ''))) return null;
  const isCode = t => typeof t === 'string' && t.trim().replace(/^\/start\s+/, '') === code;
  const chats = (Array.isArray(updates) ? updates : []).map(u => u && u.message)
    .filter(m => m && m.chat && m.chat.type === 'private' && isCode(m.text)).map(m => m.chat);
  return chats.pop() || null;
}

// Busca asignaturas por subcadena sin distinguir mayúsculas ni tildes; prioriza coincidencia exacta.
function matchCourses(courses, query) {
  const q = norm(query);
  if (!q || !Array.isArray(courses)) return [];
  const exact = courses.filter(c => c && norm(c.name) === q);
  if (exact.length) return exact;
  return courses.filter(c => c && norm(c.name).includes(q));
}

// Une líneas HTML respetando el límite de Telegram sin cortar ninguna etiqueta a medias
function joinLimit(lines, max = MAX_LEN) {
  const out = [];
  let len = 0;
  for (const line of lines) {
    const add = (out.length ? 1 : 0) + line.length;
    if (len + add > max) {
      out.push('<i>…(mensaje acortado)</i>');
      break;
    }
    out.push(line);
    len += add;
  }
  return out.join('\n');
}

const link = (text, path, base) => (path && base ? `<a href="${esc(base + path)}">${esc(text)}</a>` : esc(text));

function formatDeadlinesReply(deadlines, undated, now, base, query) {
  const q = norm(query);
  const cal = (Array.isArray(deadlines) ? deadlines : []).filter(d => d && !d.done && d.at > now);
  const seen = new Set(cal.map(d => d.path).filter(Boolean));
  const und = (Array.isArray(undated) ? undated : []).filter(d => d && !d.done && (!d.at || d.at > now) && (!d.path || !seen.has(d.path)));
  let all = cal.concat(und);
  if (q) all = all.filter(d => norm(d.course).includes(q));
  all.sort((a, b) => (a.at ? 0 : 1) - (b.at ? 0 : 1) || (a.at || 0) - (b.at || 0) || String(a.course || '').localeCompare(String(b.course || '')));
  if (!all.length) return q ? `No hay entregas pendientes para "${esc(query.trim())}".` : 'No hay entregas pendientes.';
  const lines = [q ? `<b>Próximas entregas (${esc(query.trim())})</b>` : '<b>Próximas entregas</b>'];
  for (const d of all) {
    const when = d.at ? whenRange(d.at, d.opensAt, now) : 'sin fecha';
    lines.push(`• ${link(d.name, d.path, base)} — ${esc(d.course)} (${esc(when)})`);
  }
  return joinLimit(lines);
}

function formatGradesReply(snapshot, knownCourses, watchedIds, base, query) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const known = new Map((Array.isArray(knownCourses) ? knownCourses : []).map(c => [String(c.id), c.name]));
  const ids = Array.isArray(watchedIds) && watchedIds.length ? watchedIds.map(String) : Object.keys(snap);
  let courses = ids.map(id => ({ id, name: known.get(id) || (snap[id] && snap[id].name) || id }));
  const q = norm(query);
  if (q) {
    courses = matchCourses(courses, query);
    if (!courses.length) return `No encuentro ninguna asignatura vigilada que coincida con "${esc(query.trim())}".`;
  }
  const lines = ['<b>Calificaciones</b>'];
  let total = 0;
  for (const c of courses) {
    const grades = snap[c.id] && snap[c.id].grades;
    if (!grades || typeof grades !== 'object') continue;
    const entries = Object.entries(grades).filter(([, v]) => v && v !== '-');
    if (!entries.length) continue;
    lines.push('');
    lines.push(`<b>${link(c.name, `/grade/report/user/index.php?id=${c.id}`, base)}</b>`);
    for (const [k, v] of entries) {
      lines.push(`• ${esc(k)}: <b>${esc(v)}</b>`);
      total++;
    }
  }
  if (!total) return q ? `No hay calificaciones publicadas para "${esc(query.trim())}".` : 'Todavía no hay calificaciones publicadas.';
  return joinLimit(lines);
}

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const WEEKDAY_MAP = {
  lunes: 1, lun: 1,
  martes: 2, mar: 2,
  miercoles: 3, mie: 3,
  jueves: 4, jue: 4,
  viernes: 5, vie: 5,
};

function formatDaySlots(lines, title, dayObj, label) {
  lines.push('');
  lines.push(`<b>${esc(title)}</b>`);
  if (!dayObj || !dayObj.slots.length) {
    lines.push('• Sin clases.');
    return;
  }
  for (const s of dayObj.slots) {
    const room = s.room ? ` · aula ${s.room}` : '';
    lines.push(`• ${esc(s.from)}–${esc(s.to)} ${esc(label(s.course))} (${esc(s.kind)}${esc(room)})`);
  }
}

function formatScheduleReply(courseInfo, now, arg = '') {
  if (!courseInfo || !courseInfo.hasCalendar) return 'No hay horario ni fechas cargadas en "Mi curso".';
  const courses = courseInfo.courses || {};
  const label = id => (courses[id] && (courses[id].short || courses[id].name)) || String(id || '');
  const week = Array.isArray(courseInfo.week) ? courseInfo.week : [];
  const q = norm(arg);

  if (q) {
    if (/^(?:semana|semanal|todo|completa)$/.test(q)) {
      const lines = ['<b>Horario semanal</b>'];
      for (let wd = 1; wd <= 5; wd++) {
        formatDaySlots(lines, DAYS[wd], week.find(w => w.day === wd), label);
      }
      return joinLimit(lines);
    }
    if (WEEKDAY_MAP[q]) {
      const wd = WEEKDAY_MAP[q];
      const lines = [`<b>Horario del ${DAYS[wd].toLowerCase()}</b>`];
      const dayObj = week.find(w => w.day === wd);
      if (!dayObj || !dayObj.slots.length) lines.push('• Sin clases.');
      else {
        for (const s of dayObj.slots) {
          const room = s.room ? ` · aula ${s.room}` : '';
          lines.push(`• ${esc(s.from)}–${esc(s.to)} ${esc(label(s.course))} (${esc(s.kind)}${esc(room)})`);
        }
      }
      return joinLimit(lines);
    }
    return 'Opción no válida. Usa <code>/horario</code> (hoy y mañana), <code>/horario semana</code> o un día (<code>/horario lunes</code>…<code>viernes</code>).';
  }

  const d0 = new Date(now);
  const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
  const lines = ['<b>Horario y próximas fechas</b>'];

  for (const [tag, dt] of [['Hoy', d0], ['Mañana', d1]]) {
    const wd = dt.getDay(); // 1 = lunes .. 5 = viernes
    const dayObj = wd >= 1 && wd <= 5 ? week.find(w => w.day === wd) : null;
    formatDaySlots(lines, `${tag} (${DAYS[wd]})`, dayObj, label);
  }

  const dates = (Array.isArray(courseInfo.dates) ? courseInfo.dates : []).slice(0, 6);
  if (dates.length) {
    lines.push('');
    lines.push('<b>Próximas fechas</b>');
    for (const e of dates) {
      const dayStr = new Date(e.at).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
      const timeStr = e.time ? `, ${e.time}` : '';
      const courseTag = e.course ? `[${esc(label(e.course))}] ` : '';
      lines.push(`• ${esc(dayStr + timeStr)} — ${courseTag}${esc(e.text)}`);
    }
  }
  return joinLimit(lines);
}

function formatEvaluationReply(courseInfo, query = '') {
  const evalMap = courseInfo && courseInfo.evaluation && typeof courseInfo.evaluation === 'object' ? courseInfo.evaluation : null;
  const ids = evalMap ? Object.keys(evalMap) : [];
  if (!ids.length) return 'Todavía no hay datos de evaluación cargados en "Mi curso".';
  const meta = (courseInfo && courseInfo.courses) || {};
  let list = ids.map(id => {
    const c = meta[id] || {};
    const name = c.name || c.short || id;
    const searchName = c.short && c.name ? `${c.short} ${c.name}` : name;
    return { id, name, short: c.short || '', searchName };
  });

  const q = norm(query);
  if (q) {
    const byName = matchCourses(list.map(c => ({ ...c, name: c.searchName })), query);
    const byId = new Set(byName.map(c => c.id));
    list = list.filter(c => byId.has(c.id));
    if (!list.length) return `No encuentro evaluación para "${esc(query.trim())}".`;
  }

  const detailed = Boolean(q) && list.length === 1;
  const lines = [detailed ? `<b>Evaluación — ${esc(list[0].name)}</b>` : '<b>Cómo se evalúan tus asignaturas</b>'];

  for (const c of list) {
    const ev = evalMap[c.id] || {};
    const parts = Array.isArray(ev.parts) ? ev.parts : [];
    const criteria = Array.isArray(ev.criteria) ? ev.criteria : [];
    const notes = Array.isArray(ev.notes) ? ev.notes : [];
    if (!detailed) {
      lines.push('');
      lines.push(`<b>${esc(c.name)}</b>`);
    }
    if (parts.length) {
      for (const p of parts) {
        const w = p.weight != null && p.weight !== '' ? `: <b>${esc(String(p.weight).includes('%') ? p.weight : `${p.weight} %`)}</b>` : '';
        const extra = detailed && p.text ? ` — ${esc(p.text)}` : (p.min ? ` (mín. ${esc(p.min)})` : '');
        lines.push(`• ${esc(p.name)}${w}${extra}`);
      }
    } else {
      lines.push('• Sin desglose de porcentajes.');
    }
    if (detailed && criteria.length) {
      for (const sec of criteria) {
        if (typeof sec === 'string') {
          lines.push(`• ${esc(sec)}`);
        } else if (sec && Array.isArray(sec.lines) && sec.lines.length) {
          lines.push('');
          lines.push(`<b>${esc(sec.title || 'Criterios de la guía')}</b>`);
          for (const line of sec.lines.slice(0, 8)) lines.push(`• ${esc(line)}`);
        }
      }
    }
    if (detailed && notes.length) {
      lines.push('');
      lines.push('<b>Notas</b>');
      for (const note of notes.slice(0, 6)) lines.push(`• ${esc(note)}`);
    }
  }
  if (!detailed) {
    lines.push('');
    lines.push('<i>Usa /evaluacion &lt;asignatura&gt; para ver los criterios y detalles.</i>');
  }
  return joinLimit(lines);
}

function fmtTime(iso, now) {
  if (!iso) return 'nunca';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'desconocida';
  const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date(now).toDateString()) return `hoy a las ${hm}`;
  return `${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} a las ${hm}`;
}

const formatInterval = min => (min >= 60 && min % 60 === 0 ? `${min / 60} hora${min === 60 ? '' : 's'}` : `${min} minutos`);
const formatHour = h => `${h}:00`;
const formatReminderHours = h => (h % 24 === 0 ? `${h / 24} día${h === 24 ? '' : 's'}` : `${h} hora${h === 1 ? '' : 's'}`);

function parseIntervalArg(arg) {
  const s = norm(arg);
  if (!s) return null;
  const m = s.match(/^(\d+)\s*(h|hora|horas|m|min|mins|minuto|minutos)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const min = m[2] && m[2].startsWith('h') ? n * 60 : n;
  return INTERVALS.includes(min) ? min : null;
}

function parseQuietArg(arg) {
  const s = norm(arg);
  if (!s) return null;
  if (/^(?:off|no|nunca|desactivar|quitar)$/.test(s)) return { off: true };
  const m = s.match(/^(?:de\s+)?(\d{1,2})(?::00)?\s*(?:a|-|hasta|\s)\s*(\d{1,2})(?::00)?$/);
  if (!m) return null;
  const from = Number(m[1]), to = Number(m[2]);
  if (from < 0 || from > 23 || to < 0 || to > 23 || from === to) return null;
  return { from, to };
}

function parseCourseToggleArg(arg) {
  const raw = String(arg || '').trim();
  if (!raw) return null;
  let m = raw.match(/^\+\s*(.+)$/);
  if (m) return { action: 'add', query: m[1].trim() };
  m = raw.match(/^-\s*(.+)$/);
  if (m) return { action: 'remove', query: m[1].trim() };
  const lower = norm(raw);
  m = lower.match(/^(activar|anadir|on|vigilar|desactivar|quitar|off|ignorar)\s+(.+)$/);
  if (!m) return null;
  const add = ['activar', 'anadir', 'on', 'vigilar'].includes(m[1]);
  const query = raw.replace(/^\S+\s+/, '').trim();
  return query ? { action: add ? 'add' : 'remove', query } : null;
}

function parseRemindersArg(arg) {
  const s = norm(arg);
  if (!s) return null;
  const wk = s.match(/^(?:semanal|resumen)\s+(\S+)$/);
  if (wk) {
    if (/^(?:on|si|activar|1)$/.test(wk[1])) return { weekly: true };
    if (/^(?:off|no|desactivar|0)$/.test(wk[1])) return { weekly: false };
    return null;
  }
  if (/^(?:off|no|ninguno|desactivar|quitar)$/.test(s)) return { reminders: [] };
  const tokens = s.replace(/\s+y\s+/g, ' ').split(/[\s,]+/).filter(Boolean);
  if (!tokens.length || tokens.length > 2) return null;
  const hours = [];
  for (const t of tokens) {
    const m = t.match(/^(\d+)(d|dia|dias|h|hora|horas)?$/);
    if (!m) return null;
    const n = Number(m[1]);
    const h = m[2] && m[2].startsWith('d') ? n * 24 : n;
    if (!REMINDER_HOURS.includes(h)) return null;
    hours.push(h);
  }
  const unique = [...new Set(hours)].sort((a, b) => b - a);
  return unique.length ? { reminders: unique } : null;
}

function formatCoursesReply(knownCourses, watchedIds) {
  const known = Array.isArray(knownCourses) ? knownCourses : [];
  if (!known.length) return 'Todavía no se han cargado las asignaturas del campus.';
  const watched = new Set((Array.isArray(watchedIds) ? watchedIds : []).map(String));
  const on = known.filter(c => c && watched.has(String(c.id)));
  const off = known.filter(c => c && !watched.has(String(c.id)));
  const lines = [`<b>Asignaturas (${on.length} vigilada${on.length === 1 ? '' : 's'})</b>`];
  for (const c of on) lines.push(`✅ ${esc(c.name)}`);
  if (off.length) {
    lines.push('');
    lines.push('<b>Desactivadas</b>');
    for (const c of off) lines.push(`⬜ ${esc(c.name)}`);
  }
  lines.push('');
  lines.push('<i>Usa /asignaturas +nombre o /asignaturas -nombre para activar o desactivar.</i>');
  return joinLimit(lines);
}

function formatRemindersReply(config) {
  const c = config || {};
  const rem = Array.isArray(c.reminders) ? c.reminders : [];
  const remText = rem.length ? rem.map(h => `${formatReminderHours(h)} antes`).join(' y ') : 'desactivados';
  const weeklyText = c.weeklySummary !== false ? 'activado (domingo tarde)' : 'desactivado';
  return [
    '<b>Recordatorios de entregas</b>',
    `• Avisos antes de vencer: <b>${esc(remText)}</b>`,
    `• Resumen semanal: <b>${esc(weeklyText)}</b>`,
    '',
    '<i>Cambiar avisos (hasta 2): /recordatorios 1d 2h o /recordatorios off</i>',
    '<i>Plazos válidos: 3d, 2d, 1d, 12h, 6h, 3h, 2h, 1h</i>',
    '<i>Resumen semanal: /recordatorios semanal on | off</i>',
  ].join('\n');
}

const LOG_LABELS = {
  ok: 'Bien',
  partial: 'Parcial',
  login: 'Sesión caducada',
  offline: 'Sin conexión',
  timeout: 'Tiempo agotado',
  error: 'Error',
};

function formatHistoryReply(checkLog, now, limit = 8) {
  const list = Array.isArray(checkLog) ? checkLog : [];
  if (!list.length) return 'Todavía no hay revisiones registradas.';
  const n = Math.max(1, Math.min(20, Number(limit) || 8));
  const slice = list.slice(0, n);
  const lines = [`<b>Últimas ${slice.length} revisiones</b>`];
  for (const e of slice) {
    if (!e) continue;
    const label = LOG_LABELS[e.status] || e.status || 'Desconocido';
    const secs = Number.isFinite(e.secs) ? ` (${e.secs} s)` : '';
    const manual = e.manual ? ' · a mano' : '';
    const detail = e.detail ? ` — ${esc(e.detail)}` : '';
    lines.push(`• ${esc(fmtTime(e.at, now))} — <b>${esc(label)}</b>${esc(secs)}${manual}${detail}`);
  }
  return joinLimit(lines);
}

function formatStatusReply(state, nextCheckAt, now) {
  const s = state || {};
  const c = s.config || {};
  const watched = Array.isArray(c.courses) ? c.courses.length : 0;
  const pending = Array.isArray(s.pending) ? s.pending.length : 0;
  const vig = s.running
    ? 'revisando ahora…'
    : (c.paused
      ? '<b>en pausa</b> (usa /reanudar para reactivarla)'
      : `en marcha (${watched} asignatura${watched === 1 ? '' : 's'})`);
  const quiet = c.quietFrom == null ? 'desactivado' : `de ${formatHour(c.quietFrom)} a ${formatHour(c.quietTo ?? 8)}`;
  const lines = [
    '<b>Estado de Vigía del Campus</b>',
    `• Sesión: ${s.needsLogin ? '<b>caducada</b> (abre la app y pulsa "Iniciar sesión")' : 'activa'}`,
    `• Vigilancia: ${vig}`,
    `• Intervalo: cada ${esc(formatInterval(c.intervalMin || 60))}`,
    `• Silencio: ${esc(quiet)}`,
    `• Última revisión: ${esc(fmtTime(s.lastCheck, now))}`,
    `• Próxima revisión: ${esc(c.paused ? 'pausada' : (nextCheckAt ? fmtTime(nextCheckAt, now) : 'pendiente'))}`,
  ];
  if (pending) lines.push(`• En espera por silencio: ${pending} aviso${pending === 1 ? '' : 's'}`);
  if (s.lastError) lines.push(`• Último aviso: ${esc(s.lastError)}`);
  if (s.update) lines.push(`• Versión nueva disponible: <b>${esc(s.update)}</b>`);
  return joinLimit(lines);
}

function formatHelpReply() {
  const lines = ['<b>Comandos de Vigía del Campus</b>'];
  for (const c of COMMANDS) lines.push(`/${c.command} — ${esc(c.description)}`);
  return lines.join('\n');
}

module.exports = {
  COMMANDS, INTERVALS, parseCommand, findPairChat, matchCourses,
  parseIntervalArg, parseQuietArg, parseCourseToggleArg, parseRemindersArg,
  formatInterval, formatHour, formatReminderHours,
  formatDeadlinesReply, formatGradesReply, formatEvaluationReply, formatScheduleReply, formatStatusReply,
  formatCoursesReply, formatRemindersReply, formatHistoryReply, formatHelpReply,
};

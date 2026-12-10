// Comandos interactivos del bot de Telegram (sin dependencias externas).
// Convierte comandos (/revisar, /entregas, /notas, /horario, /estado, /ayuda) en respuestas HTML seguras.
const { esc } = require('./diff');
const { whenText } = require('./deadlines');

const MAX_LEN = 3950; // margen por debajo del límite de 4000 caracteres de Telegram

const COMMANDS = [
  { command: 'revisar', description: 'Revisa el campus ahora (o una asignatura: /revisar redes)' },
  { command: 'entregas', description: 'Próximas entregas pendientes (opcional: /entregas redes)' },
  { command: 'notas', description: 'Calificaciones guardadas (opcional: /notas redes)' },
  { command: 'horario', description: 'Clases de hoy y mañana y próximas fechas' },
  { command: 'estado', description: 'Estado de la vigilancia y de la sesión' },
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
    const when = d.at ? whenText(d.at, now) : 'sin fecha';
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
function formatScheduleReply(courseInfo, now) {
  if (!courseInfo || !courseInfo.hasCalendar) return 'No hay horario ni fechas cargadas en "Mi curso".';
  const courses = courseInfo.courses || {};
  const label = id => (courses[id] && (courses[id].short || courses[id].name)) || String(id || '');
  const week = Array.isArray(courseInfo.week) ? courseInfo.week : [];
  const d0 = new Date(now);
  const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
  const lines = ['<b>Horario y próximas fechas</b>'];

  for (const [tag, dt] of [['Hoy', d0], ['Mañana', d1]]) {
    const wd = dt.getDay(); // 1 = lunes .. 5 = viernes
    const dayObj = wd >= 1 && wd <= 5 ? week.find(w => w.day === wd) : null;
    lines.push('');
    lines.push(`<b>${tag} (${DAYS[wd]})</b>`);
    if (!dayObj || !dayObj.slots.length) {
      lines.push('• Sin clases.');
    } else {
      for (const s of dayObj.slots) {
        const room = s.room ? ` · aula ${s.room}` : '';
        lines.push(`• ${esc(s.from)}–${esc(s.to)} ${esc(label(s.course))} (${esc(s.kind)}${esc(room)})`);
      }
    }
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

function fmtTime(iso, now) {
  if (!iso) return 'nunca';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'desconocida';
  const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date(now).toDateString()) return `hoy a las ${hm}`;
  return `${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} a las ${hm}`;
}

function formatStatusReply(state, nextCheckAt, now) {
  const s = state || {};
  const watched = (s.config && Array.isArray(s.config.courses) ? s.config.courses.length : 0);
  const pending = Array.isArray(s.pending) ? s.pending.length : 0;
  const lines = [
    '<b>Estado de Vigía del Campus</b>',
    `• Sesión: ${s.needsLogin ? '<b>caducada</b> (abre la app y pulsa "Iniciar sesión")' : 'activa'}`,
    `• Vigilancia: ${s.running ? 'revisando ahora…' : `en marcha (${watched} asignatura${watched === 1 ? '' : 's'})`}`,
    `• Última revisión: ${esc(fmtTime(s.lastCheck, now))}`,
    `• Próxima revisión: ${esc(nextCheckAt ? fmtTime(nextCheckAt, now) : 'pendiente')}`,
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
  COMMANDS, parseCommand, matchCourses,
  formatDeadlinesReply, formatGradesReply, formatScheduleReply, formatStatusReply, formatHelpReply,
};

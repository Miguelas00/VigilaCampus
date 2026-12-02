// Recordatorios de entregas: 1 día y 2 horas antes de que venza una tarea o un cuestionario.
const { isQuiet } = require('./quiet');

const HOUR = 3600000;
const REMINDERS = [['2h', 2 * HOUR], ['1d', 24 * HOUR]]; // del más urgente al menos

// De los eventos del calendario, solo las entregas de las asignaturas vigiladas.
// "Vencimiento de X" / "X is due" se queda en "X". path es la página de la tarea dentro del campus.
function pickDeadlines(events, courseIds, campus) {
  return events
    .filter(e => ['assign', 'quiz'].includes(e.module) && ['due', 'close'].includes(e.type) && courseIds.includes(e.courseId))
    .map(e => {
      let path = '';
      try { const u = new URL(e.url); if (u.origin === campus) path = u.pathname + u.search; } catch { /* sin enlace */ }
      const name = e.name.replace(/^Vencimiento de\s+/i, '').replace(/\s+is due$/i, '').trim();
      return { id: e.id, name, course: e.course, courseId: e.courseId, path, at: e.at, done: e.done };
    })
    .sort((a, b) => a.at - b.at);
}

// Entregas que ya se conocían y cuya fecha ha cambiado (solo las que siguen pendientes y sin vencer)
function dateChanges(old, fresh, now) {
  const before = new Map((old || []).map(d => [d.id, d.at]));
  return fresh.filter(d => before.has(d.id) && before.get(d.id) !== d.at && !d.done && d.at > now);
}

// Momento de enviar un recordatorio. Si cae en el horario de silencio, se adelanta a justo antes de que empiece.
function sendTime(at, offset, quietFrom, quietTo) {
  let t = at - offset;
  for (let i = 0; i < 24 && isQuiet(new Date(t).getHours(), quietFrom, quietTo); i++) {
    const d = new Date(t); d.setMinutes(0, 0, 0);
    t = d.getTime() - 60000; // último minuto de la hora anterior
  }
  return t;
}

// Recordatorios que tocan ahora. reminded: {id: ['1d', '2h']} con los ya enviados.
// De cada entrega sale solo el más urgente que toque, y los anteriores se dan por enviados
// (si faltan 2 horas, no se manda también el de 1 día).
function dueReminders(deadlines, reminded, now, quietFrom, quietTo) {
  const out = [];
  for (const d of deadlines) {
    if (d.done || d.at <= now) continue;
    const sent = reminded[d.id] || [];
    const due = REMINDERS.filter(([kind, offset]) => !sent.includes(kind) && sendTime(d.at, offset, quietFrom, quietTo) <= now);
    if (due.length) out.push({ deadline: d, kinds: due.map(r => r[0]) });
  }
  return out;
}

// "hoy a las 23:59", "mañana a las 9:00" o "el vie, 12 dic a las 23:14"
function whenText(at, now) {
  const d = new Date(at);
  const hour = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = x => new Date(x).toDateString();
  if (day(at) === day(now)) return `hoy a las ${hour}`;
  if (day(at) === day(now + 24 * HOUR)) return `mañana a las ${hour}`;
  return `el ${d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })} a las ${hour}`;
}

// Grupos con el mismo formato que las novedades ({id, course, changes}) para reutilizar los avisos con enlaces
function toGroups(items) {
  const groups = [];
  for (const { deadline: d, text } of items) {
    let g = groups.find(x => x.id === d.courseId);
    if (!g) groups.push(g = { id: d.courseId, course: d.course, changes: [] });
    g.changes.push({ text, ...(d.path && { path: d.path }) });
  }
  return groups;
}

module.exports = { pickDeadlines, dateChanges, sendTime, dueReminders, whenText, toGroups };

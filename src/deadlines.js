// Recordatorios de entregas: plazos configurables (por defecto 1 día y 2 horas antes de vencer).
const { isQuiet } = require('./quiet');

const HOUR = 3600000;
const QUIET_MARGIN = 15 * 60000; // margen antes del silencio para que el tick de 1 min no entre ya en silencio
const DEFAULT_REMINDERS = [24, 2];
const REMINDER_HOURS = [72, 48, 24, 12, 6, 3, 2, 1];

// Clave corta compatible con el estado guardado: 24 -> "1d", 72 -> "3d", 2 -> "2h"
const reminderKey = h => (h % 24 === 0 ? `${h / 24}d` : `${h}h`);
function reminderHoursFromKey(k) {
  const m = String(k || '').match(/^(\d+)([dh])$/);
  return m ? Number(m[1]) * (m[2] === 'd' ? 24 : 1) : Infinity;
}
// Los avisos de 3 horas o menos comprueban justo antes si la entrega ya se envió
const isUrgentReminder = k => reminderHoursFromKey(k) <= 3;

// De los eventos del calendario, solo las entregas de las asignaturas vigiladas.
// "Vencimiento de X" / "X is due" / "Cierre de X" se queda en "X". path es la página de la tarea dentro del campus.
function pickDeadlines(events, courseIds, campus) {
  return events
    .filter(e => ['assign', 'quiz'].includes(e.module) && ['due', 'close'].includes(e.type) && courseIds.includes(e.courseId))
    .map(e => {
      let path = '';
      try { const u = new URL(e.url); if (u.origin === campus) path = u.pathname + u.search; } catch { /* sin enlace */ }
      const name = e.name
        .replace(/^(Vencimiento|Cierre) de\s+/i, '')
        .replace(/\s+(is due|se cierra|closes)$/i, '')
        .trim();
      return { id: e.id, name, course: e.course, courseId: e.courseId, path, at: e.at, done: e.done };
    })
    .sort((a, b) => a.at - b.at);
}

// Entregas que ya se conocían y cuya fecha ha cambiado (solo las que siguen pendientes y sin vencer)
function dateChanges(old, fresh, now) {
  const before = new Map((old || []).map(d => [d.id, d.at]));
  return fresh.filter(d => before.has(d.id) && before.get(d.id) !== d.at && !d.done && d.at > now);
}

// Momento de enviar un recordatorio. Si cae en el horario de silencio, se adelanta 15 min antes de que empiece.
function sendTime(at, offset, quietFrom, quietTo) {
  let t = at - offset;
  for (let i = 0; i < 24 && isQuiet(new Date(t).getHours(), quietFrom, quietTo); i++) {
    const d = new Date(t); d.setMinutes(0, 0, 0);
    t = d.getTime() - QUIET_MARGIN;
  }
  return t;
}

// Recordatorios que tocan ahora. reminded: {id: ['1d', '2h']} con los ya enviados.
// De cada entrega sale solo el más urgente que toque, y los anteriores se dan por enviados
// (si faltan 2 horas, no se manda también el de 1 día). Tampoco se envía uno menos urgente que otro ya enviado.
function dueReminders(deadlines, reminded, now, quietFrom, quietTo, hoursList = DEFAULT_REMINDERS) {
  const list = [...new Set((hoursList || []).filter(h => Number.isFinite(h) && h > 0))].sort((a, b) => a - b);
  if (!list.length) return [];
  const out = [];
  for (const d of deadlines) {
    if (d.done || d.at <= now) continue;
    const sent = reminded[d.id] || [];
    const minSent = Math.min(Infinity, ...sent.map(reminderHoursFromKey));
    const due = list
      .filter(h => h < minSent && sendTime(d.at, h * HOUR, quietFrom, quietTo) <= now)
      .map(reminderKey);
    if (due.length) out.push({ deadline: d, kinds: due });
  }
  return out;
}

// "hoy a las 23:59", "mañana a las 9:00" o "el vie, 12 dic a las 23:14". Con now = null usa siempre fecha explícita.
function whenText(at, now) {
  const d = new Date(at);
  const hour = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (now != null) {
    const day = x => new Date(x).toDateString();
    const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
    if (day(at) === day(now)) return `hoy a las ${hour}`;
    if (day(at) === tomorrow.toDateString()) return `mañana a las ${hour}`;
  }
  return `el ${d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })} a las ${hour}`;
}

// Ventana del resumen semanal: domingo desde las 18:00, o lunes antes de las 15:00 (si el domingo estuvo apagado el PC).
// Devuelve { key, end }: key es la fecha del lunes ("2026-12-07") y end el final de esa semana (lunes siguiente 0:00).
function weeklyWindow(now) {
  const d = new Date(now);
  const day = d.getDay(), hour = d.getHours();
  let offset;
  if (day === 0 && hour >= 18) offset = 1;     // domingo tarde → lunes siguiente
  else if (day === 1 && hour < 15) offset = 0; // lunes mañana → hoy mismo
  else return null;
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
  const end = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 7).getTime();
  const key = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`;
  return { key, end };
}

// Entregas pendientes de la semana si aún no se envió el resumen de esta semana.
// Devuelve null si no toca, o { key, list } (ordenada por fecha; list puede estar vacía si no hay entregas).
function weeklySummary(deadlines, lastWeekly, now) {
  const w = weeklyWindow(now);
  if (!w || lastWeekly === w.key) return null;
  const list = deadlines.filter(d => !d.done && d.at > now && d.at < w.end).sort((a, b) => a.at - b.at);
  return { key: w.key, list };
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

module.exports = {
  pickDeadlines, dateChanges, sendTime, dueReminders, whenText, weeklySummary, toGroups,
  reminderKey, isUrgentReminder, DEFAULT_REMINDERS, REMINDER_HOURS,
};

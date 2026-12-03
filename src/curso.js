// "Mi curso": prepara para la ventana lo que hay en curso.json (horario, fechas y evaluación).
// curso.json (opcional, lo que cada uno quiera añadir): { title, updated, sources, courses: {id: {short, name}}, schedule: [{day 1-5, from, to, course, kind, room?}],
//   scheduleNote?, events: [{date "AAAA-MM-DD", time? "HH:MM", course?, kind, text, note?, warn?}], eventsNote?,
//   evaluation: {id: {parts: [{name, weight, min?, note?}], notes: [texto]}} }
// Con guía docente, de evaluation solo se usan las notas: las partes salen de la guía.

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const safeKey = k => typeof k === 'string' && !BAD_KEYS.has(k);

const at = (date, time) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = (typeof time === 'string' && /^\d{2}:\d{2}$/.test(time) ? time : '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
};

// Fechas desde hoy (las de hoy siguen aunque ya haya pasado la hora), en orden
function nextDates(events, now) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const start = today.getTime();
  return (Array.isArray(events) ? events : [])
    .filter(e => e && typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && typeof e.text === 'string' && e.text)
    .map(e => ({ ...e, at: at(e.date, e.time) }))
    .filter(e => e.at >= start)
    .sort((a, b) => a.at - b.at);
}

// Horario por días (1 = lunes … 5 = viernes), cada día por hora
function weekSchedule(schedule) {
  const days = [1, 2, 3, 4, 5].map(day => ({ day, slots: [] }));
  for (const s of Array.isArray(schedule) ? schedule : []) {
    if (s && days[s.day - 1] && typeof s.from === 'string' && typeof s.to === 'string') days[s.day - 1].slots.push(s);
  }
  for (const d of days) d.slots.sort((a, b) => a.from.localeCompare(b.from));
  return days;
}

// Evaluación: de las guías docentes (src/guias.js) si las hay, con las notas de curso.json debajo (cambios que
// han avisado los profesores). Sin guías (sin conexión la primera vez), la de curso.json.
function evaluationView(manual, guides) {
  const safeManual = Object.create(null);
  if (manual && typeof manual === 'object') {
    for (const [id, v] of Object.entries(manual)) if (safeKey(id) && v && typeof v === 'object') safeManual[id] = v;
  }
  const ids = Object.keys(guides).filter(safeKey);
  if (!ids.length) return { ...safeManual };
  const out = Object.create(null);
  for (const id of ids) {
    const g = guides[id];
    if (!g || typeof g !== 'object') continue;
    out[id] = {
      parts: (g.parts || []).map(p => ({ name: p.name, weight: p.weight, text: p.text })),
      criteria: g.criteria || [], notes: (safeManual[id] && Array.isArray(safeManual[id].notes) && safeManual[id].notes) || [],
      guide: { year: g.year, fetchedAt: g.fetchedAt },
    };
  }
  return { ...out };
}

// Fechas de la Escuela y las de curso.json juntas. Si curso.json tiene una del mismo día, tipo y asignatura (o de
// todo el grado), por ejemplo el examen con lo que ha dicho el profesor, se queda la de curso.json.
function mergeEvents(school, own) {
  const key = e => `${e.course || ''}|${e.date}|${e.kind}`;
  const ownList = Array.isArray(own) ? own : [];
  const mine = new Set(ownList.filter(e => e && e.date).map(key));
  return (Array.isArray(school) ? school : []).filter(e => e && !mine.has(key(e))).concat(ownList);
}

// guides: state.guides; school: lo de la Escuela para las vigiladas (src/escuela.js, schoolCourse).
// curso.json manda sobre lo de la Escuela: sus nombres cortos, su horario (si tiene) y sus fechas.
// Sin horario ni fechas, "Mi curso" sale solo con la evaluación (hasCalendar = false).
function courseView(data, now, guides = {}, school = null) {
  if (!data || typeof data !== 'object') data = null;
  if (!data && !school && !Object.keys(guides || {}).length) return null;
  const d = data || {}, sc = school || {};
  const courses = Object.create(null);
  for (const [id, g] of Object.entries(guides || {})) if (safeKey(id) && g) courses[id] = { name: g.name };
  for (const [id, c] of Object.entries(sc.courses || {})) if (safeKey(id) && c && typeof c === 'object') courses[id] = { ...c };
  for (const [id, c] of Object.entries(d.courses || {})) if (safeKey(id) && c && typeof c === 'object') courses[id] = { ...courses[id], ...c };
  const ownSchedule = Array.isArray(d.schedule) && d.schedule.length;
  return {
    hasCalendar: !!(data || school), title: typeof d.title === 'string' && d.title ? d.title : 'Mi curso', updated: d.updated || sc.updated,
    sources: [d.sources, school && sc.sources && `Horario y exámenes: ${sc.sources}`].filter(Boolean).join(' '),
    courses: { ...courses }, scheduleNote: d.scheduleNote || sc.scheduleNote, eventsNote: d.eventsNote,
    week: weekSchedule(ownSchedule ? d.schedule : sc.schedule), dates: nextDates(mergeEvents(sc.events, d.events), now),
    evaluation: evaluationView(d.evaluation || {}, guides || {}),
  };
}

module.exports = { nextDates, weekSchedule, courseView };

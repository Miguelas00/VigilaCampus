// "Mi curso": prepara para la ventana lo que hay en curso.json (horario, fechas y evaluación).
// curso.json (opcional, lo que cada uno quiera añadir): { title, updated, sources, courses: {id: {short, name}}, schedule: [{day 1-5, from, to, course, kind, room?}],
//   scheduleNote?, events: [{date "AAAA-MM-DD", time? "HH:MM", course?, kind, text, note?, warn?}], eventsNote?,
//   evaluation: {id: {parts: [{name, weight, min?, note?}], notes: [texto]}} }
// Con guía docente, de evaluation solo se usan las notas: las partes salen de la guía.

const at = (date, time) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = (time || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
};

// Fechas desde hoy (las de hoy siguen aunque ya haya pasado la hora), en orden
function nextDates(events, now) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  return (events || [])
    .filter(e => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.text)
    .map(e => ({ ...e, at: at(e.date, e.time) }))
    .filter(e => e.at >= today.getTime())
    .sort((a, b) => a.at - b.at);
}

// Horario por días (1 = lunes … 5 = viernes), cada día por hora
function weekSchedule(schedule) {
  const days = [1, 2, 3, 4, 5].map(day => ({ day, slots: [] }));
  for (const s of schedule || []) if (s && days[s.day - 1]) days[s.day - 1].slots.push(s);
  for (const d of days) d.slots.sort((a, b) => a.from.localeCompare(b.from));
  return days;
}

// Evaluación: de las guías docentes (src/guias.js) si las hay, con las notas de curso.json debajo (cambios que
// han avisado los profesores). Sin guías (sin conexión la primera vez), la de curso.json.
function evaluationView(manual, guides) {
  const ids = Object.keys(guides);
  if (!ids.length) return manual;
  const out = {};
  for (const id of ids) {
    const g = guides[id];
    out[id] = {
      parts: (g.parts || []).map(p => ({ name: p.name, weight: p.weight, text: p.text })),
      criteria: g.criteria || [], notes: (manual[id] && manual[id].notes) || [], guide: { year: g.year, fetchedAt: g.fetchedAt },
    };
  }
  return out;
}

// Fechas de la Escuela y las de curso.json juntas. Si curso.json tiene una del mismo día, tipo y asignatura (o de
// todo el grado), por ejemplo el examen con lo que ha dicho el profesor, se queda la de curso.json.
function mergeEvents(school, own) {
  const key = e => `${e.course || ''}|${e.date}|${e.kind}`;
  const mine = new Set((own || []).filter(e => e && e.date).map(key));
  return (school || []).filter(e => !mine.has(key(e))).concat(own || []);
}

// guides: state.guides; school: lo de la Escuela para las vigiladas (src/escuela.js, schoolCourse).
// curso.json manda sobre lo de la Escuela: sus nombres cortos, su horario (si tiene) y sus fechas.
// Sin horario ni fechas, "Mi curso" sale solo con la evaluación (hasCalendar = false).
function courseView(data, now, guides = {}, school = null) {
  if (!data || typeof data !== 'object') data = null;
  if (!data && !school && !Object.keys(guides || {}).length) return null;
  const d = data || {}, sc = school || {};
  const courses = {};
  for (const [id, g] of Object.entries(guides || {})) courses[id] = { name: g.name };
  Object.assign(courses, sc.courses);
  for (const [id, c] of Object.entries(d.courses || {})) courses[id] = { ...courses[id], ...c };
  const ownSchedule = Array.isArray(d.schedule) && d.schedule.length;
  return {
    hasCalendar: !!(data || school), title: d.title || 'Mi curso', updated: d.updated || sc.updated,
    sources: [d.sources, school && sc.sources && `Horario y exámenes: ${sc.sources}`].filter(Boolean).join(' '),
    courses, scheduleNote: d.scheduleNote || sc.scheduleNote, eventsNote: d.eventsNote,
    week: weekSchedule(ownSchedule ? d.schedule : sc.schedule), dates: nextDates(mergeEvents(sc.events, d.events), now),
    evaluation: evaluationView(d.evaluation || {}, guides || {}),
  };
}

module.exports = { nextDates, weekSchedule, courseView };

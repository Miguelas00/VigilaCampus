// Datos de la Escuela para "Mi curso": horario y exámenes de todo el grado, en datos/gitt-cuenca-<curso>.json del
// repositorio (sacados de la planificación académica que publica la Escuela). La app lo descarga una vez al día y
// cada uno ve solo sus asignaturas vigiladas. Así no hace falta preparar curso.json a mano.
// Esquema: { title, plan, year, updated, source, scheduleNote?, semesters: [{n, from, to}],
//   subjects: {código: {short, name, year, semester}}, schedule: {n: [{day, from, to, code, kind}]},
//   events: [{date, time?, code?, kind, text}] } (los eventos sin código son de todo el grado).

const schoolUrl = year => `https://raw.githubusercontent.com/Miguelas00/VigilaCampus/main/datos/gitt-cuenca-${year}.json`;

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/, CODE = /^\d{5}$/;
const str = (v, max = 300) => typeof v === 'string' && v.length <= max;
const text = v => (str(v) ? v : undefined);

// Comprueba la forma y se queda solo con lo que está bien escrito (viene de internet)
function validSchool(d) {
  if (!d || typeof d !== 'object' || !d.subjects || typeof d.subjects !== 'object') return null;
  const subjects = {};
  for (const [code, s] of Object.entries(d.subjects)) {
    if (CODE.test(code) && s && str(s.short, 12) && str(s.name)) subjects[code] = { short: s.short, name: s.name };
  }
  const semesters = (Array.isArray(d.semesters) ? d.semesters : [])
    .filter(s => s && [1, 2].includes(s.n) && DATE.test(s.from) && DATE.test(s.to))
    .map(s => ({ n: s.n, from: s.from, to: s.to }));
  const schedule = {};
  for (const n of ['1', '2']) {
    schedule[n] = (Array.isArray(d.schedule && d.schedule[n]) ? d.schedule[n] : [])
      .filter(s => s && [1, 2, 3, 4, 5].includes(s.day) && TIME.test(s.from) && TIME.test(s.to) && subjects[s.code] && str(s.kind, 40))
      .map(s => ({ day: s.day, from: s.from, to: s.to, code: s.code, kind: s.kind }));
  }
  const events = (Array.isArray(d.events) ? d.events : [])
    .filter(e => e && DATE.test(e.date) && (e.time === undefined || TIME.test(e.time)) && (e.code === undefined || subjects[e.code])
      && str(e.kind, 20) && str(e.text))
    .map(e => ({ date: e.date, time: e.time, code: e.code, kind: e.kind, text: e.text }));
  return { title: text(d.title), year: text(d.year), updated: DATE.test(d.updated) ? d.updated : undefined, source: text(d.source),
    scheduleNote: text(d.scheduleNote), semesters, subjects, schedule, events };
}

// Semestre de hoy: el que contiene la fecha; antes del primero, el primero; después del último, el último
function semesterOf(school, now) {
  const t = new Date(now);
  const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const sems = school.semesters.slice().sort((a, b) => a.from.localeCompare(b.from));
  if (!sems.length) return null;
  return (sems.find(s => s.from <= today && today <= s.to) || (today < sems[0].from ? sems[0] : sems[sems.length - 1])).n;
}

// codes: {id del campus: código} de las asignaturas vigiladas de ese curso. Devuelve lo mismo que curso.json
// (courses, schedule y events con el id del campus) para mezclarlo en courseView.
function schoolCourse(school, codes, now) {
  if (!school) return null;
  const byCode = {};
  for (const [id, code] of Object.entries(codes || {})) if (school.subjects[code]) byCode[code] = id;
  const ids = Object.values(byCode);
  if (!ids.length) return null;
  const courses = {};
  for (const [code, id] of Object.entries(byCode)) courses[id] = { ...school.subjects[code] };
  const sem = semesterOf(school, now);
  const schedule = ((sem && school.schedule[sem]) || []).filter(s => byCode[s.code])
    .map(({ code, ...s }) => ({ ...s, course: byCode[code] }));
  const events = school.events.filter(e => !e.code || byCode[e.code])
    .map(({ code, ...e }) => (code ? { ...e, course: byCode[code] } : e));
  return { title: school.title, updated: school.updated, sources: school.source, scheduleNote: school.scheduleNote,
    courses, schedule, events };
}

module.exports = { schoolUrl, validSchool, semesterOf, schoolCourse };

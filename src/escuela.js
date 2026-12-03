// Datos de la Escuela para "Mi curso": horario y exámenes de todo el grado, en datos/gitt-cuenca-<curso>.json del
// repositorio (sacados de la planificación académica que publica la Escuela). La app lo descarga una vez al día y
// cada uno ve solo sus asignaturas vigiladas. Así no hace falta preparar curso.json a mano.
// Esquema: { title, plan, year, updated, source, scheduleNote?, semesters: [{n, from, to}],
//   subjects: {código: {short, name, year, semester}}, schedule: {n: [{day, from, to, code, kind}]},
//   events: [{date, time?, code?, kind, text}] } (los eventos sin código son de todo el grado).

const schoolUrl = year => `https://raw.githubusercontent.com/Miguelas00/VigilaCampus/main/datos/gitt-cuenca-${year}.json`;

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/, CODE = /^\d{5}$/;
const EVENT_KINDS = new Set(['examen', 'festivo', 'clase', 'evaluacion', '']);
const MAX_SUBJECTS = 200, MAX_SLOTS = 500, MAX_EVENTS = 500;
const str = (v, max = 300) => typeof v === 'string' && v.length <= max;
const text = v => (str(v) ? v : undefined);

// Comprueba la forma y se queda solo con lo que está bien escrito (viene de internet)
function validSchool(d) {
  if (!d || typeof d !== 'object' || !d.subjects || typeof d.subjects !== 'object') return null;
  const subjects = Object.create(null);
  let count = 0;
  for (const [code, s] of Object.entries(d.subjects)) {
    if (count >= MAX_SUBJECTS) break;
    if (CODE.test(code) && s && str(s.short, 12) && str(s.name)) {
      subjects[code] = { short: s.short, name: s.name };
      count++;
    }
  }
  const hasSubject = code => typeof code === 'string' && CODE.test(code) && Object.hasOwn(subjects, code);
  const semesters = (Array.isArray(d.semesters) ? d.semesters : [])
    .filter(s => s && [1, 2].includes(s.n) && DATE.test(s.from) && DATE.test(s.to))
    .slice(0, 4)
    .map(s => ({ n: s.n, from: s.from, to: s.to }));
  const schedule = {};
  for (const n of ['1', '2']) {
    schedule[n] = (Array.isArray(d.schedule && d.schedule[n]) ? d.schedule[n] : [])
      .filter(s => s && [1, 2, 3, 4, 5].includes(s.day) && TIME.test(s.from) && TIME.test(s.to) && hasSubject(s.code) && str(s.kind, 40))
      .slice(0, MAX_SLOTS)
      .map(s => ({ day: s.day, from: s.from, to: s.to, code: s.code, kind: s.kind }));
  }
  const events = (Array.isArray(d.events) ? d.events : [])
    .filter(e => e && DATE.test(e.date) && (e.time === undefined || TIME.test(e.time)) && (e.code === undefined || hasSubject(e.code))
      && typeof e.kind === 'string' && EVENT_KINDS.has(e.kind) && str(e.text))
    .slice(0, MAX_EVENTS)
    .map(e => ({ date: e.date, time: e.time, code: e.code, kind: e.kind, text: e.text }));
  return { title: text(d.title), year: text(d.year), updated: DATE.test(d.updated) ? d.updated : undefined, source: text(d.source),
    scheduleNote: text(d.scheduleNote), semesters, subjects: { ...subjects }, schedule, events };
}

// Semestre de hoy: el que contiene la fecha; antes del primero, el primero; después del último, el último
function semesterOf(school, now) {
  const sems = (Array.isArray(school && school.semesters) ? school.semesters : []).slice().sort((a, b) => a.from.localeCompare(b.from));
  if (!sems.length) return null;
  const t = new Date(now);
  const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  return (sems.find(s => s.from <= today && today <= s.to) || (today < sems[0].from ? sems[0] : sems[sems.length - 1])).n;
}

// codes: {id del campus: código} de las asignaturas vigiladas de ese curso. Devuelve lo mismo que curso.json
// (courses, schedule y events con el id del campus) para mezclarlo en courseView.
function schoolCourse(school, codes, now) {
  if (!school || !school.subjects || typeof school.subjects !== 'object') return null;
  const byCode = Object.create(null);
  for (const [id, code] of Object.entries(codes || {})) {
    if (typeof code === 'string' && CODE.test(code) && Object.hasOwn(school.subjects, code)) byCode[code] = id;
  }
  const entries = Object.entries(byCode);
  if (!entries.length) return null;
  const courses = {};
  for (const [code, id] of entries) courses[id] = { ...school.subjects[code] };
  const sem = semesterOf(school, now);
  const hasCode = code => typeof code === 'string' && CODE.test(code) && Object.hasOwn(byCode, code);
  const schedule = ((sem && school.schedule && school.schedule[sem]) || []).filter(s => s && hasCode(s.code))
    .map(({ code, ...s }) => ({ ...s, course: byCode[code] }));
  const events = (school.events || []).filter(e => e && (!e.code || hasCode(e.code)))
    .map(({ code, ...e }) => (code ? { ...e, course: byCode[code] } : e));
  return { title: school.title, updated: school.updated, sources: school.source, scheduleNote: school.scheduleNote,
    courses, schedule, events };
}

module.exports = { schoolUrl, validSchool, semesterOf, schoolCourse };

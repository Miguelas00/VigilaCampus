const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { validSchool, semesterOf, schoolCourse } = require('../src/escuela');
const { courseView } = require('../src/curso');

const RAW = {
  title: 'GITT', year: '2026-27', updated: '2026-10-14', source: 'Planificación',
  semesters: [{ n: 1, from: '2026-09-01', to: '2027-01-31' }, { n: 2, from: '2027-02-01', to: '2027-08-31' }],
  subjects: { 59650: { short: 'TCM', name: 'Teoría de la Comunicación' }, 59654: { short: 'INT', name: 'Infraestructuras' },
    59600: { short: 'FM1', name: 'Matemáticas I' }, bad: { short: 'X', name: 'Y' } },
  schedule: {
    1: [{ day: 1, from: '10:30', to: '12:00', code: '59650', kind: 'Teoría' }, { day: 1, from: '09:00', to: '10:30', code: '59600', kind: 'Teoría' },
      { day: 9, from: '09:00', to: '10:00', code: '59650', kind: 'Teoría' }, { day: 2, from: '<b>', to: '10:00', code: '59650', kind: 'Teoría' }],
    2: [{ day: 3, from: '09:00', to: '10:30', code: '59654', kind: 'Laboratorio' }],
  },
  events: [
    { date: '2027-01-14', time: '09:00', code: '59650', kind: 'examen', text: 'Examen (convocatoria ordinaria)' },
    { date: '2027-01-12', time: '09:00', code: '59600', kind: 'examen', text: 'Examen de otra' },
    { date: '2026-12-24', kind: 'festivo', text: 'Navidad' },
    { date: 'mañana', kind: 'festivo', text: 'Mal escrita' },
    { date: '2027-01-15', code: '00000', kind: 'examen', text: 'Código que no existe' },
  ],
};
const dec = new Date(2026, 11, 9, 15, 0).getTime();
const feb = new Date(2027, 1, 3, 10, 0).getTime();

test('validSchool se queda solo con lo bien escrito', () => {
  const s = validSchool(RAW);
  assert.deepStrictEqual(Object.keys(s.subjects).sort(), ['59600', '59650', '59654']);
  assert.strictEqual(s.schedule[1].length, 2);
  assert.strictEqual(s.events.length, 3);
  assert.strictEqual(validSchool(null), null);
  assert.strictEqual(validSchool({ title: 'sin asignaturas' }), null);
});

test('semestre de hoy, y antes o después del curso el más cercano', () => {
  const s = validSchool(RAW);
  assert.strictEqual(semesterOf(s, dec), 1);
  assert.strictEqual(semesterOf(s, feb), 2);
  assert.strictEqual(semesterOf(s, new Date(2026, 7, 1).getTime()), 1);
  assert.strictEqual(semesterOf(s, new Date(2027, 8, 10).getTime()), 2);
});

test('cada uno ve solo sus asignaturas, con el id del campus, y el horario del semestre de hoy', () => {
  const s = validSchool(RAW);
  const codes = { 20580: '59650', 24344: '59654' };
  const v = schoolCourse(s, codes, dec);
  assert.deepStrictEqual(v.schedule, [{ day: 1, from: '10:30', to: '12:00', kind: 'Teoría', course: '20580' }]);
  assert.deepStrictEqual(v.events.map(e => e.text), ['Examen (convocatoria ordinaria)', 'Navidad']);
  assert.strictEqual(v.events[0].course, '20580');
  assert.strictEqual(v.courses[24344].short, 'INT');
  assert.deepStrictEqual(schoolCourse(s, codes, feb).schedule.map(x => x.course), ['24344']);
  assert.strictEqual(schoolCourse(s, {}, dec), null);
  assert.strictEqual(schoolCourse(null, codes, dec), null);
});

test('curso.json manda: nombres cortos, horario propio y su fecha del mismo examen', () => {
  const school = schoolCourse(validSchool(RAW), { 20580: '59650' }, dec);
  const own = { courses: { 20580: { short: 'TC' } },
    events: [{ date: '2027-01-14', time: '09:00', course: '20580', kind: 'examen', text: 'Examen final, de 9:00 a 11:00' },
      { date: '2026-12-15', course: '20580', kind: 'examen', text: 'Examen de la Práctica 4' }] };
  const v = courseView(own, dec, {}, school);
  assert.strictEqual(v.hasCalendar, true);
  assert.strictEqual(v.courses[20580].short, 'TC');
  assert.strictEqual(v.courses[20580].name, 'Teoría de la Comunicación');
  assert.deepStrictEqual(v.dates.map(e => e.text), ['Examen de la Práctica 4', 'Navidad', 'Examen final, de 9:00 a 11:00']);
  assert.strictEqual(v.week[0].slots.length, 1); // sin horario propio, el de la Escuela
  const withOwn = courseView({ schedule: [{ day: 2, from: '09:00', to: '10:00', course: '20580', kind: 'Teoría' }] }, dec, {}, school);
  assert.deepStrictEqual(withOwn.week.map(d => d.slots.length), [0, 1, 0, 0, 0]);
  // Solo con la Escuela (sin curso.json)
  const only = courseView(null, dec, {}, school);
  assert.strictEqual(only.title, 'Mi curso');
  assert.strictEqual(only.dates.length, 2);
});

test('el archivo del repositorio es válido y no pierde nada al comprobarlo', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'datos', 'gitt-cuenca-2026-27.json'), 'utf8'));
  const s = validSchool(raw);
  assert.strictEqual(Object.keys(s.subjects).length, Object.keys(raw.subjects).length);
  assert.strictEqual(s.schedule[1].length, raw.schedule[1].length);
  assert.strictEqual(s.schedule[2].length, raw.schedule[2].length);
  assert.strictEqual(s.events.length, raw.events.length);
  // Cada asignatura con horario tiene sus dos exámenes (ordinaria y extraordinaria)
  for (const code of Object.keys(raw.subjects)) assert.strictEqual(s.events.filter(e => e.code === code).length, 2, code);
});

test('validSchool y schoolCourse rechazan claves de prototipo, kind no permitido y acotan entradas', () => {
  const malicious = JSON.parse(JSON.stringify(RAW));
  malicious.subjects['__proto__'] = { short: 'P', name: 'Proto' };
  malicious.schedule['1'].push(
    { day: 1, from: '08:00', to: '09:00', code: 'toString', kind: 'Teoría' },
    { day: 1, from: '08:00', to: '09:00', code: 'constructor', kind: 'Teoría' },
    { day: 1, from: '08:00', to: '09:00', code: '__proto__', kind: 'Teoría' },
  );
  malicious.events.push(
    { date: '2027-01-16', code: 'toString', kind: 'examen', text: 'Falso' },
    { date: '2027-01-17', code: '59650', kind: 'script', text: 'Kind no válido' },
  );
  const s = validSchool(malicious);
  assert.strictEqual(s.schedule[1].length, 2);
  assert.strictEqual(s.events.length, 3);
  const sc = schoolCourse(s, { 20580: '59650', 999: 'toString' }, dec);
  assert.deepStrictEqual(Object.keys(sc.courses), ['20580']);
  // Límite de eventos
  const big = { ...RAW, events: Array.from({ length: 600 }, () => ({ date: '2027-01-14', kind: 'festivo', text: 'X' })) };
  assert.strictEqual(validSchool(big).events.length, 500);
});

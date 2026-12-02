const test = require('node:test');
const assert = require('node:assert');
const { nextDates, weekSchedule, courseView } = require('../src/curso');

const now = new Date(2026, 11, 9, 15, 0).getTime(); // miércoles 9 dic 2026, 15:00

test('próximas fechas: desde hoy (aunque ya haya pasado la hora), en orden, sin las mal escritas', () => {
  const events = [
    { date: '2026-12-15', time: '12:30', text: 'Examen P4' },
    { date: '2026-12-09', time: '08:00', text: 'Entrega de hoy' },
    { date: '2026-12-08', text: 'Festivo' },
    { date: '2026-12-15', time: '09:00', text: 'Antes, el mismo día' },
    { date: '15/12/2026', text: 'Mal escrita' },
    { date: '2026-12-20' },
  ];
  assert.deepStrictEqual(nextDates(events, now).map(e => e.text), ['Entrega de hoy', 'Antes, el mismo día', 'Examen P4']);
  assert.strictEqual(nextDates(events, now)[2].at, new Date(2026, 11, 15, 12, 30).getTime());
  assert.deepStrictEqual(nextDates(undefined, now), []);
});

test('horario por días de lunes a viernes, cada día por hora', () => {
  const week = weekSchedule([
    { day: 1, from: '10:30', to: '12:00', course: 'A' },
    { day: 1, from: '09:00', to: '10:30', course: 'B' },
    { day: 5, from: '12:30', to: '14:00', course: 'C' },
    { day: 7, from: '09:00', to: '10:00', course: 'D' }, // fin de semana: no se muestra
  ]);
  assert.strictEqual(week.length, 5);
  assert.deepStrictEqual(week[0].slots.map(s => s.course), ['B', 'A']);
  assert.deepStrictEqual(week[4].slots.map(s => s.course), ['C']);
  assert.deepStrictEqual(week.slice(1, 4).map(d => d.slots.length), [0, 0, 0]);
});

test('sin curso.json ni guías no hay panel', () => {
  assert.strictEqual(courseView(null, now), null);
  assert.strictEqual(courseView(null, now, {}), null);
  assert.strictEqual(courseView({}, now).title, 'Mi curso');
});

const GUIDES = { 20580: { code: '59650', year: '2026-27', name: 'Teoría de la Comunicación', fetchedAt: '2026-12-02T21:00:00.000Z',
  parts: [{ name: 'Prueba final', weight: 60, text: 'Escrita.' }], criteria: [{ title: 'Para aprobar', lines: ['Nota 4'] }] } };

test('la evaluación sale de la guía, con las notas de curso.json debajo', () => {
  const data = { courses: { 20580: { short: 'TC', name: 'Teoría de la Comunicación' } },
    evaluation: { 20580: { parts: [{ name: 'A mano', weight: 50 }], notes: ['Cambio del profesor'] }, 99: { parts: [], notes: [] } } };
  const v = courseView(data, now, GUIDES);
  assert.deepStrictEqual(Object.keys(v.evaluation), ['20580']); // solo las que tienen guía
  assert.deepStrictEqual(v.evaluation[20580].parts, [{ name: 'Prueba final', weight: 60, text: 'Escrita.' }]);
  assert.deepStrictEqual(v.evaluation[20580].notes, ['Cambio del profesor']);
  assert.strictEqual(v.evaluation[20580].guide.year, '2026-27');
  assert.strictEqual(v.courses[20580].short, 'TC');
  assert.strictEqual(v.hasCalendar, true);
  // Sin guías, la de curso.json
  assert.strictEqual(courseView(data, now, {}).evaluation[20580].parts[0].name, 'A mano');
});

test('sin curso.json, "Mi curso" solo con la evaluación de las guías', () => {
  const v = courseView(null, now, GUIDES);
  assert.strictEqual(v.hasCalendar, false);
  assert.strictEqual(v.courses[20580].name, 'Teoría de la Comunicación');
  assert.deepStrictEqual(v.dates, []);
});

test('ignora claves peligrosas y tipos malformados en curso.json', () => {
  const dirty = JSON.parse('{"courses":{"__proto__":{"short":"X"},"constructor":{"short":"Y"},"20580":{"short":"TC"}},"schedule":[{"day":1,"from":123,"to":"10:00","course":"A"},{"day":1,"from":"09:00","to":"10:00","course":"B"}],"events":[{"date":"2026-12-15","time":99,"text":"Valida"},{"date":"2026-12-16","text":123}],"evaluation":{"__proto__":{"notes":["x"]}}}');
  const v = courseView(dirty, now, {});
  assert.strictEqual(({}).short, undefined);
  assert.deepStrictEqual(Object.keys(v.courses), ['20580']);
  assert.deepStrictEqual(Object.keys(v.evaluation), []);
  assert.strictEqual(v.week[0].slots.length, 1);
  assert.strictEqual(v.week[0].slots[0].course, 'B');
  assert.deepStrictEqual(v.dates.map(e => e.text), ['Valida']);
});

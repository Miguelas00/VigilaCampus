const test = require('node:test');
const assert = require('node:assert');
const { pickDeadlines, dateChanges, sendTime, dueReminders, whenText, toGroups } = require('../src/deadlines');

const CAMPUS = 'https://campusvirtual.uclm.es';
const H = 3600000;
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(); // diciembre de 2026, hora local

// Como los devuelve upcomingEvents (vistos en el calendario real)
const ev = (o) => ({ id: '1', name: 'Vencimiento de Práctica 4', type: 'due', module: 'assign', at: at(12, 23, 14),
  courseId: '22484', course: 'REDES DE COMUNICACIONES I 26-27', url: `${CAMPUS}/mod/assign/view.php?id=1329706`, done: false, ...o });

test('solo entregas de las asignaturas vigiladas, con nombre limpio y enlace', () => {
  const list = pickDeadlines([
    ev({ id: '2', at: at(14, 23, 59) }),
    ev({ id: '1' }),
    ev({ id: '3', type: 'attendance', module: 'attendance', name: 'Asistencia a clase de teoría' }),
    ev({ id: '4', courseId: '999' }),
    ev({ id: '5', name: 'Quiz 1 is due', module: 'quiz', type: 'close' }),
    ev({ id: '6', url: 'https://otra-web.com/mod/assign/view.php?id=1' }),
  ], ['22484'], CAMPUS);
  assert.deepStrictEqual(list.map(d => d.id), ['1', '5', '6', '2']); // ordenadas por fecha
  assert.strictEqual(list[0].name, 'Práctica 4');
  assert.strictEqual(list[0].path, '/mod/assign/view.php?id=1329706');
  assert.strictEqual(list[1].name, 'Quiz 1');
  assert.strictEqual(list[2].path, ''); // enlace de otra web: sin enlace
});

test('cambio de fecha: solo de lo ya conocido, pendiente y sin vencer', () => {
  const now = at(2, 12);
  const old = [{ id: '1', at: at(12, 23) }, { id: '2', at: at(5, 23) }, { id: '3', at: at(6, 23) }];
  const fresh = [{ id: '1', at: at(13, 23), done: false }, { id: '2', at: at(5, 23), done: false },
    { id: '3', at: at(7, 23), done: true }, { id: '4', at: at(9, 23), done: false }];
  assert.deepStrictEqual(dateChanges(old, fresh, now).map(d => d.id), ['1']);
  assert.deepStrictEqual(dateChanges([], fresh, now), []);
});

test('el recordatorio se adelanta a antes del silencio', () => {
  assert.strictEqual(sendTime(at(5, 23, 59), 2 * H, 0, 8), at(5, 21, 59)); // fuera del silencio: sin cambios
  assert.strictEqual(sendTime(at(5, 9), 2 * H, 0, 8), at(4, 23, 59));      // a las 7:00 sería silencio
  assert.strictEqual(sendTime(at(5, 9), 2 * H, null, 8), at(5, 7));        // sin silencio
  assert.strictEqual(sendTime(at(6, 1), 24 * H, 23, 7), at(4, 22, 59));    // silencio que pasa por medianoche
});

test('recordatorios de 1 día y de 2 horas', () => {
  const d = { id: '1', at: at(12, 23, 14), done: false };
  const due = now => dueReminders([d], {}, now, 0, 8).map(r => r.kinds);
  assert.deepStrictEqual(due(at(11, 22)), []);            // faltan más de 24 h
  assert.deepStrictEqual(due(at(11, 23, 14)), [['1d']]);
  assert.deepStrictEqual(due(at(12, 21, 14)), [['2h', '1d']]); // si no salió el de 1 día, sale solo uno
  assert.deepStrictEqual(dueReminders([d], { 1: ['1d'] }, at(12, 20), 0, 8), []);
  assert.deepStrictEqual(dueReminders([d], { 1: ['1d'] }, at(12, 21, 20), 0, 8).map(r => r.kinds), [['2h']]);
  assert.deepStrictEqual(dueReminders([d], { 1: ['1d', '2h'] }, at(12, 22), 0, 8), []);
});

test('sin recordatorio de lo entregado ni de lo vencido', () => {
  assert.deepStrictEqual(dueReminders([{ id: '1', at: at(12, 23), done: true }], {}, at(12, 22), null, 8), []);
  assert.deepStrictEqual(dueReminders([{ id: '1', at: at(12, 23), done: false }], {}, at(13, 9), null, 8), []);
});

test('texto de la fecha', () => {
  const now = at(2, 10);
  assert.strictEqual(whenText(at(2, 23, 59), now), 'hoy a las 23:59');
  assert.strictEqual(whenText(at(3, 9, 5), now), 'mañana a las 9:05');
  assert.match(whenText(at(12, 23, 14), now), /^el .*12.* a las 23:14$/);
});

test('los recordatorios se agrupan por asignatura como las novedades', () => {
  const d = (id, courseId, path) => ({ deadline: { id, courseId, course: 'C' + courseId, path }, text: 'T' + id });
  assert.deepStrictEqual(toGroups([d('1', '7', '/mod/assign/view.php?id=1'), d('2', '8', ''), d('3', '7', '')]), [
    { id: '7', course: 'C7', changes: [{ text: 'T1', path: '/mod/assign/view.php?id=1' }, { text: 'T3' }] },
    { id: '8', course: 'C8', changes: [{ text: 'T2' }] },
  ]);
});

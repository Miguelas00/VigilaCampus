const test = require('node:test');
const assert = require('node:assert');
const { pickDeadlines, dateChanges, sendTime, dueReminders, whenText, whenRange, weeklySummary, toGroups, reminderKey, isUrgentReminder, dateInName, dateInText, undatedDeadlines } = require('../src/deadlines');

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
    ev({ id: '7', name: 'Cierre de Test 2', module: 'quiz', type: 'close', at: at(15, 20) }),
    ev({ id: '8', name: 'Quiz 3 closes', module: 'quiz', type: 'close', at: at(16, 20) }),
    ev({ id: '9', name: 'Test 4 se cierra', module: 'quiz', type: 'close', at: at(17, 20) }),
  ], ['22484'], CAMPUS);
  assert.deepStrictEqual(list.map(d => d.id), ['1', '5', '6', '2', '7', '8', '9']); // ordenadas por fecha
  assert.strictEqual(list[0].name, 'Práctica 4');
  assert.strictEqual(list[0].path, '/mod/assign/view.php?id=1329706');
  assert.strictEqual(list[1].name, 'Quiz 1');
  assert.strictEqual(list[2].path, ''); // enlace de otra web: sin enlace
  assert.strictEqual(list[4].name, 'Test 2');
  assert.strictEqual(list[5].name, 'Quiz 3');
  assert.strictEqual(list[6].name, 'Test 4');
});

test('cuestionario futuro (con evento open aún no abierto) no se marca como entregado y limpia "Se cierra"', () => {
  const now = at(14, 23, 0);
  const quizUrl = `${CAMPUS}/mod/quiz/view.php?id=1493241`;
  const doneQuizUrl = `${CAMPUS}/mod/quiz/view.php?id=1493242`;
  const list = pickDeadlines([
    ev({ id: '10', name: 'Se abre Evaluación de la práctica 5 T2', module: 'quiz', type: 'open', at: at(16, 11, 0), url: quizUrl, done: true }),
    ev({ id: '11', name: 'Se cierra Evaluación de la práctica 5 T2', module: 'quiz', type: 'close', at: at(16, 11, 45), url: quizUrl, done: true }),
    ev({ id: '12', name: 'Se cierra Evaluación ya hecha', module: 'quiz', type: 'close', at: at(16, 12, 0), url: doneQuizUrl, done: true }),
  ], ['22484'], CAMPUS, now);
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0].name, 'Evaluación de la práctica 5 T2');
  assert.strictEqual(list[0].done, false);
  assert.strictEqual(list[0].opensAt, at(16, 11, 0));
  assert.strictEqual(list[1].name, 'Evaluación ya hecha');
  assert.strictEqual(list[1].done, true);
  assert.strictEqual(list[1].opensAt, undefined);

  assert.match(whenRange(at(16, 11, 45), at(16, 11, 0), now), /de 11:00 a 11:45$/);
  assert.strictEqual(whenRange(at(15, 11, 45), at(15, 11, 0), now), 'mañana de 11:00 a 11:45');
  assert.match(whenRange(at(16, 11, 45), at(15, 9, 0), now), /^abre mañana a las 9:00 · cierra /);
  assert.strictEqual(whenRange(at(16, 11, 45), at(14, 9, 0), now), whenText(at(16, 11, 45), now)); // ya abrió
});

test('cambio de fecha: solo de lo ya conocido, pendiente y sin vencer', () => {
  const now = at(2, 12);
  const old = [{ id: '1', at: at(12, 23) }, { id: '2', at: at(5, 23) }, { id: '3', at: at(6, 23) }];
  const fresh = [{ id: '1', at: at(13, 23), done: false }, { id: '2', at: at(5, 23), done: false },
    { id: '3', at: at(7, 23), done: true }, { id: '4', at: at(9, 23), done: false }];
  assert.deepStrictEqual(dateChanges(old, fresh, now).map(d => d.id), ['1']);
  assert.deepStrictEqual(dateChanges([], fresh, now), []);
});

test('el recordatorio se adelanta 15 min antes del silencio', () => {
  assert.strictEqual(sendTime(at(5, 23, 59), 2 * H, 0, 8), at(5, 21, 59)); // fuera del silencio: sin cambios
  assert.strictEqual(sendTime(at(5, 9), 2 * H, 0, 8), at(4, 23, 45));      // a las 7:00 sería silencio
  assert.strictEqual(sendTime(at(5, 9), 2 * H, null, 8), at(5, 7));        // sin silencio
  assert.strictEqual(sendTime(at(6, 1), 24 * H, 23, 7), at(4, 22, 45));    // silencio que pasa por medianoche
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

test('plazos de recordatorio configurables (3 días, 12 h, 1 h o desactivados)', () => {
  const d = { id: '1', at: at(12, 20, 0), done: false };
  assert.strictEqual(reminderKey(72), '3d');
  assert.strictEqual(reminderKey(24), '1d');
  assert.strictEqual(reminderKey(12), '12h');
  assert.strictEqual(reminderKey(2), '2h');
  assert.strictEqual(reminderKey(1), '1h');
  assert.strictEqual(isUrgentReminder('1h'), true);
  assert.strictEqual(isUrgentReminder('2h'), true);
  assert.strictEqual(isUrgentReminder('3h'), true);
  assert.strictEqual(isUrgentReminder('6h'), false);
  assert.strictEqual(isUrgentReminder('1d'), false);

  // Desactivados: no avisa nunca
  assert.deepStrictEqual(dueReminders([d], {}, at(12, 19, 30), null, 8, []), []);
  // 3 días y 1 hora antes
  assert.deepStrictEqual(dueReminders([d], {}, at(9, 19, 0), null, 8, [72, 1]), []);
  assert.deepStrictEqual(dueReminders([d], {}, at(9, 20, 0), null, 8, [72, 1]).map(r => r.kinds), [['3d']]);
  assert.deepStrictEqual(dueReminders([d], { 1: ['3d'] }, at(12, 18, 0), null, 8, [72, 1]), []);
  assert.deepStrictEqual(dueReminders([d], { 1: ['3d'] }, at(12, 19, 0), null, 8, [72, 1]).map(r => r.kinds), [['1h']]);
  // Si ya se mandó el de 1 día y el usuario cambia a 3 días, no repite un aviso menos urgente
  assert.deepStrictEqual(dueReminders([d], { 1: ['1d'] }, at(12, 10, 0), null, 8, [72, 2]), []);
  // Pero un aviso más urgente (12h) sí sale después de 1d
  assert.deepStrictEqual(dueReminders([d], { 1: ['1d'] }, at(12, 8, 0), null, 8, [72, 12]).map(r => r.kinds), [['12h']]);
});

test('texto de la fecha (incluido el día del cambio de hora)', () => {
  const now = at(2, 10);
  assert.strictEqual(whenText(at(2, 23, 59), now), 'hoy a las 23:59');
  assert.strictEqual(whenText(at(3, 9, 5), now), 'mañana a las 9:05');
  assert.match(whenText(at(12, 23, 14), now), /^el .*12.* a las 23:14$/);
  // 25 oct 2026: cambio al horario de invierno en España (día de 25 horas)
  assert.strictEqual(whenText(new Date(2026, 9, 26, 10, 0).getTime(), new Date(2026, 9, 25, 0, 30).getTime()), 'mañana a las 10:00');
  // Con now = null usa fecha explícita (para avisos guardados durante el silencio)
  assert.match(whenText(at(3, 9, 5), null), /^el .*3.* a las 9:05$/);
});

test('los recordatorios se agrupan por asignatura como las novedades', () => {
  const d = (id, courseId, path) => ({ deadline: { id, courseId, course: 'C' + courseId, path }, text: 'T' + id });
  assert.deepStrictEqual(toGroups([d('1', '7', '/mod/assign/view.php?id=1'), d('2', '8', ''), d('3', '7', '')]), [
    { id: '7', course: 'C7', changes: [{ text: 'T1', path: '/mod/assign/view.php?id=1' }, { text: 'T3' }] },
    { id: '8', course: 'C8', changes: [{ text: 'T2' }] },
  ]);
});

test('resumen semanal: domingo desde las 18:00 o lunes mañana, solo pendientes de esa semana', () => {
  // 6 dic 2026 es domingo; 7 dic lunes; 13 dic domingo siguiente; 14 dic lunes siguiente
  const list = [
    { id: '1', at: at(6, 23, 59), done: false },  // domingo noche: entra
    { id: '2', at: at(9, 12, 0), done: true },    // ya entregada: no entra
    { id: '3', at: at(13, 23, 59), done: false }, // último día de la semana: entra
    { id: '4', at: at(14, 9, 0), done: false },   // lunes siguiente: semana siguiente
    { id: '5', at: at(6, 10, 0), done: false },   // ya vencida: no entra
  ];
  assert.strictEqual(weeklySummary(list, null, at(6, 17, 59)), null); // antes de las 18:00
  const sun = weeklySummary(list, null, at(6, 18, 0));
  assert.strictEqual(sun.key, '2026-12-07');
  assert.deepStrictEqual(sun.list.map(d => d.id), ['1', '3']);
  assert.strictEqual(weeklySummary(list, sun.key, at(6, 19, 0)), null); // ya enviado esa semana
  assert.strictEqual(weeklySummary(list, sun.key, at(7, 9, 0)), null);  // lunes mañana: tampoco se repite

  // Si el domingo estuvo apagado el PC, sale el lunes por la mañana con la misma clave
  const mon = weeklySummary(list, null, at(7, 9, 0));
  assert.strictEqual(mon.key, '2026-12-07');
  assert.deepStrictEqual(mon.list.map(d => d.id), ['3']);
  assert.strictEqual(weeklySummary(list, null, at(7, 15, 0)), null); // lunes tarde ya no
  assert.strictEqual(weeklySummary(list, null, at(8, 10, 0)), null); // martes tampoco

  // Cambio de año: domingo 31 dic 2028 y lunes 1 ene 2029 comparten clave
  const nye = weeklySummary([], null, new Date(2028, 11, 31, 19, 0).getTime());
  const nyd = weeklySummary([], null, new Date(2029, 0, 1, 9, 0).getTime());
  assert.strictEqual(nye.key, '2029-01-01');
  assert.strictEqual(nyd.key, '2029-01-01');
});

test('fecha escrita en el título de la tarea (como en Electrónica)', () => {
  assert.strictEqual(dateInName('P9 - Entrega 15/11/2026 (23.59h)'), new Date(2026, 10, 15, 23, 59).getTime());
  assert.strictEqual(dateInName('P10 - Entrega 9/12/2026'), new Date(2026, 11, 9, 23, 59).getTime()); // sin hora
  assert.strictEqual(dateInName('Entrega 31/02/2026'), null); // no existe
  assert.strictEqual(dateInName('Entrega 15/11/2026 (25.00h)'), null); // hora inválida
  assert.strictEqual(dateInName('Entrega 15/11/2026 (20.99h)'), null); // minutos inválidos
  assert.strictEqual(dateInName('Práctica 4'), null);
});

test('tareas sin fecha en el campus: solo las que no están entregadas ni vencidas', () => {
  const snap = { 5: { name: 'TC', items: {
    1: { sec: 'Lab', name: 'Práctica 4', type: 'assign', nodue: true },
    2: { sec: 'Lab', name: 'Práctica 2', type: 'assign', nodue: true, done: true },
    3: { sec: 'Lab', name: 'P9 - Entrega 1/12/2026 (23.59h)', type: 'assign', nodue: true },
    4: { sec: 'Lab', name: 'P11 - Entrega 16/12/2026 (23.59h)', type: 'assign', nodue: true },
    5: { sec: 'Lab', name: 'Práctica 1', type: 'assign' },
    6: { sec: 'Lab', name: 'Evaluación', type: 'assign', nodue: true, locked: true },
  } } };
  assert.deepStrictEqual(undatedDeadlines(snap, at(2, 12)), [
    { id: 'm1', name: 'Práctica 4', course: 'TC', courseId: '5', path: '/mod/assign/view.php?id=1' },
    { id: 'm4', name: 'P11 - Entrega 16/12/2026 (23.59h)', course: 'TC', courseId: '5', path: '/mod/assign/view.php?id=4', at: at(16, 23, 59), from: 'name' },
  ]);
  assert.deepStrictEqual(undatedDeadlines(null, at(2, 12)), []);
});

test('fecha escrita en la descripción de la tarea (como en Teoría de la Comunicación)', () => {
  const now = at(2, 12);
  assert.strictEqual(dateInText('9 de diciembre de 2026 a las 8:00. La entrega se compone', now), at(9, 8, 0));
  assert.strictEqual(dateInText('22 de diciembre de 2026 a las 23:50.', now), at(22, 23, 50));
  assert.strictEqual(dateInText('17 de junio de 2027 a las 8:00.', now), new Date(2027, 5, 17, 8, 0).getTime());
  assert.strictEqual(dateInText('15 de diciembre, la memoria', now), at(15, 23, 59)); // sin año ni hora
  assert.strictEqual(dateInText('10 de enero', now), new Date(2027, 0, 10, 23, 59).getTime()); // sin año: el siguiente
  assert.strictEqual(dateInText('31 de febrero de 2027', now), null);
  assert.strictEqual(dateInText('9 de diciembre de 2026 a las 25:00', now), null);
  assert.strictEqual(dateInText('15 de setiembre del 2027 a las 9:30', now), new Date(2027, 8, 15, 9, 30).getTime());
  assert.strictEqual(dateInText('', now), null);
  assert.strictEqual(dateInText(undefined, now), null);

  const snap = { 5: { name: 'TC', items: {
    1: { name: 'Entrega de la Práctica 4', type: 'assign', nodue: true, dueText: '9 de diciembre de 2026 a las 8:00. La' },
    2: { name: 'Entrega de la Práctica 3', type: 'assign', nodue: true, dueText: '24 de noviembre de 2026 a las 8:00.' }, // ya pasó
    3: { name: 'P11 - Entrega 16/12/2026 (23.59h)', type: 'assign', nodue: true, dueText: '20 de diciembre de 2026' }, // manda el título
  } } };
  assert.deepStrictEqual(undatedDeadlines(snap, now).map(d => [d.id, d.at, d.from]),
    [['m1', at(9, 8, 0), 'desc'], ['m3', at(16, 23, 59), 'name']]);
});
test('dateInText sin año usa el curso académico: en enero, "22 de diciembre" ya pasó', () => {
  const year = (text, y, m) => new Date(dateInText(text, new Date(y, m, 2, 10).getTime())).getFullYear();
  for (const m of [0, 2, 5]) assert.strictEqual(year('22 de diciembre a las 23:50', 2027, m), 2026);
  assert.strictEqual(year('22 de diciembre', 2026, 9), 2026);
  assert.strictEqual(year('15 de enero', 2026, 11), 2027);
  assert.strictEqual(year('17 de junio', 2026, 8), 2027);
  assert.strictEqual(year('17 de junio', 2027, 4), 2027);
  assert.strictEqual(year('22 de diciembre de 2025', 2027, 0), 2025);
});

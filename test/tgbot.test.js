const test = require('node:test');
const assert = require('node:assert');
const {
  COMMANDS, parseCommand, matchCourses,
  formatDeadlinesReply, formatGradesReply, formatScheduleReply, formatStatusReply, formatHelpReply,
} = require('../src/tgbot');

const CAMPUS = 'https://campusvirtual.uclm.es';
const now = new Date(2026, 11, 10, 11, 0).getTime(); // jueves 10 dic 2026, 11:00

test('parseCommand extrae comando y argumento (con o sin @Bot)', () => {
  assert.deepStrictEqual(parseCommand('/revisar'), { cmd: 'revisar', arg: '' });
  assert.deepStrictEqual(parseCommand('/revisar@VigiaBot'), { cmd: 'revisar', arg: '' });
  assert.deepStrictEqual(parseCommand('  /REVISAR@VigiaBot   redes de com  '), { cmd: 'revisar', arg: 'redes de com' });
  assert.deepStrictEqual(parseCommand('/notas electrónica'), { cmd: 'notas', arg: 'electrónica' });
  assert.strictEqual(parseCommand('hola'), null);
  assert.strictEqual(parseCommand(''), null);
  assert.strictEqual(parseCommand(null), null);
});

test('matchCourses ignora tildes/mayúsculas, prioriza coincidencia exacta y devuelve múltiples si hay', () => {
  const courses = [
    { id: '1', name: 'ELECTRÓNICA I' },
    { id: '2', name: 'ELECTRÓNICA II' },
    { id: '3', name: 'REDES DE COMUNICACIONES I 26-27' },
    { id: '4', name: 'TEORÍA DE LA COMUNICACIÓN' },
  ];
  assert.deepStrictEqual(matchCourses(courses, 'electronica').map(c => c.id), ['1', '2']);
  assert.deepStrictEqual(matchCourses(courses, 'ELECTRONICA I').map(c => c.id), ['1']);
  assert.deepStrictEqual(matchCourses(courses, 'teoria').map(c => c.id), ['4']);
  assert.deepStrictEqual(matchCourses(courses, 'redes').map(c => c.id), ['3']);
  assert.deepStrictEqual(matchCourses(courses, 'fisica'), []);
  assert.deepStrictEqual(matchCourses(courses, ''), []);
});

test('formatDeadlinesReply formatea pendientes, filtra por asignatura y escapa HTML', () => {
  const deadlines = [
    { id: '1', name: 'Práctica <4>', course: 'REDES & COM', path: '/mod/assign/view.php?id=10', at: new Date(2026, 11, 11, 23, 59).getTime(), done: false },
    { id: '2', name: 'Ya hecha', course: 'REDES & COM', path: '/mod/assign/view.php?id=11', at: new Date(2026, 11, 12, 23, 59).getTime(), done: true },
    { id: '3', name: 'Vencida', course: 'REDES & COM', path: '/mod/assign/view.php?id=12', at: new Date(2026, 11, 9, 10, 0).getTime(), done: false },
  ];
  const undated = [
    { id: 'm10', name: 'Duplicada', course: 'REDES & COM', path: '/mod/assign/view.php?id=10' },
    { id: 'm20', name: 'Memoria "final"', course: 'TEORÍA DE LA COMUNICACIÓN', path: '/mod/assign/view.php?id=20' },
  ];
  const all = formatDeadlinesReply(deadlines, undated, now, CAMPUS, '');
  assert.match(all, /<b>Próximas entregas<\/b>/);
  assert.match(all, /Práctica &lt;4&gt;/);
  assert.match(all, /REDES &amp; COM/);
  assert.match(all, /Memoria &quot;final&quot;/);
  assert.ok(!all.includes('Ya hecha') && !all.includes('Vencida') && !all.includes('Duplicada'));

  const filtered = formatDeadlinesReply(deadlines, undated, now, CAMPUS, 'teoria');
  assert.match(filtered, /Memoria &quot;final&quot;/);
  assert.ok(!filtered.includes('Práctica &lt;4&gt;'));

  assert.match(formatDeadlinesReply([], [], now, CAMPUS, ''), /No hay entregas pendientes/);
  assert.match(formatDeadlinesReply(deadlines, undated, now, CAMPUS, 'inexistente'), /No hay entregas pendientes para "inexistente"/);
});

test('formatGradesReply muestra notas guardadas, filtra por asignatura y escapa HTML', () => {
  const snapshot = {
    1: { name: 'REDES', grades: { 'Práctica <1>': '9,50', 'Examen': '-' } },
    2: { name: 'TEORÍA & SEÑAL', grades: { 'Test "A"': '8,00' } },
  };
  const known = [{ id: '1', name: 'REDES DE COMUNICACIONES I' }, { id: '2', name: 'TEORÍA & SEÑAL' }];
  const all = formatGradesReply(snapshot, known, ['1', '2'], CAMPUS, '');
  assert.match(all, /Práctica &lt;1&gt;: <b>9,50<\/b>/);
  assert.match(all, /TEORÍA &amp; SEÑAL/);
  assert.match(all, /Test &quot;A&quot;: <b>8,00<\/b>/);
  assert.ok(!all.includes('Examen'));

  const one = formatGradesReply(snapshot, known, ['1', '2'], CAMPUS, 'redes');
  assert.match(one, /9,50/);
  assert.ok(!one.includes('8,00'));

  assert.match(formatGradesReply(snapshot, known, ['1', '2'], CAMPUS, 'quimica'), /No encuentro ninguna asignatura/);
  assert.match(formatGradesReply({ 1: { name: 'X', grades: { A: '-' } } }, [{ id: '1', name: 'X' }], ['1'], CAMPUS, ''), /Todavía no hay calificaciones/);
});

test('formatScheduleReply muestra clases de hoy, mañana y próximas fechas', () => {
  const courseInfo = {
    hasCalendar: true,
    courses: { 1: { short: 'RC1', name: 'Redes I' }, 2: { short: 'TC', name: 'Teoría' } },
    week: [
      { day: 1, slots: [] }, { day: 2, slots: [] }, { day: 3, slots: [] },
      { day: 4, slots: [{ day: 4, from: '09:00', to: '10:30', course: '1', kind: 'Teoría', room: '1.2' }] },
      { day: 5, slots: [{ day: 5, from: '11:00', to: '12:30', course: '2', kind: 'Laboratorio' }] },
    ],
    dates: [{ at: new Date(2026, 11, 15, 9, 0).getTime(), time: '09:00', course: '2', text: 'Examen <P4>' }],
  };
  const out = formatScheduleReply(courseInfo, now); // jueves 10 dic
  assert.match(out, /Hoy \(Jueves\)/);
  assert.match(out, /09:00–10:30 RC1 \(Teoría · aula 1\.2\)/);
  assert.match(out, /Mañana \(Viernes\)/);
  assert.match(out, /11:00–12:30 TC \(Laboratorio\)/);
  assert.match(out, /\[TC\] Examen &lt;P4&gt;/);

  assert.match(formatScheduleReply(null, now), /No hay horario/);
});

test('formatStatusReply y formatHelpReply generan respuestas claras y seguras', () => {
  const st = formatStatusReply({
    needsLogin: false, running: false, lastCheck: '2026-12-10T09:30:00.000Z',
    config: { courses: ['1', '2'] }, pending: [{}], lastError: 'Error <red>', update: '1.11.0',
  }, '2026-12-10T10:30:00.000Z', now);
  assert.match(st, /Sesión: activa/);
  assert.match(st, /2 asignaturas/);
  assert.match(st, /1 aviso/);
  assert.match(st, /Error &lt;red&gt;/);
  assert.match(st, /1\.11\.0/);

  const help = formatHelpReply();
  for (const c of COMMANDS) assert.ok(help.includes('/' + c.command), c.command);
});

test('los formateadores respetan el límite de 4000 caracteres de Telegram', () => {
  const many = Array.from({ length: 120 }, (_, i) => ({
    id: String(i), name: `Entrega muy larga número ${i} con descripción extensa`, course: 'ASIGNATURA DE PRUEBA MUY LARGA',
    path: `/mod/assign/view.php?id=${i}`, at: now + (i + 1) * 3600000, done: false,
  }));
  const out = formatDeadlinesReply(many, [], now, CAMPUS, '');
  assert.ok(out.length <= 4000, `length=${out.length}`);
  assert.match(out, /mensaje acortado/);
});

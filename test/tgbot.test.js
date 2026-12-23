const test = require('node:test');
const assert = require('node:assert');
const {
  COMMANDS, parseCommand, findPairChat, matchCourses,
  parseIntervalArg, parseQuietArg, parseCourseToggleArg, parseRemindersArg,
  formatDeadlinesReply, formatGradesReply, formatEvaluationReply, formatScheduleReply, formatStatusReply,
  formatCoursesReply, formatRemindersReply, formatHistoryReply, formatHelpReply,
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

  const weekOut = formatScheduleReply(courseInfo, now, 'semana');
  assert.match(weekOut, /Horario semanal/);
  assert.match(weekOut, /<b>Lunes<\/b>\n• Sin clases\./);
  assert.match(weekOut, /<b>Jueves<\/b>\n• 09:00–10:30 RC1/);
  assert.match(weekOut, /<b>Viernes<\/b>\n• 11:00–12:30 TC/);

  const dayOut = formatScheduleReply(courseInfo, now, 'jueves');
  assert.match(dayOut, /Horario del jueves/);
  assert.match(dayOut, /09:00–10:30 RC1/);
  assert.ok(!dayOut.includes('11:00–12:30 TC'));

  assert.match(formatScheduleReply(courseInfo, now, 'sabado'), /Opción no válida/);
});

test('formatEvaluationReply muestra resumen de todas o detalle con criterios de una asignatura', () => {
  const courseInfo = {
    courses: {
      1: { short: 'RC1', name: 'Redes de Comunicaciones I' },
      2: { short: 'TC', name: 'Teoría & Comunicación' },
    },
    evaluation: {
      1: {
        parts: [
          { name: 'Prueba final', weight: 50, text: 'Examen escrito' },
          { name: 'Prácticas <lab>', weight: '30%', text: 'Asistencia obligatoria' },
        ],
        criteria: [
          { title: 'Para aprobar', lines: ['Nota mínima 4/10 en el examen', 'Prácticas recuperables'] },
        ],
        notes: ['Parcial voluntario en noviembre'],
      },
      2: {
        parts: [{ name: 'Examen', weight: 60, min: '4,5' }],
        criteria: [],
        notes: [],
      },
    },
  };

  const all = formatEvaluationReply(courseInfo, '');
  assert.match(all, /Cómo se evalúan tus asignaturas/);
  assert.match(all, /Redes de Comunicaciones I/);
  assert.match(all, /Prueba final: <b>50 %<\/b>/);
  assert.match(all, /Prácticas &lt;lab&gt;: <b>30%<\/b>/);
  assert.match(all, /Teoría &amp; Comunicación/);
  assert.match(all, /mín\. 4,5/);

  const detail = formatEvaluationReply(courseInfo, 'redes');
  assert.match(detail, /Evaluación — Redes de Comunicaciones I/);
  assert.match(detail, /Examen escrito/);
  assert.match(detail, /<b>Para aprobar<\/b>/);
  assert.match(detail, /Nota mínima 4\/10/);
  assert.match(detail, /Parcial voluntario/);
  assert.ok(!detail.includes('Teoría &amp; Comunicación'));

  const byShort = formatEvaluationReply(courseInfo, 'tc');
  assert.match(byShort, /Evaluación — Teoría &amp; Comunicación/);

  assert.match(formatEvaluationReply(courseInfo, 'quimica'), /No encuentro evaluación/);
  assert.match(formatEvaluationReply(null, ''), /Todavía no hay datos de evaluación/);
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

test('parseIntervalArg acepta minutos y horas válidas y rechaza el resto', () => {
  assert.strictEqual(parseIntervalArg('15'), 15);
  assert.strictEqual(parseIntervalArg('30 min'), 30);
  assert.strictEqual(parseIntervalArg('1h'), 60);
  assert.strictEqual(parseIntervalArg('2 horas'), 120);
  assert.strictEqual(parseIntervalArg('3h'), 180);
  assert.strictEqual(parseIntervalArg('6h'), 360);
  assert.strictEqual(parseIntervalArg('10'), null);
  assert.strictEqual(parseIntervalArg('4h'), null);
  assert.strictEqual(parseIntervalArg('abc'), null);
  assert.strictEqual(parseIntervalArg(''), null);
});

test('parseQuietArg acepta rangos de horas y desactivación', () => {
  assert.deepStrictEqual(parseQuietArg('off'), { off: true });
  assert.deepStrictEqual(parseQuietArg('Nunca'), { off: true });
  assert.deepStrictEqual(parseQuietArg('23 8'), { from: 23, to: 8 });
  assert.deepStrictEqual(parseQuietArg('23:00-08:00'), { from: 23, to: 8 });
  assert.deepStrictEqual(parseQuietArg('de 22 a 7'), { from: 22, to: 7 });
  assert.strictEqual(parseQuietArg('8 8'), null);
  assert.strictEqual(parseQuietArg('25 8'), null);
  assert.strictEqual(parseQuietArg('hola'), null);
});

test('parseCourseToggleArg reconoce +/- y activar/desactivar', () => {
  assert.deepStrictEqual(parseCourseToggleArg('+redes'), { action: 'add', query: 'redes' });
  assert.deepStrictEqual(parseCourseToggleArg('+ Redes I'), { action: 'add', query: 'Redes I' });
  assert.deepStrictEqual(parseCourseToggleArg('activar Electrónica'), { action: 'add', query: 'Electrónica' });
  assert.deepStrictEqual(parseCourseToggleArg('-redes'), { action: 'remove', query: 'redes' });
  assert.deepStrictEqual(parseCourseToggleArg('desactivar Teoría'), { action: 'remove', query: 'Teoría' });
  assert.deepStrictEqual(parseCourseToggleArg('quitar calculo'), { action: 'remove', query: 'calculo' });
  assert.strictEqual(parseCourseToggleArg('redes'), null);
  assert.strictEqual(parseCourseToggleArg('+'), null);
});

test('parseRemindersArg parsea plazos, off y resumen semanal', () => {
  assert.deepStrictEqual(parseRemindersArg('1d 2h'), { reminders: [24, 2] });
  assert.deepStrictEqual(parseRemindersArg('6 24'), { reminders: [24, 6] });
  assert.deepStrictEqual(parseRemindersArg('3d, 12h'), { reminders: [72, 12] });
  assert.deepStrictEqual(parseRemindersArg('2h'), { reminders: [2] });
  assert.deepStrictEqual(parseRemindersArg('off'), { reminders: [] });
  assert.deepStrictEqual(parseRemindersArg('semanal on'), { weekly: true });
  assert.deepStrictEqual(parseRemindersArg('semanal off'), { weekly: false });
  assert.deepStrictEqual(parseRemindersArg('resumen sí'), { weekly: true });
  assert.strictEqual(parseRemindersArg('5h'), null);
  assert.strictEqual(parseRemindersArg('1d 6h 2h'), null);
  assert.strictEqual(parseRemindersArg('semanal tal'), null);
});

test('formatCoursesReply, formatRemindersReply, formatHistoryReply y estado en pausa', () => {
  const coursesOut = formatCoursesReply([
    { id: '1', name: 'REDES <I>' },
    { id: '2', name: 'FÍSICA' },
  ], ['1']);
  assert.match(coursesOut, /✅ REDES &lt;I&gt;/);
  assert.match(coursesOut, /⬜ FÍSICA/);

  const remOut = formatRemindersReply({ reminders: [24, 6], weeklySummary: true });
  assert.match(remOut, /1 día antes y 6 horas antes/);
  assert.match(remOut, /activado/);

  const histOut = formatHistoryReply([
    { at: '2026-12-10T10:15:00.000Z', secs: 22, status: 'ok' },
    { at: '2026-12-10T09:15:00.000Z', secs: 5, status: 'error', manual: true, detail: 'Fallo <net>' },
  ], now);
  assert.match(histOut, /Últimas 2 revisiones/);
  assert.match(histOut, /<b>Bien<\/b> \(22 s\)/);
  assert.match(histOut, /<b>Error<\/b> \(5 s\) · a mano — Fallo &lt;net&gt;/);

  const pausedSt = formatStatusReply({
    needsLogin: false, running: false, config: { courses: ['1'], paused: true, intervalMin: 15, quietFrom: 23, quietTo: 8 },
  }, null, now);
  assert.match(pausedSt, /en pausa/);
  assert.match(pausedSt, /cada 15 minutos/);
  assert.match(pausedSt, /de 23:00 a 8:00/);
  assert.match(pausedSt, /Próxima revisión: pausada/);
});

test('findPairChat solo conecta el chat privado que escribe el código', () => {
  const msg = (id, text, type = 'private') => ({ update_id: id, message: { chat: { id, type }, text } });
  const mine = msg(1, ' 482913 ');
  assert.strictEqual(findPairChat([mine, msg(2, 'hola'), msg(3, '482913', 'group')], '482913').id, 1);
  assert.strictEqual(findPairChat([msg(4, '/start 482913')], '482913').id, 4);
  assert.strictEqual(findPairChat([msg(2, 'hola'), msg(5, '1482913'), {}, null], '482913'), null);
  assert.strictEqual(findPairChat([msg(6, '')], ''), null);
  assert.strictEqual(findPairChat(undefined, '482913'), null);
});

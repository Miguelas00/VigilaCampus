const test = require('node:test');
const assert = require('node:assert');
const { diffCourse, diffAll, formatMessage, formatTelegram, singlePath } = require('../src/diff');

const base = () => ({
  name: 'MEDIOS DE TRANSMISIÓN',
  items: { 1: { sec: 'Teoría', name: 'Tema 1', type: 'resource' }, 2: { sec: 'Prácticas', name: 'Práctica 1', type: 'assign' } },
  grades: { 'Problema entregable 4': '-', 'Práctica 1': '8,30' },
  forums: { 100: 'Presentación' },
});

test('sin cambios no devuelve nada', () => {
  assert.deepStrictEqual(diffCourse(base(), base(), '7'), []);
});

test('asignatura sin foto previa no avisa', () => {
  assert.deepStrictEqual(diffCourse(undefined, base(), '7'), []);
});

test('detecta material nuevo, eliminado y renombrado, con su enlace', () => {
  const cur = base();
  cur.items[3] = { sec: 'Prácticas', name: 'Práctica 5', type: 'resource' };
  delete cur.items[1];
  cur.items[2].name = 'Práctica 1 (v2)';
  assert.deepStrictEqual(diffCourse(base(), cur, '7'), [
    { text: 'Cambia de nombre: "Práctica 1" → "Práctica 1 (v2)"', path: '/mod/assign/view.php?id=2' },
    { text: 'Nuevo: "Práctica 5" (Prácticas)', path: '/mod/resource/view.php?id=3' },
    { text: 'Eliminado: "Tema 1"' }, // ya no existe: sin enlace
  ]);
});

test('material programado: avisa cuando se puede abrir, y al aparecer dice que aún no está disponible', () => {
  const prev = { name: 'MT', items: { 1: { sec: 'Tema 5', name: 'Examen', type: 'quiz', locked: true }, 2: { sec: '', name: 'Viejo', type: 'resource' } }, grades: {}, forums: {} };
  const cur = { name: 'MT', items: { 1: { sec: 'Tema 5', name: 'Examen', type: 'quiz' }, 2: { sec: '', name: 'Viejo', type: 'resource' },
    3: { sec: '', name: 'Práctica 6', type: 'assign', locked: true } }, grades: {}, forums: {} };
  assert.deepStrictEqual(diffCourse(prev, cur, '9'), [
    { text: 'Ya disponible: "Examen" (Tema 5)', path: '/mod/quiz/view.php?id=1' },
    { text: 'Nuevo: "Práctica 6" (todavía no disponible)', path: '/mod/assign/view.php?id=3' },
  ]);
  // Foto anterior a la 1.7.0 (sin locked) y material que sigue bloqueado: sin avisos
  const old = { ...prev, items: { 1: { sec: 'Tema 5', name: 'Examen', type: 'quiz' } } };
  assert.deepStrictEqual(diffCourse(old, { ...cur, items: { 1: { sec: 'Tema 5', name: 'Examen', type: 'quiz', locked: true } } }, '9'), []);
  assert.deepStrictEqual(diffCourse(prev, { ...cur, items: prev.items }, '9'), []);
});

test('la primera foto con los temas plegados no da su material ni los hilos de sus foros como nuevos', () => {
  const cur = { ...base(), full: true, items: { ...base().items, 3: { sec: 'Laboratorio', name: 'Práctica 4', type: 'assign' } } };
  cur.forums = { ...cur.forums, 101: 'Duda del laboratorio' };
  cur.grades = { ...cur.grades, 'Problema entregable 4': '9,50' };
  assert.deepStrictEqual(diffCourse(base(), cur, '7'), // las notas sí
    [{ text: 'Nota: Problema entregable 4 = 9,50', path: '/grade/report/user/index.php?id=7' }]);
  const next = { ...cur, items: { ...cur.items, 4: { sec: 'Laboratorio', name: 'Práctica 5', type: 'assign' } } };
  assert.deepStrictEqual(diffCourse(cur, next, '7'), // después, como siempre
    [{ text: 'Nuevo: "Práctica 5" (Laboratorio)', path: '/mod/assign/view.php?id=4' }]);
});

test('los recuadros de texto de la página dicen el texto nuevo, no "Cambia de nombre"', () => {
  const long = 'Avisos: La tutoría del próximo jueves 10, se adelanta al miércoles 9 en el mismo horario y lugar. '.repeat(3).slice(0, 150);
  const prev = { name: 'PROG', grades: {}, forums: {}, items: {
    1: { sec: 'Información', name: 'Avisos: Hay que elegir juego', type: 'label' },
    2: { sec: '', name: '', type: 'label' }, // solo una imagen
    3: { sec: '', name: 'Texto que se quita', type: 'label' },
    4: { sec: '', name: '', type: 'label' } } };
  const cur = { name: 'PROG', grades: {}, forums: {}, items: {
    1: { sec: 'Información', name: long, type: 'label' },
    2: { sec: '', name: '', type: 'label' },
    5: { sec: 'Tema 2', name: 'Recordad traer la placa', type: 'label' },
    6: { sec: '', name: '', type: 'label' } } };
  assert.deepStrictEqual(diffCourse(prev, cur, '7'), [
    { text: `Texto cambiado en la página: "${long.trimEnd()}…"`, path: '/mod/label/view.php?id=1' },
    { text: 'Texto nuevo en la página (Tema 2): "Recordad traer la placa"', path: '/mod/label/view.php?id=5' },
    { text: 'Texto quitado de la página: "Texto que se quita"' },
  ]);
});

test('material de una foto antigua (sin tipo) no lleva enlace', () => {
  const cur = base();
  cur.items[3] = { sec: 'Prácticas', name: 'Práctica 5' };
  assert.deepStrictEqual(diffCourse(base(), cur, '7'), [{ text: 'Nuevo: "Práctica 5" (Prácticas)' }]);
});

test('detecta nota nueva y nota cambiada, ignora nota que desaparece', () => {
  const cur = base();
  cur.grades['Problema entregable 4'] = '9,50';
  cur.grades['Práctica 1'] = '9,00';
  cur.grades['Otra'] = '-';
  const notas = '/grade/report/user/index.php?id=7';
  assert.deepStrictEqual(diffCourse(base(), cur, '7'), [
    { text: 'Nota: Problema entregable 4 = 9,50', path: notas },
    { text: 'Nota cambiada: Práctica 1: 8,30 → 9,00', path: notas },
  ]);
});

test('el aviso nuevo lleva el principio del mensaje, también en los avisos al móvil', () => {
  const cur = base();
  cur.forums[101] = 'Cambio de aula';
  cur.excerpts = { 101: 'La clase del jueves será en el aula 2.22.' };
  const groups = diffAll({ 7: base() }, { 7: cur });
  assert.strictEqual(groups[0].changes[0].detail, 'La clase del jueves será en el aula 2.22.');
  assert.strictEqual(formatMessage(groups), 'MEDIOS DE TRANSMISIÓN\n• Nuevo aviso: "Cambio de aula"'); // escritorio: sin el texto
  assert.match(formatMessage(groups, 'https://c'), /• Nuevo aviso: "Cambio de aula"\n {2}La clase del jueves será en el aula 2\.22\.\n {2}https:\/\/c\/mod/);
  assert.match(formatTelegram(groups, 'https://c'), /<\/a>\n {2}<i>La clase del jueves será en el aula 2\.22\.<\/i>/);
});

test('detecta aviso nuevo con el enlace al hilo', () => {
  const cur = base();
  cur.forums[101] = 'Cambio de aula';
  assert.deepStrictEqual(diffCourse(base(), cur, '7'),
    [{ text: 'Nuevo aviso: "Cambio de aula"', path: '/mod/forum/discuss.php?d=101' }]);
});

test('diffAll agrupa y formatMessage da texto legible', () => {
  const cur = { 7: base() };
  cur[7].forums[101] = 'Cambio de aula';
  const groups = diffAll({ 7: base() }, cur);
  assert.strictEqual(groups[0].id, '7'); // para el enlace a la asignatura
  assert.strictEqual(formatMessage(groups), 'MEDIOS DE TRANSMISIÓN\n• Nuevo aviso: "Cambio de aula"');
  assert.strictEqual(formatMessage(groups, 'https://campus'), // avisos al móvil: con los enlaces
    'MEDIOS DE TRANSMISIÓN\nhttps://campus/course/view.php?id=7\n• Nuevo aviso: "Cambio de aula"\n  https://campus/mod/forum/discuss.php?d=101');
});

test('formatMessage acepta el historial antiguo (cambios como texto)', () => {
  assert.strictEqual(formatMessage([{ course: 'X', changes: ['Nuevo: "A"'] }], 'https://campus'), 'X\n• Nuevo: "A"');
});

test('formatTelegram enlaza cada cambio y escapa el texto del campus', () => {
  const groups = [{ id: '7', course: 'A & B', changes: [
    { text: 'Nuevo aviso: "<b>Hola</b>"', path: '/mod/forum/discuss.php?d=1' },
    { text: 'Eliminado: "x"' },
  ] }];
  assert.strictEqual(formatTelegram(groups, 'https://campus'),
    '<b><a href="https://campus/course/view.php?id=7">A &amp; B</a></b>\n'
    + '• <a href="https://campus/mod/forum/discuss.php?d=1">Nuevo aviso: &quot;&lt;b&gt;Hola&lt;/b&gt;&quot;</a>\n'
    + '• Eliminado: &quot;x&quot;');
});

test('singlePath solo devuelve enlace cuando hay una única novedad con ruta', () => {
  assert.strictEqual(singlePath([{ id: '7', course: 'X', changes: [{ text: 'A', path: '/mod/assign/view.php?id=1' }] }]),
    '/mod/assign/view.php?id=1');
  assert.strictEqual(singlePath([{ id: '7', course: 'X', changes: [{ text: 'Eliminado' }] }]), null);
  assert.strictEqual(singlePath([{ id: '7', course: 'X', changes: [{ text: 'A', path: '/a' }, { text: 'B', path: '/b' }] }]), null);
  assert.strictEqual(singlePath([
    { id: '7', course: 'X', changes: [{ text: 'A', path: '/a' }] },
    { id: '8', course: 'Y', changes: [{ text: 'B', path: '/b' }] },
  ]), null);
  assert.strictEqual(singlePath(undefined), null);
});

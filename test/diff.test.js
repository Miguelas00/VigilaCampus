const test = require('node:test');
const assert = require('node:assert');
const { diffCourse, diffAll, formatMessage } = require('../src/diff');

const base = () => ({
  name: 'MEDIOS DE TRANSMISIÓN',
  items: { 1: { sec: 'Teoría', name: 'Tema 1' }, 2: { sec: 'Prácticas', name: 'Práctica 1' } },
  grades: { 'Problema entregable 4': '-', 'Práctica 1': '8,30' },
  forums: { 100: 'Presentación' },
});

test('sin cambios no devuelve nada', () => {
  assert.deepStrictEqual(diffCourse(base(), base()), []);
});

test('asignatura sin foto previa no avisa', () => {
  assert.deepStrictEqual(diffCourse(undefined, base()), []);
});

test('detecta material nuevo, eliminado y renombrado', () => {
  const cur = base();
  cur.items[3] = { sec: 'Prácticas', name: 'Práctica 5' };
  delete cur.items[1];
  cur.items[2].name = 'Práctica 1 (v2)';
  assert.deepStrictEqual(diffCourse(base(), cur), [
    'Cambia de nombre: "Práctica 1" → "Práctica 1 (v2)"',
    'Nuevo: "Práctica 5" (Prácticas)',
    'Eliminado: "Tema 1"',
  ]);
});

test('detecta nota nueva y nota cambiada, ignora nota que desaparece', () => {
  const cur = base();
  cur.grades['Problema entregable 4'] = '9,50';
  cur.grades['Práctica 1'] = '9,00';
  cur.grades['Otra'] = '-';
  assert.deepStrictEqual(diffCourse(base(), cur), [
    'Nota: Problema entregable 4 = 9,50',
    'Nota cambiada: Práctica 1: 8,30 → 9,00',
  ]);
});

test('detecta aviso nuevo', () => {
  const cur = base();
  cur.forums[101] = 'Cambio de aula';
  assert.deepStrictEqual(diffCourse(base(), cur), ['Nuevo aviso: "Cambio de aula"']);
});

test('diffAll agrupa y formatMessage da texto legible', () => {
  const cur = { 7: base() };
  cur[7].forums[101] = 'Cambio de aula';
  const groups = diffAll({ 7: base() }, cur);
  assert.strictEqual(groups[0].id, '7'); // para el enlace a la asignatura
  assert.strictEqual(formatMessage(groups), 'MEDIOS DE TRANSMISIÓN\n• Nuevo aviso: "Cambio de aula"');
  assert.strictEqual(formatMessage(groups, 'https://campus'), // avisos al móvil: con el enlace
    'MEDIOS DE TRANSMISIÓN\nhttps://campus/course/view.php?id=7\n• Nuevo aviso: "Cambio de aula"');
});

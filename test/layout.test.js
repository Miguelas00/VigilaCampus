const test = require('node:test');
const assert = require('node:assert');
const { validLayout, resizePair, clampLeft, swapPanels, MIN_PANEL, MIN_COL } = require('../src/ui/layout');

const DEF = { order: [['courses'], ['deadlines', 'feed']] };

test('validLayout: sin nada guardado o con datos rotos, el diseño por defecto (copia, no el mismo objeto)', () => {
  for (const bad of [null, undefined, 'x', 42, {}, { order: 'a' }, { order: [['courses']] },
    { order: [['courses'], ['deadlines']] }, { order: [['courses'], ['deadlines', 'otro']] },
    { order: [['courses', 'feed'], ['deadlines', 'feed']] }, { order: [['courses'], [1, 'feed']] }]) {
    const l = validLayout(bad, DEF);
    assert.deepStrictEqual(l, { order: [['courses'], ['deadlines', 'feed']], left: null, weights: {} });
    assert.notStrictEqual(l.order[1], DEF.order[1]);
  }
});

test('validLayout: conserva orden, ancho y pesos válidos y descarta los que no', () => {
  const l = validLayout({
    order: [['feed', 'courses'], ['deadlines']], left: 400,
    weights: { feed: 300, courses: -5, deadlines: 'x', otro: 100 },
  }, DEF);
  assert.deepStrictEqual(l, { order: [['feed', 'courses'], ['deadlines']], left: 400, weights: { feed: 300 } });
  assert.strictEqual(validLayout({ order: [['courses'], ['deadlines', 'feed']], left: Infinity }, DEF).left, null);
  assert.strictEqual(validLayout({ order: [['courses'], ['deadlines', 'feed']], left: 0 }, DEF).left, null);
  // Una columna puede quedarse vacía si el usuario mueve todos los paneles a la otra
  assert.deepStrictEqual(validLayout({ order: [[], ['courses', 'deadlines', 'feed']] }, DEF).order, [[], ['courses', 'deadlines', 'feed']]);
});

test('validLayout: rechaza valores extremos y claves de prototipo', () => {
  const dirty = JSON.parse('{"order":[["courses"],["deadlines","feed"]],"left":1e12,"weights":{"courses":1e12,"deadlines":250,"__proto__":{"x":1},"toString":999}}');
  const l = validLayout(dirty, DEF);
  assert.strictEqual(l.left, null);
  assert.deepStrictEqual(l.weights, { deadlines: 250 });
  assert.strictEqual(({}).x, undefined);
  // Clave heredada de Object.prototype no se acepta como peso propio
  const protoDef = { order: [['toString'], ['courses']] };
  const p = validLayout({ order: [['toString'], ['courses']], weights: {} }, protoDef);
  assert.deepStrictEqual(p.weights, {});
});

test('resizePair: mueve el borde sin bajar de mínimo y conservando el total', () => {
  assert.deepStrictEqual(resizePair(300, 300, 50), [350, 250]);
  assert.deepStrictEqual(resizePair(300, 300, -50), [250, 350]);
  assert.deepStrictEqual(resizePair(300, 300, 1000), [600 - MIN_PANEL, MIN_PANEL]);
  assert.deepStrictEqual(resizePair(300, 300, -1000), [MIN_PANEL, 600 - MIN_PANEL]);
  assert.deepStrictEqual(resizePair(100, 100, 30), [100, 100]); // no caben dos mínimos: no se toca
});

test('clampLeft: la columna izquierda deja a las dos con su ancho mínimo', () => {
  assert.strictEqual(clampLeft(400, 1000), 400);
  assert.strictEqual(clampLeft(100, 1000), MIN_COL);
  assert.strictEqual(clampLeft(900, 1000), 1000 - MIN_COL);
  assert.strictEqual(clampLeft(300, 400), MIN_COL); // ventana muy estrecha: gana el mínimo de la izquierda
});

test('swapPanels: intercambia en la misma columna y entre columnas, sin tocar el original', () => {
  const order = [['timetable', 'evaluation'], ['dates']];
  assert.deepStrictEqual(swapPanels(order, 'timetable', 'evaluation'), [['evaluation', 'timetable'], ['dates']]);
  assert.deepStrictEqual(swapPanels(order, 'evaluation', 'dates'), [['timetable', 'dates'], ['evaluation']]);
  assert.deepStrictEqual(swapPanels(order, 'dates', 'dates'), order);
  assert.deepStrictEqual(swapPanels(order, 'dates', 'otro'), order);
  assert.deepStrictEqual(order, [['timetable', 'evaluation'], ['dates']]);
});

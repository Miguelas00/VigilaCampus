const test = require('node:test');
const assert = require('node:assert');
const { isQuiet } = require('../src/quiet');

test('sin horario de silencio siempre se envía', () => {
  for (let h = 0; h < 24; h++) assert.strictEqual(isQuiet(h, null, 8), false);
  assert.strictEqual(isQuiet(3, 8, 8), false); // mismo inicio y fin: sin silencio
});

test('silencio de 0 a 8', () => {
  assert.deepStrictEqual([23, 0, 7, 8, 12].map(h => isQuiet(h, 0, 8)), [false, true, true, false, false]);
});

test('silencio que pasa por medianoche (de 23 a 7)', () => {
  assert.deepStrictEqual([22, 23, 2, 6, 7, 15].map(h => isQuiet(h, 23, 7)), [false, true, true, true, false, false]);
});

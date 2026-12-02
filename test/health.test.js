const test = require('node:test');
const assert = require('node:assert');
const { addAwake, isStale, addLog, STALE_MS } = require('../src/health');

const MIN = 60000;

test('solo cuenta el tiempo con el PC despierto', () => {
  let awake = 0;
  for (let i = 0; i < 179; i++) awake = addAwake(awake, MIN); // 2 h 59 min de ticks normales
  assert.strictEqual(isStale(awake), false);
  awake = addAwake(awake, 8 * 60 * MIN); // una noche suspendido: no cuenta
  assert.strictEqual(isStale(awake), false);
  awake = addAwake(awake, MIN + 5000); // un tick algo retrasado sí cuenta
  assert.strictEqual(isStale(awake), true);
  assert.strictEqual(awake >= STALE_MS, true);
  assert.strictEqual(addAwake(10, -5 * MIN), 10); // reloj cambiado hacia atrás: no cuenta
});

test('el registro guarda las 50 últimas revisiones, la más reciente primero', () => {
  let log;
  for (let i = 1; i <= 55; i++) log = addLog(log, { n: i });
  assert.strictEqual(log.length, 50);
  assert.strictEqual(log[0].n, 55);
  assert.strictEqual(log[49].n, 6);
});

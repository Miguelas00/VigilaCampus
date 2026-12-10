const test = require('node:test');
const assert = require('node:assert');
const { addAwake, isStale, staleLimit, formatDuration, addLog, STALE_MS } = require('../src/health');

const MIN = 60000;

test('solo cuenta el tiempo con el PC despierto', () => {
  let awake = 0;
  for (let i = 0; i < 74; i++) awake = addAwake(awake, MIN); // 1 h 14 min de ticks normales
  assert.strictEqual(isStale(awake), false);
  awake = addAwake(awake, 8 * 60 * MIN); // una noche suspendido: no cuenta
  assert.strictEqual(isStale(awake), false);
  awake = addAwake(awake, MIN + 5000); // un tick algo retrasado sí cuenta
  assert.strictEqual(isStale(awake), true);
  assert.strictEqual(awake >= STALE_MS, true);
  assert.strictEqual(addAwake(10, -5 * MIN), 10); // reloj cambiado hacia atrás: no cuenta
});

test('el umbral de aviso es 1 h 15 min hasta 1 h y escala con intervalos mayores (3 h y 6 h)', () => {
  assert.strictEqual(staleLimit(15), 75 * MIN);
  assert.strictEqual(staleLimit(30), 75 * MIN);
  assert.strictEqual(staleLimit(60), 75 * MIN);
  assert.strictEqual(staleLimit(180), 195 * MIN);
  assert.strictEqual(staleLimit(360), 375 * MIN);
  assert.strictEqual(isStale(180 * MIN, 180), false); // con revisión cada 3 h no avisa a las 3 h
  assert.strictEqual(isStale(195 * MIN, 180), true);
  assert.strictEqual(isStale(360 * MIN, 360), false); // con revisión cada 6 h no avisa a las 6 h
  assert.strictEqual(isStale(375 * MIN, 360), true);
  assert.strictEqual(formatDuration(75 * MIN), '1 h 15 min');
  assert.strictEqual(formatDuration(120 * MIN), '2 horas');
  assert.strictEqual(formatDuration(375 * MIN), '6 h 15 min');
});

test('el registro guarda las 50 últimas revisiones, la más reciente primero', () => {
  let log;
  for (let i = 1; i <= 55; i++) log = addLog(log, { n: i });
  assert.strictEqual(log.length, 50);
  assert.strictEqual(log[0].n, 55);
  assert.strictEqual(log[49].n, 6);
});

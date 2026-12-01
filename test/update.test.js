const test = require('node:test');
const assert = require('node:assert');
const { parseVersion, isNewer } = require('../src/update');

test('lee la versión de la etiqueta de GitHub', () => {
  assert.strictEqual(parseVersion('v1.1.0'), '1.1.0');
  assert.strictEqual(parseVersion('2.0.10'), '2.0.10');
  assert.strictEqual(parseVersion('v1.1'), null);
  assert.strictEqual(parseVersion('<b>1.0.0</b>'), null);
  assert.strictEqual(parseVersion(undefined), null);
});

test('compara versiones por números, no como texto', () => {
  assert.strictEqual(isNewer('1.1.0', '1.0.1'), true);
  assert.strictEqual(isNewer('1.0.10', '1.0.9'), true);
  assert.strictEqual(isNewer('2.0.0', '1.9.9'), true);
  assert.strictEqual(isNewer('1.0.1', '1.0.1'), false);
  assert.strictEqual(isNewer('1.0.0', '1.0.1'), false);
});

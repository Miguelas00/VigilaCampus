const test = require('node:test');
const assert = require('node:assert');
const { validSync, syncFile, syncPayload, mergeSync, sharedConfig } = require('../src/sync');

const local = () => ({
  config: { courses: ['1'], intervalMin: 60, ntfyTopic: 'tema', tgToken: '123:abc', tgChatId: '55', tgChatName: 'Yo',
    openAtLogin: true, quietFrom: 0, quietTo: 8, reminders: [24, 2], weeklySummary: true, syncDir: 'C:\sync' },
  knownCourses: [{ id: '1', name: 'TC' }],
  snapshot: { 1: { name: 'TC', items: { 10: { name: 'Tema 1' } }, grades: {}, forums: {} } },
  history: [{ at: '2026-12-02T10:00:00.000Z', groups: [], note: 'Sin novedades.' }],
  reminded: { a: ['1d'] }, lastWeekly: '2026-11-30', seenAt: '2026-12-02T09:00:00.000Z',
  pending: [{ title: 'guardado' }], checkLog: [{ at: 'x' }],
});

test('el archivo lleva solo lo compartido: ni el código del bot, ni la carpeta, ni el inicio con el sistema', () => {
  const f = syncFile(local(), 3, 'win32');
  assert.strictEqual(f.rev, 3);
  assert.strictEqual(f.os, 'win32');
  assert.ok(validSync(f));
  assert.ok(!('tgToken' in f.config) && !('syncDir' in f.config) && !('openAtLogin' in f.config));
  assert.ok(!('pending' in f) && !('checkLog' in f));
  assert.deepStrictEqual(syncPayload(local()).config.reminders, [24, 2]);
});

test('validSync rechaza archivos rotos o de otra cosa', () => {
  const ok = syncFile(local(), 1, 'linux');
  assert.ok(validSync(ok));
  for (const bad of [null, [], {}, { ...ok, app: 'otra' }, { ...ok, v: 2 }, { ...ok, rev: 0 }, { ...ok, rev: 1.5 },
    { ...ok, history: [{}] }, { ...ok, reminded: { a: 'x' } }, { ...ok, snapshot: [] }, { ...ok, config: null }]) {
    assert.strictEqual(validSync(bad), false);
  }
});

test('mergeSync toma la foto y los ajustes del otro sistema y junta historial y avisos enviados', () => {
  const other = local();
  other.snapshot = { 1: { name: 'TC', items: { 10: { name: 'Tema 1' }, 11: { name: 'Tema 2' } }, grades: {}, forums: {} } };
  other.history = [{ at: '2026-12-03T10:00:00.000Z', groups: [{ course: 'TC', changes: [{ text: 'Nuevo: "Tema 2"' }] }] },
    { at: '2026-12-02T10:00:00.000Z', groups: [], note: 'Sin novedades.' }]; // repetida: sale una vez
  other.reminded = { a: ['2h'], b: ['1d'] };
  other.lastWeekly = '2026-12-07';
  other.seenAt = '2026-12-01T00:00:00.000Z';
  other.config = { ...other.config, intervalMin: 30, quietFrom: null, tgToken: 'no-debe-llegar', syncDir: '/mnt/c/sync' };
  const m = mergeSync(local(), syncFile(other, 9, 'linux'));
  assert.deepStrictEqual(Object.keys(m.snapshot[1].items), ['10', '11']);
  assert.deepStrictEqual(m.history.map(h => h.at), ['2026-12-03T10:00:00.000Z', '2026-12-02T10:00:00.000Z']);
  assert.deepStrictEqual(m.reminded, { a: ['1d', '2h'], b: ['1d'] });
  assert.strictEqual(m.lastWeekly, '2026-12-07'); // la más reciente de las dos
  assert.strictEqual(m.seenAt, '2026-12-02T09:00:00.000Z');
  assert.strictEqual(m.config.intervalMin, 30);
  assert.strictEqual(m.config.quietFrom, null);
  assert.strictEqual(m.config.tgToken, '123:abc'); // el de este sistema
  assert.strictEqual(m.config.syncDir, 'C:\sync');
  assert.strictEqual(m.config.openAtLogin, true);
});

test('mergeSync no adopta un chat de Telegram si este sistema no tiene el código del bot', () => {
  const me = local(); me.config.tgToken = ''; me.config.tgChatId = ''; me.config.tgChatName = '';
  const m = mergeSync(me, syncFile(local(), 2, 'win32'));
  assert.strictEqual(m.config.tgChatId, '');
  assert.strictEqual(m.config.tgChatName, '');
});

test('mergeSync conserva el chat de Telegram en ping-pong Linux -> Windows (sin token) -> Linux y adopta chats nuevos con token', () => {
  // Linux tiene bot y chat configurados; exporta vigia-sync.json
  const linux = local();
  linux.config.tgChatId = '55';
  linux.config.tgChatName = 'Miguel Ángel';
  const fromLinux = syncFile(linux, 1, 'linux');

  // Windows aún no tiene tgToken: importa sin adoptar tgChatId y vuelve a exportar
  const win = local();
  win.config.tgToken = '';
  win.config.tgChatId = '';
  win.config.tgChatName = '';
  const winMerged = { ...win, ...mergeSync(win, fromLinux) };
  assert.strictEqual(winMerged.config.tgChatId, '');
  assert.strictEqual(winMerged.config.tgChatName, '');
  const fromWin = syncFile(winMerged, 2, 'win32');

  // Al volver a Linux, el tgChatId vacío de Windows no borra el chat de Linux
  const backOnLinux = mergeSync(linux, fromWin);
  assert.strictEqual(backOnLinux.config.tgChatId, '55');
  assert.strictEqual(backOnLinux.config.tgChatName, 'Miguel Ángel');

  // Si el otro sistema sí trae un tgChatId no vacío y este tiene tgToken, se adopta normalmente
  const updated = local();
  updated.config.tgChatId = '99';
  updated.config.tgChatName = 'Otro chat';
  const adopted = mergeSync(linux, syncFile(updated, 3, 'win32'));
  assert.strictEqual(adopted.config.tgChatId, '99');
  assert.strictEqual(adopted.config.tgChatName, 'Otro chat');
});

test('mergeSync con adopt false (ya revisó en esta sesión) se queda su foto y sus ajustes y solo junta las listas', () => {
  const other = local();
  other.snapshot = {};
  other.config = { ...other.config, intervalMin: 30 };
  other.reminded = { c: ['2h'] };
  const m = mergeSync(local(), syncFile(other, 4, 'linux'), { adopt: false });
  assert.ok(!('snapshot' in m) && !('config' in m) && !('knownCourses' in m));
  assert.deepStrictEqual(m.reminded, { a: ['1d'], c: ['2h'] });
});

test('sharedConfig ignora valores raros del archivo', () => {
  assert.deepStrictEqual(sharedConfig({ courses: ['1', 'x'], intervalMin: 7, ntfyTopic: 'a b', quietTo: 30, reminders: [1, 2, 3], weeklySummary: 'si' }), {});
  assert.deepStrictEqual(sharedConfig({ courses: null, intervalMin: 120, quietFrom: 23, quietTo: 7, reminders: [] }),
    { courses: null, intervalMin: 120, quietFrom: 23, quietTo: 7, reminders: [] });
});

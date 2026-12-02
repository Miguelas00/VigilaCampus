const test = require('node:test');
const assert = require('node:assert');
const { normName, guideCode, htmlLines, parseGuide, partsKey, fetchGuide } = require('../src/guias');

test('empareja los nombres del campus con su guía', () => {
  assert.strictEqual(guideCode('TEORÍA DE LA COMUNICACIÓN'), '59650');
  assert.strictEqual(guideCode('MEDIOS DE TRANSMISIÓN 26-27'), '59653');
  assert.strictEqual(guideCode('PROGRAMACIÓN 26/27'), '59651');
  assert.strictEqual(guideCode('FUNDAMENTOS DE FÍSICA I 2025-2026'), '59602');
  assert.strictEqual(guideCode('DISPOSITIVOS ELECTRÓNICOS (GITT)'), '59609');
  assert.strictEqual(guideCode('FUNDAMENTOS DE MATEMÁTICAS I - GITT'), '59600');
  assert.strictEqual(guideCode('ELECTRÓNICA I'), '59610'); // y no Electrónica II
  assert.strictEqual(guideCode('Otra asignatura'), null);
  assert.strictEqual(normName('Electrónica  II'), 'ELECTRONICA II');
});

test('quita el HTML y deja una línea por párrafo o punto', () => {
  assert.deepStrictEqual(
    htmlLines('<div>Para superar:&nbsp;<br><ul><li>Teoría <b>3.5</b></li><li>Final &gt; 5</li></ul></div><!--x-->--------'),
    ['Para superar:', 'Teoría 3.5', 'Final > 5']);
  assert.deepStrictEqual(htmlLines(null), []);
});

const SISTEMAS = { data: [
  { idTipoSE: 1, porcentaje: 40.0, desSE: 'Realización de prácticas en laboratorio', descripcion: 'Mínimo <b>4</b>.' },
  { idTipoSE: 2, porcentaje: 40.0, desSE: 'Realización de prácticas en laboratorio', descripcion: 'No continua' },
  { idTipoSE: 1, porcentaje: 60.0, desSE: 'Prueba final', descripcion: 'Escrita.' },
  { idTipoSE: 1, porcentaje: 0, desSE: 'Sin peso', descripcion: '' },
] };
const OBS = { data: { evaluacionContinua: '<ul><li>40% prácticas</li></ul>', criteriosEvaluacionConvOrdinaria: 'Nota 4 en cada parte.',
  criteriosEvaluacionConvExtraOrdinaria: '' } };

test('lee las partes de la evaluación continua y los criterios', () => {
  const g = parseGuide(SISTEMAS, OBS);
  assert.deepStrictEqual(g.parts, [
    { name: 'Prueba final', weight: 60, text: 'Escrita.' },
    { name: 'Realización de prácticas en laboratorio', weight: 40, text: 'Mínimo 4.' },
  ]);
  assert.deepStrictEqual(g.criteria, [{ title: 'Para aprobar', lines: ['40% prácticas', 'Nota 4 en cada parte.'] }]);
  assert.deepStrictEqual(parseGuide(null, null), { parts: [], criteria: [] });
});

test('solo cambia la clave si cambian las partes o los porcentajes', () => {
  const a = parseGuide(SISTEMAS, OBS);
  const b = parseGuide({ data: SISTEMAS.data.map(p => ({ ...p, descripcion: 'otro texto' })) }, null);
  assert.strictEqual(partsKey(a), partsKey(b));
  const c = parseGuide({ data: SISTEMAS.data.map(p => p.desSE === 'Prueba final' ? { ...p, porcentaje: 50 } : p) }, OBS);
  assert.notStrictEqual(partsKey(a), partsKey(c));
});

test('descarga la guía con las tres peticiones y sin guía devuelve null', async () => {
  const urls = [];
  const getJson = async url => {
    urls.push(url);
    if (url.includes('datosGenerales')) return { data: [{ idGuia: 19634, desAsignatura: 'TEORÍA DE LA COMUNICACIÓN' }] };
    return url.includes('Observaciones') ? OBS : SISTEMAS;
  };
  const g = await fetchGuide(getJson, '59650', '2026-27');
  assert.strictEqual(g.name, 'Teoría de la Comunicación');
  assert.strictEqual(g.parts.length, 2);
  assert.ok(urls[0].includes('CodAsignatura=59650') && urls[0].includes('CursoAcademico=2026-27'));
  assert.ok(urls.some(u => u.endsWith('/GuiaSistemasEvaluacion/web/datos/19634')));
  assert.strictEqual(await fetchGuide(async () => ({ ok: false, mensaje: 'No existe' }), '59650', '2026-27'), null);
});

test('fetchGuide rechaza idGuia no válido y parseGuide acota partes y líneas', async () => {
  assert.strictEqual(await fetchGuide(async () => ({ data: [{ idGuia: 'abc' }] }), '59650', '2026-27'), null);
  assert.strictEqual(await fetchGuide(async () => ({ data: [{ idGuia: -5 }] }), '59650', '2026-27'), null);
  assert.strictEqual(await fetchGuide(async () => ({ data: [{ idGuia: 1.5 }] }), '59650', '2026-27'), null);
  const manyParts = { data: Array.from({ length: 40 }, (_, i) => ({ idTipoSE: 1, porcentaje: 2, desSE: 'P' + i, descripcion: 'x'.repeat(1500) })) };
  const manyLines = { data: { evaluacionContinua: Array.from({ length: 70 }, (_, i) => `<p>L${i}</p>`).join('') } };
  const g = parseGuide(manyParts, manyLines);
  assert.strictEqual(g.parts.length, 30);
  assert.strictEqual(g.parts[0].text.length, 1000);
  assert.strictEqual(g.criteria[0].lines.length, 50);
});

// Prueba el lector con páginas que imitan el HTML real del Campus Virtual (Moodle 4.5).
const test = require('node:test');
const assert = require('node:assert');
const { JSDOM } = require('jsdom');
const { scrapeCourses, discoverCourses, upcomingEvents } = require('../src/scraper');

const BASE = 'https://campusvirtual.uclm.es';
const act = (id, type, name, extra = '') =>
  `<li class="activity ${type} modtype_${type}" id="module-${id}"><span class="instancename">${name}<span class="accesshide"> Archivo</span></span>${extra}</li>`;

const pages = {
  '/course/view.php?id=1': `<title>Curso: PROGRAMACIÓN 26/27 | Campus Virtual</title>
    <ul><li class="section" id="section-0"><h3 class="sectionname">General</h3><ul>
      ${act(10, 'forum', 'Avisos')}
      ${act(11, 'resource', 'Presentación')}
      ${act(12, 'subsection', 'Apuntes Actividades: 16', `<a href="${BASE}/course/section.php?id=500">Ir a sección</a>`)}
    </ul></li></ul>`,
  '/course/section.php?id=500': `<ul>${act(20, 'resource', '01 Paradigmas')}
      ${act(21, 'subsection', 'Extra', `<a href="${BASE}/course/section.php?id=501">x</a>`)}</ul>`,
  '/course/section.php?id=501': `<ul>${act(30, 'resource', 'Anexo')}</ul>`,
  '/mod/forum/view.php?id=10': `<a href="${BASE}/mod/forum/discuss.php?d=900">Comienzo de clases</a>
      <a href="${BASE}/mod/forum/discuss.php?d=900">9 sept 2026</a>
      <a href="${BASE}/mod/forum/discuss.php?d=">enlace roto</a>`,
  '/grade/report/user/index.php?id=1': `<table class="user-grade"><tbody>
      <tr><th><div><img alt="Tarea"></div><div><span class="d-block text-uppercase small">Tarea</span><div class="rowtitle"><a>Práctica 1</a></div></div></th><td>1</td><td class="column-grade">9,50 <div class="action-menu">Acciones Análisis</div></td></tr>
      <tr><th>Examen</th><td>1</td><td class="column-grade">-</td></tr>
      <tr><td>fila sin nombre</td></tr></tbody></table>`,
};

function setup(loggedOut = false) {
  const dom = new JSDOM('', { url: BASE + '/my/' });
  global.DOMParser = dom.window.DOMParser;
  global.location = dom.window.location; // el lector se ejecuta dentro de una página del campus
  global.fetch = async url => {
    const u = new URL(url, BASE);
    const key = u.pathname + u.search;
    if (loggedOut) return { url: BASE + '/login/index.php', ok: true, text: async () => '' };
    if (!(key in pages)) return { url: u.href, ok: false, status: 404, text: async () => '' };
    return { url: u.href, ok: true, text: async () => pages[key] };
  };
}

test('lee material, subsecciones anidadas, avisos y notas', async () => {
  setup();
  const { result, errors } = await scrapeCourses(['1']);
  assert.deepStrictEqual(errors, {});
  const c = result['1'];
  assert.strictEqual(c.name, 'PROGRAMACIÓN 26/27');
  assert.deepStrictEqual(Object.keys(c.items).sort(), ['10', '11', '12', '20', '21', '30']);
  assert.deepStrictEqual(c.items['11'], { sec: 'General', name: 'Presentación', type: 'resource' });
  assert.deepStrictEqual(c.items['20'], { sec: 'Apuntes', name: '01 Paradigmas', type: 'resource' });
  assert.deepStrictEqual(c.items['30'], { sec: 'Extra', name: 'Anexo', type: 'resource' });
  assert.deepStrictEqual(c.forums, { 900: 'Comienzo de clases' });
  assert.deepStrictEqual(c.grades, { 'Práctica 1': '9,50', Examen: '-' });
});

test('de los hilos nuevos lee el principio del mensaje (como en el foro real)', async () => {
  pages['/mod/forum/discuss.php?d=900'] = `<article data-region="post" class="forum-post-container">
    <div class="forumpost firstpost starter"><div data-region-content="forum-post-core">
      <h3>Comienzo de clases</h3><div>de PROFESOR - lunes, 7 de septiembre</div>
      <div id="post-content-1" class="post-content-container"><div class="no-overflow"><p>Buenos días:</p>
      <p>${'Las clases empiezan el lunes en el aula 1.05. '.repeat(6)}</p></div></div>
    </div></div></article>`;
  setup();
  const nuevo = (await scrapeCourses(['1'], { 1: [] })).result['1'];
  assert.match(nuevo.excerpts['900'], /^Buenos días: Las clases empiezan el lunes en el aula 1\.05\./);
  assert.ok(nuevo.excerpts['900'].length <= 201 && nuevo.excerpts['900'].endsWith('…'));
  assert.deepStrictEqual((await scrapeCourses(['1'], { 1: ['900'] })).result['1'].excerpts, {}); // ya conocido
  assert.deepStrictEqual((await scrapeCourses(['1'])).result['1'].excerpts, {}); // sin foto anterior
});

test('no sigue una subsección que enlaza a otra web', async () => {
  pages['/course/view.php?id=4'] = `<title>Curso: X | Campus Virtual</title><ul><li class="section"><h3 class="sectionname">General</h3><ul>
    ${act(60, 'subsection', 'Raro', '<a href="https://otra-web.example/course/section.php?id=1">x</a>')}</ul></li></ul>`;
  pages['/grade/report/user/index.php?id=4'] = '<table class="user-grade"><tbody></tbody></table>';
  const pedidas = [];
  setup();
  const fetchCampus = global.fetch;
  global.fetch = async url => { pedidas.push(new URL(url, BASE).origin); return fetchCampus(url); };
  const { result, errors } = await scrapeCourses(['4']);
  assert.deepStrictEqual(errors, {});
  assert.deepStrictEqual(Object.keys(result['4'].items), ['60']); // la subsección se ve, pero no se entra
  assert.ok(pedidas.every(o => o === BASE), 'solo se piden páginas del campus');
});

test('si el campus pide iniciar sesión (o redirige a RedIRIS) lo indica', async () => {
  setup(true);
  assert.deepStrictEqual(await scrapeCourses(['1']), { login: true });
  global.fetch = async () => ({ url: 'https://fpp.sir2.rediris.es/saml', ok: true, text: async () => '' });
  assert.deepStrictEqual(await scrapeCourses(['1']), { login: true });
});

test('upcomingEvents lee eventos y detecta errores HTTP o redirección al login', async () => {
  setup();
  global.M = { cfg: { sesskey: 'k123' } };
  try {
    global.fetch = async () => ({
      url: BASE + '/lib/ajax/service.php', ok: true,
      json: async () => [{ error: false, data: { events: [
        { id: 1, name: 'Vencimiento de P1', eventtype: 'due', modulename: 'assign', timesort: 1797113640,
          course: { id: 7, fullname: 'REDES' }, url: BASE + '/mod/assign/view.php?id=5', action: { actionable: true } },
        { id: 2, name: 'Vencimiento de P2', eventtype: 'due', modulename: 'assign', timesort: 1797113640,
          course: { id: 7, fullname: 'REDES' }, url: BASE + '/mod/assign/view.php?id=6', action: null },
      ] } }],
    });
    const list = await upcomingEvents();
    assert.strictEqual(list.length, 2);
    assert.strictEqual(list[0].done, false);
    assert.strictEqual(list[1].done, true);

    global.fetch = async () => ({ url: BASE + '/lib/ajax/service.php', ok: false, status: 503 });
    await assert.rejects(() => upcomingEvents(), /HTTP 503/);

    global.fetch = async () => ({ url: 'https://fpp.sir2.rediris.es/saml', ok: true });
    await assert.rejects(() => upcomingEvents(), /sesión caducada/);
  } finally {
    delete global.M;
  }
});

test('una asignatura que falla no tumba las demás', async () => {
  setup();
  const { result, errors } = await scrapeCourses(['1', '2']);
  assert.ok(result['1']);
  assert.match(errors['2'], /HTTP 404/);
});

test('también lee el campus en inglés', async () => {
  pages['/course/view.php?id=3'] = `<title>Course: PROGRAMMING 26/27 | Campus Virtual</title>
    <ul><li class="section"><h3 class="sectionname">General</h3><ul>
      ${act(40, 'subsection', 'Notes Activities: 4', `<a href="${BASE}/course/section.php?id=600">Go</a>`)}
      ${act(41, 'resource', 'Lab: 2')}
    </ul></li></ul>`;
  pages['/course/section.php?id=600'] = `<ul>${act(50, 'resource', 'Unit 1')}</ul>`;
  pages['/grade/report/user/index.php?id=3'] = `<table class="user-grade"><tbody>
      <tr><th><div class="rowtitle"><a>Lab 1</a></div></th><td>1</td><td class="column-grade">8.00 Actions Analysis</td></tr></tbody></table>`;
  setup();
  const { result, errors } = await scrapeCourses(['3']);
  assert.deepStrictEqual(errors, {});
  const c = result['3'];
  assert.strictEqual(c.name, 'PROGRAMMING 26/27');
  assert.deepStrictEqual(c.items['40'], { sec: 'General', name: 'Notes', type: 'subsection' });
  assert.deepStrictEqual(c.items['41'], { sec: 'General', name: 'Lab: 2', type: 'resource' }); // el contador solo se quita en subsecciones
  assert.deepStrictEqual(c.items['50'], { sec: 'Notes', name: 'Unit 1', type: 'resource' });
  assert.deepStrictEqual(c.grades, { 'Lab 1': '8.00' });
});

test('detecta asignaturas y su curso académico en "Mis cursos"', async () => {
  const dom = new JSDOM(`<div><h3>2026-27</h3><a href="${BASE}/course/view.php?id=1">PROGRAMACIÓN</a>
    <h3>2025-26</h3><a href="${BASE}/course/view.php?id=2">INFORMÁTICA</a></div>`, { url: BASE + '/my/' });
  Object.assign(global, { document: dom.window.document, NodeFilter: dom.window.NodeFilter });
  assert.deepStrictEqual(await discoverCourses(), [
    { id: '1', name: 'PROGRAMACIÓN', year: '2026-27' },
    { id: '2', name: 'INFORMÁTICA', year: '2025-26' },
  ]);
});

// Estas funciones se ejecutan DENTRO de una página del campus (ventana oculta con la sesión del usuario),
// por eso usan fetch y DOMParser del navegador. Solo leen, nunca envían formularios.

// Lista las asignaturas de "Mis cursos" con el curso académico bajo el que aparecen (p. ej. "2026-27").
async function discoverCourses() {
  for (let i = 0; i < 20 && !document.querySelector('a[href*="course/view.php?id="]'); i++) {
    await new Promise(r => setTimeout(r, 500));
  }
  const yearRe = /^\s*(20\d{2}\s*[-/]\s*\d{2,4})\s*$/;
  const found = new Map();
  let year = null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  for (let el = walker.currentNode; el; el = walker.nextNode()) {
    if (el.children.length === 0 && yearRe.test(el.textContent)) year = el.textContent.trim().replace(/\s+/g, '');
    if (el.tagName === 'A') {
      const m = el.href.match(/course\/view\.php\?id=(\d+)/);
      const name = el.textContent.replace(/\s+/g, ' ').trim();
      if (m && name && !found.has(m[1])) found.set(m[1], { id: m[1], name, year });
    }
  }
  return [...found.values()];
}

// Lee material (con subsecciones), calificaciones y avisos de cada asignatura.
// knownForums: {idAsignatura: [idDiscusión…]} de la foto anterior. De los hilos que no estén ahí (los nuevos)
// se lee también el principio del mensaje, como mucho 5 por asignatura. Sin foto anterior no se lee ninguno.
// knownDone: [idMódulo…] de las tareas sin fecha que ya estaban entregadas en la foto anterior.
// knownDue: {idMódulo: dueText} de las tareas sin fecha cuya fecha ya se leyó de la descripción (por si falla una lectura).
async function scrapeCourses(courseIds, knownForums = {}, knownDone = [], knownDue = {}) {
  const P = new DOMParser();
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const textOf = (el, drop) => {
    if (!el) return '';
    const c = el.cloneNode(true);
    c.querySelectorAll(drop).forEach(x => x.remove());
    return clean(c.textContent);
  };
  const HIDDEN = '.accesshide, .sr-only, .visually-hidden';

  async function get(url) {
    // Límite de 30 s por página: una petición colgada no debe dejar la revisión esperando para siempre
    const r = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(30000) });
    if (r.url.includes('/login/') || new URL(r.url).origin !== location.origin) throw new Error('LOGIN');
    if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
    return P.parseFromString(await r.text(), 'text/html');
  }

  // Las subsecciones muestran un contador ("Actividades: N", "Activities: N" según el idioma del campus):
  // se quita para que subir un archivo no parezca un cambio de nombre
  const activityName = li => {
    const name = textOf(li.querySelector('.instancename') || li.querySelector('.activityname') || li, HIDDEN);
    return (li.classList.contains('modtype_subsection') ? name.replace(/\s*[^\s:]+:\s*\d+\s*$/, '') : name).slice(0, 150);
  };
  const sectionName = li => {
    const s = li.closest('li.section, [data-for="section"]');
    return s ? textOf(s.querySelector('.sectionname, h3'), HIDDEN) : '';
  };

  async function course(id) {
    const items = {}, forums = {}, grades = {};
    const forumModules = [];
    const visited = new Set();

    function collect(doc, secOverride) {
      const subs = [];
      for (const li of doc.querySelectorAll('li.activity')) {
        const mod = li.id.replace('module-', '');
        if (!/^\d+$/.test(mod) || items[mod]) continue;
        // type (resource, forum, assign…) sirve para el enlace /mod/<type>/view.php?id=<mod>
        const type = (li.className.match(/\bmodtype_([a-z0-9_]+)/) || [])[1];
        // locked: el campus lo muestra pero aún no se puede abrir ("No disponible hasta que...", por fecha o por grupo)
        const locked = !!li.querySelector('.availabilityinfo.isrestricted');
        // nodue: tarea sin fecha de entrega en el campus (solo "Apertura" o ninguna fecha), que no sale en el calendario
        const dates = textOf(li.querySelector('[data-region="activity-dates"]'), HIDDEN);
        const nodue = type === 'assign' && !/(Cierre|Cerró|Vencimiento|Due)\s*:/i.test(dates);
        items[mod] = { sec: secOverride || sectionName(li), name: activityName(li), ...(type && { type }), ...(locked && { locked }), ...(nodue && { nodue }) };
        if (li.classList.contains('modtype_forum')) forumModules.push(mod);
        if (li.classList.contains('modtype_subsection')) {
          const a = li.querySelector('a[href*="section.php"]');
          // Solo enlaces del propio campus: un enlace a otra web en la página del curso no se sigue
          if (a && new URL(a.href).origin === location.origin) subs.push({ url: a.href, name: items[mod].name });
        }
      }
      return subs;
    }

    const doc = await get(`/course/view.php?id=${id}`);
    const name = clean(doc.title.replace(/^(Curso|Course):\s*/, '').replace(/\s*\|.*$/, '')); // campus en español o inglés
    let queue = collect(doc);
    // Temas plegados ("un tema por página"): la página del curso solo muestra el título del tema y su material
    // está en /course/section.php?id=<data-id> (así pasa en TC, Electrónica, Programación y Redes)
    for (const s of doc.querySelectorAll('li.section.section-summary[data-id]')) {
      if (!/^\d+$/.test(s.dataset.id)) continue;
      queue.push({ url: new URL(`/course/section.php?id=${s.dataset.id}`, location.origin).href,
        name: textOf(s.querySelector('.sectionname, h3'), HIDDEN) });
    }
    while (queue.length && visited.size < 200) { // subsecciones y temas plegados (pueden estar anidadas; tope de seguridad muy por encima de lo real)
      const s = queue.shift();
      if (visited.has(s.url)) continue;
      visited.add(s.url);
      queue = queue.concat(collect(await get(s.url), s.name));
    }

    // Tareas sin fecha: se mira en su página si ya está entregada. Lo entregado en una revisión anterior
    // (knownDone) no se vuelve a pedir; como mucho 20 páginas por asignatura.
    // dueText: la fecha de la descripción ("Fecha límite de entrega: Miércoles 9 de diciembre de 2026 a las 8:00"),
    // como la escriben algunos profesores en vez de poner la fecha de cierre. Si hay varias, la que va detrás de
    // "entrega", "límite", "hasta", "cierre" o "plazo"; si no, la primera. La lee dateInText (src/deadlines.js).
    const MONTH = /\b\d{1,2}\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre)\b/gi;
    const dueIn = text => {
      const found = [...text.matchAll(MONTH)];
      const m = found.find(f => /(entrega|l[ií]mite|hasta|cierre|plazo)/i.test(text.slice(Math.max(0, f.index - 80), f.index))) || found[0];
      return m ? text.slice(m.index, m.index + 60) : null;
    };
    let asked = 0;
    for (const mod of Object.keys(items).filter(m => items[m].nodue && !items[m].locked)) {
      if (knownDone.includes(mod)) { items[mod].done = true; continue; }
      if (asked++ >= 20) { if (knownDue[mod]) items[mod].dueText = knownDue[mod]; continue; }
      try {
        const page = await get(`/mod/assign/view.php?id=${mod}`);
        if (page.querySelector('.submissionstatussubmitted')) items[mod].done = true;
        const due = dueIn(clean(textOf(page.querySelector('.activity-description'), HIDDEN)));
        if (due) items[mod].dueText = due;
      } catch (e) {
        if (e.message === 'LOGIN') throw e;
        if (knownDue[mod]) items[mod].dueText = knownDue[mod]; // fallo transitorio: conserva la fecha previa
      }
    }

    for (const mod of forumModules) {
      const f = await get(`/mod/forum/view.php?id=${mod}`);
      for (const a of f.querySelectorAll('a[href*="discuss.php?d="]')) {
        const m = a.href.match(/[?&]d=(\d+)/); // solo el parámetro d, no el final de "id="
        if (m && !(m[1] in forums)) forums[m[1]] = clean(a.textContent).slice(0, 150);
      }
    }

    const excerpts = {};
    const known = knownForums[id];
    if (known) {
      for (const d of Object.keys(forums).filter(d => !known.includes(d)).slice(0, 5)) {
        try {
          const p = (await get(`/mod/forum/discuss.php?d=${d}`)).querySelector('.firstpost .post-content-container, .post-content-container');
          const text = textOf(p, HIDDEN);
          if (text) excerpts[d] = text.length > 200 ? text.slice(0, 200).trimEnd() + '…' : text;
        } catch (e) { if (e.message === 'LOGIN') throw e; } // sin el texto, el aviso sale igual, solo con el título
      }
    }

    const g = await get(`/grade/report/user/index.php?id=${id}`);
    for (const tr of g.querySelectorAll('table.user-grade tbody tr')) {
      const th = tr.querySelector('th');
      // .rowtitle tiene solo el nombre; sin ella se quita la etiqueta del tipo ("Tarea", "Cuestionario")
      let key = (textOf(th && th.querySelector('.rowtitle'), HIDDEN) || textOf(th, HIDDEN + ', .text-uppercase')).slice(0, 120);
      if (!key) continue;
      const cell = tr.querySelector('td.column-grade') || tr.querySelectorAll('td')[1];
      const value = textOf(cell, HIDDEN + ', .action-menu, .dropdown').replace(/\s*(Acciones|Actions).*$/, '');
      for (let n = 2; key in grades; n++) key = key.replace(/ #\d+$/, '') + ` #${n}`;
      grades[key] = value;
    }
    // full: la foto incluye los temas plegados (desde la 1.7.0)
    return { name, items, grades, forums, excerpts, full: true };
  }

  const result = {}, errors = {};
  for (const id of courseIds) {
    try { result[id] = await course(id); }
    catch (e) {
      if (e.message === 'LOGIN') return { login: true };
      errors[id] = e.message;
    }
  }
  return { result, errors };
}

// "Próximos eventos" del calendario, con el mismo servicio interno que usa la página del calendario de Moodle.
// Solo lee. done = el campus ya no ofrece "Agregar entrega" o "Intentar cuestionario" (comprobado: es lo ya entregado).
async function upcomingEvents() {
  for (let i = 0; i < 20 && (typeof M === 'undefined' || !M.cfg || !M.cfg.sesskey); i++) {
    await new Promise(r => setTimeout(r, 250));
  }
  if (typeof M === 'undefined' || !M.cfg || !M.cfg.sesskey) throw new Error('no se pudo iniciar el calendario');
  const call = [{ index: 0, methodname: 'core_calendar_get_calendar_upcoming_view', args: { courseid: 1, categoryid: 0 } }];
  const r = await fetch(`/lib/ajax/service.php?sesskey=${M.cfg.sesskey}&info=core_calendar_get_calendar_upcoming_view`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(call), signal: AbortSignal.timeout(30000),
  });
  if (r.url.includes('/login/') || new URL(r.url).origin !== location.origin) throw new Error('sesión caducada');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const [res] = await r.json();
  if (!res || res.error) throw new Error((res && res.exception && res.exception.message) || 'sin respuesta');
  return res.data.events.map(e => ({
    id: String(e.id), name: e.name, type: e.eventtype, module: e.modulename, at: e.timesort * 1000,
    courseId: e.course ? String(e.course.id) : '', course: e.course ? e.course.fullname : '', url: e.url,
    done: !(e.action && e.action.actionable),
  }));
}

module.exports = { discoverCourses, scrapeCourses, upcomingEvents };

// Paneles redimensionables y reordenables de la pantalla principal, de "Mi curso" y de Ajustes, sin frameworks.
// Cada pantalla tiene dos columnas de paneles (data-panel en el HTML). Entre columnas hay un separador vertical y entre
// paneles apilados, uno horizontal: se arrastran con el ratón (o con las flechas, con el separador seleccionado) y con
// doble clic vuelven a su tamaño. Los paneles se cambian de sitio arrastrando su cabecera sobre otro.
// Lo elegido se guarda en localStorage ("layout.v1.<pantalla>"); "Restaurar diseño" (Ajustes) lo borra.
// Las funciones puras (validLayout, resizePair, clampLeft, swapPanels) tienen test en test/layout.test.js.

const MIN_PANEL = 110; // alto mínimo de un panel al redimensionar (px)
const MIN_COL = 260;   // ancho mínimo de una columna (px)
const MAX_PX = 10000;  // cota superior razonable para tamaños guardados en localStorage

// Diseño guardado: { order: [[ids…], [ids…]], left: px | null, weights: {id: px} }. Si no encaja con los paneles de la
// pantalla (otra versión, datos rotos), se usa el de por defecto.
function validLayout(saved, defaults) {
  const all = defaults.order.flat();
  const ok = saved && typeof saved === 'object' && Array.isArray(saved.order) && saved.order.length === 2
    && saved.order.every(c => Array.isArray(c) && c.every(id => typeof id === 'string'))
    && saved.order.flat().length === all.length && all.every(id => saved.order.flat().includes(id));
  if (!ok) return { order: defaults.order.map(c => c.slice()), left: null, weights: {} };
  const weights = {};
  if (saved.weights && typeof saved.weights === 'object') {
    for (const id of all) {
      if (!Object.hasOwn(saved.weights, id)) continue;
      const w = saved.weights[id];
      if (typeof w === 'number' && Number.isFinite(w) && w > 0 && w <= MAX_PX) weights[id] = w;
    }
  }
  const left = typeof saved.left === 'number' && Number.isFinite(saved.left) && saved.left > 0 && saved.left <= MAX_PX ? saved.left : null;
  return { order: saved.order.map(c => c.slice()), left, weights };
}

// Mueve el borde entre dos paneles d px (a crece, b mengua), sin bajar ninguno de min
function resizePair(a, b, d, min = MIN_PANEL) {
  const total = a + b;
  const na = Math.min(Math.max(a + d, min), total - min);
  return total < 2 * min ? [a, b] : [na, total - na];
}

// Ancho de la columna izquierda dentro de un ancho total, dejando las dos columnas con su mínimo
const clampLeft = (left, total, min = MIN_COL) => Math.min(Math.max(left, min), Math.max(min, total - min));

// Intercambia dos paneles (pueden estar en columnas distintas)
function swapPanels(order, a, b) {
  const out = order.map(c => c.slice());
  const pa = out.findIndex(c => c.includes(a)), pb = out.findIndex(c => c.includes(b));
  if (pa < 0 || pb < 0 || a === b) return out;
  const ia = out[pa].indexOf(a), ib = out[pb].indexOf(b);
  out[pa][ia] = b; out[pb][ib] = a;
  return out;
}

// ---------- En la ventana ----------
function setupLayout(view, defaults) {
  const key = `layout.v1.${view.id}`;
  const panels = {};
  for (const p of view.querySelectorAll(':scope > [data-panel]')) panels[p.dataset.panel] = p;
  const load = () => { try { return validLayout(JSON.parse(localStorage.getItem(key)), defaults); } catch { return validLayout(null, defaults); } };
  const store = () => { try { localStorage.setItem(key, JSON.stringify(layout)); } catch { /* sin almacenamiento: no se recuerda */ } };
  let layout = load();

  const cols = [0, 1].map(i => { const c = document.createElement('div'); c.className = 'col'; c.dataset.col = i; return c; });
  const vsplit = splitter('vertical');
  view.replaceChildren(cols[0], vsplit, cols[1]);
  view.classList.add('layout');

  function splitter(orientation) {
    const s = document.createElement('div');
    s.className = 'splitter ' + (orientation === 'vertical' ? 'v' : 'h');
    s.setAttribute('role', 'separator');
    s.setAttribute('aria-orientation', orientation);
    s.setAttribute('aria-label', orientation === 'vertical' ? 'Cambiar el ancho de las columnas' : 'Cambiar el alto de los paneles');
    s.title = 'Arrastra para cambiar el tamaño. Doble clic: tamaño por defecto';
    s.tabIndex = 0;
    return s;
  }
  const visible = col => [...col.children].filter(e => e.dataset.panel && !e.hidden);

  // Coloca los paneles según el orden, con un separador delante de cada uno menos el primero. Los separadores no se
  // vuelven a crear al redimensionar (el que se arrastra perdería el puntero): apply() solo los muestra u oculta.
  function render() {
    cols.forEach((col, i) => {
      col.replaceChildren(...layout.order[i].flatMap((id, j) => j ? [splitter('horizontal'), panels[id]] : [panels[id]]));
    });
    apply();
  }
  // Panel visible más cercano antes de un separador (puede haber paneles ocultos en medio)
  function panelBefore(s) {
    let e = s.previousElementSibling;
    while (e && !(e.dataset.panel && !e.hidden)) e = e.previousElementSibling;
    return e;
  }
  function apply() {
    for (const col of cols) {
      const vis = visible(col);
      // Un separador se ve si el panel que tiene detrás se ve y hay otro visible antes
      for (const s of col.querySelectorAll(':scope > .splitter')) {
        const show = !s.nextElementSibling.hidden && !!panelBefore(s);
        if (s.hidden !== !show) s.hidden = !show;
      }
      if (col.hidden !== !vis.length) col.hidden = !vis.length;
      for (const id of layout.order[cols.indexOf(col)]) {
        const p = panels[id], w = layout.weights[id];
        // Base = alto elegido; si la ventana crece o mengua, el espacio se reparte en proporción a ese alto
        p.style.flex = w ? `${w} 1 ${w}px` : '';
        p.classList.toggle('sized', !!w);
      }
    }
    const noV = cols.some(c => c.hidden);
    if (vsplit.hidden !== noV) vsplit.hidden = noV;
    if (layout.left && !vsplit.hidden) {
      const vw = view.getBoundingClientRect().width;
      const leftPx = vw > 0 && vw >= 760 ? clampLeft(layout.left, vw - vsplit.getBoundingClientRect().width) : layout.left;
      view.style.setProperty('--left', `${leftPx}px`);
    } else {
      view.style.removeProperty('--left');
    }
  }

  // Al redimensionar dentro de una columna, todos sus paneles visibles pasan a tener su alto actual como peso
  function freezeColumn(col) {
    for (const p of visible(col)) layout.weights[p.dataset.panel] = p.getBoundingClientRect().height;
  }
  function moveH(s, d) {
    const col = s.parentElement, a = panelBefore(s), b = s.nextElementSibling;
    if (!a || !b) return;
    freezeColumn(col);
    const [na, nb] = resizePair(layout.weights[a.dataset.panel], layout.weights[b.dataset.panel], d);
    layout.weights[a.dataset.panel] = na; layout.weights[b.dataset.panel] = nb;
    apply();
  }
  function moveV(d) {
    const total = view.getBoundingClientRect().width - vsplit.getBoundingClientRect().width;
    layout.left = clampLeft((layout.left || cols[0].getBoundingClientRect().width) + d, total);
    apply();
  }

  // Arrastre de los separadores (puntero) y flechas del teclado
  // En el arrastre con ratón se miden los tamaños una sola vez al empezar para evitar lecturas de layout en cada píxel.
  view.addEventListener('pointerdown', e => {
    const s = e.target.closest('.splitter');
    if (!s || e.button !== 0) return;
    e.preventDefault();
    s.setPointerCapture(e.pointerId);
    s.classList.add('active');
    const isV = s.classList.contains('v');
    let last = isV ? e.clientX : e.clientY;
    let total = 0, a = null, b = null;
    if (isV) {
      total = view.getBoundingClientRect().width - vsplit.getBoundingClientRect().width;
      if (!layout.left) layout.left = cols[0].getBoundingClientRect().width;
    } else {
      a = panelBefore(s); b = s.nextElementSibling;
      if (a && b) freezeColumn(s.parentElement);
    }
    const onMove = ev => {
      const pos = isV ? ev.clientX : ev.clientY;
      const d = pos - last;
      if (!d) return;
      last = pos;
      if (isV) {
        layout.left = clampLeft(layout.left + d, total);
        view.style.setProperty('--left', `${layout.left}px`);
      } else if (a && b) {
        const [na, nb] = resizePair(layout.weights[a.dataset.panel], layout.weights[b.dataset.panel], d);
        layout.weights[a.dataset.panel] = na; layout.weights[b.dataset.panel] = nb;
        a.style.flex = `${na} 1 ${na}px`; a.classList.add('sized');
        b.style.flex = `${nb} 1 ${nb}px`; b.classList.add('sized');
      }
    };
    const onUp = () => {
      s.classList.remove('active');
      s.removeEventListener('pointermove', onMove);
      s.removeEventListener('pointerup', onUp);
      s.removeEventListener('pointercancel', onUp);
      apply();
      store();
    };
    s.addEventListener('pointermove', onMove);
    s.addEventListener('pointerup', onUp);
    s.addEventListener('pointercancel', onUp);
  });
  view.addEventListener('keydown', e => {
    const s = e.target.closest && e.target.closest('.splitter');
    if (!s) return;
    const v = s.classList.contains('v');
    const d = { ArrowLeft: v ? -20 : 0, ArrowRight: v ? 20 : 0, ArrowUp: v ? 0 : -20, ArrowDown: v ? 0 : 20 }[e.key];
    if (!d) return;
    e.preventDefault();
    if (v) moveV(d); else moveH(s, d);
    store();
  });
  // Doble clic: el separador vertical vuelve al ancho por defecto; uno horizontal, su columna a los altos por defecto
  view.addEventListener('dblclick', e => {
    const s = e.target.closest('.splitter');
    if (!s) return;
    if (s.classList.contains('v')) layout.left = null;
    else for (const id of layout.order[Number(s.parentElement.dataset.col)]) delete layout.weights[id];
    apply(); store();
  });

  // Cambiar paneles de sitio: arrastrar la cabecera de uno y soltarla encima de otro
  let dragged = null;
  for (const [id, p] of Object.entries(panels)) {
    const head = p.querySelector(':scope > h2, :scope > .panel-head');
    if (!head) continue;
    head.draggable = true;
    head.classList.add('drag-handle');
    head.title = 'Arrastra para cambiar este panel de sitio';
    head.addEventListener('dragstart', e => {
      dragged = id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
      p.classList.add('dragging');
    });
    head.addEventListener('dragend', () => {
      dragged = null;
      p.classList.remove('dragging');
      for (const q of Object.values(panels)) q.classList.remove('drop-target');
    });
    p.addEventListener('dragover', e => {
      if (!dragged || dragged === id) return;
      e.preventDefault();
      p.classList.add('drop-target');
    });
    p.addEventListener('dragleave', e => { if (!p.contains(e.relatedTarget)) p.classList.remove('drop-target'); });
    p.addEventListener('drop', e => {
      if (!dragged || dragged === id) return;
      e.preventDefault();
      p.classList.remove('drop-target');
      layout.order = swapPanels(layout.order, dragged, id);
      // Los altos guardados eran para el sitio anterior: las columnas afectadas vuelven a los de por defecto
      for (const c of layout.order) if (c.includes(dragged) || c.includes(id)) for (const x of c) delete layout.weights[x];
      render(); store();
    });
  }

  // Un panel que aparece o desaparece (Próximas entregas, Mi curso sin horario) recoloca los separadores
  // (solo se observan los paneles: apply() cambia el hidden de columnas y separadores y no debe volver a llamarse)
  const watch = new MutationObserver(apply);
  for (const p of Object.values(panels)) watch.observe(p, { attributes: true, attributeFilter: ['hidden'] });
  if (typeof ResizeObserver === 'function') new ResizeObserver(apply).observe(view);
  render();
  return { reset() { try { localStorage.removeItem(key); } catch { /* nada */ } layout = load(); render(); } };
}

if (typeof module !== 'undefined') module.exports = { validLayout, resizePair, clampLeft, swapPanels, MIN_PANEL, MIN_COL };

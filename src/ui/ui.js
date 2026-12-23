const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const hhmm = iso => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const when = iso => new Date(iso).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Tema: claro, oscuro o automático según el sistema (guardado en localStorage y aplicado al instante)
const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
const loadTheme = () => {
  try { const t = localStorage.getItem('theme'); return t === 'light' || t === 'dark' ? t : 'auto'; }
  catch { return 'auto'; }
};
const saveTheme = m => { try { localStorage.setItem('theme', m); } catch { /* sin almacenamiento */ } };
// data-theme queda siempre en "light" o "dark" (con "Automático", el del sistema): el CSS solo tiene una copia del oscuro
function applyTheme(pref) {
  const mode = pref === 'light' || pref === 'dark' ? pref : 'auto';
  const dark = mode === 'auto' ? themeMedia.matches : mode === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').value = mode;
  if (window.vigia && window.vigia.setTheme) window.vigia.setTheme(dark);
}
applyTheme(loadTheme());

let state = null;
// Evita reconstruir listas grandes del DOM cuando el estado recibido no cambia su contenido
const rendered = {};
const unchanged = (k, v) => { const j = JSON.stringify(v); if (rendered[k] === j) return true; rendered[k] = j; return false; };

function render(s) {
  state = s;
  $('check').disabled = s.running;
  $('check').textContent = s.running ? 'Revisando…' : 'Revisar ahora';

  let status = s.lastCheck ? `Revisado a las ${hhmm(s.lastCheck)}.` : 'Aún no se ha revisado.';
  if (s.config.paused) status += ' Vigilancia en pausa.';
  else if (s.nextCheck && !s.running) status += ` Próxima revisión a las ${hhmm(s.nextCheck)}.`;
  const n = (s.pending || []).length;
  if (n) status += ` ${n} aviso${n > 1 ? 's' : ''} esperando a que acabe el silencio.`;
  $('status').textContent = status;

  const alert = $('alert');
  $('login').hidden = !s.needsLogin; // con la sesión abierta no hace falta
  alert.hidden = !(s.needsLogin || s.lastError);
  alert.className = 'alert' + (s.needsLogin ? ' info' : '');
  alert.textContent = s.needsLogin
    ? 'La sesión del campus ha caducado. Pulsa "Iniciar sesión" y entra con tu cuenta de la UCLM.'
    : (s.lastError || '');

  $('update').hidden = !s.update;
  $('updateText').textContent = s.update ? `Hay una versión nueva de Vigía del Campus (${s.update}). Instálala encima: conservas tus ajustes.` : '';

  const c = s.config;
  const rem = Array.isArray(c.reminders) ? c.reminders : [24, 2];
  renderCourses(s);
  renderDeadlines(s.deadlines || [], s.undated || [], rem);
  renderHistory(s.history);
  renderLastQuiet(s.checkLog || [], s.history);
  renderCheckLog(s.checkLog || []);
  renderCourseInfo(s.courseInfo);

  $('interval').value = String(c.intervalMin);
  $('quietFrom').value = c.quietFrom == null ? '' : String(c.quietFrom);
  $('quietTo').value = String(c.quietTo);
  $('quietTo').disabled = c.quietFrom == null;
  $('remind1').value = rem[0] ? String(rem[0]) : '';
  $('remind2').value = rem[1] ? String(rem[1]) : '';
  if (document.activeElement !== $('topic')) $('topic').value = c.ntfyTopic;
  const tgInput = $('tgToken');
  if (document.activeElement !== tgInput) tgInput.value = '';
  tgInput.placeholder = c.hasTgToken ? 'Código guardado (pega otro para cambiarlo)' : '123456789:AA…';
  $('pairCode').textContent = s.pairCode;
  const tg = $('tgStatus');
  tg.className = 'hint' + (c.tgChatId ? ' ok' : '');
  tg.textContent = c.tgChatId
    ? `Conectado al chat de ${c.tgChatName || 'Telegram'}. Los avisos llegarán ahí.`
    : (c.hasTgToken ? `Falta detectar tu chat: escribe ${s.pairCode} a tu bot y pulsa "Detectar mi chat".` : '');
  $('weeklySummary').checked = c.weeklySummary !== false;
  $('autostart').checked = c.openAtLogin;
  renderSync(s);
}

// Sincronización con Windows/Linux en el mismo PC: carpeta elegida, última escritura y si hubo algún problema
function renderSync(s) {
  const dir = s.config.syncDir;
  $('syncChoose').textContent = dir ? 'Cambiar carpeta…' : 'Elegir carpeta…';
  $('syncClear').hidden = !dir;
  const st = $('syncStatus');
  st.className = 'hint' + (dir && s.syncError ? ' error' : '');
  if (!dir) {
    st.textContent = 'Si también tienes la app en el otro sistema de este PC, elige en los dos una misma carpeta que vean ambos '
      + '(por ejemplo, en la partición de Windows): así comparten lo ya avisado y no repiten avisos al cambiar de sistema.';
  } else if (s.syncError) {
    st.textContent = `${dir}: ${s.syncError}`;
  } else {
    st.textContent = `Carpeta: ${dir}.` + (s.syncAt ? ` Guardado a las ${hhmm(s.syncAt)}.` : '')
      + (s.syncFrom ? ` Recogido lo que dejó ${s.syncFrom}.` : '');
  }
}

// Cursos académicos plegados o desplegados a mano: se recuerda en este ordenador
const loadOpenYears = () => { try { return JSON.parse(localStorage.getItem('openYears')) || {}; } catch { return {}; } };
const saveOpenYears = o => { try { localStorage.setItem('openYears', JSON.stringify(o)); } catch { /* sin almacenamiento: no se recuerda */ } };

function renderCourses(s) {
  const box = $('courses');
  if (!s.knownCourses.length) return;
  const recent = new Set();
  // Novedades de los últimos 7 días que no se han marcado como leídas
  const since = Math.max(Date.now() - 7 * 864e5, s.seenAt ? Date.parse(s.seenAt) || 0 : 0);
  // Por id de la asignatura; el historial anterior a la 1.1.0 no lo guardaba y se compara por nombre
  for (const h of s.history) if (new Date(h.at) > since) h.groups.forEach(g => recent.add(g.id || g.course));
  $('markRead').hidden = !recent.size;
  if (unchanged('courses', [s.knownCourses, s.config.courses, [...recent]])) return;

  box.replaceChildren();
  const watched = s.config.courses || [];
  const years = [...new Set(s.knownCourses.map(c => c.year || 'Otras'))];
  const latest = years.filter(y => y !== 'Otras').sort().pop();
  const openYears = loadOpenYears();
  for (const year of years) {
    const list = s.knownCourses.filter(c => (c.year || 'Otras') === year);
    const n = list.filter(c => watched.includes(c.id)).length;
    // Por defecto: desplegado el curso más reciente y los que tengan alguna asignatura vigilada
    const group = el('details', 'year-group');
    group.open = year in openYears ? openYears[year] : (year === latest || n > 0);
    const count = n ? `${n} de ${list.length} vigilada${list.length > 1 ? 's' : ''}` : `${list.length} asignatura${list.length > 1 ? 's' : ''}`;
    const summary = el('summary', 'year', `${year} · ${count}`);
    summary.addEventListener('click', () => { const o = loadOpenYears(); o[year] = !group.open; saveOpenYears(o); });
    group.append(summary);
    for (const c of list) {
      const row = el('label', 'course');
      const cb = el('input'); cb.type = 'checkbox'; cb.value = c.id;
      cb.checked = watched.includes(c.id);
      cb.addEventListener('change', saveCourses);
      const hasNews = recent.has(c.id) || recent.has(c.name);
      const bar = el('span', 'bar' + (hasNews ? ' on' : ''));
      bar.title = hasNews ? 'Novedades esta semana' : '';
      row.append(cb, el('span', null, c.name), bar);
      group.append(row);
    }
    box.append(group);
  }
}

// Enlace que abre una página del campus en el navegador
function campusLink(text, path, title) {
  const a = el('a', null, text);
  a.href = '#';
  a.title = title;
  a.addEventListener('click', e => { e.preventDefault(); window.vigia.openCampus(path); });
  return a;
}

const reminderLabel = h => (h % 24 === 0 ? `${h / 24} día${h > 24 ? 's' : ''}` : `${h} hora${h > 1 ? 's' : ''}`);

// Entregas que aún no han vencido: primero las pendientes por fecha, después las que no tienen fecha en el campus
// y al final las entregadas. En rojo las pendientes de menos de 24 horas.
// undated: tareas sin fecha en el campus; si el título lleva la fecha, traen at.
function renderDeadlines(deadlines, undated, reminders = [24, 2]) {
  const list = $('deadlines');
  const now = Date.now();
  const rank = d => (d.done ? 2 : (d.at ? 0 : 1));
  const next = deadlines.filter(d => d.at > now).concat(undated)
    .sort((a, b) => rank(a) - rank(b) || (a.at || 0) - (b.at || 0) || a.course.localeCompare(b.course));
  $('deadlinesPanel').hidden = !next.length;
  $('deadlinesHint').textContent = (reminders.length
    ? `Te aviso al móvil ${reminders.map(reminderLabel).join(' y ')} antes de cada una que no hayas entregado.`
    : 'Recordatorios de entregas desactivados en Ajustes.')
    + (undated.some(d => !d.at) ? ' Las que no tienen fecha no llevan recordatorio.' : '');
  list.replaceChildren();
  for (const d of next) {
    const li = el('li', d.done ? 'done' : (d.at && d.at - now < 864e5 ? 'soon' : null));
    const name = d.path ? campusLink(d.name, d.path, 'Abrir la tarea en el navegador') : el('span', null, d.name);
    const note = d.done ? ' · Entregada'
      : (undated.includes(d) && d.at ? (d.from === 'desc' ? ' · Fecha de la descripción' : ' · Fecha del título') : '');
    li.append(name, el('span', 'course-name', d.course + note), el('time', null, d.at ? when(new Date(d.at).toISOString()) : 'Sin fecha'));
    list.append(li);
  }
}

function renderHistory(history) {
  const list = $('history');
  if (!history.length || unchanged('history', history)) return;
  list.replaceChildren();
  for (const h of history) {
    const li = el('li');
    li.append(el('time', null, when(h.at)));
    if (h.note) li.append(el('p', 'note', h.note));
    for (const g of h.groups) {
      // Las novedades antiguas no guardaban el id ni los enlaces: se muestran como texto
      const h3 = el('h3');
      h3.append(g.id ? campusLink(g.course, `/course/view.php?id=${g.id}`, 'Abrir la asignatura en el navegador') : g.course);
      li.append(h3);
      const ul = el('ul');
      g.changes.forEach(ch => {
        const item = el('li');
        if (typeof ch === 'string') item.textContent = ch;
        else if (!ch.path) item.textContent = ch.text;
        else item.append(campusLink(ch.text, ch.path, 'Abrir en el navegador'));
        if (ch.detail) item.append(el('p', 'detail', ch.detail)); // principio del mensaje de un aviso nuevo
        ul.append(item);
      });
      li.append(ul);
    }
    list.append(li);
  }
}

// Las revisiones automáticas sin cambios no se apuntan en Novedades (la llenarían cada hora): si la última fue bien y
// no dejó nada en la lista, una línea arriba lo dice. checkLog guarda la hora del final; la novedad, una de en medio.
function lastQuietText(log, history) {
  const last = log[0];
  if (!last || last.status !== 'ok') return '';
  const end = Date.parse(last.at), start = end - (last.secs + 1) * 1000;
  if (history.length && Date.parse(history[0].at) >= start) return ''; // esa revisión ya tiene su entrada
  const today = new Date().toDateString() === new Date(end).toDateString();
  return `Última revisión: ${today ? 'hoy a las ' + hhmm(last.at) : when(last.at)}, sin novedades.`;
}
function renderLastQuiet(log, history) {
  const text = lastQuietText(log, history);
  $('lastQuiet').hidden = !text;
  $('lastQuiet').textContent = text;
}

// Últimas revisiones: hora, resultado y cuánto tardó; si falló, por qué y cuándo lo vuelve a intentar
const STATUS = { ok: 'Bien', partial: 'Con avisos', login: 'Sesión caducada', offline: 'Sin conexión', timeout: 'Tardó demasiado', error: 'Falló' };
function renderCheckLog(log) {
  const list = $('checkLog');
  if (!log.length || unchanged('checkLog', log)) return;
  list.replaceChildren();
  const today = new Date().toDateString();
  for (const e of log) {
    const li = el('li');
    const at = new Date(e.at).toDateString() === today ? hhmm(e.at) : when(e.at);
    li.append(el('span', null, `${at} · `), el('span', e.status === 'ok' ? 'ok' : (e.status === 'partial' ? null : 'fail'), STATUS[e.status] || e.status),
      el('span', null, ` · ${e.secs} s${e.manual ? ' · a mano' : ''}`));
    const extra = [e.detail, e.next && `Reintento a las ${hhmm(e.next)}.`].filter(Boolean).join(' ');
    if (extra) li.append(el('span', 'detail', extra));
    list.append(li);
  }
}

function saveCourses() {
  const ids = [...document.querySelectorAll('#courses input:checked')].map(i => i.value);
  window.vigia.saveConfig({ courses: ids }).then(render);
}

// Pantallas: la principal, Mi curso (calendario) y Ajustes (tuerca). Cada botón abre la suya o, si ya está abierta,
// vuelve a la principal; el botón queda marcado mientras su pantalla está abierta.
const VIEWS = { courseView: ['courseBtn', 'Mi curso'], settings: ['settingsBtn', 'Ajustes'] };
function showView(id) {
  $('mainView').hidden = id !== 'mainView';
  for (const [view, [btn, title]] of Object.entries(VIEWS)) {
    $(view).hidden = view !== id;
    $(btn).setAttribute('aria-pressed', String(view === id));
    $(btn).title = view === id ? 'Volver' : title;
  }
}
for (const [view, [btn]] of Object.entries(VIEWS)) $(btn).addEventListener('click', () => showView($(view).hidden ? view : 'mainView'));

// Mi curso: horario de la semana (hoy marcado), próximas fechas y cómo se evalúa cada asignatura
const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const dayLabel = ms => new Date(ms).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const localDate = s => {
  const m = typeof s === 'string' && s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es-ES');
};
const pct = n => `${String(n).replace('.', ',')} %`;
let evalCourse = null; // asignatura elegida en "Cómo se evalúa"
function renderCourseInfo(info) {
  $('courseBtn').hidden = !info;
  if (!info) { rendered.courseInfo = ''; if (!$('courseView').hidden) showView('mainView'); return; }
  const ids = Object.keys(info.evaluation);
  if (!ids.includes(evalCourse)) evalCourse = ids[0];
  const now = new Date();
  const today = now.getDay(); // 1 = lunes
  const hm = now.toTimeString().slice(0, 5);
  if (unchanged('courseInfo', [info, evalCourse, today, hm])) return;
  const short = id => (info.courses[id] && info.courses[id].short) || '';
  const full = id => (info.courses[id] && info.courses[id].name) || id;
  // Sin horario ni fechas solo está la evaluación de las guías docentes
  for (const s of document.querySelectorAll('#courseView .timetable, #courseView .dates')) s.hidden = !info.hasCalendar;
  $('courseView').classList.toggle('only-eval', !info.hasCalendar);
  $('courseSources').hidden = !info.hasCalendar;
  $('courseTitle').textContent = `Horario · ${info.title}`;
  $('scheduleNote').textContent = info.scheduleNote || '';
  $('eventsNote').textContent = info.eventsNote || '';
  const updated = info.updated && localDate(info.updated);
  $('courseSources').textContent = [info.sources, updated && `Actualizado el ${updated}.`].filter(Boolean).join(' ');

  const week = $('week');
  week.replaceChildren();
  for (const d of info.week) {
    const col = el('div', 'day' + (d.day === today ? ' today' : ''));
    col.append(el('h3', null, DAYS[d.day - 1]));
    for (const s of d.slots) {
      const current = d.day === today && s.from <= hm && hm < s.to; // la clase que hay ahora
      const card = el('div', 'slot' + (s.kind === 'Teoría' ? '' : ' lab') + (current ? ' now' : ''));
      card.title = full(s.course);
      card.append(el('span', 'time', `${s.from}–${s.to}`), el('strong', null, short(s.course) || full(s.course)),
        el('span', 'kind', [s.kind, s.room && `aula ${s.room}`].filter(Boolean).join(' · ')));
      col.append(card);
    }
    week.append(col);
  }

  const list = $('dates');
  list.replaceChildren();
  if (!info.dates.length) list.append(el('li', 'empty', 'No quedan fechas apuntadas.'));
  for (const e of info.dates) {
    const li = el('li', e.kind || null);
    li.append(el('time', null, dayLabel(e.at) + (e.time ? `, ${e.time}` : '')));
    const body = el('div');
    const head = el('p', 'what');
    if (e.course) head.append(el('span', 'tag', short(e.course) || full(e.course)));
    head.append(e.text);
    body.append(head);
    if (e.warn) body.append(el('p', 'warn', e.warn));
    if (e.note) body.append(el('p', 'detail', e.note));
    li.append(body);
    list.append(li);
  }

  // Una asignatura cada vez: se elige con los botones de arriba (por defecto, la primera)
  const tabs = $('evalTabs');
  const keepFocus = tabs.contains(document.activeElement);
  tabs.replaceChildren();
  for (const id of ids) {
    const b = el('button', 'ghost small', short(id) || full(id));
    b.title = full(id);
    b.setAttribute('aria-pressed', String(id === evalCourse));
    b.addEventListener('click', () => { evalCourse = id; renderCourseInfo(info); });
    tabs.append(b);
    if (keepFocus && id === evalCourse) b.focus();
  }
  const ev = $('evaluation');
  ev.replaceChildren();
  if (!ids.length) ev.append(el('p', 'empty', 'Todavía no hay datos de evaluación disponibles.'));
  for (const [id, c] of Object.entries(info.evaluation)) {
    if (id !== evalCourse) continue;
    const box = el('div', 'eval');
    box.append(el('h3', null, full(id)));
    const ul = el('ul', 'parts');
    for (const p of c.parts || []) {
      const li = el('li');
      li.append(el('span', 'weight', pct(p.weight)), el('span', null, p.name),
        el('span', 'min', [p.min != null && `mín. ${String(p.min).replace('.', ',')}`, p.note].filter(Boolean).join(' · ')));
      if (p.text) li.append(el('span', 'ptext', p.text)); // descripción de la guía docente
      ul.append(li);
    }
    box.append(ul);
    const list = (title, lines) => {
      if (!lines || !lines.length) return;
      if (title) box.append(el('h4', null, title));
      const notes = el('ul', 'notes');
      for (const n of lines) notes.append(el('li', null, n));
      box.append(notes);
    };
    for (const k of c.criteria || []) list(k.title, k.lines);
    list(c.guide ? 'Además (presentaciones y avisos de los profesores)' : '', c.notes);
    if (c.guide) box.append(el('p', 'hint', `Guía docente ${c.guide.year} de la UCLM` +
      (c.guide.fetchedAt ? `, revisada el ${new Date(c.guide.fetchedAt).toLocaleDateString('es-ES')}.` : '.')));
    ev.append(box);
  }
}
$('check').addEventListener('click', () => window.vigia.checkNow());
$('markRead').addEventListener('click', () => window.vigia.markRead().then(render));
$('login').addEventListener('click', () => window.vigia.login());
$('interval').addEventListener('change', e => window.vigia.saveConfig({ intervalMin: Number(e.target.value) }).then(render));
// Horas del silencio: "desde las 0:00" … "desde las 23:00", y "hasta las …"
for (let h = 0; h < 24; h++) {
  const opt = t => { const o = el('option', null, `${t} las ${h}:00`); o.value = String(h); return o; };
  $('quietFrom').append(opt('Desde'));
  $('quietTo').append(opt('hasta'));
}
$('quietFrom').addEventListener('change', e => window.vigia.saveConfig({ quietFrom: e.target.value === '' ? null : Number(e.target.value) }).then(render));
$('quietTo').addEventListener('change', e => window.vigia.saveConfig({ quietTo: Number(e.target.value) }).then(render));
for (const h of [72, 48, 24, 12, 6, 3, 2, 1]) {
  const opt = () => { const o = el('option', null, `${reminderLabel(h)} antes`); o.value = String(h); return o; };
  $('remind1').append(opt());
  $('remind2').append(opt());
}
function saveReminders() {
  const vals = [$('remind1').value, $('remind2').value].filter(Boolean).map(Number);
  window.vigia.saveConfig({ reminders: vals }).then(render);
}
$('remind1').addEventListener('change', saveReminders);
$('remind2').addEventListener('change', saveReminders);
$('topic').addEventListener('change', e => window.vigia.saveConfig({ ntfyTopic: e.target.value }).then(render));
$('weeklySummary').addEventListener('change', e => window.vigia.saveConfig({ weeklySummary: e.target.checked }).then(render));
$('syncChoose').addEventListener('click', () => window.vigia.chooseSyncDir().then(render));
$('syncClear').addEventListener('click', () => window.vigia.clearSyncDir().then(render));
$('autostart').addEventListener('change', e => window.vigia.saveConfig({ openAtLogin: e.target.checked }).then(render));
$('newTopic').addEventListener('click', async () => {
  const topic = await window.vigia.newTopic();
  render(await window.vigia.saveConfig({ ntfyTopic: topic }));
});
$('tgToken').addEventListener('change', e => {
  const val = e.target.value.trim();
  const cfg = val ? { tgToken: val } : { clearTgToken: true };
  window.vigia.saveConfig(cfg).then(s => {
    e.target.value = '';
    render(s);
    if (val && !s.config.hasTgToken) $('tgStatus').textContent = 'Ese código no parece válido. Cópialo entero desde BotFather.';
  });
});
$('tgDetect').addEventListener('click', async () => {
  const val = $('tgToken').value.trim();
  if (val) {
    const s = await window.vigia.saveConfig({ tgToken: val }); // por si aún no se guardó
    $('tgToken').value = '';
    render(s);
  }
  $('tgStatus').className = 'hint';
  $('tgStatus').textContent = 'Comprobando…';
  const r = await window.vigia.tgDetect();
  if (r.error) $('tgStatus').textContent = r.error; else render(r.state);
});
$('botfatherLink').addEventListener('click', e => { e.preventDefault(); window.vigia.openBotFather(); });
$('testPush').addEventListener('click', async () => {
  if (!state) return;
  const out = $('testResult');
  const c = state.config;
  if (!c.ntfyTopic && !c.tgChatId) { out.textContent = 'Primero configura Telegram o ntfy.'; return; }
  out.textContent = 'Enviando…';
  try {
    const errors = await window.vigia.testPush();
    out.textContent = errors.length ? 'Falló: ' + errors.join('; ') : 'Enviado. Mira el móvil.';
  } catch { out.textContent = 'No se pudo enviar. Revisa la conexión.'; }
});
$('ntfyLink').addEventListener('click', e => { e.preventDefault(); window.vigia.openNtfy(); });
$('updateLink').addEventListener('click', e => { e.preventDefault(); window.vigia.openUpdate(); });
$('settings').addEventListener('submit', e => e.preventDefault());

// Paneles redimensionables y reordenables (layout.js). Cada pantalla, dos columnas: [izquierda], [derecha]
const layouts = [
  setupLayout($('mainView'), { order: [['courses'], ['deadlines', 'feed']] }),
  setupLayout($('courseView'), { order: [['timetable', 'evaluation'], ['dates']] }),
  setupLayout($('settings'), { order: [['general'], ['telegram', 'ntfy', 'log']] }),
];
$('resetLayout').addEventListener('click', () => {
  for (const l of layouts) l.reset();
  $('layoutResult').textContent = 'Diseño restaurado.';
});
// Cambiar de cuenta cierra la sesión del campus: se pide confirmación antes
$('relogin').addEventListener('click', () => { $('reloginConfirm').hidden = false; $('reloginYes').focus(); });
$('reloginNo').addEventListener('click', () => { $('reloginConfirm').hidden = true; });
$('reloginYes').addEventListener('click', async () => {
  $('reloginConfirm').hidden = true;
  $('layoutResult').textContent = 'Abriendo la ventana para iniciar sesión…';
  try { await window.vigia.relogin(); $('layoutResult').textContent = ''; }
  catch { $('layoutResult').textContent = 'No se pudo cerrar la sesión. Inténtalo otra vez.'; }
});

$('theme').addEventListener('change', e => { const m = e.target.value; saveTheme(m); applyTheme(m); });
themeMedia.addEventListener('change', () => { if (loadTheme() === 'auto') applyTheme('auto'); });

window.vigia.onState(render);
window.vigia.getState().then(render);

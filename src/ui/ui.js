const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const hhmm = iso => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const when = iso => new Date(iso).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

let state = null;

function render(s) {
  state = s;
  $('check').disabled = s.running;
  $('check').textContent = s.running ? 'Revisando…' : 'Revisar ahora';

  let status = s.lastCheck ? `Revisado a las ${hhmm(s.lastCheck)}.` : 'Aún no se ha revisado.';
  if (s.nextCheck && !s.running) status += ` Próxima revisión a las ${hhmm(s.nextCheck)}.`;
  const n = (s.pending || []).length;
  if (n) status += ` ${n} aviso${n > 1 ? 's' : ''} esperando a que acabe el silencio.`;
  $('status').textContent = status;

  const alert = $('alert');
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
  renderDeadlines(s.deadlines || [], rem);
  renderHistory(s.history);

  $('interval').value = String(c.intervalMin);
  $('quietFrom').value = c.quietFrom == null ? '' : String(c.quietFrom);
  $('quietTo').value = String(c.quietTo);
  $('quietTo').disabled = c.quietFrom == null;
  $('remind1').value = rem[0] ? String(rem[0]) : '';
  $('remind2').value = rem[1] ? String(rem[1]) : '';
  if (document.activeElement !== $('topic')) $('topic').value = c.ntfyTopic;
  if (document.activeElement !== $('tgToken')) $('tgToken').value = c.tgToken;
  const tg = $('tgStatus');
  tg.className = 'hint' + (c.tgChatId ? ' ok' : '');
  tg.textContent = c.tgChatId
    ? `Conectado al chat de ${c.tgChatName || 'Telegram'}. Los avisos llegarán ahí.`
    : (c.tgToken ? 'Falta detectar tu chat.' : '');
  $('weeklySummary').checked = c.weeklySummary !== false;
  $('autostart').checked = c.openAtLogin;
}

// Cursos académicos plegados o desplegados a mano: se recuerda en este ordenador
const loadOpenYears = () => { try { return JSON.parse(localStorage.getItem('openYears')) || {}; } catch { return {}; } };
const saveOpenYears = o => { try { localStorage.setItem('openYears', JSON.stringify(o)); } catch { /* sin almacenamiento: no se recuerda */ } };

function renderCourses(s) {
  const box = $('courses');
  if (!s.knownCourses.length) return;
  const recent = new Set();
  const weekAgo = Date.now() - 7 * 864e5;
  // Por id de la asignatura; el historial anterior a la 1.1.0 no lo guardaba y se compara por nombre
  for (const h of s.history) if (new Date(h.at) > weekAgo) h.groups.forEach(g => recent.add(g.id || g.course));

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

// Entregas que aún no han vencido: primero las pendientes y después las entregadas, cada grupo por fecha.
// En rojo las pendientes de menos de 24 horas.
function renderDeadlines(deadlines, reminders = [24, 2]) {
  const list = $('deadlines');
  const now = Date.now();
  const next = deadlines.filter(d => d.at > now).sort((a, b) => a.done - b.done || a.at - b.at);
  $('deadlinesPanel').hidden = !next.length;
  $('deadlinesHint').textContent = reminders.length
    ? `Te aviso al móvil ${reminders.map(reminderLabel).join(' y ')} antes de cada una que no hayas entregado.`
    : 'Recordatorios de entregas desactivados en Ajustes.';
  list.replaceChildren();
  for (const d of next) {
    const li = el('li', d.done ? 'done' : (d.at - now < 864e5 ? 'soon' : null));
    const name = d.path ? campusLink(d.name, d.path, 'Abrir la tarea en el navegador') : el('span', null, d.name);
    li.append(name, el('span', 'course-name', d.done ? `${d.course} · Entregada` : d.course), el('time', null, when(new Date(d.at).toISOString())));
    list.append(li);
  }
}

function renderHistory(history) {
  const list = $('history');
  if (!history.length) return;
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

function saveCourses() {
  const ids = [...document.querySelectorAll('#courses input:checked')].map(i => i.value);
  window.vigia.saveConfig({ courses: ids }).then(render);
}

// Pantalla de Ajustes: la tuerca de arriba cambia entre Ajustes y la pantalla principal (marcada mientras está abierta)
$('settingsBtn').addEventListener('click', () => {
  const open = $('settings').hidden;
  $('settings').hidden = !open;
  $('mainView').hidden = open;
  const b = $('settingsBtn');
  b.setAttribute('aria-pressed', String(open));
  b.title = open ? 'Volver' : 'Ajustes';
});
$('check').addEventListener('click', () => window.vigia.checkNow());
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
$('autostart').addEventListener('change', e => window.vigia.saveConfig({ openAtLogin: e.target.checked }).then(render));
$('newTopic').addEventListener('click', async () => {
  const topic = await window.vigia.newTopic();
  render(await window.vigia.saveConfig({ ntfyTopic: topic }));
});
$('tgToken').addEventListener('change', e => window.vigia.saveConfig({ tgToken: e.target.value }).then(s => {
  render(s);
  if (e.target.value.trim() && !s.config.tgToken) $('tgStatus').textContent = 'Ese código no parece válido. Cópialo entero desde BotFather.';
}));
$('tgDetect').addEventListener('click', async () => {
  await window.vigia.saveConfig({ tgToken: $('tgToken').value }); // por si aún no se guardó
  $('tgStatus').className = 'hint';
  $('tgStatus').textContent = 'Comprobando…';
  const r = await window.vigia.tgDetect();
  if (r.error) $('tgStatus').textContent = r.error; else render(r.state);
});
$('botfatherLink').addEventListener('click', e => { e.preventDefault(); window.vigia.openBotFather(); });
$('testPush').addEventListener('click', async () => {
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

window.vigia.onState(render);
window.vigia.getState().then(render);

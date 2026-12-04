// Compara dos fotos de una asignatura y devuelve los cambios.
// Foto de una asignatura: { name, items: {idModulo: {sec, name, type, locked?}}, grades: {nombre: valor}, forums: {idDiscusion: titulo},
//   excerpts: {idDiscusion: principio del mensaje} (solo de los hilos nuevos) }
// Cambio: { text, path, detail }. path es la dirección dentro del campus para abrirlo (no hay si se eliminó);
// detail es el principio del mensaje de un aviso nuevo.

const isEmptyGrade = v => !v || v === '-';
const modPath = (id, it) => (it.type ? `/mod/${it.type}/view.php?id=${id}` : undefined);
// Los recuadros de texto de la página de la asignatura (type "label", p. ej. "Avisos: …") no son material: su
// "nombre" es su texto (hasta 150 caracteres, ver activityName en scraper.js). Al editarlo no tiene sentido
// "Cambia de nombre" con el texto viejo y el nuevo: se dice qué texto hay ahora. Los vacíos (solo una imagen) no avisan.
const isLabel = it => it.type === 'label';
const labelText = name => `"${name.length >= 150 ? name.trimEnd() + '…' : name}"`;

function diffCourse(prev, cur, courseId) {
  const out = [];
  const add = (text, path, detail) => out.push({ text, ...(path && { path }), ...(detail && { detail }) });
  if (!prev) return out; // asignatura nueva en la lista: solo se toma como referencia

  // Las fotos anteriores a la 1.7.0 no leían los temas plegados: la primera vez, el material y los foros que
  // aparecen (y los hilos de esos foros) no son nuevos, así que esa vez solo se comparan las notas
  const firstFull = !prev.full && cur.full;
  const items = firstFull ? [] : Object.entries(cur.items);
  for (const [id, it] of items) {
    const old = prev.items[id];
    if (isLabel(it)) {
      if (!it.name) continue;
      if (!old) add(`Texto nuevo en la página${it.sec ? ` (${it.sec})` : ''}: ${labelText(it.name)}`, modPath(id, it));
      else if (old.name !== it.name) add(`Texto cambiado en la página: ${labelText(it.name)}`, modPath(id, it));
      continue;
    }
    if (!old) add(`Nuevo: "${it.name}"${it.sec ? ` (${it.sec})` : ''}${it.locked ? ' (todavía no disponible)' : ''}`, modPath(id, it));
    else if (old.name !== it.name) add(`Cambia de nombre: "${old.name}" → "${it.name}"`, modPath(id, it));
    // Material programado: estaba a la vista pero bloqueado y ya se puede abrir. Las fotos anteriores a la 1.7.0
    // no guardan locked, así que no dan avisos falsos.
    if (old && old.locked && !it.locked) add(`Ya disponible: "${it.name}"${it.sec ? ` (${it.sec})` : ''}`, modPath(id, it));
  }
  for (const [id, it] of Object.entries(prev.items)) {
    if (cur.items[id]) continue;
    if (!isLabel(it)) add(`Eliminado: "${it.name}"`);
    else if (it.name) add(`Texto quitado de la página: ${labelText(it.name)}`);
  }

  const grades = courseId && `/grade/report/user/index.php?id=${courseId}`;
  for (const [k, v] of Object.entries(cur.grades)) {
    const old = prev.grades[k];
    if (old === v || isEmptyGrade(v)) continue;
    if (isEmptyGrade(old)) add(`Nota: ${k} = ${v}`, grades);
    else add(`Nota cambiada: ${k}: ${old} → ${v}`, grades);
  }

  for (const [id, title] of firstFull ? [] : Object.entries(cur.forums)) {
    if (!(id in prev.forums)) add(`Nuevo aviso: "${title}"`, `/mod/forum/discuss.php?d=${id}`, cur.excerpts && cur.excerpts[id]);
  }
  return out;
}

// Devuelve [{id, course, changes:[...]}] solo para las asignaturas con cambios.
function diffAll(prevSnap, curSnap) {
  const res = [];
  for (const [id, cur] of Object.entries(curSnap)) {
    const changes = diffCourse(prevSnap && prevSnap[id], cur, id);
    if (changes.length) res.push({ id, course: cur.name, changes });
  }
  return res;
}

const textOf = c => (typeof c === 'string' ? c : c.text); // el historial anterior a la 1.2.0 solo guardaba texto

// Texto plano (escritorio y ntfy). Con base (la dirección del campus) añade el texto de los avisos y los enlaces: es para el móvil.
function formatMessage(groups, base) {
  return groups.map(g => `${g.course}\n`
    + (base && g.id ? `${base}/course/view.php?id=${g.id}\n` : '')
    + g.changes.map(c => `• ${textOf(c)}`
      + (base && c.detail ? `\n  ${c.detail}` : '')
      + (base && c.path ? `\n  ${base}${c.path}` : '')).join('\n')).join('\n\n');
}

// HTML de Telegram: cada cambio es un enlace. Todo el texto del campus se escapa.
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function formatTelegram(groups, base) {
  const link = (text, path) => (path ? `<a href="${esc(base + path)}">${esc(text)}</a>` : esc(text));
  return groups.map(g => `<b>${link(g.course, g.id && `/course/view.php?id=${g.id}`)}</b>\n`
    + g.changes.map(c => `• ${link(textOf(c), c.path)}` + (c.detail ? `\n  <i>${esc(c.detail)}</i>` : '')).join('\n')).join('\n\n');
}

// Si solo hay un cambio y tiene enlace dentro del campus, devuelve su ruta (para abrirlo al pulsar la notificación).
function singlePath(groups) {
  if (!Array.isArray(groups) || groups.length !== 1 || groups[0].changes.length !== 1) return null;
  const ch = groups[0].changes[0];
  return ch && typeof ch === 'object' && ch.path ? ch.path : null;
}

module.exports = { diffCourse, diffAll, formatMessage, formatTelegram, esc, singlePath };

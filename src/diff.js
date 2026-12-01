// Compara dos fotos de una asignatura y devuelve los cambios en texto.
// Foto de una asignatura: { name, items: {idModulo: {sec, name}}, grades: {nombre: valor}, forums: {idDiscusion: titulo} }

const isEmptyGrade = v => !v || v === '-';

function diffCourse(prev, cur) {
  const out = [];
  if (!prev) return out; // asignatura nueva en la lista: solo se toma como referencia

  for (const [id, it] of Object.entries(cur.items)) {
    const old = prev.items[id];
    if (!old) out.push(`Nuevo: "${it.name}"${it.sec ? ` (${it.sec})` : ''}`);
    else if (old.name !== it.name) out.push(`Cambia de nombre: "${old.name}" → "${it.name}"`);
  }
  for (const [id, it] of Object.entries(prev.items)) {
    if (!cur.items[id]) out.push(`Eliminado: "${it.name}"`);
  }

  for (const [k, v] of Object.entries(cur.grades)) {
    const old = prev.grades[k];
    if (old === v || isEmptyGrade(v)) continue;
    if (isEmptyGrade(old)) out.push(`Nota: ${k} = ${v}`);
    else out.push(`Nota cambiada: ${k}: ${old} → ${v}`);
  }

  for (const [id, title] of Object.entries(cur.forums)) {
    if (!(id in prev.forums)) out.push(`Nuevo aviso: "${title}"`);
  }
  return out;
}

// Devuelve [{id, course, changes:[...]}] solo para las asignaturas con cambios.
function diffAll(prevSnap, curSnap) {
  const res = [];
  for (const [id, cur] of Object.entries(curSnap)) {
    const changes = diffCourse(prevSnap && prevSnap[id], cur);
    if (changes.length) res.push({ id, course: cur.name, changes });
  }
  return res;
}

// Con base (la dirección del campus) añade el enlace de cada asignatura: es para los avisos al móvil.
function formatMessage(groups, base) {
  return groups.map(g => `${g.course}\n`
    + (base && g.id ? `${base}/course/view.php?id=${g.id}\n` : '')
    + g.changes.map(c => `• ${c}`).join('\n')).join('\n\n');
}

module.exports = { diffCourse, diffAll, formatMessage };

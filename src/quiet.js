// Horario de silencio: de "from" a "to" (horas de 0 a 23) no se envía nada al móvil.
// from null = sin silencio. Puede pasar por medianoche (de 23 a 8).
function isQuiet(hour, from, to) {
  if (from == null || from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

module.exports = { isQuiet };

// Salud de la vigilancia: registro de las últimas revisiones y aviso si lleva horas sin poder revisar.

const STALE_MS = 3 * 3600000; // mínimo 3 horas con el PC encendido sin una revisión buena
const MAX_GAP = 2 * 60000;    // el tick es cada minuto: si entre dos pasó más, el PC estaba suspendido

// Tiempo con el PC despierto desde la última revisión buena. La suspensión no cuenta:
// al despertar tras una noche no debe parecer que lleva horas sin poder revisar.
const staleLimit = intervalMin => Math.max(STALE_MS, (intervalMin || 60) * 60000 + 30 * 60000);
const addAwake = (awake, gap) => (gap > 0 && gap <= MAX_GAP ? awake + gap : awake);
const isStale = (awake, intervalMin) => awake >= staleLimit(intervalMin);

// Registro de revisiones: la más reciente primero, como mucho 50
const addLog = (log, entry) => [entry, ...(log || [])].slice(0, 50);

module.exports = { addAwake, isStale, staleLimit, addLog, STALE_MS };

// Comparación de versiones "X.Y.Z" para el aviso de versión nueva.

// Devuelve la versión ("1.2.3") si el texto de GitHub ("v1.2.3") es válido, o null.
const parseVersion = tag => {
  const m = String(tag || '').match(/^v?(\d+\.\d+\.\d+)$/);
  return m ? m[1] : null;
};

// true si latest es más nueva que current
function isNewer(latest, current) {
  const a = latest.split('.').map(Number), b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

module.exports = { parseVersion, isNewer };

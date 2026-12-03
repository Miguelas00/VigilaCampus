// Guías docentes de la UCLM (Planea): cómo se evalúa cada asignatura, sin tener que prepararlo a mano.
// La API es pública y responde en JSON si se pide con "Accept: application/json".
// Solo el Grado en Ingeniería de Tecnologías de Telecomunicación de Cuenca (plan 385): para otras asignaturas no hay guía.

const API = 'https://planea.apps.uclm.es/api';
const PLAN = '385';
// Código de cada asignatura del plan (los códigos no cambian de un curso a otro)
const SUBJECTS = {
  59600: 'Fundamentos de Matemáticas I', 59601: 'Fundamentos de Matemáticas II', 59602: 'Fundamentos de Física I',
  59604: 'Componentes y Circuitos', 59605: 'Fundamentos de Matemáticas III', 59606: 'Análisis de Sistemas',
  59607: 'Fundamentos de Física II', 59609: 'Dispositivos Electrónicos', 59610: 'Electrónica I', 59614: 'Gestión Empresarial',
  59615: 'Electrónica II', 59618: 'Redes de Comunicaciones I', 59619: 'Ingeniería Acústica', 59620: 'Comunicaciones Ópticas',
  59621: 'Sistemas Electrónicos Digitales', 59622: 'Redes de Comunicaciones II', 59624: 'Ruido y Vibraciones',
  59628: 'Equipos y Estudios de Audio y Vídeo', 59629: 'Acústica Arquitectónica', 59633: 'Grabación y Edición de Eventos Audiovisuales',
  59638: 'Equipos Audiovisuales en Electromedicina', 59649: 'Informática', 59650: 'Teoría de la Comunicación', 59651: 'Programación',
  59652: 'Comunicaciones', 59653: 'Medios de Transmisión', 59654: 'Infraestructuras de Telecomunicación',
  59655: 'Antenas y Radiocomunicaciones', 59656: 'Microondas', 59657: 'Comunicaciones Móviles', 59658: 'Procesado y Transmisión',
  59659: 'Procesado de la Señal Audiovisual', 59660: 'Trabajo Fin de Grado', 59661: 'Sistemas de Telecomunicación',
  59662: 'Sistemas Audiovisuales', 59663: 'Animación Digital', 59664: 'Seguridad en las Comunicaciones',
  59666: 'Software de Comunicaciones', 59667: 'Sistemas de Posicionamiento y Radiolocalización', 59668: 'Tecnología Electrónica',
  59672: 'Prácticas en Empresas',
};

// "MEDIOS DE TRANSMISIÓN 26-27", "FUNDAMENTOS DE FÍSICA I 2025-2026" o "DISPOSITIVOS ELECTRÓNICOS (GITT)" → "MEDIOS DE TRANSMISION"…
function normName(s) {
  let n = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  for (let prev = ''; prev !== n;) {
    prev = n;
    n = n.replace(/\s*(?:[-–(]\s*)?(?:\d{2,4}\s*[-/]\s*\d{2,4}|GITT)\)?$/, '').trim();
  }
  return n;
}
const BY_NAME = new Map(Object.entries(SUBJECTS).map(([code, name]) => [normName(name), code]));
const guideCode = courseName => BY_NAME.get(normName(courseName)) || null;

// Texto de un campo en HTML: una línea por párrafo o punto de lista, sin etiquetas
function htmlLines(html) {
  const text = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(br|\/p|\/div|\/li|li|p|div|ul|\/ul)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  return text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l && !/^-+$/.test(l));
}

const MAX_PARTS = 30, MAX_LINES = 50, MAX_TEXT = 1000;

// sistemas: respuesta de GuiaSistemasEvaluacion; obs: de GuiaSistemasEvaluacionObservaciones
// Solo la evaluación continua (idTipoSE 1), que es la de por defecto en la convocatoria ordinaria
function parseGuide(sistemas, obs) {
  const parts = (Array.isArray(sistemas && sistemas.data) ? sistemas.data : [])
    .filter(p => p && p.idTipoSE === 1 && Number.isFinite(Number(p.porcentaje)) && Number(p.porcentaje) > 0)
    .slice(0, MAX_PARTS)
    .map(p => ({
      name: String(p.desSE || '').trim().slice(0, 200),
      weight: Number(p.porcentaje),
      text: htmlLines(p.descripcion).join(' ').slice(0, MAX_TEXT),
    }))
    .sort((a, b) => b.weight - a.weight);
  const o = (obs && obs.data) || {};
  const clip = lines => lines.slice(0, MAX_LINES).map(l => l.slice(0, MAX_TEXT));
  const criteria = [
    ['Para aprobar', clip([...htmlLines(o.evaluacionContinua), ...htmlLines(o.criteriosEvaluacionConvOrdinaria)])],
    ['Convocatoria extraordinaria', clip(htmlLines(o.criteriosEvaluacionConvExtraOrdinaria))],
  ].filter(([, lines]) => lines.length).map(([title, lines]) => ({ title, lines }));
  return { parts, criteria };
}

// Para avisar si la guía cambia durante el curso: solo cuentan las partes y sus porcentajes
const partsKey = g => JSON.stringify(((g && g.parts) || []).map(p => [p.name, p.weight]));

const generalUrl = (code, year) => `${API}/Guia/web/datosGenerales?IdConvocatoria=0&IdPlan=0&CodPlan=${PLAN}&IdGuia=0&IdAsignatura=0`
  + `&CodAsignatura=${code}&CursoAcademico=${encodeURIComponent(year)}&ListarGuiasActivado=False&IdEstado=0&FiltroBuscadorPublico=False`;

// Descarga la guía de una asignatura en un curso ("2026-27"). getJson(url) hace la petición. null si no hay guía publicada.
async function fetchGuide(getJson, code, year) {
  const general = await getJson(generalUrl(code, year));
  const info = general && general.data && (Array.isArray(general.data) ? general.data[0] : general.data);
  if (!info || !info.idGuia) return null;
  const id = Number(info.idGuia);
  if (!Number.isInteger(id) || id <= 0) return null;
  const [sistemas, obs] = await Promise.all([
    getJson(`${API}/GuiaSistemasEvaluacion/web/datos/${id}`),
    getJson(`${API}/GuiaSistemasEvaluacionObservaciones/web/datos/${id}`),
  ]);
  return { code, year, name: (Object.hasOwn(SUBJECTS, code) && SUBJECTS[code]) || String(info.desAsignatura || ''), ...parseGuide(sistemas, obs) };
}

module.exports = { SUBJECTS, normName, guideCode, htmlLines, parseGuide, partsKey, fetchGuide };

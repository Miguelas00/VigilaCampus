"""Junta horario (h1.json, h2.json), exámenes (ex.json) y calendario en datos/gitt-cuenca-<curso>.json.
Uso: python datos.py <carpeta con h1/h2/ex> <salida.json>
Cada curso hay que revisar a mano CODES (siglas del PDF), GENERAL (calendario) y la cabecera de data (año, fechas)."""
import sys, json, os, re

EPC, OUT = sys.argv[1], sys.argv[2]
def load(f):
    return json.load(open(os.path.join(EPC, f), encoding='utf-8-sig'))

# Sigla del PDF -> (código, curso, semestre). Leyenda de las páginas de horario, a mano.
CODES = {
    'FM1': 59600, 'FM2': 59601, 'FF1': 59602, 'CYC': 59604, 'GEM': 59614,
    'FM3': 59605, 'ANS': 59606, 'FF2': 59607, 'DSE': 59609, 'INF': 59649,
    'EL1': 59610, 'RC1': 59618, 'TCM': 59650, 'PRO': 59651, 'MTX': 59653,
    'EL2': 59615, 'SED': 59621, 'RC2': 59622, 'COM': 59652, 'INT': 59654,
    'INA': 59619, 'COP': 59620, 'ARC': 59655, 'PYT': 59658, 'PSA': 59659,
    'RYV': 59624, 'EYE': 59628, 'AAR': 59629, 'MIC': 59656, 'CMV': 59657,
    'GYE': 59633, 'EAV': 59638, 'AND': 59663, 'SWC': 59666, 'SPR': 59667, 'TEL': 59668, 'SGC': 59664,
    'STE': 59661, 'SAV': 59662,
}
# Nombres de src/guias.js (SUBJECTS)
NAMES = {}
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'guias.js'), encoding='utf-8').read()
for code, name in re.findall(r"(\d{5}): '([^']+)'", src):
    NAMES[int(code)] = name

subjects, schedule = {}, {}
for sem, f in ((1, 'h1.json'), (2, 'h2.json')):
    seen = set()
    rows = []
    for x in sorted(load(f), key=lambda x: (x['day'], x['from'], x['year'], x['abbr'])):
        code = CODES[x['abbr']]
        subjects[str(code)] = {'short': x['abbr'], 'name': NAMES[code], 'year': x['year'], 'semester': sem}
        key = (x['day'], x['from'], x['to'], code, x['kind'])
        if key in seen:
            continue
        seen.add(key)
        assert x['kind'] in ('Teoría', 'Laboratorio', 'Teoría o laboratorio', 'Optativa'), x
        rows.append({'day': x['day'], 'from': x['from'], 'to': x['to'], 'code': str(code), 'kind': x['kind']})
    schedule[str(sem)] = rows

events = []
for e in sorted(load('ex.json'), key=lambda e: (e['date'], e['time'], e['abbr'])):
    events.append({'date': e['date'], 'time': e['time'], 'code': str(CODES[e['abbr']]), 'kind': 'examen',
                   'text': f"Examen (convocatoria {e['conv']})"})
GENERAL = [
    ('2026-09-09', 'clase', 'Empiezan las clases del 1.er semestre'),
    ('2026-09-23', 'clase', 'Hoy se sigue el horario de los lunes'),
    ('2026-10-15', 'clase', 'Hoy se sigue el horario de los lunes'),
    ('2026-11-06', 'clase', 'Hoy se sigue el horario de los lunes'),
    ('2026-11-16', 'festivo', 'Convocatoria especial de finalización (hasta el 20 nov)'),
    ('2026-12-07', 'festivo', 'Festividad de la EPC (sin clase)'),
    ('2026-12-08', 'festivo', 'Festivo nacional (Inmaculada Concepción)'),
    ('2026-12-22', 'clase', 'Último día de clase del 1.er semestre'),
    ('2026-12-24', 'festivo', 'Vacaciones de Navidad (hasta el 7 ene)'),
    ('2027-01-11', 'festivo', 'Empiezan los exámenes ordinarios del 1.er semestre (hasta el 22 ene)'),
    ('2027-01-25', 'festivo', 'Santo Tomás de Aquino (sin clase)'),
    ('2027-02-01', 'clase', 'Empiezan las clases del 2.º semestre'),
    ('2027-03-22', 'festivo', 'Vacaciones de Semana Santa (hasta el 29 mar)'),
    ('2027-05-14', 'clase', 'Último día de clase del 2.º semestre'),
    ('2027-05-17', 'festivo', 'Empiezan los exámenes ordinarios del 2.º semestre (hasta el 4 jun)'),
    ('2027-06-14', 'festivo', 'Empiezan los exámenes extraordinarios (hasta el 2 jul)'),
]
events += [{'date': d, 'kind': k, 'text': t} for d, k, t in GENERAL]
events.sort(key=lambda e: (e['date'], e.get('time', ''), e.get('code', '')))

data = {
    'title': 'GITT · Escuela Politécnica de Cuenca · 2026-27',
    'plan': '385',
    'year': '2026-27',
    'updated': '2026-10-14',
    'source': 'Planificación Académica GITT 26/27 de la Escuela Politécnica de Cuenca (versión del 14 oct 2026): '
              'https://www.uclm.es/es/cuenca/epc/gradoteleco/planificacion',
    'semesters': [{'n': 1, 'from': '2026-09-01', 'to': '2027-01-31'}, {'n': 2, 'from': '2027-02-01', 'to': '2027-08-31'}],
    'scheduleNote': 'Horario de la Escuela. Algunos días se cambia (por ejemplo, días con horario de lunes) y los profesores lo avisan en el campus.',
    'subjects': dict(sorted(subjects.items())),
    'schedule': schedule,
    'events': events,
}

# Una entrada por línea en las listas, para que los cambios se lean bien en GitHub
def dump(v, ind=0):
    pad = '  ' * (ind + 1)
    if isinstance(v, dict) and ind == 0:
        return '{\n' + ',\n'.join(f'{pad}{json.dumps(k)}: {dump(x, ind + 1)}' for k, x in v.items()) + '\n}'
    if isinstance(v, dict) and any(isinstance(x, (list, dict)) for x in v.values()):
        return '{\n' + ',\n'.join(f'{pad}{json.dumps(k, ensure_ascii=False)}: {dump(x, ind + 1)}' for k, x in v.items()) + '\n' + '  ' * ind + '}'
    if isinstance(v, list) and v and isinstance(v[0], dict):
        return '[\n' + ',\n'.join(pad + json.dumps(x, ensure_ascii=False) for x in v) + '\n' + '  ' * ind + ']'
    return json.dumps(v, ensure_ascii=False)

text = dump(data) + '\n'
json.loads(text)
open(OUT, 'w', encoding='utf-8', newline='\r\n').write(text)
print(len(subjects), 'asignaturas;', {k: len(v) for k, v in schedule.items()}, 'clases;', len(events), 'fechas')

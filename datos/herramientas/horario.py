"""Saca del PDF de planificación el horario de todo el grado. Por cada sigla de asignatura busca su casilla:
los bordes son las líneas horizontales más cercanas por encima y por debajo, en su columna; el color de fondo
(si lo hay) dice el tipo según la leyenda (sin fondo = teoría).
Uso: python horario.py <pdf> <página, desde 0> <salida.json>   (2026-27: página 2 = 1.er semestre, 3 = 2.º)
Los avisos (leyenda encontrada, casillas sin bordes) salen por la salida de errores."""
import sys, json, re
import pymupdf

PDF, PAGE = sys.argv[1], int(sys.argv[2])
MODE = sys.argv[4] if len(sys.argv) > 4 else 'lineas'
page = pymupdf.open(PDF)[PAGE]
words = page.get_text('words')
drawings = page.get_drawings()
col = lambda c: tuple(round(x, 2) for x in c)
fills = [d for d in drawings if d.get('fill') and d['rect'].width > 5 and d['rect'].height > 5]

# Segmentos horizontales: líneas y rectángulos muy finos (bordes de tabla), y bordes de los rectángulos de color
hseg = []
for d in drawings:
    for it in d['items']:
        if it[0] == 'l':
            p, q = it[1], it[2]
            if abs(p.y - q.y) < 0.8 and abs(p.x - q.x) > 5:
                hseg.append((min(p.x, q.x), max(p.x, q.x), (p.y + q.y) / 2))
        elif it[0] == 're':
            r = it[1]
            if r.height < 1.5 and r.width > 5:
                hseg.append((r.x0, r.x1, (r.y0 + r.y1) / 2))
            elif r.width > 5 and r.height > 5 and MODE == 'fondos':
                hseg.append((r.x0, r.x1, r.y0)); hseg.append((r.x0, r.x1, r.y1))

legend = {}
for w in words:
    if w[4] in ('Teoría', 'Laboratorio', 'Teoría/Lab', 'Optativa', 'Huecos') and w[1] > 480:
        cands = [d for d in fills if abs((d['rect'].y0 + d['rect'].y1) / 2 - (w[1] + w[3]) / 2) < 8 and d['rect'].x1 <= w[0] + 2 and w[0] - d['rect'].x1 < 40]
        if cands:
            legend[col(max(cands, key=lambda d: d['rect'].x1)['fill'])] = w[4]
KIND = {'Teoría': 'Teoría', 'Laboratorio': 'Laboratorio', 'Teoría/Lab': 'Teoría o laboratorio', 'Optativa': 'Optativa'}
print('LEYENDA', legend, file=sys.stderr)

heads = sorted([w for w in words if w[4] in ('1º', '2º', '3º', '4º') and 40 < w[1] < 50], key=lambda w: w[0])
centers = [((w[0] + w[2]) / 2, i // 4 + 1, int(w[4][0])) for i, w in enumerate(heads)]
# Hora de cada borde: los "HH:MM-" están justo debajo del borde de arriba de su media hora
starts = sorted([(w[1], w[4][:-1]) for w in words if re.fullmatch(r'\d\d:\d\d-', w[4]) and w[0] < 60])
ends = sorted([(w[3], w[4]) for w in words if re.fullmatch(r'\d\d:\d\d', w[4]) and w[0] < 60])
def time_top(y):
    return min(starts, key=lambda s: abs(s[0] - y))[1]
def time_bottom(y):
    return min(ends, key=lambda e: abs(e[0] - y))[1]

items = []
for w in words:
    t = w[4]
    if not re.fullmatch(r'[A-Z][A-Z0-9]{1,3}', t) or w[1] > 480 or w[1] < 55:
        continue
    cx, cy = (w[0] + w[2]) / 2, (w[1] + w[3]) / 2
    segs = [s for s in hseg if s[0] - 1 <= cx <= s[1] + 1]
    above = max([s[2] for s in segs if s[2] < w[1] - 0.5], default=None)
    below = min([s[2] for s in segs if s[2] > w[3] + 0.5], default=None)
    if above is None or below is None:
        print('SIN BORDES', t, round(cx), round(cy), file=sys.stderr); continue
    # La casilla acaba en la fila de su último texto (el aula), sin pasar del borde de abajo
    col_x0, col_x1 = w[0] - 15, w[2] + 15
    last = max([v[3] for v in words if col_x0 < (v[0] + v[2]) / 2 < col_x1 and w[1] <= v[1] and v[3] < below], default=w[3])
    row_end = min([e for e in ends if e[0] >= last - 9], key=lambda e: e[0], default=None)
    end_time = time_bottom(below)
    if row_end and row_end[1] < end_time:
        end_time = row_end[1]
    inside = [d for d in fills if d['rect'].contains(pymupdf.Point(cx, cy))]
    color = col(min(inside, key=lambda d: d['rect'].width * d['rect'].height)['fill']) if inside else (1.0, 1.0, 1.0)
    c = min(centers, key=lambda c: abs(c[0] - cx))
    near = min(legend, key=lambda k: sum(abs(a - b) for a, b in zip(k, color)))  # el gris de las casillas no es idéntico al de la leyenda
    name = legend[near] if sum(abs(a - b) for a, b in zip(near, color)) < 0.12 else '?'
    if color[0] == color[1] == color[2] and 0.6 < color[0] < 0.85:
        name = 'Laboratorio'  # gris
    items.append({'abbr': t, 'day': c[1], 'year': c[2], 'from': time_top(above), 'to': end_time,
                  'kind': KIND.get(name, name), 'color': color, 'y': [round(above), round(below)], 'x': round(cx)})
json.dump(items, open(sys.argv[3], 'w', encoding='utf-8'), ensure_ascii=False)

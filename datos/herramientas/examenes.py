"""Exámenes de las páginas 5-7: cada sigla, con la fecha de su columna (cabecera "dd-mmm-27" encima) y la hora
de su fila (las etiquetas giradas 9:00 / 12:00 / 17:00 a la izquierda).
Uso: python examenes.py <pdf> <salida.json>. Las páginas están abajo (desde 0): en 2026-27, 4 y 5 ordinaria, 6 extraordinaria."""
import sys, json, re
import pymupdf

MES = {'ene': 1, 'feb': 2, 'mar': 3, 'abr': 4, 'may': 5, 'jun': 6, 'jul': 7, 'ago': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dic': 12}
doc = pymupdf.open(sys.argv[1])
out = []
for pg, conv in ((4, 'ordinaria'), (5, 'ordinaria'), (6, 'extraordinaria')):
    page = doc[pg]
    words = page.get_text('words')
    dates = [w for w in words if re.fullmatch(r'\d{2}-[a-z]{3}-\d{2}', w[4])]
    times = [w for w in words if re.fullmatch(r'\d{1,2}:00', w[4]) and w[0] < 140]
    for w in words:
        t = w[4]
        if not re.fullmatch(r'[A-Z][A-Z0-9]{1,3}', t) or t in ('GITT', 'LUNES', 'MARTES', 'JUEVES', 'VIERNES'):
            continue
        cx, cy = (w[0] + w[2]) / 2, (w[1] + w[3]) / 2
        above = [d for d in dates if d[3] < w[1] and abs((d[0] + d[2]) / 2 - cx) < 40]
        if not above:
            continue
        d = max(above, key=lambda d: d[1])
        tm = min(times, key=lambda x: abs((x[1] + x[3]) / 2 - cy))
        dd, mm, yy = d[4].split('-')
        out.append({'abbr': t, 'date': f'20{yy}-{MES[mm]:02d}-{int(dd):02d}', 'time': f'{int(tm[4][:-3]):02d}:00', 'conv': conv, 'page': pg + 1,
                    'room': None})
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)

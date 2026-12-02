"""Lista un horario sacado con horario.py para compararlo con el PDF: python ver.py h1.json [cursos, p. ej. 1,2]"""
import json, sys
it = json.load(open(sys.argv[1], encoding='utf-8-sig'))
years = [int(y) for y in sys.argv[2].split(',')] if len(sys.argv) > 2 else [1, 2, 3, 4]
for x in sorted([x for x in it if x['year'] in years], key=lambda x: (x['year'], x['day'], x['from'], x['x'])):
    print(x['year'], 'LMXJV'[x['day'] - 1], x['from'], x['to'], x['abbr'], x['kind'], x['y'])

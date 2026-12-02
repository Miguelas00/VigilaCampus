# Datos de la Escuela

La pantalla **Mi curso** de la app saca de aquí el horario, las fechas de examen y el calendario del Grado en Ingeniería de Tecnologías de Telecomunicación (GITT) de la Escuela Politécnica de Cuenca. Cada día, la app descarga `gitt-cuenca-<curso>.json` (por ejemplo, `gitt-cuenca-2026-27.json`) de la rama `main` de este repositorio y enseña a cada persona solo sus asignaturas vigiladas. Si se corrige algo aquí, a todos les llega al día siguiente, sin sacar una versión nueva de la app.

## De dónde salen

Todo sale de la **Planificación Académica GITT** que publica la Escuela en https://www.uclm.es/es/cuenca/epc/gradoteleco/planificacion (para 2026-27, la versión del 14 de octubre de 2026):

- **Horario**: páginas del 1.er y del 2.º semestre, de los 4 cursos.
- **Exámenes**: tablas de la convocatoria ordinaria (los dos semestres) y de la extraordinaria.
- **Calendario**: inicio y fin de las clases, días con horario de lunes, vacaciones, festivos y periodos de exámenes. También está el festivo nacional del 8 de diciembre, que no viene en el PDF.

Cómo se evalúa cada asignatura no está aquí: la app lo lee de las guías docentes de la UCLM (Planea).

## Formato

```json
{
  "title": "GITT · Escuela Politécnica de Cuenca · 2026-27",
  "plan": "385",
  "year": "2026-27",
  "updated": "2026-10-14",
  "source": "Planificación Académica GITT 26/27 …",
  "semesters": [{"n": 1, "from": "2026-09-01", "to": "2027-01-31"}, …],
  "scheduleNote": "Texto que sale debajo del horario",
  "subjects": {"59650": {"short": "TCM", "name": "Teoría de la Comunicación", "year": 2, "semester": 1}, …},
  "schedule": {"1": [{"day": 1, "from": "10:30", "to": "12:00", "code": "59650", "kind": "Teoría"}, …], "2": […]},
  "events": [{"date": "2027-01-14", "time": "09:00", "code": "59650", "kind": "examen", "text": "Examen (convocatoria ordinaria)"}, …]
}
```

- **`subjects`**: cada asignatura por su **código de la UCLM** (el de la guía docente, plan 385). `short` es la sigla que usa el PDF; `year` es el curso (1 a 4) y `semester`, el semestre.
- **`semesters`**: qué horario se muestra según la fecha. Entre el 1 de septiembre y el 31 de enero se ve el del 1.er semestre, y desde el 1 de febrero el del 2.º.
- **`schedule`**: las clases de cada semestre. `day` va de 1 (lunes) a 5 (viernes), las horas van en formato `HH:MM` y `kind` puede ser `Teoría`, `Laboratorio`, `Teoría o laboratorio` u `Optativa`.
- **`events`**: fechas en formato `AAAA-MM-DD`, con la hora opcional. `kind` es `examen`, `festivo` o `clase`. Las fechas **sin `code`** son de todo el grado (festivos, periodos…) y le salen a todo el mundo.
- La app comprueba el archivo al descargarlo y descarta las entradas mal escritas, así que una errata no la rompe, pero esa fecha no saldrá. `npm test` comprueba que no se pierde nada y que cada asignatura tiene sus dos exámenes.

La app reconoce cada asignatura del campus por su nombre ("TEORÍA DE LA COMUNICACIÓN", "PROGRAMACIÓN 26/27"…) con la tabla de [`src/guias.js`](../src/guias.js), que da su código.

## Corregir una fecha

Si la Escuela cambia un examen o un festivo, basta con editar la línea en `gitt-cuenca-<curso>.json` y subirla a `main`. Por ejemplo, para mover el examen ordinario de Teoría de la Comunicación al 15 de enero a las 12:00:

```json
{"date": "2027-01-15", "time": "12:00", "code": "59650", "kind": "examen", "text": "Examen (convocatoria ordinaria)"}
```

Pasa `npm test` antes de subirlo. Cada usuario puede añadir sus propias fechas en su `curso.json` (en `%APPDATA%\Vigía del Campus`). Una fecha de su `curso.json` del mismo día, tipo y asignatura sustituye a la de aquí, y si tiene horario propio, se ve el suyo.

## Hacerlo para un curso nuevo

Los scripts de [`herramientas/`](herramientas) leen el PDF con [PyMuPDF](https://pymupdf.readthedocs.io/) (`pip install pymupdf`):

```
python datos/herramientas/horario.py Planificacion.pdf 2 h1.json     # horario del 1.er semestre
python datos/herramientas/horario.py Planificacion.pdf 3 h2.json     # horario del 2.º semestre
python datos/herramientas/examenes.py Planificacion.pdf ex.json      # exámenes
python datos/herramientas/ver.py h1.json 2                           # lista el horario de 2.º para compararlo con el PDF
python datos/herramientas/datos.py <carpeta con h1, h2 y ex> datos/gitt-cuenca-2027-28.json
```

Las páginas se cuentan desde 0. En 2026-27, las del horario son la 2 y la 3, y las de los exámenes, la 4, la 5 y la 6 (están en `examenes.py`).

Cómo leen el PDF:
- **Horario**: cada sigla es una casilla. Su principio y su final salen de las líneas de la tabla y de las horas de la izquierda, y el tipo, del color de fondo según la leyenda (sin fondo es teoría).
- **Exámenes**: la fecha sale de la cabecera de la columna, y la hora, de la etiqueta girada de la fila (9:00, 12:00 o 17:00).

Cada curso hay que revisar a mano, en `datos.py`:

1. **`CODES`**: la sigla del PDF de cada asignatura y su código de la UCLM. Las siglas están en la leyenda de las páginas del horario y los códigos, en la página del plan de estudios. Si sale una sigla nueva, el script se para con un error.
2. **`GENERAL`**: el calendario (inicio y fin de las clases, días con horario de lunes, vacaciones, festivos y periodos de exámenes). Está en la primera página del PDF.
3. **La cabecera de `data`**: `title`, `year`, `updated`, `source` y las fechas de `semesters`.

Después, **compara el resultado con el PDF** casilla por casilla. Si la Escuela cambia el diseño de las tablas, los scripts pueden fallar sin avisar. Hay que mirar sobre todo las horas de fin de los laboratorios y las casillas con varias asignaturas.

Para 2026-27, el resultado se comparó a ojo con las imágenes de cada página del PDF.

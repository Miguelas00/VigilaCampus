# Vigía del Campus

App de escritorio para Windows que revisa el Campus Virtual de la UCLM y te avisa cuando hay material nuevo, material eliminado o renombrado (también dentro de subsecciones), notas nuevas o cambiadas y avisos nuevos en los foros. Además, te recuerda las entregas que tienes pendientes.
No usa IA ni gasta tokens. Funciona en tu ordenador con tu propia sesión del campus. Sirve con el campus en español o en inglés.

## Instalar

**Windows:** descarga el instalador de la [última versión](https://github.com/Miguelas00/VigilaCampus/releases/latest) (`Vigia-del-Campus-<versión>-win-x64-Instalador.exe`, en "Assets") y ejecútalo.
- Como la app no está firmada, Windows puede mostrar "Windows protegió su PC". Pulsa "Más información" y luego "Ejecutar de todas formas".
- Se instala solo para tu usuario y no pide permisos de administrador.
- **Para actualizar**, instala la versión nueva encima de la que tienes: se conservan tu sesión, tus ajustes y tus asignaturas. La app no se actualiza sola, pero desde la 1.1.0 te avisa en la ventana cuando hay una versión nueva, con un enlace para descargarla.

**Linux:** todavía no hay paquete publicado. Se puede generar desde el código con `npm run dist:linux` (AppImage y .deb), pero no está probado. En GNOME, para ver el icono en la bandeja hace falta la extensión "AppIndicator".

## Primeros pasos

1. Abre la app. En unos segundos verás que no hay sesión y el botón **Iniciar sesión** (solo sale cuando hace falta): púlsalo y entra con tu cuenta de la UCLM en la ventana que aparece. La app no ve ni guarda tu contraseña, solo la sesión, igual que un navegador.
2. La primera revisión guarda una foto de referencia. A partir de ahí solo avisa de lo que cambie.
3. En **Asignaturas vigiladas** salen marcadas las del curso más reciente. Puedes marcar o desmarcar las que quieras. Pulsa el nombre de un curso (por ejemplo "2025-26") para plegarlo o desplegarlo.
   Los ajustes (Telegram, ntfy, cada cuánto revisar…) están en la **tuerca** de arriba a la derecha.
4. Para recibir los avisos en el móvil por **Telegram** (recomendado):
   - En Telegram abre **@BotFather**, escribe `/newbot` y sigue los pasos (nombre y usuario del bot).
   - Copia el código que te da (algo como `123456789:AA...`) y pégalo en Ajustes, en "Código del bot".
   - Abre tu bot nuevo en Telegram, escríbele "hola" y pulsa **Detectar mi chat**.
   - Comprueba que funciona con **Enviar prueba al móvil**.
5. También puedes usar **ntfy** (o los dos a la vez): instala la app ntfy, pulsa **Crear tema** y suscríbete a ese tema en ntfy. Si dejas el tema vacío, no se usa ntfy.

## Cómo funciona

- Revisa sola cada cierto tiempo (1 hora por defecto, se cambia en Ajustes) y también cuando pulsas **Revisar ahora**.
- Solo te escribe al móvil si hay algo nuevo. Si no hay cambios, no envía nada (en "Novedades" verás "Sin novedades" cuando revises a mano).
- Cada novedad lleva su enlace directo: el material, el hilo del foro o tus notas. En Telegram se pulsa la propia novedad; en ntfy el enlace va debajo.
- Los avisos nuevos de los foros traen el principio del mensaje del profesor, para saber de qué va sin abrirlo.
- **Recordatorio de entregas**: lee las entregas del calendario del campus y te avisa antes de cada tarea o cuestionario que aún no hayas entregado: por defecto **1 día y 2 horas antes**, y en Ajustes puedes elegir otros plazos (de 1 hora a 3 días) o desactivarlo. Antes de un aviso de 3 horas o menos, vuelve a mirar si ya la has entregado. Si el aviso cae en tu horario de silencio, te llega un poco antes de que empiece. Si un profesor cambia la fecha de una entrega, también te avisa.
- **Resumen semanal**: el domingo por la tarde te llega un mensaje con las entregas pendientes de la semana (o el lunes por la mañana, si el domingo estuvo apagado el ordenador). Se desactiva en Ajustes.
- En **Próximas entregas**, encima de "Novedades", salen primero las pendientes (en rojo las que vencen en menos de 24 horas) y después las ya entregadas, en gris. Pulsa una para abrir la tarea en el navegador.
- Las tareas que no tienen fecha de cierre en el campus también salen. Si el profesor escribe la fecha en el título o en la descripción ("Fecha límite de entrega: 9 de diciembre de 2026 a las 8:00"), la app la usa, con sus recordatorios. Si no, salen como "Sin fecha".
- Lee también el material de los temas plegados, y te avisa cuando algo que estaba "No disponible" se abre ("Ya disponible").
- **Mi curso** (el botón del calendario): cómo se evalúa cada asignatura, sacado de su guía docente de la UCLM y actualizado cada día (te avisa si cambian los porcentajes). Solo para el Grado en Ingeniería de Tecnologías de Telecomunicación de Cuenca. También el horario de tus asignaturas en el semestre actual y las fechas de examen, los festivos y los periodos de exámenes, sacados de la planificación de la Escuela: están en [`datos/gitt-cuenca-2026-27.json`](datos/gitt-cuenca-2026-27.json) y la app lo descarga sola cada día, así que si la Escuela cambia un examen basta con actualizar ese archivo (cómo está hecho y cómo corregirlo, en [`datos/README.md`](datos/README.md)). Si quieres añadir lo tuyo (entregas, avisos de los profesores, tu horario), pon un archivo `curso.json` en `%APPDATA%\Vigía del Campus` (el formato está al principio de `src/curso.js`): lo que pongas ahí manda sobre lo de la Escuela.
- **Marcar como leído** en "Novedades" quita la marca naranja de las asignaturas.
- Si lleva 3 horas con el ordenador encendido sin poder revisar el campus, te avisa. En Ajustes, "Últimas revisiones" muestra cómo fueron las últimas.
- **Silencio en el móvil** (en Ajustes): elige unas horas, por ejemplo de 0:00 a 8:00, en las que no te escriba al móvil. Lo que llegue en ese tiempo te llega junto al acabar. En el ordenador se avisa siempre.
- En "Novedades", pulsa el nombre de una asignatura o una novedad para abrirla en el navegador.
- Si pulsas una notificación del escritorio que avisa de una sola cosa, se abre directamente en el navegador. Si avisa de varias, se abre la app.
- Al cerrar la ventana sigue funcionando en la bandeja del sistema. Para cerrarla del todo, usa **Salir** en el icono de la bandeja.
- Con "Abrir al encender el ordenador" se inicia sola y oculta al arrancar el equipo.
- Si el campus cierra la sesión, la app intenta volver a entrar con el botón de la cuenta UCLM, como harías tú. Si hace falta tu contraseña, te avisa para que pulses **Iniciar sesión**.

## Privacidad

- Tu sesión y la foto de tus asignaturas se guardan solo en tu ordenador.
- Telegram: los avisos son mensajes privados de tu bot, solo los recibes tú. El código del bot se guarda cifrado en tu ordenador. No lo compartas, porque con él se puede escribir como tu bot.
- ntfy: los avisos pasan por el servidor público ntfy.sh. Cualquiera que conozca el nombre del tema podría leerlos, por eso **Crear tema** genera un nombre aleatorio difícil de adivinar. No lo compartas.
- Además del campus y de Telegram o ntfy (si los configuras), la app solo se conecta a GitHub (para ver si hay versión nueva y descargar los datos de la Escuela) y a Planea, la web de las guías docentes de la UCLM. A ninguno de los dos le envía nada tuyo: solo descarga datos públicos.
- Al desinstalar se conservan tus datos (`%APPDATA%\Vigía del Campus`) por si la vuelves a instalar. Si quieres borrarlo todo, elimina esa carpeta.

## Versiones

- **1.8.1**: arreglado "Marcar como leído" (antes dejaba de mostrar las novedades siguientes), el aviso de salud con intervalos de 3 h o 6 h, la actualización de guías y horarios al cambiar asignaturas y la conservación de fechas de tareas sin fecha tras un fallo puntual. Mejoras de seguridad (el código del bot ya no viaja en claro a la ventana, validaciones en datos remotos e instalador) y de accesibilidad.
- **1.8.0**: "Mi curso" trae solo, sin preparar nada a mano, el horario del semestre actual, los exámenes y los festivos de tus asignaturas, sacados de la planificación de la Escuela (todo el Grado en Ingeniería de Tecnologías de Telecomunicación de Cuenca).
- **1.7.0**: lee el material de los temas plegados (antes faltaba casi todo en algunas asignaturas), entregas sin fecha en el campus (con la del título o la descripción, y sus recordatorios), pantalla "Mi curso" con la evaluación de las guías docentes, "Marcar como leído", aviso "Ya disponible", registro de revisiones y aviso si lleva 3 horas sin poder revisar. "Iniciar sesión" solo sale cuando hace falta.
- **1.6.0**: resumen semanal de entregas, plazos de los recordatorios a tu elección, comprobación de lo entregado antes del último aviso, y la notificación del escritorio abre la novedad. Arreglos en los avisos guardados durante el silencio.
- **1.5.0**: recordatorio de entregas 1 día y 2 horas antes, y lista de "Próximas entregas". Arreglado que a veces dejara de revisar cada hora si la conexión se quedaba colgada.
- **1.4.0**: los cursos de "Asignaturas vigiladas" se pueden plegar, y los ajustes tienen su propia pantalla (la tuerca de arriba).
- **1.3.0**: los avisos de los foros traen el principio del mensaje, y hay horario de silencio en el móvil.
- **1.2.1**: el programa lleva su propio icono y nombre (antes salía como "Electron" en el Administrador de tareas). El instalador ya sustituye bien el programa aunque la app esté abierta.
- **1.2.0**: enlace directo a cada novedad (material, aviso del foro o notas) en Telegram, ntfy y la ventana.
- **1.1.0**: avisa en la ventana cuando hay una versión nueva, y los avisos al móvil llevan el enlace de la asignatura.
- **1.0.1**: también funciona con el campus en inglés.
- **1.0.0**: primera versión.

## Para desarrolladores

`npm install`, `npm start` y `npm test`. Los instaladores de Linux se generan con `npm run dist:linux`.

El de Windows se genera en dos pasos (no hace falta instalar NSIS: se usa la copia que descarga electron-builder):
1. `npx electron-builder --win nsis --x64 --config.electronDist=node_modules/electron/dist`. Termina con un error porque intenta usar `build/installer.nsi` como script propio, pero deja preparada la carpeta `dist/win-unpacked`, que es lo que hace falta.
2. `makensis build/installer.nsi` (el `makensis.exe` está en `%LOCALAPPDATA%\electron-builder\Cache\nsis-…`). `build/installer.nsi` tiene que estar guardado en UTF-8 con BOM.

Licencia MIT.

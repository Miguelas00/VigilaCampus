# Vigía del Campus

App de escritorio para Windows y Linux que revisa el Campus Virtual de la UCLM y te avisa cuando hay material nuevo, material eliminado o renombrado (también dentro de subsecciones), notas nuevas o cambiadas y avisos nuevos en los foros.
No usa IA ni gasta tokens. Funciona en tu ordenador con tu propia sesión del campus.

## Instalar

**Windows:** ejecuta `Vigia-del-Campus-1.0.0-win-x64-Instalador.exe`. Como la app no está firmada, Windows puede mostrar "Windows protegió su PC". Pulsa "Más información" y luego "Ejecutar de todas formas". Se instala solo para tu usuario y no pide permisos de administrador.

**Linux (Ubuntu, Debian…):** `sudo apt install ./Vigia-del-Campus-1.0.0-linux-amd64.deb`
o, sin instalar, `chmod +x Vigia-del-Campus-1.0.0-linux-x86_64.AppImage` y ejecútalo.
En GNOME, para ver el icono en la bandeja hace falta la extensión "AppIndicator".

## Primeros pasos

1. Abre la app y pulsa **Iniciar sesión**. Entra con tu cuenta de la UCLM en la ventana que aparece. La app no ve ni guarda tu contraseña, solo la sesión, igual que un navegador.
2. La primera revisión guarda una foto de referencia. A partir de ahí solo avisa de lo que cambie.
3. En **Asignaturas vigiladas** salen marcadas las del curso más reciente. Puedes marcar o desmarcar las que quieras.
4. Para recibir los avisos en el móvil por **Telegram** (recomendado):
   - En Telegram abre **@BotFather**, escribe `/newbot` y sigue los pasos (nombre y usuario del bot).
   - Copia el código que te da (algo como `123456789:AA...`) y pégalo en Ajustes, en "Código del bot".
   - Abre tu bot nuevo en Telegram, escríbele "hola" y pulsa **Detectar mi chat**.
   - Comprueba que funciona con **Enviar prueba al móvil**.
5. También puedes usar **ntfy** (o los dos a la vez): instala la app ntfy, pulsa **Crear tema** y suscríbete a ese tema en ntfy.

## Cómo funciona

- Revisa sola cada cierto tiempo (1 hora por defecto, se cambia en Ajustes) y también cuando pulsas **Revisar ahora**.
- Al cerrar la ventana sigue funcionando en la bandeja del sistema. Para cerrarla del todo, usa **Salir** en el icono de la bandeja.
- Con "Abrir al encender el ordenador" se inicia sola y oculta al arrancar el equipo.
- Si el campus cierra la sesión, la app intenta volver a entrar con el botón de la cuenta UCLM, como harías tú. Si hace falta tu contraseña, te avisa para que pulses **Iniciar sesión**.

## Privacidad

- Tu sesión y la foto de tus asignaturas se guardan solo en tu ordenador.
- Telegram: los avisos son mensajes privados de tu bot, solo los recibes tú. El código del bot se guarda en tu ordenador. No lo compartas, porque con él se puede escribir como tu bot.
- ntfy: los avisos pasan por el servidor público ntfy.sh. Cualquiera que conozca el nombre del tema podría leerlos, por eso **Crear tema** genera un nombre aleatorio difícil de adivinar. No lo compartas.

## Para desarrolladores

`npm install`, `npm start` y `npm test`. Los instaladores de Linux se generan con `npm run dist:linux`. El de Windows se genera con `npx electron-builder --win dir` y luego `makensis build/installer.nsi`.

# Vigía del Campus

App de escritorio para Windows y Linux que revisa el Campus Virtual de la UCLM y te avisa de material nuevo, eliminado o renombrado, notas nuevas o cambiadas, avisos en los foros y entregas pendientes.
No usa IA ni gasta tokens: funciona en local con tu propia sesión del campus, tanto en español como en inglés.

## Instalar

Descarga la última versión en [Releases](https://github.com/Miguelas00/VigilaCampus/releases/latest):

- **Windows:** ejecuta `Vigia-del-Campus-<versión>-win-x64-Instalador.exe`. Como no está firmada, pulsa "Más información" → "Ejecutar de todas formas" si aparece SmartScreen. Se instala solo para tu usuario y, al actualizar encima, conserva tu sesión, ajustes y asignaturas.
- **Linux (AppImage):** descarga `Vigia-del-Campus-<versión>-linux-x86_64.AppImage`, dale permiso de ejecución (`chmod +x Vigia-del-Campus-*.AppImage`) y ejecútala.
- **Arch Linux / Omarchy:** instala `vigia-del-campus-<versión>-1-x86_64.pkg.tar.zst` con `sudo pacman -U ./vigia-del-campus-*.pkg.tar.zst` (o compílalo desde [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD) con `makepkg -si`).
- **Debian / Ubuntu (`.deb`):** genéralo desde el código con `npm run dist:linux:deb` e instálalo con `sudo apt install ./dist/Vigia-del-Campus-*.deb`.
- **Notas Linux:** en Wayland/Hyprland usa Ozone nativo, `gnome-keyring` y arranque con `systemd --user` si la sesión la gestiona UWSM, como en Omarchy (en GNOME/KDE/XFCE usa `~/.config/autostart`; en GNOME hace falta la extensión "AppIndicator" para la bandeja). En Hyprland o Sway sin UWSM, para que arranque sola añade `exec-once = vigia-del-campus --hidden --al-encender` a tu configuración (con la AppImage, su ruta). En arranque dual con Windows, cada sistema guarda sesión y ajustes por separado.

## Primeros pasos

1. Abre la app, pulsa **Iniciar sesión** y entra con tu cuenta de la UCLM (la app nunca ve ni guarda tu contraseña).
2. Marca tus asignaturas en **Asignaturas vigiladas** (la primera revisión guarda la foto de referencia).
3. **Telegram (recomendado):** abre **@BotFather**, crea un bot con `/newbot`, pega el código en Ajustes (tuerca arriba a la derecha), escribe "hola" a tu bot y pulsa **Detectar mi chat** → **Enviar prueba al móvil**.
4. **ntfy (opcional):** instala la app ntfy, pulsa **Crear tema** en Ajustes y suscríbete a ese tema en el móvil.

## Funciones principales

- **Revisiones automáticas:** comprueba el campus cada hora (configurable), también en temas plegados y material programado, con enlace directo a cada novedad y vista previa en los avisos de foros.
- **Entregas y resumen semanal:** avisa antes de cada tarea o cuestionario pendiente (por defecto 1 día y 2 horas antes, configurables; incluye tareas con fecha en el título o descripción) y envía un resumen semanal los domingos.
- **"Mi curso" (GITT Cuenca):** descarga cada día las guías docentes y la planificación de la Escuela ([`datos/gitt-cuenca-2026-27.json`](datos/gitt-cuenca-2026-27.json); cómo actualizarla en [`datos/README.md`](datos/README.md)). Puedes añadir tus propios datos en un `curso.json` (formato en [`src/curso.js`](src/curso.js)) dentro de la carpeta de datos.
- **Horario de silencio y control de salud:** silencia los avisos al móvil en las horas que elijas (envía lo acumulado al terminar) y te avisa si lleva 3 horas sin poder revisar el campus.
- **Segundo plano y arranque automático:** al cerrar la ventana sigue vigilando desde la bandeja del sistema y puede arrancar oculta al encender el equipo.
- **Interfaz personalizable:** tema claro, oscuro o automático y paneles movibles y redimensionables.

## Privacidad

- Tu sesión, ajustes e historial se guardan solo en tu ordenador (`%APPDATA%\Vigía del Campus` en Windows, `~/.config/Vigía del Campus` en Linux) y se conservan al desinstalar.
- El código del bot de Telegram se guarda cifrado con el sistema (DPAPI en Windows, `gnome-keyring`/`libsecret` en Linux; en Linux sin llavero se guarda sin cifrar). No lo compartas: con él se puede escribir como tu bot.
- En ntfy los avisos pasan por el servidor público `ntfy.sh` y cualquiera que conozca el nombre del tema podría leerlos. **Crear tema** genera uno aleatorio difícil de adivinar: no lo compartas.
- Fuera del campus y de Telegram/ntfy (si los activas), solo se conecta a GitHub y a Planea (UCLM) para leer datos públicos.

## Para desarrolladores

`npm install`, `npm start` y `npm test`.

- **Linux:** `npm run dist:linux:appimage`, `npm run dist:linux:deb` (en Arch requiere `libxcrypt-compat`), `npm run dist:linux` o `cd packaging/arch && makepkg -si`.
- **Windows:**
  1. `npx electron-builder --win nsis --x64 --config.electronDist=node_modules/electron/dist` (prepara `dist/win-unpacked` aunque termine con error de NSIS).
  2. `makensis build/installer.nsi` (desde `%LOCALAPPDATA%\electron-builder\Cache\nsis-…`; [`build/installer.nsi`](build/installer.nsi) debe guardarse en UTF-8 con BOM).

Historial de cambios y descargas en [Releases](https://github.com/Miguelas00/VigilaCampus/releases). Licencia MIT.

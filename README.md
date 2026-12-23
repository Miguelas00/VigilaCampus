# Vigía del Campus

**Español** · [English](README.en.md)

App para **Windows, Linux o 24/7 en la nube** que revisa el Campus Virtual de la UCLM y te avisa de material nuevo, eliminado o renombrado, notas nuevas o cambiadas, avisos en los foros y entregas pendientes, con **control remoto completo desde Telegram**.
No usa IA ni gasta tokens: funciona con tu propia sesión del campus (en tu PC o en tu propio servidor Linux), tanto en español como en inglés.

## Descargar e instalar

[![Última versión](https://img.shields.io/github/v/release/Miguelas00/VigilaCampus?label=%C3%BAltima%20versi%C3%B3n&style=flat-square&color=3A7BD5&logo=github)](https://github.com/Miguelas00/VigilaCampus/releases/latest)

Todo está en la [última versión de Releases](https://github.com/Miguelas00/VigilaCampus/releases/latest), en "Assets". Elige según lo que uses:

| Uso | Qué descargar |
|---|---|
| **Solo Windows** | [Instalador de Windows (`.exe`)](https://github.com/Miguelas00/VigilaCampus/releases/latest) |
| **Solo Linux** | [AppImage (cualquier distribución)](https://github.com/Miguelas00/VigilaCampus/releases/latest) o [Paquete Arch / Omarchy (`.pkg.tar.zst`)](https://github.com/Miguelas00/VigilaCampus/releases/latest) |
| **Windows y Linux en el mismo PC (arranque dual)** | [Los dos instaladores](https://github.com/Miguelas00/VigilaCampus/releases/latest) (Windows y Linux), y después [sincronízalos](#arranque-dual-windows-y-linux-sincronizados) |
| **En la nube 24/7 (sin encender tu PC)** | Servidor Ubuntu gratuito (p. ej. Azure for Students) + [`scripts/instalar-nube.sh`](scripts/instalar-nube.sh) — ver [guía paso a paso](NUBE.md) |

### Solo Windows

Ejecuta el instalador `Vigia-del-Campus-*-win-x64-Instalador.exe`. Como no está firmada, si aparece "Windows protegió su PC" pulsa "Más información" → "Ejecutar de todas formas". Se instala solo para tu usuario, sin permisos de administrador. Para actualizar, instala la versión nueva encima: conservas tu sesión, tus ajustes y tus asignaturas.

### Solo Linux

- **AppImage (cualquier distribución):** dale permiso de ejecución (`chmod +x Vigia-del-Campus-*.AppImage`) y ábrela.
- **Arch Linux / Omarchy:** `sudo pacman -U ./vigia-del-campus-*.pkg.tar.zst` (o compílalo desde [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD) con `makepkg -si`).
- **Debian / Ubuntu (`.deb`):** genéralo desde el código con `npm run dist:linux:deb` e instálalo con `sudo apt install ./dist/Vigia-del-Campus-*.deb`.
- Notas: en Wayland/Hyprland usa Ozone nativo, `gnome-keyring` y arranque con `systemd --user` si la sesión la gestiona UWSM, como en Omarchy (en GNOME/KDE/XFCE usa `~/.config/autostart`; en GNOME hace falta la extensión "AppIndicator" para la bandeja). En Hyprland o Sway sin UWSM, para que arranque sola añade `exec-once = vigia-del-campus --hidden --al-encender` a tu configuración (con la AppImage, su ruta).

### Arranque dual: Windows y Linux sincronizados

Si tienes Windows y Linux en el mismo PC, instala la app en los dos (como arriba) y haz que compartan lo ya visto. Si no, al cambiar de sistema la otra app no sabe lo que ya te avisó y te repite los avisos.

1. **En Windows**, desactiva el "Inicio rápido" (Panel de control → Opciones de energía → "Elegir el comportamiento de los botones de inicio/apagado"). Con él activado, Linux solo puede leer la partición de Windows, no escribir.
2. **En Linux**, monta la partición de Windows al arrancar (por ejemplo en `/mnt/windows`, con una línea en `/etc/fstab`).
3. En la app de **Windows**: Ajustes → "Sincronizar con el otro sistema" → **Elegir carpeta…**, por ejemplo `C:\Users\<tú>\Documents\Vigia`.
4. En la app de **Linux**: lo mismo, eligiendo **esa misma carpeta** vista desde Linux, por ejemplo `/mnt/windows/Users/<tú>/Documents/Vigia`.

Desde entonces, cada app deja en esa carpeta el archivo `vigia-sync.json` y al arrancar recoge lo que dejó la otra:
- Se comparten la foto del campus, las novedades, los recordatorios y resúmenes ya enviados, "Marcar como leído" y los ajustes (asignaturas, cada cuánto revisar, silencio, recordatorios y tema de ntfy).
- No se comparten la sesión del campus ni el código del bot de Telegram, porque cada sistema los cifra con su propia clave: inicia sesión, pega el código del bot y pulsa "Detectar mi chat" una vez en cada sistema.
- En Ajustes verás cuándo se guardó por última vez y si se recogió lo del otro sistema. Si algo falla (por ejemplo, la partición no está montada o es de solo lectura), sale ahí en rojo.

### En la nube 24/7 (sin encender el ordenador)

Si quieres recibir avisos y controlar la app desde Telegram las 24 horas sin dejar tu PC encendido, puedes montarla gratis en un servidor Ubuntu (por ejemplo con **Azure for Students** usando tu correo `@alu.uclm.es`). El script [`scripts/instalar-nube.sh`](scripts/instalar-nube.sh) instala y configura todo automáticamente con verificación SHA-256 y visor temporal solo por túnel SSH. Sigue la **[guía completa en `NUBE.md`](NUBE.md)**.

## Primeros pasos

1. Abre la app, pulsa **Iniciar sesión** y entra con tu cuenta de la UCLM (la app nunca ve ni guarda tu contraseña).
2. Marca tus asignaturas en **Asignaturas vigiladas** (la primera revisión guarda la foto de referencia).
3. **Telegram (recomendado):** abre **@BotFather**, crea un bot con `/newbot`, pega el código en Ajustes (tuerca arriba a la derecha), escribe a tu bot el código de 6 cifras que sale en Ajustes y pulsa **Detectar mi chat** → **Enviar prueba al móvil**.
4. **ntfy (opcional):** instala la app ntfy, pulsa **Crear tema** en Ajustes y suscríbete a ese tema en el móvil.

## Funciones principales

- **Revisiones automáticas:** comprueba el campus cada hora (configurable), también en temas plegados y material programado, con enlace directo a cada novedad y vista previa en los avisos de foros.
- **Entregas y resumen semanal:** avisa antes de cada tarea o cuestionario pendiente (por defecto 1 día y 2 horas antes, configurables; incluye tareas con fecha en el título o descripción) y envía un resumen semanal los domingos.
- **"Mi curso" (GITT Cuenca):** descarga cada día las guías docentes y la planificación de la Escuela ([`datos/gitt-cuenca-2026-27.json`](datos/gitt-cuenca-2026-27.json); cómo actualizarla en [`datos/README.md`](datos/README.md)). Puedes añadir tus propios datos en un `curso.json` (formato en [`src/curso.js`](src/curso.js)) dentro de la carpeta de datos.
- **Horario de silencio y control de salud:** silencia los avisos al móvil en las horas que elijas (envía lo acumulado al terminar) y te avisa si lleva 1 h 15 min sin poder revisar el campus.
- **Comandos y control por Telegram:** escribe a tu bot `/revisar` (o `/revisar redes`), `/entregas`, `/notas`, `/evaluacion`, `/horario` (o `/horario semana`), `/estado`, `/historial`, `/intervalo`, `/pausar`, `/reanudar`, `/silencio`, `/asignaturas`, `/recordatorios` y `/ayuda` para consultar o controlar la app desde el móvil.
- **Segundo plano y arranque automático:** al cerrar la ventana sigue vigilando desde la bandeja del sistema y puede arrancar oculta al encender el equipo.
- **Modo 24/7 en la nube (opcional):** también puedes dejarlo corriendo todo el día en un servidor Linux gratuito (por ejemplo Azure for Students) y controlarlo desde Telegram sin encender tu PC ([guía paso a paso](NUBE.md)).
- **Interfaz personalizable:** tema claro, oscuro o automático y paneles movibles y redimensionables.
- **Windows y Linux en el mismo PC:** con arranque dual, las dos apps pueden compartir lo ya avisado y los ajustes ([cómo](#arranque-dual-windows-y-linux-sincronizados)).

## Privacidad

- Tu sesión, ajustes e historial se guardan solo en tu ordenador —o en tu propio servidor privado si usas el modo en la nube— (`%APPDATA%\Vigía del Campus` en Windows, `~/.config/Vigía del Campus` en Linux) y se conservan al desinstalar.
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

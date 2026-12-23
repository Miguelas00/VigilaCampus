**Español** · [English](CLOUD.md) · [Volver al README](README.md)

# Vigía del Campus 24/7 en la nube

Esta guía explica cómo dejar **Vigía del Campus** funcionando las 24 horas en un servidor Linux gratuito para recibir avisos y controlar la app desde Telegram sin tener tu ordenador encendido.

> **Privacidad:** cada persona debe montar su propia máquina virtual. Nunca compartas una misma instancia con otra persona: la sesión del campus da acceso a tu cuenta personal de la UCLM y a tu bot de Telegram.

## Qué necesitas

- Una máquina virtual con **Ubuntu Server 24.04 LTS (x86_64)** (vale también Ubuntu 22.04 o Debian 12).
- **Gratis para estudiantes de la UCLM:** [Azure for Students](https://azure.microsoft.com/es-es/free/students/) (con tu correo `@alu.uclm.es`, sin tarjeta de crédito; incluye 750 horas/mes gratis de una VM pequeña durante 12 meses renovables). También sirve **Oracle Cloud Free Tier** o una Raspberry Pi / mini PC en casa (si es x86_64).

## 1. Crear la máquina virtual en Azure for Students

1. Entra en el portal de Azure → **Máquinas virtuales** → **Crear** → **Máquina virtual de Azure**.
2. En **Aspectos básicos**:
   - **Región:** `Spain Central` (Madrid).
   - **Imagen:** `Ubuntu Server 24.04 LTS - x64 Gen2`.
   - **Tamaño:** `Standard_B2ats_v2` (2 vCPUs, 1 GiB de RAM; entra en las 750 h/mes gratuitas).
   - **Autenticación:** clave pública SSH (deja que Azure genere el par de claves y descarga el archivo `.pem` al crearla).
   - **Puertos de entrada públicos:** deja **solo `SSH (22)`**. No abras ningún otro puerto.
3. En **Discos:** deja el disco estándar de 30 GiB con **"Eliminar con máquina virtual"** marcado.
4. Pulsa **Revisar y crear** → **Crear** → descarga tu clave `.pem`.
5. Guarda esa clave `.pem` en un lugar seguro (no la subas nunca a GitHub):
   - **En Windows (PowerShell):**
     ```powershell
     mkdir "$env:USERPROFILE\.ssh" -Force | Out-Null
     Move-Item "$env:USERPROFILE\Downloads\<tu_clave>.pem" "$env:USERPROFILE\.ssh\vigia.pem"
     icacls "$env:USERPROFILE\.ssh\vigia.pem" /inheritance:r /grant:r "$($env:USERNAME):(R)"
     ```
   - **En Linux / macOS:**
     ```bash
     mkdir -p ~/.ssh && mv ~/Downloads/<tu_clave>.pem ~/.ssh/vigia.pem && chmod 600 ~/.ssh/vigia.pem
     ```

## 2. Instalar Vigía del Campus en el servidor

Conéctate por SSH a la IP pública de tu máquina virtual:

```bash
ssh -i ~/.ssh/vigia.pem azureuser@<IP_DE_TU_VM>
```

*(En Windows PowerShell usa `-i "$env:USERPROFILE\.ssh\vigia.pem"`).*

Una vez dentro de Ubuntu, descarga y ejecuta el instalador oficial [`scripts/instalar-nube.sh`](scripts/instalar-nube.sh):

```bash
curl -fsSLO https://raw.githubusercontent.com/Miguelas00/VigilaCampus/main/scripts/instalar-nube.sh
bash instalar-nube.sh
```

Qué hace este script automáticamente:
- Configura la zona horaria `Europe/Madrid` y crea 2 GB de memoria swap si la máquina no tiene.
- Instala las dependencias mínimas de Ubuntu (`xvfb`, `openbox`, `x11vnc`, `novnc`, `websockify` y librerías de Electron).
- Descarga el último `.AppImage` oficial desde GitHub Releases y **comprueba su firma SHA-256** antes de extraerlo.
- Crea el servicio `systemd --user` (`vigia.service`) con `enable-linger` para que arranque solo y siga activo 24/7 aunque cierres SSH.
- Crea el visor temporal `~/vigia/ver.sh`, atado **exclusivamente a `127.0.0.1`** (nunca expuesto a Internet).

## 3. Iniciar sesión y configurar Telegram (una sola vez)

Desde tu ordenador (en PowerShell o terminal), abre el túnel SSH hacia el visor temporal:

```bash
ssh -t -i ~/.ssh/vigia.pem -L 6080:127.0.0.1:6080 azureuser@<IP_DE_TU_VM> "~/vigia/ver.sh"
```

Abre en tu navegador:

```text
http://127.0.0.1:6080/vnc.html?autoconnect=true
```

Escribe la contraseña que ha salido en la terminal (cambia cada vez que abres el visor). Verás la ventana de **Vigía del Campus**:
1. Pulsa **Iniciar sesión** y entra con tu cuenta de la UCLM.
2. Marca tus asignaturas vigiladas.
3. Abre **Ajustes** (tuerca arriba a la derecha), pega el código de tu bot de Telegram (`@BotFather`), escríbele desde el móvil el código de 6 cifras que sale en Ajustes y pulsa **Detectar mi chat** → **Enviar prueba al móvil**.
4. Cuando termines:
   - Pulsa la **`X` de la ventana de Vigía del Campus** (dentro del visor) para liberar memoria mientras sigue vigilando en segundo plano.
   - Cierra la pestaña del navegador.
   - Pulsa **`Ctrl+C`** en tu terminal para cerrar el visor temporal.

*(Si también tenías Vigía del Campus instalado en tu PC, desmarca "Abrir al encender el ordenador" o desinstálalo en tu PC para no recibir avisos duplicados).*

## 4. Uso diario y actualizaciones

- **Control desde el móvil:** ya no necesitas abrir el ordenador. En Telegram puedes usar `/estado`, `/revisar`, `/entregas`, `/notas`, `/evaluacion`, `/horario` (o `/horario semana`), `/historial`, `/intervalo`, `/pausar`, `/reanudar`, `/silencio`, `/asignaturas` y `/recordatorios`.
- **Si caduca la sesión de la UCLM:** el bot te avisará por Telegram. Repite el paso 3 (`ver.sh`), inicia sesión de nuevo y cierra.
- **Actualizar a una versión nueva:** conéctate por SSH y vuelve a ejecutar `bash instalar-nube.sh`. Conserva tu sesión y todos tus ajustes.
- **Comprobar que está corriendo:**
  ```bash
  systemctl --user status vigia.service --no-pager
  ```

## Seguridad

- Solo está abierto el puerto **SSH (22)** con autenticación por clave privada.
- `Xvfb` se ejecuta con `-nolisten tcp`, `x11vnc` con `-localhost` (`127.0.0.1:5900`) y `websockify` en `127.0.0.1:6080`: nadie en Internet puede ver la pantalla virtual. El visor pide una contraseña nueva cada vez y solo acepta conexiones desde su propia página.
- El instalador valida que la descarga viene de `github.com/Miguelas00/VigilaCampus/releases/download/` y verifica el hash SHA-256 de la release antes de extraer nada (si la release no lo trae, no instala).
- Chromium se ejecuta con su aislamiento (*sandbox*) activado y con tu usuario normal, no como root.
- El bot de Telegram solo se conecta al chat privado que le escribe el código de Ajustes y solo acepta comandos de ese chat.

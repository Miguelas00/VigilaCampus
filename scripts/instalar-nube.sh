#!/usr/bin/env bash
# Instalador y actualizador 24/7 de Vigía del Campus en Ubuntu/Debian (x86_64).
# Crea un servicio systemd de usuario con pantalla virtual (Xvfb) y un visor
# temporal accesible solo por túnel SSH (127.0.0.1:6080), sin abrir puertos.
set -euo pipefail

REPO="Miguelas00/VigilaCampus"
APP_DIR="${HOME}/vigia"
SERVICE_DIR="${HOME}/.config/systemd/user"
SERVICE_FILE="${SERVICE_DIR}/vigia.service"

if [[ "$(id -u)" -eq 0 ]]; then
  echo "Error: ejecuta este script con tu usuario normal (por ejemplo azureuser), no como root." >&2
  exit 1
fi

if [[ "$(uname -m)" != "x86_64" ]]; then
  echo "Error: se requiere arquitectura x86_64 (detectada: $(uname -m))." >&2
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "Error: este script está pensado para Ubuntu o Debian (no se encontró apt-get)." >&2
  exit 1
fi

mkdir -p "${APP_DIR}"
chmod 700 "${APP_DIR}"
TMP_DIR="$(mktemp -d "${APP_DIR}/.tmp.XXXXXX")"
cleanup() { rm -rf "${TMP_DIR}"; }
trap cleanup EXIT

echo "==> 1/6 Comprobando zona horaria y memoria swap…"
if command -v timedatectl >/dev/null 2>&1; then
  sudo timedatectl set-timezone Europe/Madrid || true
fi

if [[ -z "$(swapon --show --noheadings 2>/dev/null || true)" && ! -f /swapfile ]]; then
  echo "    Creando archivo de swap de 2 GB…"
  sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  fi
fi

echo "==> 2/6 Instalando dependencias del sistema…"
sudo apt-get update -qq

pick_pkg() {
  for p in "$@"; do
    if apt-cache show "$p" >/dev/null 2>&1; then
      echo "$p"
      return 0
    fi
  done
  return 1
}

PKGS=(
  curl ca-certificates python3
  xvfb openbox x11vnc novnc websockify
  libnss3 libxss1 libxtst6 libdrm2 libgbm1 libxcb-dri3-0 fonts-dejavu-core
)
for group in "libgtk-3-0t64 libgtk-3-0" "libasound2t64 libasound2" "libatspi2.0-0t64 libatspi2.0-0"; do
  # shellcheck disable=SC2086
  if p="$(pick_pkg $group)"; then PKGS+=("$p"); fi
done

sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${PKGS[@]}" >/dev/null

echo "==> 3/6 Buscando la última versión en GitHub…"
RELEASE_JSON="${TMP_DIR}/release.json"
curl -fsSL --proto '=https' --tlsv1.2 --max-time 30 \
  -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/${REPO}/releases/latest" \
  -o "${RELEASE_JSON}"

PARSED="$(python3 - "${RELEASE_JSON}" "${REPO}" << 'PYEOF'
import json, re, sys

with open(sys.argv[1], "r", encoding="utf-8") as f:
    data = json.load(f)

repo = sys.argv[2]
tag = str(data.get("tag_name") or "").strip()
assets = data.get("assets") or []
url = ""
name = ""
for a in assets:
    n = str(a.get("name") or "")
    u = str(a.get("browser_download_url") or "")
    if n.endswith("-linux-x86_64.AppImage"):
        name, url = n, u
        break

pattern = rf"^https://github\.com/{re.escape(repo)}/releases/download/v\d+\.\d+\.\d+/Vigia-del-Campus-\d+\.\d+\.\d+-linux-x86_64\.AppImage$"
if not url or not re.match(pattern, url):
    sys.stderr.write("Error: no se encontró un AppImage oficial válido en la última release.\n")
    sys.exit(1)

body = str(data.get("body") or "")
m = re.search(re.escape(name) + r"[^0-9a-fA-F]{1,20}([0-9a-fA-F]{64})", body)
if not m:
    sys.stderr.write("Error de seguridad: la release no publica el hash SHA-256 del AppImage; no se instala nada.\n")
    sys.exit(1)
sha = m.group(1).lower()
print(f"{tag} {url} {sha}")
PYEOF
)"
read -r TAG APPIMAGE_URL EXPECTED_SHA <<< "${PARSED}"

echo "    Descargando Vigía del Campus ${TAG}…"
APPIMAGE_FILE="${TMP_DIR}/vigia.AppImage"
curl -fsSL --proto '=https' --tlsv1.2 --max-time 180 "${APPIMAGE_URL}" -o "${APPIMAGE_FILE}"

ACTUAL_SHA="$(sha256sum "${APPIMAGE_FILE}" | awk '{print tolower($1)}')"
if [[ "${ACTUAL_SHA}" != "${EXPECTED_SHA}" ]]; then
  echo "Error de seguridad: el hash SHA-256 del archivo descargado no coincide con la release." >&2
  echo "  Esperado: ${EXPECTED_SHA}" >&2
  echo "  Obtenido: ${ACTUAL_SHA}" >&2
  exit 1
fi
echo "    Integridad SHA-256 verificada."

echo "==> 4/6 Extrayendo la aplicación en ${APP_DIR}…"
chmod +x "${APPIMAGE_FILE}"
(cd "${TMP_DIR}" && "${APPIMAGE_FILE}" --appimage-extract >/dev/null)

if [[ ! -x "${TMP_DIR}/squashfs-root/vigia-del-campus" ]]; then
  echo "Error: no se encontró el ejecutable tras extraer el AppImage." >&2
  exit 1
fi

# Aislamiento (sandbox) de Chromium: su ayudante tiene que ser de root con el bit setuid. Ubuntu 24.04 bloquea la
# otra vía (espacios de nombres sin privilegios). Se aplica en cada instalación porque la carpeta se sustituye.
SANDBOX="${TMP_DIR}/squashfs-root/chrome-sandbox"
if [[ ! -f "${SANDBOX}" ]]; then
  echo "Error: el AppImage no trae chrome-sandbox; no se instala sin el aislamiento de Chromium." >&2
  exit 1
fi
sudo chown root:root "${SANDBOX}"
sudo chmod 4755 "${SANDBOX}"

# Se para siempre, también si estaba reiniciándose por un fallo, y se pone a cero su contador de reinicios
systemctl --user stop vigia.service 2>/dev/null || true
systemctl --user reset-failed vigia.service 2>/dev/null || true

rm -rf "${APP_DIR}/squashfs-root.new"
mv "${TMP_DIR}/squashfs-root" "${APP_DIR}/squashfs-root.new"
rm -rf "${APP_DIR}/squashfs-root"
mv "${APP_DIR}/squashfs-root.new" "${APP_DIR}/squashfs-root"

echo "==> 5/6 Creando scripts de arranque y visor local seguro…"
cat << 'EOF' > "${APP_DIR}/start.sh"
#!/usr/bin/env bash
set -euo pipefail
export DISPLAY=:99
# Restos de una pantalla que se cerró de golpe
pgrep -u "$(id -u)" -x Xvfb >/dev/null || rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb :99 -screen 0 1280x800x24 -nolisten tcp &
XVFB_PID=$!
OB_PID=""
trap 'kill ${OB_PID:-} ${XVFB_PID:-} 2>/dev/null || true' EXIT
for _ in $(seq 50); do [[ -S /tmp/.X11-unix/X99 ]] && break; sleep 0.2; done
openbox &
OB_PID=$!
exec "${HOME}/vigia/squashfs-root/vigia-del-campus"
EOF
chmod 700 "${APP_DIR}/start.sh"

cat << 'EOF' > "${APP_DIR}/ver.sh"
#!/usr/bin/env bash
set -euo pipefail
export DISPLAY=:99

# Limpia cualquier visor previo del mismo usuario para evitar "Address already in use"
pkill -u "${USER}" -f '[w]ebsockify' 2>/dev/null || true
pkill -u "${USER}" -x x11vnc 2>/dev/null || true
sleep 0.5

# Si la ventana estaba cerrada (en segundo plano), la vuelve a abrir
if [[ -x "${HOME}/vigia/squashfs-root/vigia-del-campus" ]]; then
  "${HOME}/vigia/squashfs-root/vigia-del-campus" >/dev/null 2>&1 &
fi

# Contraseña nueva cada vez (VNC solo usa los 8 primeros caracteres)
PASS_FILE="$(mktemp "${HOME}/vigia/.vncpass.XXXXXX")"
VNC_PID=""
trap 'kill ${VNC_PID:-} 2>/dev/null || true; rm -f "${PASS_FILE}"' EXIT
python3 -c 'import secrets, string; print("".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(8)))' > "${PASS_FILE}"

# Escucha SOLO en 127.0.0.1: nunca se expone a Internet, solo a tu túnel SSH
x11vnc -display :99 -localhost -rfbport 5900 -forever -shared -passwdfile "${PASS_FILE}" >/dev/null 2>&1 &
VNC_PID=$!

echo "Visor listo. Abre en tu navegador: http://127.0.0.1:6080/vnc.html?autoconnect=true"
echo "Contraseña del visor (cambia cada vez): $(cat "${PASS_FILE}")"
echo "Cuando termines, cierra la ventana de la app y pulsa Ctrl+C aquí."
# Solo acepta conexiones desde su propia página, no desde otras webs abiertas en el navegador
websockify --web=/usr/share/novnc --auth-plugin=ExpectOrigin \
  --auth-source='http://127.0.0.1:6080 http://localhost:6080' 127.0.0.1:6080 127.0.0.1:5900
EOF
chmod 700 "${APP_DIR}/ver.sh"

echo "==> 6/6 Activando el servicio 24/7 (systemd --user)…"
sudo loginctl enable-linger "${USER}"

mkdir -p "${SERVICE_DIR}"
cat << EOF > "${SERVICE_FILE}"
[Unit]
Description=Vigía del Campus 24/7
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${APP_DIR}/start.sh
Restart=always
RestartSec=10
# Al parar, la app se cierra primero y bien; la pantalla virtual, después
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now vigia.service
sleep 8 # margen para ver si la app se cierra al arrancar (systemd la reiniciaría y parecería activa)

if systemctl --user is-active --quiet vigia.service && [[ "$(systemctl --user show -p NRestarts --value vigia.service)" == "0" ]]; then
  echo ""
  echo "Listo: Vigía del Campus ${TAG} está instalado y corriendo 24/7."
  echo "Para abrir la ventana desde tu PC (túnel SSH seguro):"
  echo "  ssh -t -i <tu_clave.pem> -L 6080:127.0.0.1:6080 ${USER}@<IP_SERVIDOR> \"~/vigia/ver.sh\""
  echo "Y abre en tu navegador: http://127.0.0.1:6080/vnc.html?autoconnect=true"
  echo "Te pedirá la contraseña que sale en la terminal."
else
  echo "Aviso: el servicio no ha arrancado bien. Revisa con: journalctl --user -u vigia.service -n 50" >&2
  exit 1
fi

[Español](NUBE.md) · **English** · [Back to README](README.en.md)

# Running Vigía del Campus 24/7 in the Cloud

This guide explains how to run **Vigía del Campus** 24/7 on a free Linux server so you receive notifications and control the app from Telegram without keeping your computer turned on.

> **Privacy:** each user should run their own virtual machine. Never share a single instance with someone else: the campus session grants access to your personal UCLM account and your Telegram bot.

## What you need

- An **Ubuntu Server 24.04 LTS (x86_64)** virtual machine (Ubuntu 22.04 and Debian 12 also work).
- **Free for UCLM students:** [Azure for Students](https://azure.microsoft.com/en-us/free/students/) (with your `@alu.uclm.es` email, no credit card required; includes 750 free hours/month of a small VM for 12 renewable months). **Oracle Cloud Free Tier** or a home x86_64 Linux box also works.

## 1. Create the virtual machine on Azure for Students

1. Open the Azure Portal → **Virtual machines** → **Create** → **Azure virtual machine**.
2. Under **Basics**:
   - **Region:** `Spain Central` (Madrid).
   - **Image:** `Ubuntu Server 24.04 LTS - x64 Gen2`.
   - **Size:** `Standard_B2ats_v2` (2 vCPUs, 1 GiB RAM; covered by the 750 free hours/month).
   - **Authentication:** SSH public key (let Azure generate the key pair and download the `.pem` file).
   - **Public inbound ports:** allow **only `SSH (22)`**. Do not open any other port.
3. Under **Disks:** keep the 30 GiB Standard SSD with **"Delete with VM"** checked.
4. Click **Review + create** → **Create** → download your `.pem` key.
5. Store the `.pem` key safely (never commit it to GitHub):
   - **Windows (PowerShell):**
     ```powershell
     mkdir "$env:USERPROFILE\.ssh" -Force | Out-Null
     Move-Item "$env:USERPROFILE\Downloads\<your_key>.pem" "$env:USERPROFILE\.ssh\vigia.pem"
     icacls "$env:USERPROFILE\.ssh\vigia.pem" /inheritance:r /grant:r "$($env:USERNAME):(R)"
     ```
   - **Linux / macOS:**
     ```bash
     mkdir -p ~/.ssh && mv ~/Downloads/<your_key>.pem ~/.ssh/vigia.pem && chmod 600 ~/.ssh/vigia.pem
     ```

## 2. Install Vigía del Campus on the server

Connect over SSH to your VM's public IP:

```bash
ssh -i ~/.ssh/vigia.pem azureuser@<YOUR_VM_IP>
```

*(On Windows PowerShell use `-i "$env:USERPROFILE\.ssh\vigia.pem"`).*

Once inside Ubuntu, download and run the official installer [`scripts/instalar-nube.sh`](scripts/instalar-nube.sh):

```bash
curl -fsSLO https://raw.githubusercontent.com/Miguelas00/VigilaCampus/main/scripts/instalar-nube.sh
bash instalar-nube.sh
```

What the script does automatically:
- Sets the `Europe/Madrid` timezone and creates a 2 GB swapfile if none exists.
- Installs minimal Ubuntu dependencies (`xvfb`, `openbox`, `x11vnc`, `novnc`, `websockify` and Electron runtime libraries).
- Downloads the latest official `.AppImage` from GitHub Releases and **verifies its SHA-256 hash** before extracting it.
- Creates a `systemd --user` service (`vigia.service`) with `enable-linger` so it stays running 24/7 after you disconnect.
- Creates the on-demand viewer `~/vigia/ver.sh`, bound **strictly to `127.0.0.1`** (never exposed to the Internet).

## 3. Sign in and connect Telegram (one-time setup)

From your computer, open an SSH tunnel to the on-demand viewer:

```bash
ssh -t -i ~/.ssh/vigia.pem -L 6080:127.0.0.1:6080 azureuser@<YOUR_VM_IP> "~/vigia/ver.sh"
```

Open in your browser:

```text
http://127.0.0.1:6080/vnc.html?autoconnect=true
```

Type the password shown in the terminal (it changes every time you open the viewer). You will see the **Vigía del Campus** window:
1. Click **Iniciar sesión** and log in with your UCLM account.
2. Select your watched courses.
3. Open **Settings** (gear icon, top right), paste your Telegram bot token (`@BotFather`), send your bot the 6-digit code shown in Settings from your phone and click **Detectar mi chat** → **Enviar prueba al móvil**.
4. When done:
   - Click the **`X` on the Vigía del Campus window** (inside the viewer) to free RAM while it keeps watching in the background.
   - Close the browser tab.
   - Press **`Ctrl+C`** in your terminal to stop the temporary viewer.

*(If you also had Vigía del Campus installed on your PC, disable autostart or uninstall it locally to avoid duplicate Telegram alerts).*

## 4. Daily use and updates

- **Remote control from your phone:** use `/estado`, `/revisar`, `/entregas`, `/notas`, `/evaluacion`, `/horario` (or `/horario semana`), `/historial`, `/intervalo`, `/pausar`, `/reanudar`, `/silencio`, `/asignaturas` and `/recordatorios` in Telegram.
- **If the UCLM session expires:** the bot notifies you on Telegram. Repeat step 3 (`ver.sh`), log in again and close.
- **Updating to a newer release:** SSH into the server and re-run `bash instalar-nube.sh`. Your session and settings are preserved.
- **Check service status:**
  ```bash
  systemctl --user status vigia.service --no-pager
  ```

## Security

- Only **SSH (22)** with key-based authentication is open.
- `Xvfb` runs with `-nolisten tcp`, `x11vnc` with `-localhost` (`127.0.0.1:5900`) and `websockify` on `127.0.0.1:6080`: the virtual display is never reachable from the Internet. The viewer asks for a new password every time and only accepts connections from its own page.
- The installer verifies that the download URL belongs to `github.com/Miguelas00/VigilaCampus/releases/download/` and checks the release SHA-256 hash before extracting (if the release has no hash, nothing is installed).
- Chromium runs with its sandbox enabled and as your normal user, not as root.
- The Telegram bot only pairs with the private chat that sends it the code from Settings, and only accepts commands from that chat.

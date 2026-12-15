# Robotics Event Timer

A synchronized timer system for robotics events with real-time control across multiple displays.

## Features
- 2:30 default countdown timer
- Real-time synchronization across all connected clients
- Start, Stop, and Reset controls (accessible from any client)
- Custom sound effects (start, 30-second warning, end, abort)
- Large display optimized for TVs
- Visual warnings at 30 seconds (orange) and 10 seconds (red with pulse)

## Running locally on a Windows PC (offline backup)

The timer can run on a laptop on the event network with no internet, so it keeps working if the venue's connection goes down. Node.js must be installed on the host PC.

### Install as a Windows service (recommended)

1. Clone or download this repo.
2. Double-click **`Install Service.bat`** and approve the admin prompt. It will:
   - run `npm install` if needed (internet is needed this one time),
   - open TCP port 4000 in Windows Firewall,
   - install and start a Windows service named **FLL Timer** that starts at boot and runs hidden.
3. Open `http://localhost:4000` on the host, or `http://YOUR_LOCAL_IP:4000` from other devices on the same network. The installer prints the addresses when it finishes.

To remove it, double-click **`Uninstall Service.bat`** (removes the service and the firewall rule).

If you edit `server.js`, restart the service (`services.msc` -> FLL Timer -> Restart). Changes to files in `public/` only need a browser refresh. Timer state is held in memory and resets when the service restarts.

To use a different port, edit the `set PORT=` line in `Install Service.bat`, uninstall the service, then install it again. Ports already in use on our machines: 80 (FTC Live), 8080 (FireStick display controller), 3000 (signal light program).

### Running without the service

Double-click **`start-fll-timer.bat`**. It installs dependencies if needed, opens the firewall port, prints the addresses, and runs the server in a window. Close the window to stop it. Don't run it while the service is running: only one program can use a port.

## Hosting online

The timer can also run on the internet (for example at `timer.yourdomain.com`). It needs a host that runs Node.js with WebSocket support, so GitHub Pages and cloud storage buckets (static files only) will not work. See [DEPLOYMENT.md](DEPLOYMENT.md) for Railway, Render, Fly.io and similar. Point your domain or subdomain at the host (usually a CNAME record); the host provides HTTPS. There is no port in the address online, just `https://timer.yourdomain.com/roomname`.

Notes for hosted use:

- **Run exactly one copy.** Rooms and timer state are held in the server's memory, so two copies would split devices into separate rooms. Rooms also reset when the host restarts or redeploys.
- **Port:** the server uses the `PORT` environment variable that the host provides, and falls back to 3000.
- **Status page address:** behind a host's proxy the status page shows the site's own address instead of local network addresses. If it shows the wrong one, set `PUBLIC_URL` (for example `https://timer.yourdomain.com`).
- **Device IP addresses:** the status page uses the real visitor address that the host's proxy reports. If it shows the proxy's address instead, set `TRUST_PROXY=1`.
- **Password for the status page:** set `STATUS_PASSWORD` to require a password (any username) on `/status`, since it lists device IP addresses. Strongly recommended when hosted online. `/status.json` (room names and device counts only) and the room list stay public.
- **Active rooms are visible to everyone** who opens the site, since anyone can see the room list and join any room code. Everyone sharing a hosted copy can see each other's active room names.

Environment variables (all optional): `PORT`, `STATUS_PASSWORD`, `PUBLIC_URL`, `TRUST_PROXY`. On the local Windows service none of these are needed except the port, which `Install Service.bat` sets.

## Setup (any platform, development)

1. Install dependencies:
```bash
npm install
```

2. Start the server:
```bash
npm start
```

3. Access the timer:
   - On the host machine: http://localhost:3000
   - From other devices: http://YOUR_LOCAL_IP:3000

The port defaults to 3000. Set the `PORT` environment variable to change it (PowerShell: `$env:PORT=4000; npm start`).

## Finding Your Local IP

**macOS/Linux:**
```bash
ifconfig | grep "inet " | grep -v 127.0.0.1
```

**Windows:**
```bash
ipconfig
```

Look for your local network IP (usually starts with 192.168.x.x or 10.x.x.x)

## Rooms and direct links

- Go to `http://YOUR_LOCAL_IP:4000/<room>` (for example `/field1`) to open the timer directly in that room. Room names in links can use letters, numbers, `-` and `_` (3-20 characters). The address stays on that URL, so a reload or a display that restarts returns to the same room.
- The room entry page lists the active rooms and their device counts. Click one to join it, or type a new code to create a room.
- Hover over the Connected/Disconnected box in the top right to see how many devices are in your room. Click it to open the full status page in a new tab.
- Without a room in the URL, the browser remembers the last room for 24 hours (stored in the browser's local storage, not cookies). A room in the URL has no time limit.
- Click the room badge in the top left to leave the room and pick another.

## Status page

Open `/status` (for example `http://YOUR_LOCAL_IP:4000/status`) to see the address(es) other devices should use to reach this server, plus the active rooms, how many devices are connected to each, and whether each timer is running. It refreshes every 5 seconds. It also lists each connected device with its IP address, hostname (best effort, often blank), device/browser type (from the browser's user agent) and how long it has been connected. `/status.json` returns only the room and device counts, not the per-device details. Every open timer page counts as a device, whether it is displaying or controlling.

## Troubleshooting

- **Service shows Running for a few seconds, then stops:** another copy of the server (for example `start-fll-timer.bat` or a terminal) is already using port 4000. Stop that one, then start the service.
- **Other devices can't open the page:** check that the firewall rule "FLL Timer" exists (the install script creates it), that you're using the right IP address and port, and that the devices are on the same network. Some guest/school Wi-Fi blocks device-to-device traffic.
- **No sound on the control computer:** browsers block sound until the page has been clicked or tapped once after it loads. Click anywhere on the page (for example the START button) and sound will work.
- **Installer says `Cannot find module 'node-windows'`:** use the latest `Install Service.bat` and run it again (it needs internet once to download it).
- **Freshly cloned and nothing runs:** run `npm install` first (`node_modules` is not stored in the repo).

## Security note

There is no login. Anyone on the same network who can reach the port can control the timer. Use it on a closed event network.

## Usage

1. Open the timer URL on all displays and control devices
2. Upload your custom sound effects using the file inputs (optional)
3. Any connected client can control the timer using Start/Stop/Reset buttons
4. All displays will stay synchronized automatically

## Sound Effects

The system will automatically look for default sound files in `public/sounds/`:
- `start.mp3` - Plays when timer begins
- `warning.mp3` - Warning sound at 30-second mark
- `end.mp3` - Plays when timer reaches 0:00
- `abort.mp3` - Plays when timer is stopped before completion

If these files don't exist, the system will use built-in beep sounds.

You can also upload custom sounds through the Settings menu (⚙️ button) and test them with the Test buttons.

Supported formats: MP3, WAV, OGG

# TrackerWave RTLS — Real-Time Hospital Infrastructure Monitor

## 📁 Project Structure

```
trackerwave-project/
├── trackerwave_dashboard.html   ← Open this in browser (your Windows PC)
├── README.md                    ← This file
└── backend/
    ├── server.js                ← Node.js API server (deploy on Ubuntu VM)
    ├── package.json             ← Dependencies
    └── .env                     ← Configuration (edit before running)
```

## 🏗️ Architecture

```
┌──────────────────────────────────────┐
│  Windows PC (Browser)                │
│  trackerwave_dashboard.html          │
│     │                                │
│     ├─ fetch → http://VM_IP:3000     │  (REST API for metrics)
│     └─ ws    → ws://VM_IP:3000       │  (WebSocket for live logs)
└──────┼───────────────────────────────┘
       │ (network)
┌──────▼───────────────────────────────┐
│  ubuntu@tw-container (Azure VM)      │
│  IP: 203.0.113.10                   │
│                                      │
│  ┌───────────────────────────────┐   │
│  │  Node.js Backend (port 3000)  │   │
│  │  • GET /api/metrics           │   │
│  │    → queries Prometheus       │   │
│  │  • GET /api/services          │   │
│  │    → runs docker ps           │   │
│  │  • WebSocket /                │   │
│  │    → streams docker logs -f   │   │
│  └───────────┬───────────────────┘   │
│              │                       │
│  ┌───────────▼───────────────────┐   │
│  │  Docker Containers            │   │
│  │  • tomcat    :8080            │   │
│  │  • nginx     :80              │   │
│  │  • mosquitto :1883            │   │
│  │  • mysql     :3306            │   │
│  │  • clickhouse:8123            │   │
│  └───────────────────────────────┘   │
│              │                       │
│  ┌───────────▼───────────────────┐   │
│  │  Prometheus  :9090            │   │
│  │  (node-exporter metrics)      │   │
│  └───────────────────────────────┘   │
└──────────────────────────────────────┘
```

**No SSH passwords or credentials are stored in the project.**
The backend runs directly on the VM alongside the Docker containers.

---

## 🚀 Deployment Steps (for TL / VM Admin)

### Prerequisites
- Node.js v18+ installed on the Ubuntu VM
- Docker running with containers: `tomcat`, `nginx`, `mosquitto`
- Prometheus running on port 9090

### Step 1: Check Node.js is installed on the VM

```bash
ssh ubuntu@203.0.113.10
node --version   # Should show v18.x or higher
```

If Node.js is not installed:
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
```

### Step 2: Copy the `backend/` folder to the VM

**Option A — From Windows PowerShell (SCP):**
```powershell
scp -r backend/ ubuntu@203.0.113.10:~/trackerwave-backend
```

**Option B — If you have the zip on the VM:**
```bash
unzip trackerwave-project.zip
cd trackerwave-project/backend
```

### Step 3: Edit the .env configuration

```bash
cd ~/trackerwave-backend
nano .env
```

Verify/update these values:
```env
PORT=3000
PROMETHEUS_URL=http://localhost:9090
CONTAINERS=tomcat,nginx,mosquitto,mysql,clickhouse
```

> **Note:** If your Docker container names are different, update `CONTAINERS` to match.
> Run `docker ps --format "{{.Names}}"` to see the exact names.

### Step 4: Install dependencies and start the server

```bash
npm install
node server.js
```

Expected output:
```
TrackerWave Backend running on http://0.0.0.0:3000
Prometheus: http://localhost:9090
Containers: tomcat, nginx, mosquitto, mysql, clickhouse
```

### Step 5: Open port 3000 on the firewall

**Ubuntu UFW:**
```bash
sudo ufw allow 3000
```

**Azure Portal (if using Azure NSG):**
1. Go to VM → Networking → Add inbound port rule
2. Destination port: `3000`
3. Protocol: TCP
4. Action: Allow
5. Name: `TrackerWave-Backend`

### Step 6: Verify the backend is reachable

From your Windows browser, visit:
```
http://203.0.113.10:3000/api/health
```

You should see:
```json
{"status":"healthy","timestamp":"2026-06-16T..."}
```

### Step 7: Open the Dashboard

1. Open `trackerwave_dashboard.html` in your browser (Chrome recommended)
2. The **BACKEND URL** input should show `http://203.0.113.10:3000`
3. Click **▶ Connect**
4. The status dot turns **green**
5. Go to **Live Logs** tab → real Docker logs stream in

---

## 🔧 Optional: Run as a background service (recommended for production)

To keep the backend running after you close the SSH session:

**Option A — Using PM2 (recommended):**
```bash
sudo npm install -g pm2
pm2 start server.js --name trackerwave-backend
pm2 save
pm2 startup   # Auto-start on VM reboot
```

**Option B — Using nohup:**
```bash
nohup node server.js > trackerwave.log 2>&1 &
```

**Option C — Using systemd:**
```bash
sudo tee /etc/systemd/system/trackerwave.service << 'EOF'
[Unit]
Description=TrackerWave Backend
After=network.target docker.service

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/trackerwave-backend
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable trackerwave
sudo systemctl start trackerwave
sudo systemctl status trackerwave
```

---

## 📊 What Data Flows Where

| Dashboard Section | Data Source | How It Works |
|---|---|---|
| CPU / Memory / Network charts | Prometheus (node-exporter) | Backend queries `localhost:9090` PromQL API |
| Service health cards | Docker Engine | Backend runs `docker ps` |
| Live Logs tab | Docker containers | Backend runs `docker logs -f` and streams via WebSocket |
| Alert feed | Frontend logic | Fires alerts when thresholds are crossed |

---

## ❓ Troubleshooting

| Problem | Solution |
|---|---|
| `Cannot reach backend` in dashboard | Ensure port 3000 is open (`sudo ufw allow 3000`). Check Azure NSG rules. |
| `ECONNREFUSED` on metrics | Ensure Prometheus is running: `docker ps \| grep prometheus` or `systemctl status prometheus` |
| Empty logs | Check container names match `.env` — run `docker ps --format "{{.Names}}"` |
| `node: command not found` | Install Node.js: `curl -fsSL https://deb.nodesource.com/setup_20.x \| sudo -E bash - && sudo apt install -y nodejs` |
| Backend crashes on start | Check `.env` syntax, ensure no trailing spaces |

---

## 👤 Contact

Dashboard built for TrackerWave Hospital RTLS monitoring.
For issues, contact the infrastructure team.

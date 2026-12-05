require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const http = require('http');
const WebSocket = require('ws');
const { spawn } = require('child_process');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const PROM_URL = process.env.PROMETHEUS_URL || 'http://localhost:9090';

// ==========================================
// REST API ENDPOINTS
// ==========================================

app.get('/api/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// Fetch system metrics from Prometheus (replaces the random tickData)
app.get('/api/metrics', async (req, res) => {
  try {
    const queries = {
      cpu: '100 - (avg by (instance) (irate(node_cpu_seconds_total{mode="idle"}[5m])) * 100)',
      mem: '(1 - (node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)) * 100',
      netIn: 'rate(node_network_receive_bytes_total[5m]) / 1024',
      netOut: 'rate(node_network_transmit_bytes_total[5m]) / 1024',
    };

    const results = {};
    for (const [key, query] of Object.entries(queries)) {
      try {
        const r = await axios.get(`${PROM_URL}/api/v1/query`, { params: { query }, timeout: 5000 });
        results[key] = parseFloat(r.data?.data?.result?.[0]?.value?.[1] || 0);
      } catch {
        results[key] = 0;
      }
    }

    res.json({ ...results, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("Metrics fetch failed:", error.message);
    res.status(500).json({ error: "Failed to fetch metrics." });
  }
});

// Fetch container status from Docker
app.get('/api/services', async (req, res) => {
  try {
    const proc = spawn('docker', ['ps', '--format', '{{.Names}}|{{.Status}}|{{.Ports}}']);
    let output = '';
    proc.stdout.on('data', (d) => output += d.toString());
    proc.on('close', () => {
      const services = output.trim().split('\n').filter(Boolean).map(line => {
        const [name, status, ports] = line.split('|');
        return {
          name: name.trim(),
          status: status.includes('Up') ? 'healthy' : 'critical',
          statusText: status.trim(),
          ports: ports ? ports.trim() : ''
        };
      });
      res.json({ services, timestamp: new Date().toISOString() });
    });
    proc.on('error', (err) => {
      res.status(500).json({ error: 'Docker command failed: ' + err.message });
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// WEBSOCKET LOG STREAMING (native docker logs)
// ==========================================

const CONTAINERS = (process.env.CONTAINERS || 'tomcat,nginx,mosquitto').split(',');

wss.on('connection', (ws) => {
  console.log('Client connected to Live Log Stream');
  ws.send(JSON.stringify({ type: 'system', level: 'ok', msg: `Connected. Streaming logs from: ${CONTAINERS.join(', ')}` }));

  const childProcesses = [];

  CONTAINERS.forEach(container => {
    const name = container.trim();

    // Spawn: docker logs -f --tail 20 <container>
    const child = spawn('docker', ['logs', '-f', '--tail', '20', name]);
    childProcesses.push(child);

    const processLine = (line, isStderr) => {
      if (!line.trim()) return;
      let level = 'ok';
      if (line.match(/error|exception|severe|fatal|failed/i)) level = 'err';
      else if (line.match(/warn/i)) level = 'warn';
      if (isStderr && level === 'ok') level = 'warn'; // stderr defaults to warn

      try {
        ws.send(JSON.stringify({ type: name, level, msg: line }));
      } catch (e) {
        // Client may have disconnected
      }
    };

    child.stdout.on('data', (data) => {
      data.toString().split('\n').forEach(line => processLine(line, false));
    });

    child.stderr.on('data', (data) => {
      data.toString().split('\n').forEach(line => processLine(line, true));
    });

    child.on('error', (err) => {
      console.error(`Failed to stream ${name}:`, err.message);
      try {
        ws.send(JSON.stringify({ type: name, level: 'err', msg: `Cannot stream: ${err.message}` }));
      } catch (e) {}
    });
  });

  ws.on('close', () => {
    console.log('Client disconnected, killing log streams');
    childProcesses.forEach(p => {
      try { p.kill(); } catch (e) {}
    });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`TrackerWave Backend running on http://0.0.0.0:${PORT}`);
  console.log(`Prometheus: ${PROM_URL}`);
  console.log(`Containers: ${CONTAINERS.join(', ')}`);
});

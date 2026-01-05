import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { Client } from 'ssh2';
import SftpClient from 'ssh2-sftp-client';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SESSIONS_FILE = path.join(__dirname, 'sessions.json');

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
const PORT = process.env.PORT || 3001;

// Load/save sessions
function loadSessions() {
  if (fs.existsSync(SESSIONS_FILE)) {
    return JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
  }
  return {};
}

function saveSessions(sessions) {
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2));
}

// Sessions API
app.get('/api/sessions', (req, res) => {
  res.json(loadSessions());
});

app.post('/api/sessions', (req, res) => {
  const sessions = loadSessions();
  const { id, name, host, port, username, password, privateKey } = req.body;
  sessions[id] = { name, host, port: parseInt(port), username, password, privateKey };
  saveSessions(sessions);
  res.json({ success: true });
});

app.put('/api/sessions/:id', (req, res) => {
  const sessions = loadSessions();
  const { name, host, port, username, password, privateKey } = req.body;
  if (sessions[req.params.id]) {
    sessions[req.params.id] = { name, host, port: parseInt(port), username, password, privateKey };
    saveSessions(sessions);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, error: 'Session not found' });
  }
});

app.delete('/api/sessions/:id', (req, res) => {
  const sessions = loadSessions();
  delete sessions[req.params.id];
  saveSessions(sessions);
  res.json({ success: true });
});

// SFTP API
app.post('/api/sftp/list', async (req, res) => {
  const { host, port, username, password, privateKey, path: dirPath = '/' } = req.body;
  const sftp = new SftpClient();

  try {
    await sftp.connect({
      host,
      port: parseInt(port) || 22,
      username,
      password,
      privateKey
    });
    const list = await sftp.list(dirPath);
    await sftp.end();
    res.json({ success: true, files: list });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/sftp/read', async (req, res) => {
  const { host, port, username, password, privateKey, path: filePath } = req.body;
  const sftp = new SftpClient();

  try {
    await sftp.connect({
      host,
      port: parseInt(port) || 22,
      username,
      password,
      privateKey
    });
    const content = await sftp.get(filePath);
    await sftp.end();
    res.send(content);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/sftp/write', async (req, res) => {
  const { host, port, username, password, privateKey, path: filePath, content } = req.body;
  const sftp = new SftpClient();

  try {
    await sftp.connect({
      host,
      port: parseInt(port) || 22,
      username,
      password,
      privateKey
    });
    await sftp.put(Buffer.from(content), filePath);
    await sftp.end();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// WebSocket for SSH terminal
const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws) => {
  let sshClient = null;
  let sshStream = null;

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data);

      switch (message.type) {
        case 'connect':
          // Close existing connection
          if (sshClient) {
            sshClient.end();
          }

          sshClient = new Client();
          const connConfig = {
            host: message.host,
            port: message.port || 22,
            username: message.username,
            readyTimeout: 20000,
          };

          if (message.password) {
            connConfig.password = message.password;
          }
          if (message.privateKey) {
            connConfig.privateKey = message.privateKey;
          }

          sshClient.on('ready', () => {
            sshClient.shell({ term: 'xterm-256color' }, (err, stream) => {
              if (err) {
                ws.send(JSON.stringify({ type: 'error', message: err.message }));
                return;
              }

              sshStream = stream;

              stream.on('data', (data) => {
                ws.send(JSON.stringify({ type: 'data', data: data.toString('utf-8') }));
              });

              stream.on('close', () => {
                ws.send(JSON.stringify({ type: 'close' }));
                sshClient.end();
              });

              stream.stderr.on('data', (data) => {
                ws.send(JSON.stringify({ type: 'data', data: data.toString('utf-8') }));
              });

              ws.send(JSON.stringify({ type: 'connected' }));
            });
          });

          sshClient.on('error', (err) => {
            ws.send(JSON.stringify({ type: 'error', message: err.message }));
          });

          sshClient.on('close', () => {
            ws.send(JSON.stringify({ type: 'close' }));
          });

          sshClient.connect(connConfig);
          break;

        case 'data':
          if (sshStream) {
            sshStream.write(message.data);
          }
          break;

        case 'resize':
          if (sshStream) {
            sshStream.setWindow(message.rows, message.cols);
          }
          break;

        case 'disconnect':
          if (sshClient) {
            sshClient.end();
          }
          break;
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
    }
  });

  ws.on('close', () => {
    if (sshClient) {
      sshClient.end();
    }
  });

  ws.on('error', () => {
    if (sshClient) {
      sshClient.end();
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

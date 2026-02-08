const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');
const cors = require('cors');

function startServer(port) {
  const app = express();
  app.use(cors());

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const shell = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : 'bash');
    const ptyProcess = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd: process.env.HOME || process.env.USERPROFILE,
      env: process.env
    });

    ptyProcess.onData((data) => {
      if (ws.readyState === 1) {
        ws.send(data);
      }
    });

    ptyProcess.onExit(() => {
      ws.close();
    });

    ws.on('message', (data) => {
      ptyProcess.write(data.toString());
    });

    ws.on('close', () => {
      ptyProcess.kill();
    });

    ws.on('error', () => {
      ptyProcess.kill();
    });
  });

  server.listen(port);
  return server;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  startServer(PORT);
}

module.exports = { startServer };

const path = require('path');
const fs = require('fs');
const http = require('http');
const { app, BrowserWindow } = require('electron');
const { startServer } = require('../server/index.js');

const WS_PORT = 3000;
const STATIC_PORT = 9080;

const clientDist = path.join(__dirname, '../client/dist/client/browser');
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.ico': 'image/x-icon',
  '.json': 'application/json'
};

const isDev = process.env.NODE_ENV === 'development' || !fs.existsSync(clientDist);
const staticServer = isDev
  ? null
  : http.createServer((req, res) => {
      let file = req.url === '/' ? '/index.html' : req.url;
      file = path.join(clientDist, path.normalize(file).replace(/^(\.\.(\/|\\|$))+/, ''));
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end();
          return;
        }
        const ext = path.extname(file);
        res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
        res.end(data);
      });
    });
if (staticServer) {
  staticServer.listen(STATIC_PORT);
}
if (!isDev) {
  startServer(WS_PORT);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 600,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });

  if (isDev) {
    win.loadURL('http://localhost:4200');
  } else {
    win.loadURL(`http://localhost:${STATIC_PORT}`);
  }
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  staticServer?.close();
  app.quit();
});

'use strict';
/* Real-DOM test for the dsh-pet persistent desktop chat patch.
 * Run: electron.exe main.cjs   (show:false window, no desktop focus)
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

const messages = [
  { role: 'user', content: '上一句', ts: 1000 },
  { role: 'assistant', content: '上一句回答', ts: 1000 },
];
let requests = 0;
let lastAttachmentBytes = 0;

const server = http.createServer((req, res) => {
  const origin = req.headers.origin || '*';
  const cors = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  if (req.method === 'GET') {
    if (req.url === '/stats') {
      res.writeHead(200, cors);
      res.end(JSON.stringify({ requests, lastAttachmentBytes }));
      return;
    }
    res.writeHead(200, cors);
    res.end(JSON.stringify({ ok: true, messages, rounds: 3 }));
    return;
  }
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body || '{}'); } catch {}
      requests += 1;
      lastAttachmentBytes = parsed.attachment && typeof parsed.attachment.data === 'string' ? parsed.attachment.data.length : 0;
      const ts = 2000 + requests;
      messages.push({
        role: 'user', content: parsed.text || '', ts,
        ...(lastAttachmentBytes ? { image: { attachmentId: 'mock-' + requests, mediaType: 'image/jpeg', bytes: lastAttachmentBytes, width: 800, height: 600 } } : {}),
      });
      messages.push({ role: 'assistant', content: requests === 1 ? '精简一号回复' : '精简二号回复', ts });
      res.writeHead(200, cors);
      res.end(JSON.stringify({ ok: true, text: requests === 1 ? '精简一号回复' : '精简二号回复' }));
    });
    return;
  }
  res.writeHead(404, cors); res.end('{}');
});

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(() => {
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    const win = new BrowserWindow({
      show: false, width: 900, height: 700,
      webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
    });
    const timeout = setTimeout(() => {
      console.error('PERSISTENT-CHAT TEST TIMEOUT');
      app.exit(2);
    }, 18000);
    ipcMain.once('pet-test-result', (_event, payload) => {
      clearTimeout(timeout);
      console.log('PERSISTENT-CHAT TEST RESULT', JSON.stringify(payload));
      server.close();
      app.exit(payload && payload.ok ? 0 : 1);
    });
    const page = path.join(__dirname, 'page.html');
    win.loadURL('file:///' + page.replace(/\\/g, '/') + '?base=' + encodeURIComponent('http://127.0.0.1:' + port + '/chat'));
    win.webContents.on('did-fail-load', (_e, code, desc) => {
      console.error('page load failed', code, desc);
      server.close();
      app.exit(3);
    });
  });
});
app.on('window-all-closed', () => {});

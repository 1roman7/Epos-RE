import http from 'http';
import fs from 'fs';
import path from 'path';

const DIST = path.resolve('dist');
const DIST_PREFIX = DIST.endsWith(path.sep) ? DIST : DIST + path.sep;
const PORT = 5173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  let filePath = path.resolve(DIST, cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, ''));
  if (!filePath.startsWith(DIST_PREFIX) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`EPOS UI prototype serving at http://127.0.0.1:${PORT}`);
});

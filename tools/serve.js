// 零依赖的局域网静态服务器：让同一个 Wi-Fi 下的 iPad 用 Safari 打开这台 Mac 上的应用。
// 用法：npm run serve        （默认端口 8000，可用 PORT=8080 npm run serve 改端口）
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');
const { stamp } = require('./stamp-sw.js');

const ROOT = path.resolve(__dirname, '..');
const PORT = +(process.env.PORT || process.argv[2] || 8000);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
};
// 只对外提供应用本身需要的文件
const ALLOWED = /^\/(index\.html|sw\.js|manifest\.webmanifest|css\/[\w-]+\.css|js\/[\w-]+\.js|icons\/[\w-]+\.png)$/;

stamp();

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p === '/') p = '/index.html';
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !ALLOWED.test(p)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  fs.readFile(path.join(ROOT, p), (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Content-Length': buf.length,
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`端口 ${PORT} 被占用了，换一个试试：PORT=8080 npm run serve`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  let host = '';
  try { host = execSync('scutil --get LocalHostName', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { /* 非 macOS */ }
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
  console.log('\n♠ 德州教练已启动\n');
  console.log(`  这台 Mac：  http://localhost:${PORT}`);
  console.log('  iPad（连同一个 Wi-Fi，用 Safari 打开）：');
  if (host) console.log(`    http://${host}.local:${PORT}    ← 推荐，IP 变了也能用，记录不会丢`);
  ips.forEach((ip) => console.log(`    http://${ip}:${PORT}`));
  if (!host && !ips.length) console.log('    （没检测到局域网地址，请确认已连上 Wi-Fi）');
  console.log('\n  第一次运行如果 macOS 问"是否允许 node 接受传入连接"，请点允许。');
  console.log('  按 Ctrl+C 停止\n');
});

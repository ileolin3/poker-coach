// 用无界面 Chrome 渲染应用图标（icons/icon-180/192/512.png）
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9341;
const OUT = path.resolve(__dirname, '..', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:100vw;height:100vh;overflow:hidden}
.bg{position:absolute;inset:0;background:radial-gradient(circle at 50% 42%,#2f9a63 0%,#1e6b45 48%,#0f3a25 100%)}
.card{position:absolute;top:22vw;width:36vw;height:50vw;background:#fdfdfd;border-radius:4.5vw;box-shadow:0 1.6vw 3.5vw rgba(0,0,0,.45);
  font-family:-apple-system,"Helvetica Neue",sans-serif;font-weight:800;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}
.card .r{font-size:19vw}.card .s{font-size:17vw;margin-top:1vw}
.a{left:18vw;transform:rotate(-11deg);color:#141414}
.k{left:46vw;transform:rotate(10deg);color:#d62d2d}
.chip{position:absolute;left:50%;top:72vw;transform:translateX(-50%);width:16vw;height:16vw;border-radius:50%;
  background:#f0b429;border:1.6vw dashed #fff4d0;box-shadow:0 1vw 2vw rgba(0,0,0,.4)}
</style><div class="bg"></div>
<div class="card a"><span class="r">A</span><span class="s">♠</span></div>
<div class="card k"><span class="r">K</span><span class="s">♥</span></div>
<div class="chip"></div>`;

const prof = fs.mkdtempSync('/tmp/pc-icon-');
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch (e) {}
    await sleep(200);
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable');
  for (const size of [180, 192, 512]) {
    await send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) });
    await sleep(500);
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
    fs.writeFileSync(path.join(OUT, `icon-${size}.png`), Buffer.from(r.result.data, 'base64'));
    console.log('icon', size);
  }
  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

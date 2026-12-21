// 无依赖的 Chrome DevTools Protocol 冒烟测试：打开页面、自动打若干手、截图、收集报错
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9339;
const OUT = process.argv[2] || '/tmp/poker-shots';
const HANDS = +(process.argv[3] || 12);
fs.mkdirSync(OUT, { recursive: true });
const url = 'file://' + path.resolve(__dirname, '..', 'index.html');
const prof = fs.mkdtempSync('/tmp/pc-prof-');
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--window-size=1440,1000', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch (e) {}
    await sleep(200);
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text) + ' @' + d.params.exceptionDetails.url + ':' + d.params.exceptionDetails.lineNumber);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJS = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64')); };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await sleep(800);
  await evalJS(`localStorage.clear(); localStorage.setItem('pokerCoach.settings.v1', JSON.stringify({speed:120, bots:[{name:'阿杰',style:'lag'},{name:'小雨',style:'station'}]})); location.reload(); 1`);
  await sleep(800);
  await shot('0-start');
  await evalJS(`document.getElementById('btnStart').click(); 1`);
  let played = 0, shotHero = false, shotEnd = false, steps = 0;
  while (played < HANDS && steps++ < 3000) {
    await sleep(150);
    const st = await evalJS(`(() => { const s = window.__pokerCoach.session; return { hero: s.isHeroTurn() && !document.getElementById('actionRow').hidden, over: s.game.handOver && !document.getElementById('nextRow').hidden, street: s.game.street }; })()`);
    if (st.hero) {
      if (!shotHero && st.street !== 'preflop') {
        await evalJS(`document.getElementById('btnHint').click(); 1`);
        await sleep(100);
        await shot('1-hero-turn-hint');
        shotHero = true;
      }
      const r = Math.random();
      const btn = r < 0.25 ? 'btnFold' : r < 0.7 ? 'btnCall' : 'btnRaise';
      await evalJS(`(() => { const b = document.getElementById('${btn}'); if (b.disabled || b.hidden) document.getElementById('btnCall').click(); else b.click(); return 1; })()`);
    } else if (st.over) {
      played++;
      const hasDec = await evalJS(`window.__pokerCoach.hands.slice(-1)[0].review.length`);
      if (!shotEnd && hasDec >= 2) {
        await shot('2-hand-end');
        await evalJS(`document.getElementById('btnDetail').click(); 1`);
        await sleep(200);
        await shot('3-review-modal');
        await evalJS(`document.getElementById('modalClose').click(); 1`);
        shotEnd = true;
      }
      await evalJS(`document.getElementById('btnNext').click(); 1`);
    }
  }
  await evalJS(`document.querySelector('[data-view=leaks]').click(); 1`);
  await sleep(300);
  await shot('4-leaks');
  await evalJS(`document.querySelector('[data-view=history]').click(); 1`);
  await sleep(200);
  await shot('5-history');
  await evalJS(`document.querySelector('[data-view=settings]').click(); 1`);
  await sleep(200);
  await shot('6-settings');
  console.log('hands played', played, 'stored', await evalJS(`window.__pokerCoach.hands.length`));
  console.log('errors', errors.length ? errors : 'none');
  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

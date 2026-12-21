// iPad 模拟测试：启动局域网服务器 → 无界面 Chrome 模拟 iPad（触屏、竖屏/横屏）→ 用触摸事件打若干手
// → 检查布局（无横向溢出、按钮在首屏内、触控尺寸）→ 检查离线缓存 → 关掉服务器断网后重新打开。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CDP_PORT = 9343;
const HTTP_PORT = 8765;
const OUT = process.argv[2] || '/tmp/poker-ipad';
const HANDS = +(process.argv[3] || 10);
fs.mkdirSync(OUT, { recursive: true });

// 典型 iPad 的 Safari 可视区域（已减去状态栏/地址栏）
const DEVICES = [
  { name: 'portrait-820', width: 820, height: 1106, landscape: false },  // iPad 10 / Air 竖屏
  { name: 'landscape-1180', width: 1180, height: 750, landscape: true }, // iPad 10 / Air 横屏
  { name: 'landscape-1080', width: 1080, height: 740, landscape: true }, // iPad 9 横屏
  { name: 'portrait-744', width: 744, height: 1060, landscape: false },  // iPad mini 竖屏
];

// 设置环境变量 URL 时直接测线上网址（如 GitHub Pages），否则启动本地服务器
const TARGET = process.env.URL || `http://localhost:${HTTP_PORT}/`;
const server = process.env.URL ? { kill() {} } : spawn(process.execPath, [path.join(__dirname, 'serve.js')], { env: { ...process.env, PORT: String(HTTP_PORT) }, stdio: 'ignore' });
const prof = fs.mkdtempSync('/tmp/pc-ipad-');
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const check = (ok, msg) => { if (!ok) problems.push(msg); };

(async () => {
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch (e) {}
    await sleep(200);
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text) + ' @' + d.params.exceptionDetails.url + ':' + d.params.exceptionDetails.lineNumber);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description).join(' '));
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push('[log] ' + d.params.entry.text + ' ' + (d.params.entry.url || ''));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJS = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64')); };
  // 真实触摸：先滚到可见，再在元素中心 touchStart/touchEnd
  const tap = async (sel) => {
    const pt = await evalJS(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden || el.disabled || !el.offsetParent) return null;
      const r0 = el.getBoundingClientRect(); if (r0.top < 0 || r0.bottom > innerHeight) el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!pt) return false;
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
    await sleep(30);
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(60);
    return true;
  };
  const setDevice = async (d) => {
    await send('Emulation.setDeviceMetricsOverride', { width: d.width, height: d.height, deviceScaleFactor: 2, mobile: true,
      screenOrientation: d.landscape ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
    await sleep(150);
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  await setDevice(DEVICES[0]);
  await send('Page.navigate', { url: TARGET });
  await sleep(1000);
  await evalJS(`localStorage.clear(); localStorage.setItem('pokerCoach.settings.v1', JSON.stringify({speed:120, bots:[{name:'阿杰',style:'lag'},{name:'小雨',style:'station'}]})); location.reload(); 1`);
  await sleep(1200);

  const media = await evalJS(`({ hoverNone: matchMedia('(hover: none)').matches, coarse: matchMedia('(pointer: coarse)').matches, kbdHidden: getComputedStyle(document.querySelector('kbd')).display === 'none' })`);
  check(media.hoverNone && media.coarse, '没有进入触屏模式 ' + JSON.stringify(media));
  check(media.kbdHidden, '触屏下仍显示键盘快捷键标签');
  const mf = await evalJS(`fetch('manifest.webmanifest').then(r => r.json()).then(j => j.short_name + '|' + j.display).catch(e => 'ERR ' + e)`);
  check(mf === '德州教练|standalone', 'manifest 异常: ' + mf);
  const sw = await evalJS(`navigator.serviceWorker.ready.then(async r => { await new Promise(s => setTimeout(s, 500)); const keys = await caches.keys(); const c = await caches.open(keys[0]); return { active: !!r.active, keys, n: (await c.keys()).length }; })`);
  check(sw.active && sw.n >= 19, 'Service Worker / 缓存异常 ' + JSON.stringify(sw));
  console.log('service worker:', JSON.stringify(sw));

  await tap('#btnStart');
  let played = 0, steps = 0, devIdx = 0;
  const shotDone = {};
  const layoutCheck = async (d, phase) => {
    const L = await evalJS(`(() => {
      const vis = (id) => { const e = document.getElementById(id); return e && !e.hidden && e.offsetParent ? e.getBoundingClientRect() : null; };
      const btns = ['btnFold','btnCall','btnRaise','btnNext'].map(vis).filter(Boolean);
      return { overflowX: document.documentElement.scrollWidth - innerWidth, maxBottom: Math.max(0, ...btns.map(r => r.bottom + scrollY)), minH: Math.min(999, ...btns.map(r => r.height)), vh: innerHeight };
    })()`);
    check(L.overflowX <= 0, `${d.name} ${phase}: 横向溢出 ${L.overflowX}px`);
    check(L.maxBottom <= L.vh, `${d.name} ${phase}: 操作按钮在首屏外 (bottom ${Math.round(L.maxBottom)} > ${L.vh})`);
    check(L.minH >= 44, `${d.name} ${phase}: 按钮触控高度不足 ${L.minH}px`);
  };
  while (played < HANDS && steps++ < 4000) {
    await sleep(120);
    const d = DEVICES[devIdx];
    const st = await evalJS(`(() => { const s = window.__pokerCoach.session; return { hero: s.isHeroTurn() && !document.getElementById('actionRow').hidden, over: s.game.handOver && !document.getElementById('nextRow').hidden, street: s.game.street }; })()`);
    if (st.hero) {
      await evalJS('scrollTo(0, 0)');
      if (!shotDone[d.name + 'hero']) await layoutCheck(d, '轮到你');
      if (!shotDone[d.name + 'hero'] && st.street !== 'preflop') {
        await tap('#presets button:nth-child(2)');
        await sleep(50);
        await tap('#btnHint');
        await sleep(150);
        await evalJS('scrollTo(0, 0)');
        await shot(`${d.name}-1-hint`);
        await layoutCheck(d, '看提示时');
        check(await evalJS(`!document.getElementById('hintBox').hidden`), `${d.name}: 点了教练建议但提示框没出现`);
        shotDone[d.name + 'hero'] = true;
      }
      const r = Math.random();
      const sel = r < 0.25 ? '#btnFold' : r < 0.7 ? '#btnCall' : '#btnRaise';
      if (sel === '#btnRaise' && Math.random() < 0.5) await tap('#presets button');
      if (!(await tap(sel))) await tap('#btnCall');
    } else if (st.over) {
      played++;
      await evalJS('scrollTo(0, 0)');
      const nDec = await evalJS(`window.__pokerCoach.hands.slice(-1)[0].review.length`);
      if (!shotDone[d.name + 'end'] && nDec >= 2) {
        await layoutCheck(d, '一手结束');
        await shot(`${d.name}-2-end`);
        await tap('#btnDetail');
        await sleep(200);
        await shot(`${d.name}-3-review`);
        await tap('#modalClose');
        check(await evalJS(`document.getElementById('modal').hidden`), `${d.name}: 复盘弹窗关不掉`);
        shotDone[d.name + 'end'] = true;
      }
      if (shotDone[d.name + 'end'] && shotDone[d.name + 'hero'] && devIdx < DEVICES.length - 1) {
        devIdx++;
        await setDevice(DEVICES[devIdx]);
      }
      await tap('#btnNext');
    }
  }
  check(played === HANDS, `只打完了 ${played}/${HANDS} 手（触摸点击可能没生效）`);
  for (const d of DEVICES) check(shotDone[d.name + 'end'] && shotDone[d.name + 'hero'], `${d.name} 没有覆盖到全部场景`);

  // 其他页面（竖屏 + 横屏）
  for (const d of [DEVICES[0], DEVICES[1]]) {
    await setDevice(d);
    for (const v of ['leaks', 'history', 'settings']) {
      await tap(`[data-view=${v}]`);
      await sleep(250);
      await evalJS('scrollTo(0, 0)');
      const ox = await evalJS('document.documentElement.scrollWidth - innerWidth');
      check(ox <= 0, `${d.name} ${v} 页横向溢出 ${ox}px`);
      await shot(`${d.name}-4-${v}`);
    }
    await tap('[data-view=table]');
  }

  // 导入：把现有记录导出成 JSON，清空后再导入
  const imp = await evalJS(`(() => { const hs = window.__pokerCoach.hands; const json = JSON.stringify({ hands: hs });
    PT.stats.clearHands(); const r1 = PT.stats.importHands(JSON.parse(json).hands); const r2 = PT.stats.importHands(JSON.parse(json).hands);
    return { n: hs.length, added1: r1.added, added2: r2.added, total: r2.hands.length }; })()`);
  check(imp.added1 === imp.n && imp.added2 === 0 && imp.total === imp.n, '导入/去重异常 ' + JSON.stringify(imp));

  // 离线：关掉服务器 + 断网，重新加载
  server.kill();
  await sleep(300);
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Page.reload', { ignoreCache: false });
  await sleep(1500);
  const off = await evalJS(`({ app: !!(window.PT && window.__pokerCoach), hands: window.__pokerCoach ? window.__pokerCoach.hands.length : -1, icon: document.querySelector('link[rel=apple-touch-icon]') ? 'y' : 'n' })`);
  check(off.app && off.hands === imp.n, '断网后应用没加载起来 ' + JSON.stringify(off));
  await tap('#btnStart');
  await sleep(800);
  const offPlay = await evalJS(`window.__pokerCoach.session.game.actions.length > 0`);
  check(offPlay, '断网后无法发牌');
  await shot('offline-reload');
  console.log('offline:', JSON.stringify(off), 'deal ok:', offPlay);

  const realErrors = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|net::ERR_|favicon/.test(e));
  console.log('hands played', played);
  console.log('errors', realErrors.length ? realErrors : 'none');
  console.log('problems', problems.length ? problems : 'none');
  ws.close();
  chrome.kill();
  process.exit(problems.length || realErrors.length ? 1 : 0);
})().catch((e) => { console.error(e); chrome.kill(); server.kill(); process.exit(1); });

// 应用入口：事件绑定与牌局流程
(function (PT) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ui = PT.ui;
  const { fmtBB } = PT.engine;

  const DEFAULTS = {
    heroName: '我',
    stackBB: 100,
    bots: [{ name: '阿杰', style: 'lag' }, { name: '小雨', style: 'station' }],
    speed: 700,
    showHintBtn: true,
    revealAll: true,
    fourColor: true,
    autoDetail: false,
  };

  let settings = PT.stats.loadSettings(DEFAULTS);
  let session = new PT.Session(settings);
  let hands = PT.stats.loadHands();
  let lastRecord = null;
  let pendingSettings = false;
  let timer = null;
  let raiseTo = 0;
  let started = false;
  let awaitingHero = false; // 只有界面已经显示操作按钮时才接受你的操作

  // ---------- 渲染 ----------
  function lastActions() {
    const g = session.game;
    const out = {};
    if (!g.actions) return out;
    let start = 0;
    g.actions.forEach((a, i) => { if (a.type === 'deal') start = i + 1; });
    for (let i = start; i < g.actions.length; i++) {
      const a = g.actions[i];
      if (a.type !== 'post' && a.type !== 'deal') out[a.seat] = a;
    }
    // 弃牌的玩家始终显示"弃牌"
    g.actions.forEach((a) => { if (a.type === 'fold') out[a.seat] = a; });
    return out;
  }

  function render() {
    const g = session.game;
    document.body.classList.toggle('two-color', !settings.fourColor);
    if (!started) {
      for (let i = 0; i < 3; i++) $('seat-' + i).innerHTML = '';
      $('board').innerHTML = ui.board({ board: [] });
      $('pot').textContent = '';
      renderSessionInfo();
      return;
    }
    const view = { lastAction: lastActions(), revealAll: false };
    for (let i = 0; i < 3; i++) $('seat-' + i).innerHTML = ui.seat(session, i, view);
    $('board').innerHTML = ui.board(g);
    const pot = g.pot();
    $('pot').textContent = pot > 0 && !g.handOver ? `底池 ${fmtBB(pot, g.bb)}` : g.handOver ? '' : '';
    $('resultBanner').innerHTML = ui.resultBanner(g);
    $('log').innerHTML = ui.log(g);
    $('log').scrollTop = $('log').scrollHeight;
    renderSessionInfo();
  }

  function renderSessionInfo() {
    const n = session.sessionHands;
    $('sessionInfo').innerHTML = n ? `本次：<b>${n}</b> 手 · 盈亏 ${ui.signed(session.sessionNet)}` : '';
  }

  function show(id, on) { $(id).hidden = !on; }

  // ---------- 操作区 ----------
  function presetsFor(g, lg) {
    const bb = g.bb;
    const pot = g.pot();
    const out = [];
    if (g.street === 'preflop') {
      if (g.currentBet <= bb) {
        const limpers = g.actions.filter((a) => a.street === 'preflop' && a.type === 'call').length;
        (limpers ? [3.5, 4, 5] : [2.5, 3, 4]).forEach((x) => out.push([`${x}bb`, x * bb]));
      } else {
        [2.5, 3, 4].forEach((x) => out.push([`${x}x`, g.currentBet * x]));
      }
    } else if (lg.isBet) {
      [[1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4'], [1, '底池']].forEach(([f, t]) => out.push([t, pot * f]));
    } else {
      [2.5, 3].forEach((x) => out.push([`${x}x`, g.currentBet * x]));
      out.push(['底池', g.currentBet + pot + lg.toCall]);
    }
    out.push(['全下', lg.maxTo]);
    return out.map(([t, v]) => [t, Math.max(lg.minTo, Math.min(lg.maxTo, Math.round(v / 10) * 10))]);
  }

  function setRaise(v, lg) {
    raiseTo = Math.max(lg.minTo, Math.min(lg.maxTo, Math.round(v)));
    $('raiseSlider').value = raiseTo;
    $('raiseInput').value = +(raiseTo / session.bb).toFixed(1);
    const g = session.game;
    const allIn = raiseTo >= lg.maxTo;
    const verb = lg.isBet ? '下注' : '加注到';
    $('btnRaise').innerHTML = `${allIn ? '全下 ' + fmtBB(raiseTo, g.bb) : verb + ' ' + fmtBB(raiseTo, g.bb)} <kbd>R</kbd>`;
  }

  function showHeroControls() {
    const g = session.game;
    const lg = g.legal(session.heroSeat);
    show('actionRow', true);
    show('waiting', false);
    show('nextRow', false);
    show('startRow', false);
    $('btnFold').disabled = !lg.canFold;
    $('btnCall').innerHTML = (lg.canCheck ? '过牌' : `跟注 ${fmtBB(lg.toCall, g.bb)}${lg.toCall >= g.players[session.heroSeat].stack ? '（全下）' : ''}`) + ' <kbd>C</kbd>';
    $('btnHint').hidden = !settings.showHintBtn;
    if (lg.canRaise) {
      show('raiseRow', true);
      $('btnRaise').hidden = false;
      const sl = $('raiseSlider');
      sl.min = lg.minTo;
      sl.max = lg.maxTo;
      sl.step = 10;
      $('presets').innerHTML = presetsFor(g, lg).map(([t, v]) => `<button data-v="${v}">${t}</button>`).join('');
      const def = presetsFor(g, lg)[g.street === 'preflop' ? 0 : 1];
      setRaise(def ? def[1] : lg.minTo, lg);
    } else {
      show('raiseRow', false);
      $('btnRaise').hidden = true;
    }
  }

  function hideHeroControls(waiting) {
    show('actionRow', false);
    show('raiseRow', false);
    show('waiting', !!waiting);
    $('hintBox').hidden = true;
  }

  // ---------- 流程 ----------
  function startHand() {
    if (pendingSettings) {
      const keep = { net: session.sessionNet, n: session.sessionHands, button: session.game.button };
      session = new PT.Session(settings);
      session.sessionNet = keep.net;
      session.sessionHands = keep.n;
      session.game.button = keep.button;
      pendingSettings = false;
    }
    started = true;
    awaitingHero = false;
    clearTimeout(timer);
    session.newHand();
    $('resultBanner').innerHTML = '';
    show('nextRow', false);
    show('startRow', false);
    $('reviewSummary').innerHTML = '<p class="muted">本手进行中…</p>';
    loop();
  }

  function loop() {
    clearTimeout(timer);
    const g = session.game;
    render();
    if (g.handOver) return endHand();
    if (session.isHeroTurn()) {
      awaitingHero = true;
      return showHeroControls();
    }
    hideHeroControls(true);
    const boardLen = g.board.length;
    timer = setTimeout(() => {
      if (session.game.handOver || session.isHeroTurn()) return loop();
      session.botStep();
      const extra = session.game.board.length !== boardLen ? 450 : 0;
      if (extra && !session.game.handOver) { render(); timer = setTimeout(loop, extra); } else loop();
    }, +settings.speed);
  }

  function heroAction(type) {
    if (!awaitingHero || !session.isHeroTurn()) return;
    awaitingHero = false;
    const a = { type };
    if (type === 'raise') a.to = raiseTo;
    session.heroAct(a);
    hideHeroControls(false);
    loop();
  }

  function endHand() {
    hideHeroControls(false);
    lastRecord = session.finishHand();
    hands = PT.stats.saveHand(lastRecord);
    render();
    $('reviewSummary').innerHTML = ui.reviewSummary(lastRecord);
    show('nextRow', true);
    $('btnDetail').hidden = !lastRecord.review.length;
    const bad = lastRecord.review.some((r) => r.grade === 'mistake' || r.grade === 'blunder');
    if (settings.autoDetail && bad) openReview(lastRecord);
  }

  function showHint() {
    if (!awaitingHero || !session.isHeroTurn()) return;
    const ctx = session.heroContext();
    const adv = PT.coach.advise(ctx);
    session.markHint();
    const box = $('hintBox');
    box.innerHTML = `<div class="hint-best">💡 建议：${ui.esc(adv.best)}</div><ul>${adv.reasons.map((r) => `<li>${ui.esc(r)}</li>`).join('')}</ul>`;
    box.hidden = false;
  }

  // ---------- 复盘弹窗 ----------
  function openReview(rec, scrollTo) {
    if (!rec) return;
    $('modalContent').innerHTML = ui.reviewDetail(rec, { revealAll: settings.revealAll });
    $('modal').hidden = false;
    $('modal').scrollTop = 0;
    if (scrollTo != null) {
      const el = document.getElementById('dec-' + scrollTo);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }
  function closeModal() { $('modal').hidden = true; }

  function findHand(id) {
    return hands.find((h) => h.id === id);
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(t._tm);
    t._tm = setTimeout(() => (t.hidden = true), 1800);
  }

  function copyText(text) {
    const done = () => toast('已复制到剪贴板');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, () => fallback());
    } else fallback();
    function fallback() {
      // iOS 需要 readonly + setSelectionRange，字号 ≥16px 防止页面被放大
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) return done();
      // 实在复制不了：把文本放进弹窗里让你手动长按复制
      const box = $('modalContent');
      let area = box.querySelector('.copy-area');
      if (!area) { area = document.createElement('textarea'); area.className = 'copy-area'; area.readOnly = true; box.appendChild(area); }
      area.value = text;
      area.scrollIntoView({ block: 'center' });
      toast('自动复制失败，请长按下面的文本框手动复制');
    }
  }

  // 导出：触屏设备优先用系统分享（可存到"文件"或隔空投送到 Mac），否则直接下载
  function exportData() {
    const json = JSON.stringify({ app: 'poker-coach', version: 1, settings, hands }, null, 1);
    const name = `poker-coach-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([json], { type: 'application/json' });
    const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (touch && typeof File !== 'undefined' && navigator.canShare) {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).catch((e) => { if (e && e.name !== 'AbortError') download(); });
        return;
      }
    }
    download();
    function download() {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = JSON.parse(reader.result); } catch (e) { return toast('文件格式不对，导入失败'); }
      const list = Array.isArray(data) ? data : data && data.hands;
      if (!Array.isArray(list)) return toast('文件里没有找到手牌记录');
      const r = PT.stats.importHands(list);
      hands = r.hands;
      if (data.settings && data.settings.bots && confirm('文件里还有设置（你的名字、对手名字和风格等），要一起导入吗？')) {
        settings = Object.assign({}, DEFAULTS, data.settings);
        if (!Array.isArray(settings.bots) || settings.bots.length !== 2) settings.bots = DEFAULTS.bots;
        PT.stats.saveSettings(settings);
        if (!started || session.game.handOver) {
          session = new PT.Session(settings);
          started = false;
          render();
          show('startRow', true);
          show('nextRow', false);
        } else pendingSettings = true;
      }
      switchView('leaks');
      toast(`导入完成：新增 ${r.added} 手，共 ${hands.length} 手`);
    };
    reader.onerror = () => toast('读取文件失败');
    reader.readAsText(file);
  }

  // ---------- 其他页面 ----------
  function switchView(v) {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    document.querySelectorAll('.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + v));
    if (v === 'history') $('historyList').innerHTML = ui.history(hands, $('onlyMistakes').checked);
    if (v === 'leaks') $('leaksContent').innerHTML = ui.leaks(hands);
    if (v === 'settings') $('settingsForm').innerHTML = ui.settingsForm(settings);
  }

  function saveSettingsFromForm(form) {
    const f = new FormData(form);
    settings = Object.assign({}, settings, {
      heroName: (f.get('heroName') || '我').trim().slice(0, 12) || '我',
      stackBB: Math.max(20, Math.min(300, +f.get('stackBB') || 100)),
      bots: [
        { name: (f.get('bot0name') || '对手1').trim().slice(0, 12) || '对手1', style: f.get('bot0style') },
        { name: (f.get('bot1name') || '对手2').trim().slice(0, 12) || '对手2', style: f.get('bot1style') },
      ],
      speed: +f.get('speed') || 700,
      showHintBtn: !!f.get('showHintBtn'),
      revealAll: !!f.get('revealAll'),
      fourColor: !!f.get('fourColor'),
      autoDetail: !!f.get('autoDetail'),
    });
    PT.stats.saveSettings(settings);
    pendingSettings = true;
    if (!started || session.game.handOver) {
      // 立即更新座位显示
      const keep = { net: session.sessionNet, n: session.sessionHands, button: session.game.button };
      session = new PT.Session(settings);
      Object.assign(session, { sessionNet: keep.net, sessionHands: keep.n });
      session.game.button = keep.button;
      pendingSettings = false;
      started = false;
      render();
      show('startRow', true);
      show('nextRow', false);
    }
    toast('设置已保存');
  }

  // ---------- 事件 ----------
  function bind() {
    $('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) switchView(b.dataset.view); });
    $('btnStart').addEventListener('click', startHand);
    $('btnNext').addEventListener('click', startHand);
    $('btnDetail').addEventListener('click', () => openReview(lastRecord));
    $('btnFold').addEventListener('click', () => heroAction('fold'));
    $('btnCall').addEventListener('click', () => heroAction('call'));
    $('btnRaise').addEventListener('click', () => heroAction('raise'));
    $('btnHint').addEventListener('click', showHint);
    $('presets').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) setRaise(+b.dataset.v, session.game.legal(session.heroSeat));
    });
    $('raiseSlider').addEventListener('input', (e) => setRaise(+e.target.value, session.game.legal(session.heroSeat)));
    $('raiseInput').addEventListener('change', (e) => setRaise(+e.target.value * session.bb, session.game.legal(session.heroSeat)));
    $('raiseInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { setRaise(+e.target.value * session.bb, session.game.legal(session.heroSeat)); heroAction('raise'); }
    });
    $('reviewSummary').addEventListener('click', (e) => {
      const it = e.target.closest('[data-dec]');
      if (it && lastRecord) openReview(lastRecord, +it.dataset.dec);
    });
    $('modalClose').addEventListener('click', closeModal);
    $('modal').addEventListener('click', (e) => {
      if (e.target.id === 'modal') closeModal();
      const c = e.target.closest('[data-copy]');
      if (c) { const h = findHand(c.dataset.copy) || lastRecord; copyText(PT.handText(h)); }
    });
    $('historyList').addEventListener('click', (e) => {
      const tr = e.target.closest('[data-hand]');
      if (tr) openReview(findHand(tr.dataset.hand));
    });
    $('onlyMistakes').addEventListener('change', () => switchView('history'));
    $('leaksContent').addEventListener('click', (e) => {
      const b = e.target.closest('[data-hand]');
      if (b) {
        const h = findHand(b.dataset.hand);
        const idx = h ? h.review.findIndex((r) => r.grade === 'mistake' || r.grade === 'blunder') : null;
        openReview(h, idx);
      }
      if (e.target.id === 'btnExport') exportData();
      if (e.target.id === 'btnImport') $('importFile').click();
      if (e.target.id === 'btnClear' && confirm('确定清空所有手牌记录吗？这会重置弱点分析。')) {
        PT.stats.clearHands();
        hands = [];
        switchView('leaks');
      }
    });
    $('importFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) importData(f);
      e.target.value = '';
    });
    $('settingsForm').addEventListener('submit', (e) => { e.preventDefault(); saveSettingsFromForm(e.target); });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return closeModal();
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (!$('view-table').classList.contains('active')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!$('modal').hidden) return;
      if (awaitingHero && session.isHeroTurn()) {
        if (k === 'f' && !$('btnFold').disabled) heroAction('fold');
        else if (k === 'c') heroAction('call');
        else if (k === 'r' && !$('btnRaise').hidden) heroAction('raise');
        else if (k === 'h' && settings.showHintBtn) showHint();
      } else if ((k === ' ' || k === 'n' || k === 'enter') && (!started || session.game.handOver)) {
        e.preventDefault();
        startHand();
      } else if (k === 'd' && lastRecord && session.game.handOver) {
        openReview(lastRecord);
      }
    });
  }

  // 离线缓存：通过 https 或 localhost 打开时注册 Service Worker，添加到主屏幕后断网也能玩
  function registerSW() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) toast('已更新到新版本，下次打开时生效');
    });
  }

  bind();
  render();
  registerSW();
  // 调试/自动化测试用
  window.__pokerCoach = { get session() { return session; }, startHand, heroAction, get hands() { return hands; } };
})(window.PT);

// 界面渲染（返回 HTML 字符串的纯函数）
(function (PT) {
  'use strict';
  const C = PT.cards;
  const R = PT.ranges;
  const { STREET_NAMES, actionText, fmtBB } = PT.engine;
  const GRADE = PT.coach.GRADE;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const SUIT_CLASS = ['s', 'h', 'd', 'c'];

  function card(c, size) {
    const r = C.rankChar(C.rankOf(c));
    return `<div class="card ${SUIT_CLASS[C.suitOf(c)]} ${size || ''}"><span class="r">${r === 'T' ? '10' : r}</span><span class="s">${C.SUIT_SYMBOLS[C.suitOf(c)]}</span></div>`;
  }
  const back = (size) => `<div class="card back ${size || ''}"></div>`;
  const empty = (size) => `<div class="card empty ${size || ''}"></div>`;
  const cardsInline = (cs) => cs.map((c) => card(c, 'xs')).join('');
  const bbS = (x) => (Math.abs(x - Math.round(x)) < 1e-9 ? x.toFixed(0) : x.toFixed(1)) + 'bb';
  const signed = (x) => `<span class="${x > 0 ? 'pos' : x < 0 ? 'neg' : ''}">${x > 0 ? '+' : ''}${bbS(x)}</span>`;

  function styleShort(st) {
    return R.STYLES[st] ? R.STYLES[st].short : '';
  }

  // ---------- 座位 ----------
  function seat(session, i, view) {
    const g = session.game;
    const p = g.players[i];
    const bb = g.bb;
    const over = g.handOver;
    const showCards = p.isHero || (over && g.result && g.result.showdown && !p.folded) || (over && view.revealAll && p.hole.length);
    let cards = '';
    if (p.hole.length) cards = showCards ? p.hole.map((c) => card(c, 'sm')).join('') : (p.folded ? '' : back('sm') + back('sm'));
    const cls = ['seat-box'];
    if (!over && g.toAct === i) cls.push('active');
    if (p.folded) cls.push('folded');
    if (over && g.result && g.result.winnings[i] > 0) cls.push('winner');
    const last = view.lastAction[i];
    const bubble = last ? `<div class="bubble ${last.type === 'fold' ? 'fold' : (last.type === 'bet' || last.type === 'raise') ? 'aggr' : ''}">${esc(actionText(last, bb))}</div>` : '';
    const bet = p.street > 0 && !over ? `<div class="bet-chip">${fmtBB(p.street, bb)}</div>` : '';
    let sd = '';
    if (over && g.result && g.result.hands[i]) sd = `<div class="showdown-desc">${esc(g.result.hands[i].desc)}</div>`;
    if (over && g.result && g.result.net[i] !== 0) sd += `<div>${signed(g.result.net[i] / bb)}</div>`;
    return `<div class="${cls.join(' ')}">
      <div class="seat-cards">${cards}</div>
      <div class="seat-info">
        <div class="seat-name">${esc(p.name)}${p.isHero ? '' : `<span class="style-tag">${styleShort(p.style)}</span>`}</div>
        <div class="seat-stack">${fmtBB(p.stack, bb)}</div>
        ${sd}
      </div>
      ${p.pos ? `<div class="pos-chip ${p.pos === 'BTN' ? 'btn-chip' : ''}">${p.pos === 'BTN' ? 'D' : p.pos}</div>` : ''}
      ${bet}${bubble}
    </div>`;
  }

  function board(g) {
    let h = '';
    for (let k = 0; k < 5; k++) h += g.board[k] != null ? card(g.board[k]) : empty();
    return h;
  }

  function log(g) {
    const out = [];
    let street = '';
    for (const a of g.actions) {
      if (a.type === 'deal') {
        out.push(`<div class="street">${STREET_NAMES[a.street]} ${cardsInline(a.cards.slice(a.street === 'flop' ? 0 : -1))}</div>`);
        continue;
      }
      if (street !== a.street) { street = a.street; if (a.street === 'preflop') out.push('<div class="street">翻前</div>'); }
      const p = g.players[a.seat];
      out.push(`<div class="${p.isHero ? 'me' : ''}">${esc(p.name)}（${p.pos}）${esc(actionText(a, g.bb))}</div>`);
    }
    if (g.handOver && g.result) {
      out.push('<div class="street">结果</div>');
      g.result.pots.forEach((pot, k) => {
        const names = pot.winners.map((s) => g.players[s].name).join('、');
        out.push(`<div>${k === 0 ? '主池' : '边池'} ${fmtBB(pot.amount, g.bb)} → ${esc(names)}${g.result.showdown && pot.winners.length ? '（' + esc(g.result.hands[pot.winners[0]].desc) + '）' : ''}</div>`);
      });
    }
    return out.join('');
  }

  function resultBanner(g) {
    if (!g.handOver || !g.result) return '';
    const r = g.result;
    const parts = r.pots.map((pot) => {
      const names = pot.winners.map((s) => g.players[s].name).join('、');
      return `${esc(names)} 赢得 ${fmtBB(pot.amount, g.bb)}` + (r.showdown ? `（${esc(r.hands[pot.winners[0]].desc)}）` : '');
    });
    return parts.join('<br>');
  }

  // ---------- 本手复盘（侧栏） ----------
  function reviewSummary(rec) {
    const head = `<div class="rs-head"><div>${cardsInline(rec.heroHole)} <span class="muted">${rec.heroPos}</span></div><div class="rs-net">${signed(rec.net)}</div></div>`;
    if (!rec.review.length) return head + '<p class="muted">这手牌你没有需要做的决策（例如其他人都弃牌给你的大盲）。</p>';
    const items = rec.review.map((r, i) => {
      const G = GRADE[r.grade];
      const ev = r.evLoss ? `，约 -${r.evLoss.toFixed(1)}bb` : '';
      const hint = r.hinted ? ' <span class="muted">(看过提示)</span>' : '';
      return `<div class="rs-item ${r.grade}" data-dec="${i}">
        <div>${G.icon} <b>${STREET_NAMES[r.street]}</b> ${esc(r.actionText)} — ${G.label}${ev}${hint}</div>
        ${r.grade !== 'good' ? `<div class="best">建议：${esc(r.best)}</div>` : ''}
      </div>`;
    }).join('');
    const worst = rec.review.filter((r) => r.grade === 'mistake' || r.grade === 'blunder')
      .sort((a, b) => GRADE[b.grade].score + (b.evLoss || 0) - GRADE[a.grade].score - (a.evLoss || 0))[0];
    const main = worst ? `<div class="rs-main">🎯 <b>本手最大问题（${STREET_NAMES[worst.street]}）：</b>${esc(worst.notes[0] || '')}</div>` : '';
    const counts = ['good', 'ok', 'mistake', 'blunder'].map((k) => [k, rec.review.filter((r) => r.grade === k).length]).filter(([, n]) => n);
    const cnt = `<div class="muted" style="margin-top:6px">${counts.map(([k, n]) => `${GRADE[k].icon}${GRADE[k].label} ${n}`).join(' · ')} · 点击条目看详细分析</div>`;
    return head + items + main + cnt;
  }

  // ---------- 13x13 网格 ----------
  function grid(fn, highlight) {
    let h = '<div class="grid">';
    for (let r = 0; r < 13; r++) {
      for (let c = 0; c < 13; c++) {
        const l = R.gridLabel(r, c);
        const o = fn(l);
        h += `<div class="${o.cls || ''} ${l === highlight ? 'me' : ''}" style="${o.style || ''}" title="${l}">${l}</div>`;
      }
    }
    return h + '</div>';
  }

  function chartGrid(chart, highlight) {
    return grid((l) => {
      const a = R.chartAction(chart, R.CLASS_PCT[l]);
      return { cls: a };
    }, highlight) + `<div class="legend"><i style="background:#c2412f"></i>加注<i style="background:#2f8a4d"></i>跟注${chart.freeCheck ? '<i style="background:#3a5f8a"></i>过牌' : '<i style="background:#2a333c"></i>弃牌'}</div>`;
  }

  function heatGrid(weights, highlight) {
    return grid((l) => {
      const w = weights[l] || 0;
      return { style: w > 0.02 ? `background: rgba(240, 160, 40, ${0.15 + w * 0.85}); color:#fff` : '' };
    }, highlight) + '<div class="legend">颜色越亮 = 对手越可能持有这类牌</div>';
  }

  // ---------- 详细复盘 ----------
  function decisionBlock(r, i) {
    const G = GRADE[r.grade];
    const n = r.numbers || {};
    const nums = [];
    if (n.equity != null) nums.push(`胜率 ${(n.equity * 100).toFixed(0)}%`);
    if (n.potOdds != null) nums.push(`底池赔率需要 ${(n.potOdds * 100).toFixed(0)}%`);
    if (n.req != null && Math.abs(n.req - n.potOdds) > 0.005) nums.push(`调整后需要 ${(n.req * 100).toFixed(0)}%`);
    if (n.eqVsCall != null) nums.push(`对跟注范围胜率 ${(n.eqVsCall * 100).toFixed(0)}%`);
    if (n.handPct != null) nums.push(`手牌强度 前 ${n.handPct.toFixed(0)}%`);
    if (n.spr != null) nums.push(`SPR ${n.spr.toFixed(1)}`);
    if (r.evLoss) nums.push(`估计损失 ${r.evLoss.toFixed(1)}bb`);
    let gridH = '';
    if (r.chart && !r.compacted) {
      gridH = `<div class="d-grid-wrap"><div class="cap">该场景参考范围（金框 = 你的 ${r.cls}）</div>${chartGrid(r.chart, r.cls)}</div>`;
    } else if (r.villainGrid && !r.compacted) {
      gridH = `<div class="d-grid-wrap"><div class="cap">${esc(r.villainGrid.name)} 的估计范围</div>${heatGrid(r.villainGrid.weights, r.cls)}</div>`;
    }
    const notes = r.notes && r.notes.length ? `<div class="d-notes ${r.grade === 'ok' || r.grade === 'good' ? 'okn' : ''}">${r.notes.map(esc).join('<br>')}</div>` : '';
    const reasons = r.reasons ? `<ul class="d-reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    return `<div class="decision ${r.grade}" id="dec-${i}">
      <div class="d-head">
        <span class="d-street">${STREET_NAMES[r.street]}</span>
        ${r.board && r.board.length ? cardsInline(r.board) : ''}
        <span class="muted">底池 ${bbS(r.potBB)}${r.toCallBB > 0 ? ` · 需跟注 ${bbS(r.toCallBB)}` : ''}</span>
        <span class="badge ${r.grade}">${G.icon} ${G.label}</span>
        ${r.hinted ? '<span class="muted">(看过提示)</span>' : ''}
      </div>
      <div class="d-body">
        <div class="d-text">
          <div class="d-row"><b>你的选择：</b>${esc(r.actionText)}</div>
          <div class="d-row"><b>教练建议：</b><span class="d-best">${esc(r.best)}</span></div>
          ${notes}
          ${reasons}
          <div class="d-nums">${nums.map((x) => `<span>${x}</span>`).join('')}</div>
        </div>
        ${gridH}
      </div>
    </div>`;
  }

  function reviewDetail(rec, opts) {
    const time = new Date(rec.time).toLocaleString('zh-CN');
    const players = rec.players.map((p, i) => {
      const show = p.isHero || opts.revealAll || (rec.showdown && !p.folded);
      const cards = show ? cardsInline(p.hole) : '<span class="muted">（未亮牌）</span>';
      return `<div class="rv-player"><b>${esc(p.name)}</b> <span class="muted">${p.pos}${p.isHero ? '' : ' · ' + styleShort(p.style)}</span> ${cards} ${signed(p.net)}${rec.hands && rec.hands[i] ? ` <span class="muted">${esc(rec.hands[i])}</span>` : ''}</div>`;
    }).join('');
    const decisions = rec.review.length ? rec.review.map(decisionBlock).join('') : '<p class="muted">这手牌你没有需要做的决策。</p>';
    return `<div class="rv-head">
        <h2>手牌复盘 <span class="muted" style="font-size:13px;font-weight:400">${time}</span></h2>
        <div>公共牌：${rec.board.length ? cardsInline(rec.board) : '<span class="muted">（未发）</span>'} &nbsp; 结果：${signed(rec.net)}</div>
      </div>
      <div class="rv-players">${players}</div>
      ${opts.revealAll ? '<p class="muted" style="margin-top:-6px">提示：对手底牌仅在复盘中展示，教练分析只使用当时公开的信息（对手的行动），不会偷看底牌。</p>' : ''}
      <div class="rv-actions">
        <button class="btn small" data-copy="${rec.id}">📋 复制手牌文本（可粘贴给 AI 做深度分析）</button>
      </div>
      ${decisions}`;
  }

  // ---------- 复盘记录列表 ----------
  function history(hands, onlyMistakes) {
    const list = hands.slice().reverse().filter((h) => !onlyMistakes || h.review.some((r) => r.grade === 'mistake' || r.grade === 'blunder'));
    if (!list.length) return '<p class="muted">还没有记录。去牌桌打几手吧！</p>';
    const rows = list.slice(0, 300).map((h) => {
      const icons = h.review.map((r) => GRADE[r.grade].icon).join('');
      const t = new Date(h.time);
      return `<tr class="click" data-hand="${h.id}">
        <td>${t.toLocaleDateString('zh-CN')} ${t.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</td>
        <td>${h.heroPos}</td><td>${cardsInline(h.heroHole)}</td>
        <td>${h.board.length ? cardsInline(h.board) : '<span class="muted">—</span>'}</td>
        <td>${signed(h.net)}</td><td>${icons || '<span class="muted">—</span>'}</td>
      </tr>`;
    }).join('');
    return `<table class="list"><thead><tr><th>时间</th><th>位置</th><th>手牌</th><th>公共牌</th><th>盈亏</th><th>决策评价</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  // ---------- 弱点分析 ----------
  function leaks(hands) {
    if (hands.length < 1) return '<h2>弱点分析</h2><p class="muted">还没有数据。至少打 30 手以上，分析会比较有参考价值。</p>';
    const agg = PT.stats.aggregate(hands);
    const list = PT.stats.leaks(hands);
    const diag = PT.stats.diagnose(agg);
    const dq = agg.dq;
    const accuracy = dq.total ? ((dq.good + dq.ok) / dq.total) * 100 : 0;
    let h = `<h2>弱点分析 <span class="muted" style="font-size:13px;font-weight:400">基于最近 ${hands.length} 手</span></h2>`;
    if (hands.length < 30) h += `<p class="diag">样本还比较少（${hands.length} 手），以下结论仅供参考。建议累计 100 手以上再看整体趋势。</p>`;
    h += `<div class="cards-row">
      <div class="stat-card"><div class="k">总盈亏</div><div class="v">${signed(agg.net)}</div></div>
      <div class="stat-card"><div class="k">胜率 bb/100</div><div class="v">${signed(agg.bb100)}</div></div>
      <div class="stat-card"><div class="k">决策正确率</div><div class="v">${accuracy.toFixed(0)}%</div><div class="k">${dq.total} 个决策：⚠️${dq.mistake} ❌${dq.blunder}</div></div>
      <div class="stat-card"><div class="k">累计估计损失</div><div class="v">${bbS(Object.values(dq.byStreet).reduce((s, x) => s + x.ev, 0))}</div><div class="k">（可量化部分）</div></div>
    </div>`;

    const top = list.filter((L) => L.bad > 0).slice(0, 3);
    h += '<div class="section">🎯 你最需要改进的地方</div>';
    if (!top.length) h += '<p class="muted">目前没有发现明显的失误模式，继续保持！</p>';
    top.forEach((L, i) => {
      const trend = L.recentRate != null && L.recentOpp >= 5 && hands.length > 60
        ? ` · 最近 50 手失误率 ${(L.recentRate * 100).toFixed(0)}%（${L.recentRate < L.rate ? '在进步 📈' : '需要注意'}）` : '';
      h += `<div class="leak-card ${i === 0 ? 'rank1' : ''}">
        <h3>${i + 1}. ${L.info.name}</h3>
        <div class="meta">失误 ${L.bad} 次 / ${L.opp} 次相关机会（失误率 ${(L.rate * 100).toFixed(0)}%）${L.ev > 0 ? ` · 估计损失 ${L.ev.toFixed(1)}bb` : ''}${trend}</div>
        <div class="adv">${esc(L.info.advice)}</div>
        <div class="ex">${L.examples.slice(-6).reverse().map((id, k) => `<button class="btn small" data-hand="${id}">例子 ${k + 1}</button>`).join('')}</div>
      </div>`;
    });

    if (diag.length) {
      h += '<div class="section">🧭 打法风格诊断</div>';
      diag.forEach((t) => (h += `<div class="diag">${esc(t)}</div>`));
    }

    h += '<div class="section">📊 关键数据（和 3 人桌参考区间对比）</div><table class="list"><thead><tr><th>指标</th><th>你的数值</th><th>参考区间</th><th>样本</th><th>说明</th></tr></thead><tbody>';
    for (const k in agg.metrics) {
      const m = agg.metrics[k], r = PT.stats.REF[k];
      const v = m.v == null ? '—' : (r.unit === '%' ? m.v.toFixed(0) + '%' : m.v.toFixed(2));
      const st = { ok: '✓ 正常', low: '↓ 偏低', high: '↑ 偏高', na: '样本不足' }[m.status];
      h += `<tr><td>${r.name}</td><td class="st-${m.status}">${v} <small>${st}</small></td><td class="muted">${r.lo}${r.unit} ~ ${r.hi}${r.unit}</td><td class="muted">${m.n}</td><td class="muted">${r.tip}</td></tr>`;
    }
    h += '</tbody></table>';

    h += '<div class="section">📍 按位置</div><table class="list"><thead><tr><th>位置</th><th>手数</th><th>VPIP</th><th>PFR</th><th>盈亏</th><th>bb/100</th></tr></thead><tbody>';
    for (const pos of ['BTN', 'SB', 'BB']) {
      const b = agg.byPos[pos];
      const pc = (x) => (b.n ? ((x / b.n) * 100).toFixed(0) + '%' : '—');
      h += `<tr><td>${pos}</td><td>${b.n}</td><td>${pc(b.vpip)}</td><td>${pc(b.pfr)}</td><td>${signed(b.net)}</td><td>${b.n ? signed((b.net / b.n) * 100) : '—'}</td></tr>`;
    }
    h += '</tbody></table>';

    h += '<div class="section">🧩 按街道的决策质量</div><table class="list"><thead><tr><th>街道</th><th>决策数</th><th>失误数</th><th>失误率</th><th>估计损失</th></tr></thead><tbody>';
    for (const st of ['preflop', 'flop', 'turn', 'river']) {
      const b = dq.byStreet[st];
      if (!b) continue;
      h += `<tr><td>${STREET_NAMES[st]}</td><td>${b.total}</td><td>${b.bad}</td><td><div class="bar"><i style="width:${(b.bad / b.total) * 100}%"></i></div> ${((b.bad / b.total) * 100).toFixed(0)}%</td><td>${b.ev ? bbS(b.ev) : '—'}</td></tr>`;
    }
    h += '</tbody></table>';

    h += '<div class="section">📋 全部弱点类别</div><table class="list"><thead><tr><th>类别</th><th>失误/机会</th><th>失误率</th><th>小瑕疵</th><th>估计损失</th></tr></thead><tbody>';
    list.forEach((L) => {
      h += `<tr><td>${L.info.name}</td><td>${L.bad}/${L.opp}</td><td><div class="bar"><i style="width:${Math.min(100, L.rate * 100)}%"></i></div></td><td>${L.minor}</td><td>${L.ev ? bbS(L.ev) : '—'}</td></tr>`;
    });
    h += '</tbody></table>';
    h += `<div class="section">数据管理</div>
      <button class="btn small" id="btnExport">导出全部数据 (JSON)</button>
      <button class="btn small" id="btnImport" style="margin-left:8px">导入数据 (JSON)</button>
      <button class="btn small" id="btnClear" style="margin-left:8px">清空所有记录</button>
      <p class="muted" style="font-size:12px;margin-top:8px">记录只保存在当前浏览器里。换设备（比如 Mac ↔ iPad）或想备份时，先导出，再在另一台设备上导入，同一手牌不会重复导入。</p>`;
    return h;
  }

  // ---------- 设置 ----------
  function settingsForm(s) {
    const styleOpts = (sel) => Object.entries(R.STYLES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v.name} — ${v.desc}</option>`).join('');
    return `
      <label class="lbl">你的名字</label><input type="text" name="heroName" value="${esc(s.heroName)}">
      <label class="lbl">对手 1</label>
      <div class="row"><input type="text" name="bot0name" value="${esc(s.bots[0].name)}" style="width:120px"><select name="bot0style">${styleOpts(s.bots[0].style)}</select></div>
      <label class="lbl">对手 2</label>
      <div class="row"><input type="text" name="bot1name" value="${esc(s.bots[1].name)}" style="width:120px"><select name="bot1style">${styleOpts(s.bots[1].style)}</select></div>
      <div class="desc">💡 可以把对手改成你朋友的名字，并选择最接近他们的打法风格，针对性练习。</div>
      <label class="lbl">起始筹码</label><div class="row"><input type="number" name="stackBB" value="${s.stackBB}" min="20" max="300" step="10" style="width:90px"> bb（每手重置）</div>
      <label class="lbl">电脑出牌速度</label><div class="row"><select name="speed">
        ${[[300, '快'], [700, '正常'], [1200, '慢']].map(([v, t]) => `<option value="${v}" ${+s.speed === v ? 'selected' : ''}>${t}</option>`).join('')}
      </select></div>
      <label class="lbl">教练建议按钮</label><label class="check"><input type="checkbox" name="showHintBtn" ${s.showHintBtn ? 'checked' : ''}> 打牌时显示「💡 教练建议」（会标记为"看过提示"）</label>
      <label class="lbl">复盘显示对手底牌</label><label class="check"><input type="checkbox" name="revealAll" ${s.revealAll ? 'checked' : ''}> 手牌结束后在复盘中显示对手的底牌</label>
      <label class="lbl">四色牌</label><label class="check"><input type="checkbox" name="fourColor" ${s.fourColor ? 'checked' : ''}> ♦ 蓝色 ♣ 绿色，更容易看清同花</label>
      <label class="lbl">自动弹出复盘</label><label class="check"><input type="checkbox" name="autoDetail" ${s.autoDetail ? 'checked' : ''}> 当本手有失误时自动打开详细复盘</label>
      <div class="actions"><button type="submit" class="btn primary">保存设置</button><span class="muted" style="align-self:center">保存后从下一手开始生效</span></div>`;
  }

  PT.ui = { card, back, cardsInline, seat, board, log, resultBanner, reviewSummary, reviewDetail, history, leaks, settingsForm, esc, signed, bbS };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

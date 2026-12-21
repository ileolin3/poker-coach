// 统计与弱点分析：VPIP/PFR/3Bet 等指标、按类别汇总失误、本地存储
(function (PT) {
  'use strict';

  const KEY_HANDS = 'pokerCoach.hands.v1';
  const KEY_SETTINGS = 'pokerCoach.settings.v1';
  const MAX_HANDS = 500;
  const FULL_DETAIL = 150;

  // ---------- 每手牌的统计标记 ----------
  function handFlags(g, hero) {
    const f = {
      vpip: 0, pfr: 0, tbOpp: 0, tb: 0, f3bOpp: 0, f3b: 0,
      cbOpp: 0, cb: 0, fcbOpp: 0, fcb: 0,
      sawFlop: 0, wtsd: 0, wsd: 0, pBet: 0, pRaise: 0, pCall: 0, pFold: 0, pCheck: 0,
    };
    const acts = g.actions;
    let raises = 0, heroOpened = false, lastRaiser = -1;
    for (const a of acts) {
      if (a.street !== 'preflop' || a.type === 'post') continue;
      if (a.seat === hero) {
        if (a.type === 'call' || a.type === 'raise') f.vpip = 1;
        if (a.type === 'raise') f.pfr = 1;
        if (raises === 1 && !heroOpened) {
          f.tbOpp = 1;
          if (a.type === 'raise') f.tb = 1;
        }
        if (raises === 2 && heroOpened && lastRaiser !== hero) {
          f.f3bOpp = 1;
          if (a.type === 'fold') f.f3b = 1;
        }
        if (a.type === 'raise' && raises === 0) heroOpened = true;
      }
      if (a.type === 'raise') { raises++; lastRaiser = a.seat; }
    }
    const pfa = g.preflopAggressor;
    const flopDealt = acts.some((a) => a.type === 'deal' && a.street === 'flop');
    const heroP = g.players[hero];
    const heroFoldIdx = acts.findIndex((a) => a.seat === hero && a.type === 'fold');
    const flopIdx = acts.findIndex((a) => a.type === 'deal' && a.street === 'flop');
    if (flopDealt && (heroFoldIdx < 0 || heroFoldIdx > flopIdx)) f.sawFlop = 1;
    // c-bet
    if (f.sawFlop) {
      const flopActs = acts.filter((a) => a.street === 'flop' && a.type !== 'deal');
      let betSeen = false;
      for (const a of flopActs) {
        if (a.seat === hero) {
          if (pfa === hero && !betSeen) {
            f.cbOpp = 1;
            if (a.type === 'bet') f.cb = 1;
          }
          if (pfa !== hero && betSeen && f.fcbOpp === 0 && flopActs.find((x) => x.type === 'bet').seat === pfa) {
            f.fcbOpp = 1;
            if (a.type === 'fold') f.fcb = 1;
          }
          break;
        }
        if (a.type === 'bet') betSeen = true;
      }
      for (const a of acts) {
        if (a.seat !== hero || a.street === 'preflop' || a.type === 'deal') continue;
        if (a.type === 'bet') f.pBet++;
        else if (a.type === 'raise') f.pRaise++;
        else if (a.type === 'call') f.pCall++;
        else if (a.type === 'fold') f.pFold++;
        else if (a.type === 'check') f.pCheck++;
      }
      if (g.result.showdown && !heroP.folded) {
        f.wtsd = 1;
        if (g.result.winnings[hero] > 0) f.wsd = 1;
      }
    }
    return f;
  }

  // ---------- 存储 ----------
  function storage() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }

  function loadHands() {
    const s = storage();
    if (!s) return [];
    try { return JSON.parse(s.getItem(KEY_HANDS) || '[]'); } catch (e) { return []; }
  }

  function compact(rec) {
    // 旧手牌去掉长文本，只保留统计所需字段
    rec.review = rec.review.map((r) => ({
      street: r.street, grade: r.grade, tags: r.tags, evLoss: r.evLoss, primary: r.primary,
      actionType: r.actionType, toCallBB: r.toCallBB, actionText: r.actionText, best: r.best, potBB: r.potBB,
      board: r.board, hole: r.hole, pos: r.pos, notes: r.notes, numbers: r.numbers, compacted: true,
    }));
    rec.compacted = true;
    return rec;
  }

  function saveHand(rec) {
    const hands = loadHands();
    hands.push(rec);
    return persist(hands);
  }

  // 合并导入的手牌（按 id 去重，按时间排序），返回 { hands, added }
  function importHands(list) {
    const hands = loadHands();
    const seen = new Set(hands.map((h) => h.id));
    const fresh = new Set();
    for (const h of Array.isArray(list) ? list : []) {
      const ok = h && typeof h === 'object' && h.id != null && Array.isArray(h.review) && h.flags && typeof h.flags === 'object' &&
        typeof h.net === 'number' && Array.isArray(h.heroHole) && Array.isArray(h.board);
      if (!ok || seen.has(h.id)) continue;
      seen.add(h.id);
      fresh.add(h.id);
      hands.push(h);
    }
    hands.sort((a, b) => (a.time || 0) - (b.time || 0));
    const kept = persist(hands);
    return { hands: kept, added: kept.filter((h) => fresh.has(h.id)).length };
  }

  function persist(hands) {
    const s = storage();
    while (hands.length > MAX_HANDS) hands.shift();
    for (let i = 0; i < hands.length - FULL_DETAIL; i++) if (!hands[i].compacted) compact(hands[i]);
    if (s) {
      try {
        s.setItem(KEY_HANDS, JSON.stringify(hands));
      } catch (e) {
        // 空间不够：再压缩一些
        for (let i = 0; i < hands.length - 30; i++) if (!hands[i].compacted) compact(hands[i]);
        hands.splice(0, Math.floor(hands.length / 4));
        try { s.setItem(KEY_HANDS, JSON.stringify(hands)); } catch (e2) { /* 放弃 */ }
      }
    }
    return hands;
  }

  function clearHands() {
    const s = storage();
    if (s) s.removeItem(KEY_HANDS);
  }

  function loadSettings(defaults) {
    const s = storage();
    let v = {};
    try { v = JSON.parse((s && s.getItem(KEY_SETTINGS)) || '{}'); } catch (e) { v = {}; }
    const out = Object.assign({}, defaults, v);
    out.bots = (v.bots && v.bots.length === 2) ? v.bots : defaults.bots;
    return out;
  }

  function saveSettings(v) {
    const s = storage();
    if (s) s.setItem(KEY_SETTINGS, JSON.stringify(v));
  }

  // ---------- 汇总指标 ----------
  const REF = {
    vpip: { name: '入池率 VPIP', lo: 38, hi: 55, unit: '%', tip: '主动投入筹码的手牌比例。3 人桌正常约 40~55%。太低=太紧，太高=太松。' },
    pfr: { name: '翻前加注率 PFR', lo: 28, hi: 45, unit: '%', tip: '翻前加注的比例。和 VPIP 差距大说明你经常平跟（被动）。' },
    tb: { name: '3Bet 率', lo: 10, hi: 22, unit: '%', tip: '面对一次加注时再加注的比例。太低会被对手随便偷盲。' },
    f3b: { name: '面对 3Bet 弃牌率', lo: 35, hi: 60, unit: '%', tip: '开池后被 3bet 时弃牌的比例。太高会被频繁 3bet 剥削。' },
    cb: { name: '持续下注率 C-bet', lo: 50, hi: 80, unit: '%', tip: '翻前加注者在翻牌圈继续下注的比例。' },
    fcb: { name: '面对 C-bet 弃牌率', lo: 30, hi: 55, unit: '%', tip: '对手持续下注时你弃牌的比例。太高=容易被欺负。' },
    af: { name: '翻后激进度 AF', lo: 1.8, hi: 4, unit: '', tip: '(下注+加注)÷跟注。低于 1.5 说明翻后太被动（跟注太多）。' },
    wtsd: { name: '摊牌率 WTSD', lo: 26, hi: 40, unit: '%', tip: '看到翻牌后坚持到摊牌的比例。太高=跟注站倾向，太低=弃牌过多。' },
    wsd: { name: '摊牌胜率 W$SD', lo: 47, hi: 60, unit: '%', tip: '摊牌时赢的比例。偏低说明你带着太差的牌去摊牌。' },
  };

  function aggregate(hands) {
    const s = { hands: hands.length, net: 0 };
    const sum = {};
    const keys = ['vpip', 'pfr', 'tbOpp', 'tb', 'f3bOpp', 'f3b', 'cbOpp', 'cb', 'fcbOpp', 'fcb', 'sawFlop', 'wtsd', 'wsd', 'pBet', 'pRaise', 'pCall'];
    keys.forEach((k) => (sum[k] = 0));
    const byPos = { BTN: { n: 0, vpip: 0, pfr: 0, net: 0 }, SB: { n: 0, vpip: 0, pfr: 0, net: 0 }, BB: { n: 0, vpip: 0, pfr: 0, net: 0 } };
    for (const h of hands) {
      s.net += h.net;
      keys.forEach((k) => (sum[k] += h.flags[k] || 0));
      const bp = byPos[h.heroPos];
      if (bp) { bp.n++; bp.vpip += h.flags.vpip; bp.pfr += h.flags.pfr; bp.net += h.net; }
    }
    const pct = (a, b) => (b ? (a / b) * 100 : null);
    s.metrics = {
      vpip: { v: pct(sum.vpip, hands.length), n: hands.length },
      pfr: { v: pct(sum.pfr, hands.length), n: hands.length },
      tb: { v: pct(sum.tb, sum.tbOpp), n: sum.tbOpp },
      f3b: { v: pct(sum.f3b, sum.f3bOpp), n: sum.f3bOpp },
      cb: { v: pct(sum.cb, sum.cbOpp), n: sum.cbOpp },
      fcb: { v: pct(sum.fcb, sum.fcbOpp), n: sum.fcbOpp },
      af: { v: sum.pCall ? (sum.pBet + sum.pRaise) / sum.pCall : (sum.pBet + sum.pRaise ? 9.9 : null), n: sum.pBet + sum.pRaise + sum.pCall },
      wtsd: { v: pct(sum.wtsd, sum.sawFlop), n: sum.sawFlop },
      wsd: { v: pct(sum.wsd, sum.wtsd), n: sum.wtsd },
    };
    for (const k in s.metrics) {
      const m = s.metrics[k], r = REF[k];
      m.status = m.v == null || m.n < 8 ? 'na' : m.v < r.lo ? 'low' : m.v > r.hi ? 'high' : 'ok';
    }
    s.bb100 = hands.length ? (s.net / hands.length) * 100 : 0;
    s.byPos = byPos;
    // 决策质量
    const dq = { total: 0, good: 0, ok: 0, mistake: 0, blunder: 0, byStreet: {} };
    for (const h of hands) {
      for (const r of h.review) {
        dq.total++;
        dq[r.grade]++;
        const bs = dq.byStreet[r.street] || (dq.byStreet[r.street] = { total: 0, bad: 0, ev: 0 });
        bs.total++;
        if (r.grade === 'mistake' || r.grade === 'blunder') bs.bad++;
        bs.ev += r.evLoss || 0;
      }
    }
    s.dq = dq;
    return s;
  }

  // 每个弱点类别的"机会"判定
  function isOpportunity(tag, r) {
    const pre = r.street === 'preflop';
    const facing = r.toCallBB > 0;
    switch (tag) {
      case 'PF_LOOSE': return pre && (r.primary === 'fold' || r.primary === 'check');
      case 'PF_TIGHT': return pre && (r.primary === 'raise' || r.primary === 'call');
      case 'PF_PASSIVE': return pre && r.primary === 'raise';
      case 'PF_OVERAGGRO': return pre && r.primary === 'call';
      case 'PF_SIZING': return pre && r.actionType === 'raise';
      case 'CALL_LOOSE': case 'DRAW_CHASE': return !pre && facing && r.primary === 'fold';
      case 'OVERFOLD': return !pre && facing && r.primary !== 'fold';
      case 'MISSED_VALUE': return !pre && (r.primary === 'raise' || (!facing && r.primary === 'bet'));
      case 'BAD_BLUFF': return !pre && (r.primary === 'check' || r.primary === 'fold');
      case 'OVERPLAY': return !pre && (r.primary === 'check' || r.primary === 'call');
      case 'SIZING': return !pre && (r.actionType === 'bet' || r.actionType === 'raise');
      default: return false;
    }
  }

  function leaks(hands) {
    const out = {};
    for (const tag in PT.coach.LEAKS) out[tag] = { tag, opp: 0, bad: 0, minor: 0, ev: 0, examples: [], recentOpp: 0, recentBad: 0 };
    const recentFrom = Math.max(0, hands.length - 50);
    hands.forEach((h, hi) => {
      for (const r of h.review) {
        for (const tag in out) {
          const L = out[tag];
          if (isOpportunity(tag, r)) {
            L.opp++;
            if (hi >= recentFrom) L.recentOpp++;
          }
          if (r.tags && r.tags.includes(tag)) {
            if (r.grade === 'mistake' || r.grade === 'blunder') {
              L.bad += r.grade === 'blunder' ? 1 : 1;
              L.ev += r.evLoss || 0;
              L.score = (L.score || 0) + (r.grade === 'blunder' ? 2.5 : 1) + (r.evLoss || 0) * 0.4;
              if (hi >= recentFrom) L.recentBad++;
              if (L.examples.length < 30) L.examples.push(h.id);
            } else {
              L.minor++;
              L.score = (L.score || 0) + 0.25;
            }
          }
        }
      }
    });
    const list = Object.values(out).map((L) => Object.assign(L, {
      info: PT.coach.LEAKS[L.tag],
      rate: L.opp ? L.bad / L.opp : 0,
      recentRate: L.recentOpp ? L.recentBad / L.recentOpp : null,
      score: L.score || 0,
    }));
    list.sort((a, b) => b.score - a.score);
    return list;
  }

  // 基于指标的风格诊断
  function diagnose(agg) {
    const m = agg.metrics;
    const tips = [];
    const ok = (k) => m[k].status !== 'na';
    if (ok('vpip') && ok('pfr')) {
      const gap = m.vpip.v - m.pfr.v;
      if (m.vpip.status === 'high' && gap > 15) tips.push('你的风格偏"松被动"：入池多但加注少（VPIP 与 PFR 差距大）。这是最容易亏钱的风格——减少平跟，入池尽量用加注。');
      else if (m.vpip.status === 'low') tips.push('你的入池率偏低。3 人桌盲注轮转很快，太紧会被盲注慢慢磨死，需要更积极地开池和防守大盲。');
      else if (gap > 15) tips.push(`你的 VPIP(${m.vpip.v.toFixed(0)}%) 和 PFR(${m.pfr.v.toFixed(0)}%) 差距较大，说明平跟/跟注偏多。`);
    }
    if (ok('af') && m.af.v < 1.5) tips.push('翻后激进度偏低：你跟注远多于下注/加注。有牌时主动下注，没牌时果断弃牌，少用"跟注看看"。');
    if (ok('wtsd') && m.wtsd.status === 'high') tips.push('摊牌率偏高：你经常带着中等牌一路跟到底。面对对手在转牌、河牌的连续下注，要更愿意弃掉边缘牌。');
    if (ok('fcb') && m.fcb.status === 'high') tips.push('面对持续下注弃牌过多：对手只要翻牌下注就能赢走底池。有后门听牌、高张或小对子时可以多跟一些。');
    if (ok('f3b') && m.f3b.status === 'high') tips.push('被 3bet 后弃牌太多：对手可以用很宽的范围 3bet 你。适当用同花大牌、口袋对跟注或 4bet。');
    if (ok('cb') && m.cb.status === 'low') tips.push('持续下注偏少：作为翻前加注者你有范围优势，单挑时可以更多地用小注持续下注。');
    if (ok('wsd') && m.wsd.status === 'low') tips.push('摊牌胜率偏低：你经常拿着输的牌去摊牌，说明跟注/抓诈过多。');
    return tips;
  }

  PT.stats = { handFlags, loadHands, saveHand, importHands, clearHands, loadSettings, saveSettings, aggregate, leaks, diagnose, REF };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

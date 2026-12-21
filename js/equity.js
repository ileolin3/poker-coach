// 胜率计算（蒙特卡洛，对手用加权范围）、听牌识别、成牌描述、牌面结构
(function (PT) {
  'use strict';
  const { rankOf, suitOf, random } = PT.cards;
  const { evaluate, straightHigh, CAT } = PT.evaluator;
  const { COMBOS } = PT.ranges;

  // ---------- 听牌识别 ----------
  // 返回 { flushDraw, straightDraw: 0|1(卡顺)|2(两头), outs, cls: 0 无 / 1 弱听 / 2 强听 / 3 组合听 }
  function drawInfo(hole, board) {
    const res = { flushDraw: false, nutFlushDraw: false, straightDraw: 0, outs: 0, cls: 0 };
    if (board.length < 3 || board.length >= 5) return res;
    const all = hole.concat(board);
    const made = evaluate(all) >> 20;
    // 同花听牌
    if (made < CAT.FLUSH) {
      const cnt = [0, 0, 0, 0];
      for (const c of all) cnt[suitOf(c)]++;
      for (let s = 0; s < 4; s++) {
        if (cnt[s] === 4 && hole.some((c) => suitOf(c) === s)) {
          res.flushDraw = true;
          const holeRanks = hole.filter((c) => suitOf(c) === s).map(rankOf);
          const used = new Set(all.filter((c) => suitOf(c) === s).map(rankOf));
          let top = 14;
          while (used.has(top) && top > 2) top--;
          res.nutFlushDraw = holeRanks.includes(top) || holeRanks.includes(14);
        }
      }
    }
    // 顺子听牌
    if (made < CAT.STRAIGHT) {
      let mask = 0, bmask = 0;
      for (const c of all) mask |= 1 << rankOf(c);
      for (const c of board) bmask |= 1 << rankOf(c);
      let outRanks = 0;
      for (let r = 2; r <= 14; r++) {
        if (mask & (1 << r)) continue;
        if (straightHigh(mask | (1 << r)) && !straightHigh(bmask | (1 << r))) outRanks++;
      }
      if (outRanks >= 2) res.straightDraw = 2;
      else if (outRanks === 1) res.straightDraw = 1;
    }
    let outs = 0;
    if (res.flushDraw) outs += 9;
    if (res.straightDraw === 2) outs += res.flushDraw ? 6 : 8;
    else if (res.straightDraw === 1) outs += res.flushDraw ? 3 : 4;
    res.outs = outs;
    if (res.flushDraw && res.straightDraw) res.cls = 3;
    else if (res.flushDraw || res.straightDraw === 2) res.cls = 2;
    else if (res.straightDraw === 1) res.cls = 1;
    return res;
  }

  // ---------- 成牌描述（中文） ----------
  function madeHandInfo(hole, board) {
    const score = evaluate(hole.concat(board));
    const cat = score >> 20;
    const br = board.map(rankOf).sort((a, b) => b - a);
    const ub = [...new Set(br)];
    const h1 = rankOf(hole[0]), h2 = rankOf(hole[1]);
    const rn = (r) => ({ 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: '10' })[r] || String(r);
    let text = PT.evaluator.describe(score);
    let tier = 0; // 0 空气 1 弱 2 中 3 强 4 坚果级
    if (cat === CAT.HIGH) {
      const overs = [h1, h2].filter((r) => r > ub[0]).length;
      text = overs === 2 ? '两张高张（未成牌）' : overs === 1 ? '一张高张（未成牌）' : '空气牌（未成牌）';
      tier = 0;
    } else if (cat === CAT.PAIR) {
      const pr = (score >> 16) & 15;
      const boardPaired = br.filter((r) => r === pr).length >= 2;
      if (boardPaired) {
        text = '公共牌对子（你自己只有高牌）';
        tier = 0;
      } else if (h1 === h2) {
        if (pr > ub[0]) { text = `超对 ${rn(pr)}${rn(pr)}`; tier = pr >= 10 ? 3 : 2; }
        else if (pr > (ub[1] || 0)) { text = `口袋对 ${rn(pr)}${rn(pr)}（第二对）`; tier = 2; }
        else { text = `小口袋对 ${rn(pr)}${rn(pr)}（低于公共牌）`; tier = 1; }
      } else {
        const kicker = h1 === pr ? h2 : h1;
        const kt = kicker >= 12 ? '大踢脚' : kicker >= 9 ? '中等踢脚' : '小踢脚';
        if (pr === ub[0]) { text = `顶对 ${rn(pr)}（${rn(kicker)} ${kt}）`; tier = kicker >= 11 || pr === 14 ? 3 : 2; }
        else if (pr === ub[1]) { text = `第二对 ${rn(pr)}`; tier = 2; }
        else { text = `底对 ${rn(pr)}`; tier = 1; }
      }
    } else if (cat === CAT.TWO_PAIR) {
      const p1 = (score >> 16) & 15, p2 = (score >> 12) & 15;
      const usesHole = [p1, p2].filter((p) => p === h1 || p === h2).length;
      if (usesHole === 2 && h1 !== h2) { text = `两对（${rn(p1)} 和 ${rn(p2)}）`; tier = 3; }
      else if (usesHole >= 1) { text = `两对（含公共牌对子，${rn(p1)}${rn(p2)}）`; tier = 2; }
      else { text = '公共牌两对（你只有踢脚）'; tier = 1; }
    } else if (cat === CAT.TRIPS) {
      const t = (score >> 16) & 15;
      if (h1 === h2 && h1 === t) { text = `暗三 ${rn(t)}（set）`; tier = 4; }
      else if (h1 === t || h2 === t) { text = `明三 ${rn(t)}（trips）`; tier = 3; }
      else { text = '公共牌三条'; tier = 1; }
    } else {
      // 顺子以上：检查是否主要靠公共牌
      const boardScore = board.length >= 5 ? evaluate(board) : -1;
      if (boardScore === score) { text = PT.evaluator.describe(score) + '（全在公共牌上）'; tier = 1; }
      else tier = cat >= CAT.FULL_HOUSE ? 4 : 3.5;
    }
    return { score, cat, text, tier };
  }

  // ---------- 牌面结构 ----------
  function boardTexture(board) {
    if (board.length < 3) return { wet: false, text: '' };
    const suits = [0, 0, 0, 0];
    board.forEach((c) => suits[suitOf(c)]++);
    const maxSuit = Math.max(...suits);
    const ranks = [...new Set(board.map(rankOf))].sort((a, b) => a - b);
    const paired = ranks.length < board.length;
    let connected = false;
    for (let i = 0; i + 2 < ranks.length; i++) if (ranks[i + 2] - ranks[i] <= 4) connected = true;
    const parts = [];
    if (maxSuit >= 3) parts.push(board.length === 3 ? '单色面' : '同花面（三张同花色）');
    else if (maxSuit === 2 && board.length < 5) parts.push('有同花听牌可能');
    if (connected) parts.push('连张/顺子面');
    if (paired) parts.push('对子面');
    const wet = maxSuit >= 2 && board.length < 5 ? (connected || maxSuit >= 3) : connected;
    if (!parts.length) parts.push('干燥面');
    return { wet: wet || maxSuit >= 3, paired, connected, maxSuit, text: parts.join('、') };
  }

  // ---------- 每个组合在当前公共牌上的强度百分位（对随机手牌） ----------
  const strengthCache = new Map();
  function boardStrengths(board) {
    const key = board.join(',');
    if (strengthCache.has(key)) return strengthCache.get(key);
    const dead = new Uint8Array(52);
    board.forEach((c) => (dead[c] = 1));
    const n = COMBOS.length;
    const score = new Int32Array(n).fill(-1);
    const pct = new Float32Array(n);
    const drawCls = new Uint8Array(n);
    const valid = [];
    const tmp = board.slice();
    tmp.push(0, 0);
    for (let i = 0; i < n; i++) {
      const [a, b] = COMBOS[i];
      if (dead[a] || dead[b]) continue;
      tmp[board.length] = a;
      tmp[board.length + 1] = b;
      score[i] = evaluate(tmp);
      if (board.length < 5) drawCls[i] = drawInfo([a, b], board).cls;
      valid.push(i);
    }
    valid.sort((x, y) => score[x] - score[y]);
    // 处理同分：取平均名次
    let i = 0;
    while (i < valid.length) {
      let j = i;
      while (j + 1 < valid.length && score[valid[j + 1]] === score[valid[i]]) j++;
      const p = ((i + j) / 2 + 0.5) / valid.length;
      for (let k = i; k <= j; k++) pct[valid[k]] = p;
      i = j + 1;
    }
    const res = { score, pct, drawCls, valid };
    if (strengthCache.size > 60) strengthCache.clear();
    strengthCache.set(key, res);
    return res;
  }

  // 有效强度：成牌百分位与听牌潜力取大
  function effStrength(st, i, street) {
    const p = st.pct[i];
    const d = st.drawCls[i];
    if (!d || street === 'river') return p;
    const dv = street === 'flop' ? [0, 0.42, 0.62, 0.8][d] : [0, 0.32, 0.52, 0.66][d];
    return Math.max(p, dv);
  }

  // ---------- 蒙特卡洛胜率 ----------
  function buildSampler(weights, dead) {
    const idx = [];
    const cum = [];
    let tot = 0;
    for (let i = 0; i < COMBOS.length; i++) {
      const w = weights ? weights[i] : 1;
      if (w <= 0) continue;
      const [a, b] = COMBOS[i];
      if (dead[a] || dead[b]) continue;
      tot += w;
      idx.push(i);
      cum.push(tot);
    }
    if (tot <= 0) return weights ? buildSampler(null, dead) : null;
    return { idx, cum, tot };
  }

  function sample(s, r) {
    const x = r * s.tot;
    let lo = 0, hi = s.cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (s.cum[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return s.idx[lo];
  }

  // hole: 2 张；board: 0-5 张；ranges: 每个对手的权重数组（null = 随机）
  function equity(hole, board, ranges, iters, rand) {
    const rnd = rand || random;
    iters = iters || 2500;
    const dead = new Uint8Array(52);
    hole.forEach((c) => (dead[c] = 1));
    board.forEach((c) => (dead[c] = 1));
    const samplers = ranges.map((w) => buildSampler(w, dead));
    const stamp = new Int32Array(52);
    const nb = board.length;
    const hero = new Array(7), vil = new Array(7);
    let win = 0, done = 0;
    const vc = [];
    for (let it = 1; done < iters && it < iters * 6; it++) {
      // 标记已用牌
      for (const c of hole) stamp[c] = it;
      for (const c of board) stamp[c] = it;
      let ok = true;
      vc.length = 0;
      for (const s of samplers) {
        let tries = 0, ci;
        for (;;) {
          ci = sample(s, rnd());
          const [a, b] = COMBOS[ci];
          if (stamp[a] !== it && stamp[b] !== it) {
            stamp[a] = it; stamp[b] = it;
            break;
          }
          if (++tries > 30) { ok = false; break; }
        }
        if (!ok) break;
        vc.push(ci);
      }
      if (!ok) continue;
      for (let k = 0; k < nb; k++) hero[k + 2] = board[k];
      for (let k = nb; k < 5; k++) {
        let c;
        do { c = (rnd() * 52) | 0; } while (stamp[c] === it);
        stamp[c] = it;
        hero[k + 2] = c;
      }
      hero[0] = hole[0]; hero[1] = hole[1];
      const hs = evaluate(hero);
      let lose = false, ties = 0;
      for (let k = 2; k < 7; k++) vil[k] = hero[k];
      for (const ci of vc) {
        vil[0] = COMBOS[ci][0]; vil[1] = COMBOS[ci][1];
        const vs = evaluate(vil);
        if (vs > hs) { lose = true; break; }
        if (vs === hs) ties++;
      }
      if (!lose) win += 1 / (ties + 1);
      done++;
    }
    return done ? win / done : 0;
  }

  // 只保留范围中"较强的一部分"（用于估计对手会用什么牌跟注）
  function topOfRange(weights, board, frac, street) {
    const st = boardStrengths(board);
    const items = [];
    let tot = 0;
    for (const i of st.valid) {
      const w = weights[i];
      if (w > 0) { items.push(i); tot += w; }
    }
    items.sort((a, b) => effStrength(st, b, street) - effStrength(st, a, street));
    const out = new Float32Array(COMBOS.length);
    let acc = 0;
    for (const i of items) {
      if (acc >= tot * frac) break;
      out[i] = weights[i];
      acc += weights[i];
    }
    return out;
  }

  // 范围中"弱牌"（强度 < 0.4 且无听牌）的占比 —— 估算诈唬成功率用
  function weakShare(weights, board, street) {
    const st = boardStrengths(board);
    let tot = 0, weak = 0;
    for (const i of st.valid) {
      const w = weights[i];
      if (w <= 0) continue;
      tot += w;
      if (effStrength(st, i, street) < 0.45) weak += w;
    }
    return tot ? weak / tot : 0;
  }

  PT.equity = { drawInfo, madeHandInfo, boardTexture, boardStrengths, effStrength, equity, topOfRange, weakShare };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

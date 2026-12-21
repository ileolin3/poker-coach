// 电脑对手：翻前按风格化策略表，翻后按对范围胜率 + 风格参数决策
(function (PT) {
  'use strict';
  const R = PT.ranges;
  const EQ = PT.equity;
  const C = PT.cards;

  function roundChips(x, bb) {
    const unit = x >= 5 * bb ? bb / 2 : bb / 10;
    return Math.max(unit, Math.round(x / unit) * unit);
  }

  function clampTo(to, lg) {
    let t = Math.max(lg.minTo, Math.min(lg.maxTo, to));
    // 接近全下时直接全下
    if (t > lg.maxTo * 0.6) t = lg.maxTo;
    return t;
  }

  function preflopRaiseTo(game, seat, scn, chart, style) {
    const bb = game.bb;
    const lg = game.legal(seat);
    const st = R.STYLES[style] || R.STYLES.balanced;
    let to;
    if (scn.key === 'VS_4BET' || scn.key === 'VS_5BET' || chart.size && chart.size[0] >= 99) {
      to = lg.maxTo;
    } else if (chart.mult) {
      const m = (chart.size[0] + chart.size[1]) / 2;
      to = scn.lastRaiseToBB * bb * m + scn.callers * scn.lastRaiseToBB * bb * 0.8;
    } else {
      const s = chart.size ? (chart.size[0] + chart.size[1]) / 2 : 2.5;
      to = s * bb;
    }
    to *= st.sizeMul;
    // 翻前尺度取整到 0.5bb
    return clampTo(Math.max(lg.minTo, Math.round(to / (bb / 2)) * (bb / 2)), lg);
  }

  function decidePreflop(game, seat, style) {
    const p = game.players[seat];
    const scn = R.preflopScenario(game.actions, seat, p.pos, game.bb);
    const chart = R.styledChart(scn, style);
    const pct = R.classPct(p.hole[0], p.hole[1]) + (C.random() - 0.5) * 6;
    const act = R.chartAction(chart, pct);
    const lg = game.legal(seat);
    if (act === 'raise' && lg.canRaise) return { type: 'raise', to: preflopRaiseTo(game, seat, scn, chart, style) };
    if (act === 'raise' || act === 'call') return lg.canCheck ? { type: 'check' } : { type: 'call' };
    return lg.canCheck ? { type: 'check' } : { type: 'fold' };
  }

  function betSize(potChips, frac, lg, bb) {
    return clampTo(roundChips(lg.currentBet + potChips * frac, bb), lg);
  }

  // trackers: 每个座位的 RangeTracker（基于公开信息）
  function decidePostflop(game, seat, style, trackers) {
    const st = R.STYLES[style] || R.STYLES.balanced;
    const p = game.players[seat];
    const lg = game.legal(seat);
    const opps = game.players.filter((q) => q.seat !== seat && !q.folded);
    const n = opps.length;
    const board = game.board;
    const street = game.street;
    const eq = EQ.equity(p.hole, board, opps.map((o) => trackers[o.seat].w), 700);
    const draw = EQ.drawInfo(p.hole, board);
    const tex = EQ.boardTexture(board);
    const pot = game.pot();
    const r = C.random();
    const bb = game.bb;

    if (lg.toCall > 0) {
      const potOdds = lg.toCall / (pot + lg.toCall);
      const req = potOdds + st.callAdj + (n > 1 ? 0.05 : 0) - (draw.cls >= 2 && street !== 'river' ? 0.07 : 0);
      const raiseThr = (n > 1 ? 0.64 : 0.7) - (st.aggr - 0.75) * 0.2;
      const raiseTo = () => clampTo(roundChips(lg.currentBet * 2.7 + game.potBeforeStreet() * 0.3, bb) * st.sizeMul, lg);
      if (eq >= raiseThr && lg.canRaise && r < st.aggr) return { type: 'raise', to: raiseTo() };
      if (eq >= req) return { type: 'call' };
      if (draw.cls >= 2 && street !== 'river' && lg.canRaise && r < st.bluff * 0.3) return { type: 'raise', to: raiseTo() };
      if (n === 1 && lg.canRaise && r < st.bluff * 0.06) return { type: 'raise', to: raiseTo() };
      return { type: 'fold' };
    }

    const valueThr = n === 1 ? st.valueThr : st.valueThr - 0.12;
    const isPFA = game.preflopAggressor === seat;
    const potC = pot;
    const valueFrac = (tex.wet ? 0.7 : 0.5) * st.sizeMul;
    if (eq >= valueThr && lg.canRaise) {
      const slow = eq > 0.85 && !tex.wet && street !== 'river' && r < 0.25 * (1 - st.aggr + 0.5);
      if (!slow) return { type: 'bet', to: betSize(potC, street === 'river' ? valueFrac + 0.1 : valueFrac, lg, bb) };
      return { type: 'check' };
    }
    if (isPFA && street === 'flop' && lg.canRaise && r < st.cbet * (n > 1 ? 0.45 : 1)) {
      return { type: 'bet', to: betSize(potC, (tex.wet ? 0.5 : 0.33) * st.sizeMul, lg, bb) };
    }
    if (draw.cls >= 2 && street !== 'river' && lg.canRaise && r < st.bluff * 1.3) {
      return { type: 'bet', to: betSize(potC, 0.6 * st.sizeMul, lg, bb) };
    }
    if (n === 1 && eq < 0.35 && lg.canRaise && r < st.bluff * 0.5) {
      return { type: 'bet', to: betSize(potC, 0.6 * st.sizeMul, lg, bb) };
    }
    return { type: 'check' };
  }

  function decide(game, seat, style, trackers) {
    if (game.street === 'preflop') return decidePreflop(game, seat, style);
    return decidePostflop(game, seat, style, trackers);
  }

  PT.bots = { decide };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

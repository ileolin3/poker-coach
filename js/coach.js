// 教练：对你的每个决策给出评级、建议打法和原因
(function (PT) {
  'use strict';
  const R = PT.ranges;
  const EQ = PT.equity;
  const C = PT.cards;
  const { STREET_NAMES, fmtBB } = PT.engine;

  const GRADE = {
    good: { label: '正确', icon: '✅', score: 0 },
    ok: { label: '可接受', icon: '🟡', score: 0 },
    mistake: { label: '失误', icon: '⚠️', score: 1 },
    blunder: { label: '严重失误', icon: '❌', score: 2.5 },
  };

  // 弱点类别
  const LEAKS = {
    PF_LOOSE: {
      name: '翻前入池过松', street: 'pre',
      advice: '你经常用范围外的弱牌入池。弱牌翻后经常被压制（弱 A、弱 K 遇到大踢脚），赢小池输大池。按"弃牌"不会亏钱——严格按位置范围来玩：按钮约 46%、小盲开池约 50%，面对加注时要明显收紧。',
    },
    PF_TIGHT: {
      name: '翻前过紧（弃掉了能玩的牌）', street: 'pre',
      advice: '3 人桌和满桌不同：对手少、盲注压力大，范围要宽得多。尤其是大盲面对按钮小额开池，只需约 27% 胜率就能跟注，很多看起来一般的牌（如 K7o、98o、同花小牌）都应该防守。',
    },
    PF_PASSIVE: {
      name: '翻前过于被动（该加注时平跟）', street: 'pre',
      advice: '用好牌平跟（limp）或只跟注，会失去主动权、让对手便宜看牌、也拿不到弃牌率。开池时要么加注要么弃牌；拿到强牌面对加注时多用 3bet 建立底池。',
    },
    PF_OVERAGGRO: {
      name: '翻前过度激进（3bet 太宽）', street: 'pre',
      advice: '你用一些更适合跟注（或弃牌）的牌做了 3bet/4bet。中等牌被再加注时很难继续，又会被更强的牌跟注。3bet 范围应以强牌为主，搭配少量有阻断效果的牌（如 A5s）。',
    },
    PF_SIZING: {
      name: '翻前下注尺度', street: 'pre',
      advice: '翻前开池一般 2.2~3bb，3bet 在位置上约 3 倍、不在位置约 4 倍。最小加注给对手太好的赔率，过大的加注则只会被强牌跟注。',
    },
    CALL_LOOSE: {
      name: '跟注过松（赔率不够还跟）', street: 'post',
      advice: '面对下注时先算底池赔率：需要胜率 = 跟注额 ÷ (底池 + 跟注额)。你的胜率低于这个数时跟注长期亏钱。别因为"已经投入很多"或"想看看他是不是诈唬"而跟注。',
    },
    DRAW_CHASE: {
      name: '无赔率追听牌', street: 'post',
      advice: '听牌的胜率可以用"2/4 法则"估算：转牌→河牌 约 outs×2%，翻牌→河牌 约 outs×4%。对手下大注时听牌往往没有足够赔率，除非你能在成牌后赢到很多（隐含赔率），否则应该弃牌或改为半诈唬加注。',
    },
    OVERFOLD: {
      name: '弃牌过多（赔率足够却弃牌）', street: 'post',
      advice: '你在胜率足以跟注时弃了牌。对手不会每次下注都有好牌——如果总是在没有坚果时弃牌，会被持续诈唬。用底池赔率决定：胜率 > 需要胜率就该继续。',
    },
    MISSED_VALUE: {
      name: '错失价值（强牌不下注/不加注）', street: 'post',
      advice: '拿到强牌时过牌或只跟注，会让对手用更差的牌免费看牌。德州的大部分盈利来自价值下注——有强牌就下注/加注，让更差的牌付钱。慢打只适合非常干燥、对手很可能下注的牌面。',
    },
    BAD_BLUFF: {
      name: '不合理的诈唬', street: 'post',
      advice: '好的诈唬需要：单挑（多人底池很难让所有人弃牌）、对手不是跟注站、你的故事可信、最好有听牌作为后备。没有胜率、在多人底池或对跟注站诈唬，是在直接送钱。',
    },
    OVERPLAY: {
      name: '高估中等牌力', street: 'post',
      advice: '中等牌（如第二对、弱顶对）下注或加注时，更差的牌会弃掉、更好的牌会跟注或反加，等于把好牌变成了诈唬。中等牌应多过牌控池，用跟注来抓诈唬。',
    },
    SIZING: {
      name: '翻后下注尺度', street: 'post',
      advice: '价值下注一般 1/2~3/4 底池（湿润牌面偏大、干燥牌面偏小）；持续下注（c-bet）在干燥牌面可以用 1/3 底池。下注太小会给听牌便宜的赔率，太大则只会被更强的牌跟注。',
    },
  };

  const pctS = (x) => (x * 100).toFixed(0) + '%';
  const cardsS = (cs) => cs.map(C.cardToPretty).join(' ');

  // ---------- 决策快照 ----------
  function snapshot(session, seat) {
    const g = session.game;
    const p = g.players[seat];
    const lg = g.legal(seat);
    const villains = g.players.filter((q) => q.seat !== seat && !q.folded).map((q) => ({
      seat: q.seat, name: q.name, style: q.style, pos: q.pos, stack: q.stack, allIn: q.allIn,
      street: q.street, w: new Float32Array(session.trackers[q.seat].w),
      notes: session.trackers[q.seat].notes.slice(),
    }));
    // 本轮在你之后还要行动的人（会影响跟注所需胜率）
    let behind = 0;
    for (let k = 1; k < g.n; k++) {
      const q = g.players[(seat + k) % g.n];
      if (q.folded || q.allIn) continue;
      const postOrder = (s) => (s - g.button - 1 + g.n) % g.n;
      const preOrder = (s) => (s - g.button + g.n) % g.n;
      const ord = g.street === 'preflop' ? preOrder : postOrder;
      if (ord(q.seat) > ord(seat) && (!q.acted || q.street < g.currentBet)) behind++;
    }
    const postOrder = (s) => (s - g.button - 1 + g.n) % g.n;
    const heroIP = villains.every((v) => postOrder(v.seat) < postOrder(seat));
    const ctx = {
      street: g.street, board: g.board.slice(), hole: p.hole.slice(), pos: p.pos, seat,
      bb: g.bb, pot: g.pot(), potBeforeStreet: g.potBeforeStreet(),
      toCall: lg.toCall, currentBet: g.currentBet, heroStreet: p.street, stack: p.stack,
      legal: lg, villains, behind, heroIP,
      heroPFA: g.preflopAggressor === seat,
      actions: g.actions.map((a) => Object.assign({}, a)),
    };
    if (g.street === 'preflop') ctx.scn = R.preflopScenario(g.actions, seat, p.pos, g.bb);
    return ctx;
  }

  // ---------- 翻前分析 ----------
  function preflopRaiseRange(ctx, c) {
    const s = ctx.scn;
    if (c.size && c.size[0] >= 99) return null; // 全下
    if (c.mult) {
      const extra = s.callers * s.lastRaiseToBB * 0.8;
      return [s.lastRaiseToBB * c.size[0] + extra, s.lastRaiseToBB * c.size[1] + extra];
    }
    return c.size ? c.size.slice() : [2.2, 3];
  }

  function analyzePreflop(ctx) {
    const s = ctx.scn;
    const c = R.baseChart(s);
    const cls = C.handClass(ctx.hole[0], ctx.hole[1]);
    const pct = R.CLASS_PCT[cls];
    const primary = R.chartAction(c, pct);
    const acc = new Set([primary]);
    const border = 2.5;
    const lower = (a) => (a === 'raise' ? (c.call > c.raise ? (c.freeCheck ? 'check' : 'call') : (c.freeCheck ? 'check' : 'fold')) : (c.freeCheck ? 'check' : 'fold'));
    if (c.raise > 0 && Math.abs(pct - c.raise) <= border) { acc.add('raise'); acc.add(lower('raise')); }
    if (c.call > c.raise && Math.abs(pct - c.call) <= border) { acc.add(c.freeCheck ? 'check' : 'call'); acc.add(c.freeCheck ? 'check' : 'fold'); }
    if (!ctx.legal.canRaise) { acc.delete('raise'); if (primary === 'raise') acc.add('call'); }
    const raiseRange = preflopRaiseRange(ctx, c);
    const verbs = { raise: s.nRaises === 0 ? '加注' : s.nRaises === 1 ? '3bet' : s.nRaises === 2 ? '4bet' : '再加注', call: s.nRaises === 0 ? '平跟' : '跟注', fold: '弃牌', check: '过牌' };
    let bestText = verbs[primary];
    if (primary === 'raise') {
      bestText += raiseRange ? `（加注到约 ${raiseRange[0].toFixed(1)}~${raiseRange[1].toFixed(1)}bb）` : '（全下）';
    }
    const isBorder = acc.size > 1;
    const reasons = [];
    reasons.push(`【场景】${c.name}。${c.why}`);
    let rangeTxt = c.raise > 0 ? `${verbs.raise} 前 ${c.raise.toFixed(0)}%` : '';
    if (c.call > c.raise) rangeTxt += (rangeTxt ? '，' : '') + `${c.freeCheck ? '其余过牌' : verbs.call + ' 到前 ' + c.call.toFixed(0) + '%'}`;
    if (!c.freeCheck) rangeTxt += '，其余弃牌';
    reasons.push(`【参考范围】${rangeTxt}。`);
    reasons.push(`【你的手牌】${cls} 大约排在全部起手牌的前 ${pct.toFixed(0)}%，` +
      (isBorder ? `处于范围边缘，${[...acc].map((a) => verbs[a]).join(' 或 ')} 都可以。` : `属于"${verbs[primary]}"的范围。`));
    return {
      street: 'preflop', primary, acceptable: acc, bestText, reasons, chart: c, cls, pct,
      raiseRange, verbs,
      numbers: { handPct: pct, raisePct: c.raise, callPct: c.call },
    };
  }

  function gradePreflop(ctx, rec, action) {
    const c = rec.chart, pct = rec.pct;
    let t = action.type === 'bet' ? 'raise' : action.type;
    const out = { grade: 'good', tags: [], notes: [], evLoss: null };
    const s = ctx.scn;
    const isRFI = s.key === 'RFI_BTN' || s.key === 'RFI_SB';
    if (rec.acceptable.has(t)) {
      out.grade = t === rec.primary ? 'good' : 'ok';
      if (t !== rec.primary) out.notes.push(`这手牌在范围边缘，${rec.verbs[t]}也可以接受，但更标准的是${rec.verbs[rec.primary]}。`);
    } else {
      const P = rec.primary;
      if ((P === 'fold' || P === 'check') && (t === 'call' || t === 'raise')) {
        out.tags.push('PF_LOOSE');
        const limit = t === 'raise' ? c.raise : c.call;
        out.grade = pct > Math.max(limit, c.raise) + 22 ? 'blunder' : 'mistake';
        out.notes.push(`${rec.cls}（前 ${pct.toFixed(0)}%）不在这个场景的${rec.verbs[t]}范围内（需要前 ${limit.toFixed(0)}% 以内）。` +
          (t === 'raise' ? '用弱牌加注，被跟注或再加注时你很难继续，翻后也常被压制。' : '用弱牌跟注进入底池，翻后经常拿着被压制的牌（踢脚差、或者只能击中小对子），会在大底池里输钱。'));
        if (P === 'check') out.notes.push('你在大盲可以免费看翻牌，过牌即可，没必要投入更多。');
      } else if ((P === 'raise' || P === 'call') && t === 'fold') {
        out.tags.push('PF_TIGHT');
        out.grade = pct < 6 ? 'blunder' : 'mistake';
        out.notes.push(`${rec.cls} 足够强，在这个位置弃牌放弃了正期望值。` +
          (s.key.startsWith('BB_VS') ? '大盲已经投入 1bb，跟注价格很便宜。' : '') +
          (isRFI ? '3 人桌只有两个对手，盲注占比高，开池范围要宽。' : ''));
      } else if (P === 'raise' && (t === 'call' || t === 'check')) {
        out.tags.push('PF_PASSIVE');
        out.grade = isRFI || pct < 6 ? 'mistake' : 'ok';
        out.notes.push(isRFI
          ? '开池时平跟（limp）是常见漏洞：你放弃了在翻前直接赢下盲注的机会，让对手便宜看牌，翻后也没有主动权。好牌应该加注入池。'
          : t === 'check'
            ? `${rec.cls} 很强，应该加注惩罚平跟者（平跟的范围通常比较弱），而不是免费看牌。`
            : `${rec.cls} 足够强，可以 ${rec.verbs.raise} 建立更大的底池并拿到主动权。只跟注会让身后的玩家便宜入池，自己翻后也处于被动。`);
      } else if (P === 'call' && t === 'raise') {
        out.tags.push('PF_OVERAGGRO');
        out.grade = pct > c.raise + 12 ? 'mistake' : 'ok';
        out.notes.push(`${rec.cls} 更适合跟注。用它${rec.verbs.raise}后，对手只会用更强的牌继续，而更差的牌会弃掉——你把一手不错的跟注牌变成了诈唬。`);
      } else {
        out.grade = 'mistake';
        out.notes.push(`建议的打法是${rec.verbs[P]}。`);
      }
    }
    // 尺度检查
    if (t === 'raise' && rec.raiseRange && !action.allIn) {
      const toBB = action.to / ctx.bb;
      const [lo, hi] = rec.raiseRange;
      if (toBB < lo * 0.8) {
        out.tags.push('PF_SIZING');
        out.notes.push(`加注尺度偏小（${toBB.toFixed(1)}bb，推荐 ${lo.toFixed(1)}~${hi.toFixed(1)}bb）：给了对手很好的跟注赔率，翻后你会面对更多人、更宽的范围。`);
        if (out.grade === 'good') out.grade = 'ok';
      } else if (toBB > hi * 1.6) {
        out.tags.push('PF_SIZING');
        out.notes.push(`加注尺度偏大（${toBB.toFixed(1)}bb，推荐 ${lo.toFixed(1)}~${hi.toFixed(1)}bb）：更差的牌都会弃掉，只有更强的牌会继续，用很大的风险赢很小的底池。`);
        if (out.grade === 'good') out.grade = 'ok';
      }
    } else if (t === 'raise' && action.allIn && rec.raiseRange && ctx.stack + ctx.heroStreet > 40 * ctx.bb) {
      out.tags.push('PF_SIZING');
      out.notes.push('筹码很深时翻前直接全下过大：更差的牌会全部弃掉，只有更强的牌会跟注。标准做法是正常尺度加注。');
      const premiumVs3bet = (s.key === 'VS_3BET' || s.key === 'COLD_VS_3BET') && pct <= 3;
      if (out.grade === 'good' || out.grade === 'ok') out.grade = premiumVs3bet ? 'ok' : 'mistake';
    }
    return out;
  }

  // ---------- 翻后分析 ----------
  function villainSummary(ctx, dead) {
    return ctx.villains.map((v) => {
      const t = new PT.RangeTracker(v.style);
      t.w = v.w;
      const width = t.widthPct(dead);
      const st = R.STYLES[v.style];
      return `${v.name}（${st ? st.short : '未知'}，${v.pos}）：${v.notes.join(' → ') || '暂无行动'}，估计范围约占全部手牌的 ${width.toFixed(0)}%`;
    });
  }

  function drawText(d) {
    if (!d.cls) return '';
    const parts = [];
    if (d.flushDraw) parts.push(d.nutFlushDraw ? '坚果同花听牌' : '同花听牌');
    if (d.straightDraw === 2) parts.push('两头顺听牌');
    else if (d.straightDraw === 1) parts.push('卡顺听牌');
    return parts.join(' + ') + `（约 ${d.outs} 张出牌）`;
  }

  function analyzePostflop(ctx, opts) {
    const iters = (opts && opts.iters) || 3000;
    const { hole, board, street, bb, pot, toCall } = ctx;
    const n = ctx.villains.length;
    const ranges = ctx.villains.map((v) => v.w);
    const eq = EQ.equity(hole, board, ranges, iters);
    const made = EQ.madeHandInfo(hole, board);
    const draw = EQ.drawInfo(hole, board);
    const tex = EQ.boardTexture(board);
    const stations = ctx.villains.filter((v) => v.style === 'station');
    const nits = ctx.villains.filter((v) => v.style === 'nit');
    const maniacs = ctx.villains.filter((v) => v.style === 'maniac' || v.style === 'lag');
    const effStack = Math.min(ctx.stack, Math.max(...ctx.villains.map((v) => v.stack)));
    const spr = effStack / Math.max(1, pot);
    const lg = ctx.legal;
    const B = (x) => fmtBB(x, bb);
    const reasons = [];
    const dead = hole.concat(board);
    reasons.push(`【牌面】${STREET_NAMES[street]} ${cardsS(board)}（${tex.text}）。你的 ${cardsS(hole)}：${made.text}${draw.cls ? '，' + drawText(draw) : ''}。`);
    villainSummary(ctx, dead).forEach((t) => reasons.push(`【对手范围】${t}。`));
    reasons.push(`【胜率】你对上述范围的胜率约 ${pctS(eq)}` + (n > 1 ? `（${n + 1} 人底池，平均分配为 ${pctS(1 / (n + 1))}）` : '') + '。');
    if (draw.cls && street !== 'river') {
      const left = street === 'flop' ? 2 : 1;
      reasons.push(`【听牌】${draw.outs} 张出牌，${left === 2 ? '到河牌约 ' + Math.min(70, draw.outs * 4) + '%（outs×4）' : '河牌击中约 ' + draw.outs * 2 + '%（outs×2）'} 的机会成牌。`);
    }
    const rec = {
      street, eq, made, draw, tex, n, numbers: { equity: eq, spr }, reasons,
      acceptable: new Set(), primary: null, bestText: '', sizing: null, kind: null,
    };

    if (toCall > 0) {
      const potOdds = toCall / (pot + toCall);
      let req = potOdds + (ctx.behind > 0 ? 0.04 : 0);
      const implied = draw.cls >= 2 && street !== 'river' && spr > 1.5 ? (street === 'flop' ? 0.05 : 0.04) : 0;
      const reqAdj = req - implied;
      const raiseThr = n === 1 ? 0.68 : 0.6;
      const evCall = eq * (pot + toCall) - toCall;
      Object.assign(rec.numbers, { potOdds, req: reqAdj, evCall });
      reasons.push(`【底池赔率】需要跟注 ${B(toCall)}，底池 ${B(pot)}。需要胜率 = ${B(toCall)} ÷ (${B(pot)} + ${B(toCall)}) = ${pctS(potOdds)}` +
        (ctx.behind > 0 ? '；你身后还有玩家没行动（可能加注），要求再高一点' : '') +
        (implied ? `；你有强听牌且筹码较深，考虑隐含赔率可放宽约 ${pctS(implied)}` : '') + '。');
      const canSemi = draw.cls >= 2 && street !== 'river' && n === 1 && !stations.length && lg.canRaise;
      if (eq >= raiseThr && lg.canRaise) {
        rec.primary = 'raise';
        rec.kind = 'value-raise';
        rec.acceptable.add('raise').add('call');
        rec.bestText = `加注（价值）—— 加注到约 ${B(ctx.currentBet * 3)}`;
        reasons.push(`【结论】胜率 ${pctS(eq)} 远高于所需的 ${pctS(reqAdj)}，而且领先对手的下注范围，应该加注为价值，让更差的牌付更多钱。跟注也可以（慢打），但通常会少赢。`);
      } else if (eq >= reqAdj) {
        rec.primary = 'call';
        rec.kind = 'call';
        rec.acceptable.add('call');
        if (canSemi || eq >= raiseThr - 0.06) rec.acceptable.add('raise');
        if (eq < req || eq - reqAdj < 0.03) rec.acceptable.add('fold');
        rec.bestText = '跟注';
        reasons.push(`【结论】胜率 ${pctS(eq)} ≥ 所需 ${pctS(reqAdj)}，跟注有正期望` +
          (evCall > 0 ? `（本次跟注直接期望约 +${B(evCall)}）` : '（主要依靠隐含赔率）') + '。' +
          (canSemi ? '有强听牌，也可以考虑半诈唬加注。' : ''));
      } else {
        rec.primary = 'fold';
        rec.kind = 'fold';
        rec.acceptable.add('fold');
        if (reqAdj - eq < 0.03) rec.acceptable.add('call');
        if (canSemi && eq >= 0.25) rec.acceptable.add('raise');
        rec.bestText = '弃牌';
        reasons.push(`【结论】胜率 ${pctS(eq)} 低于所需的 ${pctS(reqAdj)}，跟注长期亏损（本次跟注期望约 ${B(evCall)}），应该弃牌。`);
      }
      if (nits.length && ctx.villains.some((v) => v.style === 'nit' && v.street > 0)) {
        reasons.push('【读牌】岩石型玩家下注/加注时通常有真货，他们的下注范围很窄（已计入上面的胜率估计）。');
      }
      if (maniacs.length && ctx.villains.some((v) => (v.style === 'maniac' || v.style === 'lag') && v.street > 0)) {
        reasons.push('【读牌】激进型对手下注范围更宽、诈唬更多（已计入上面的胜率估计）' + (rec.primary !== 'fold' ? '，所以中等牌可以跟注抓诈。' : '；即便如此，你这手牌还是不够强。'));
      }
    } else {
      const valueThr = n === 1 ? 0.6 : 0.48;
      let valueEq = eq, valueCut = valueThr;
      if (street === 'river') {
        // 河牌：只有对手的较强部分会跟注
        const callRanges = ranges.map((w) => EQ.topOfRange(w, board, stations.length ? 0.75 : 0.5, street));
        valueEq = EQ.equity(hole, board, callRanges, Math.round(iters * 0.7));
        valueCut = n === 1 ? 0.5 : 0.42;
        rec.numbers.eqVsCall = valueEq;
        reasons.push(`【河牌价值】如果你下注，对手大约只会用范围里较强的一半去跟注；你对这部分牌的胜率约 ${pctS(valueEq)}（> 50% 才算有价值下注）。`);
      }
      const strong = valueEq >= valueCut;
      const drawSpot = draw.cls >= 2 && street !== 'river';
      const cbetSpot = ctx.heroPFA && street === 'flop' && n === 1 && !stations.length;
      const weak = eq < 0.35 && !drawSpot;
      const weakShare = n === 1 ? EQ.weakShare(ranges[0], board, street) : 0;
      rec.numbers.weakShare = weakShare;
      const valueSize = tex.wet ? [0.6, 1.0] : [0.33, 0.75];
      if (street === 'river') valueSize[1] = eq > 0.9 ? 1.5 : 1.0;
      if (strong && lg.canRaise) {
        rec.primary = 'bet'; rec.kind = 'value-bet';
        rec.acceptable.add('bet');
        if (eq >= 0.85 && made.tier >= 4 && street !== 'river' && !tex.wet) rec.acceptable.add('check');
        rec.sizing = valueSize;
        rec.bestText = `下注（价值）—— 约 ${pctS(valueSize[0])}~${pctS(valueSize[1])} 底池`;
        reasons.push(`【结论】你的牌领先对手范围（胜率 ${pctS(street === 'river' ? valueEq : eq)}），应该价值下注，让更差的牌付钱` +
          (tex.wet ? '；牌面湿润，下注要大一些，不给听牌便宜的赔率' : '') + '。');
      } else if (drawSpot && n === 1 && lg.canRaise) {
        rec.primary = 'bet'; rec.kind = 'semi-bluff';
        rec.acceptable.add('bet').add('check');
        rec.sizing = [0.4, 0.8];
        rec.bestText = '下注（半诈唬）或过牌';
        reasons.push('【结论】强听牌适合半诈唬：对手弃牌你直接赢，被跟注你还有不少机会成牌。过牌免费看牌也可以。');
      } else if (cbetSpot && (eq >= 0.3 || (!tex.wet && eq >= 0.2)) && lg.canRaise) {
        rec.primary = 'bet'; rec.kind = 'cbet';
        rec.acceptable.add('bet').add('check');
        rec.sizing = tex.wet ? [0.33, 0.66] : [0.25, 0.5];
        rec.bestText = `持续下注（c-bet）约 ${pctS(rec.sizing[0])}~${pctS(rec.sizing[1])} 底池，过牌也可以`;
        reasons.push(`【结论】你是翻前加注者，单挑时${tex.wet ? '' : '在干燥牌面'}有范围优势，可以用小注持续下注（对手大多数时候没击中）。`);
      } else {
        rec.primary = 'check'; rec.kind = weak ? 'give-up' : 'pot-control';
        rec.acceptable.add('check');
        const bluffOk = weak && n === 1 && !stations.length && lg.canRaise && (weakShare >= 0.45 || (ctx.heroPFA && street === 'flop') || (ctx.heroIP && weakShare >= 0.35));
        const thinOk = !weak && n === 1 && eq >= 0.45 && lg.canRaise;
        if (bluffOk) { rec.acceptable.add('bet'); rec.sizing = [0.4, 0.9]; }
        if (thinOk) { rec.acceptable.add('bet'); rec.sizing = [0.25, 0.6]; }
        rec.bestText = '过牌';
        if (weak) {
          reasons.push(`【结论】你的牌很弱（胜率 ${pctS(eq)}），没有摊牌价值，一般过牌放弃。` +
            (bluffOk ? `单挑且对手范围里弱牌占约 ${pctS(weakShare)}，偶尔诈唬也可以接受。` :
              n > 1 ? '多人底池诈唬很难成功——需要所有人都弃牌。' :
                stations.length ? '对手是跟注站，诈唬基本没用。' : ''));
        } else if (street === 'river' && valueEq < eq - 0.1) {
          reasons.push(`【结论】虽然你对对手整个范围的胜率有 ${pctS(eq)}，但对手会跟注的那部分牌里你只有 ${pctS(valueEq)} 胜率：下注时更差的牌会弃掉、更好的牌会跟注，所以过牌摊牌更好。` +
            (thinOk ? '单挑时小额薄价值下注也可以。' : ''));
        } else {
          reasons.push(`【结论】中等牌力（胜率 ${pctS(eq)}）适合过牌控池：下注时更差的牌会弃掉、更好的牌会跟注或加注。` +
            (thinOk ? '单挑时小额薄价值下注也可以。' : ''));
        }
      }
      if (stations.length && rec.primary === 'bet' && rec.kind === 'value-bet') {
        reasons.push('【剥削】对手是跟注站，价值下注可以更大、更薄。');
      }
    }
    return rec;
  }

  function gradePostflop(ctx, rec, action) {
    const out = { grade: 'good', tags: [], notes: [], evLoss: null };
    const facing = ctx.toCall > 0;
    let t = action.type;
    if (t === 'bet' && facing) t = 'raise';
    if (t === 'raise' && !facing) t = 'bet';
    const B = (x) => fmtBB(x, ctx.bb);
    const eq = rec.eq;
    const stations = ctx.villains.filter((v) => v.style === 'station');
    if (rec.acceptable.has(t)) {
      out.grade = t === rec.primary ? 'good' : 'ok';
      if (t !== rec.primary) {
        if (t === 'call' && rec.primary === 'raise') { out.tags.push('MISSED_VALUE'); out.notes.push('跟注可以接受，但加注能从更差的牌那里赢得更多。'); }
        else if (t === 'check' && rec.kind === 'value-bet') out.notes.push('慢打可以接受（牌面干燥、你的牌非常强），但要确保后面能拿到价值。');
        else if (t === 'bet' && rec.primary === 'check') out.notes.push(eq < 0.35 ? '这次诈唬在合理范围内，但不要太频繁。' : '薄价值下注可以，但被加注时要准备放弃。');
        else if (t === 'fold' && rec.primary === 'call') out.notes.push('这是一个接近的决定，弃牌问题不大。');
        else if (t === 'raise' && rec.primary === 'call') out.notes.push('加注（半诈唬/价值）也合理。');
      }
    } else if (facing) {
      const evCall = rec.numbers.evCall;
      if (t === 'fold') {
        out.tags.push('OVERFOLD');
        out.evLoss = Math.max(0, evCall) / ctx.bb;
        out.grade = out.evLoss >= 3 || eq - rec.numbers.req > 0.15 ? 'blunder' : 'mistake';
        out.notes.push(`你的胜率 ${pctS(eq)} 高于跟注所需的 ${pctS(rec.numbers.req)}，弃牌损失了约 ${out.evLoss.toFixed(1)}bb 的期望值。` +
          (rec.primary === 'raise' ? '这手牌甚至应该加注。' : ''));
      } else if (t === 'call') {
        out.tags.push(rec.draw.cls >= 1 && rec.made.tier <= 1 ? 'DRAW_CHASE' : 'CALL_LOOSE');
        out.evLoss = Math.max(0, -evCall) / ctx.bb;
        out.grade = out.evLoss >= 4 && rec.numbers.req - eq > 0.12 ? 'blunder' : 'mistake';
        out.notes.push(`你的胜率 ${pctS(eq)} 低于所需的 ${pctS(rec.numbers.req)}，这次跟注平均亏约 ${out.evLoss.toFixed(1)}bb。` +
          (rec.draw.cls ? '听牌本身没有足够的赔率。' : '对手的下注范围整体比你强。'));
      } else if (t === 'raise') {
        if (rec.primary === 'fold') {
          out.tags.push('BAD_BLUFF');
          out.grade = rec.n > 1 || stations.length || action.allIn ? 'blunder' : 'mistake';
          out.notes.push('胜率不够时加注就是诈唬。' + (rec.n > 1 ? '多人底池里很难让所有人都弃牌。' : '') +
            (stations.length ? '对手是跟注站，几乎不会弃牌。' : '') + '对手已经表现出力量（下注），这时候诈唬成功率很低。');
        } else {
          out.tags.push('OVERPLAY');
          out.grade = eq >= 0.5 ? 'ok' : 'mistake';
          out.notes.push('你的牌适合跟注。加注后更差的牌会弃掉，只有更好的牌继续——把中等牌变成了诈唬。');
        }
      }
    } else {
      if (t === 'check' && rec.primary === 'bet' && rec.kind === 'value-bet') {
        out.tags.push('MISSED_VALUE');
        out.grade = 'mistake';
        const ve = rec.numbers.eqVsCall != null ? rec.numbers.eqVsCall : eq;
        out.evLoss = Math.max(0, (2 * ve - 1) * 0.6 * ctx.pot * 0.5) / ctx.bb;
        out.notes.push(`你的牌够强（胜率 ${pctS(ve)}），过牌错过了价值。对手很多更差的牌会跟注，但他们不会自己下注帮你建底池。粗略估计少赢约 ${out.evLoss.toFixed(1)}bb。`);
      } else if (t === 'bet' && rec.primary === 'check') {
        if (rec.kind === 'give-up') {
          out.tags.push('BAD_BLUFF');
          out.grade = (rec.n > 1 || stations.length) && action.add / Math.max(1, ctx.pot) >= 0.5 ? 'blunder' : 'mistake';
          out.notes.push('这是一次不太合理的诈唬：' + (rec.n > 1 ? '多人底池，需要所有人都弃牌；' : '') +
            (stations.length ? '对手是跟注站，基本不弃牌；' : '') + `你的牌几乎没有胜率（${pctS(eq)}），被跟注就输。`);
        } else {
          out.tags.push('OVERPLAY');
          out.grade = rec.n > 1 ? 'mistake' : 'ok';
          out.notes.push('中等牌下注：更差的牌会弃掉、更好的牌会跟注或加注，下注的收益不高。过牌控池更好。');
        }
      } else {
        out.grade = 'mistake';
      }
    }
    // 尺度检查
    if ((t === 'bet' || t === 'raise') && !action.allIn) {
      if (t === 'bet' && rec.sizing) {
        const frac = action.add / ctx.pot;
        const [lo, hi] = rec.sizing;
        if (frac < lo * 0.7) {
          out.tags.push('SIZING');
          out.notes.push(`下注 ${pctS(frac)} 底池偏小（推荐 ${pctS(lo)}~${pctS(hi)}）` +
            (rec.kind === 'value-bet' ? '：强牌下小注少赢钱，也给了听牌便宜的赔率。' : '：太小的注很难让对手弃牌。'));
          if (out.grade === 'good') out.grade = 'ok';
        } else if (frac > hi * 1.35) {
          out.tags.push('SIZING');
          out.notes.push(`下注 ${pctS(frac)} 底池偏大（推荐 ${pctS(lo)}~${pctS(hi)}）：更差的牌不会跟注，你用更大的风险去赢同样的钱。`);
          if (out.grade === 'good') out.grade = 'ok';
        }
      } else if (t === 'raise') {
        const ratio = action.to / Math.max(1, ctx.currentBet);
        if (ratio < 2) {
          out.tags.push('SIZING');
          out.notes.push(`加注到 ${ratio.toFixed(1)} 倍偏小（推荐约 2.5~3.5 倍）：给了对手极好的赔率。`);
          if (out.grade === 'good') out.grade = 'ok';
        }
      }
    }
    return out;
  }

  // ---------- 对外接口 ----------
  function analyze(ctx, opts) {
    return ctx.street === 'preflop' ? analyzePreflop(ctx) : analyzePostflop(ctx, opts);
  }

  function grade(ctx, rec, action) {
    const g = ctx.street === 'preflop' ? gradePreflop(ctx, rec, action) : gradePostflop(ctx, rec, action);
    return g;
  }

  function actionLabel(ctx, a) {
    const B = (x) => fmtBB(x, ctx.bb);
    switch (a.type) {
      case 'fold': return '弃牌';
      case 'check': return '过牌';
      case 'call': return `跟注 ${B(a.add)}` + (a.allIn ? '（全下）' : '');
      case 'bet': return `下注 ${B(a.to)}（${pctS(a.add / Math.max(1, ctx.pot))} 底池）` + (a.allIn ? '（全下）' : '');
      case 'raise': return `加注到 ${B(a.to)}` + (a.allIn ? '（全下）' : '');
      default: return a.type;
    }
  }

  // 分析整手牌中你的所有决策
  function reviewHand(decisions) {
    return decisions.map((d) => {
      const rec = analyze(d.ctx);
      const g = grade(d.ctx, rec, d.action);
      return {
        street: d.ctx.street,
        board: d.ctx.board,
        hole: d.ctx.hole,
        pos: d.ctx.pos,
        potBB: d.ctx.pot / d.ctx.bb,
        toCallBB: d.ctx.toCall / d.ctx.bb,
        actionText: actionLabel(d.ctx, d.action),
        actionType: d.action.type,
        grade: g.grade,
        tags: g.tags,
        notes: g.notes,
        evLoss: g.evLoss,
        best: rec.bestText,
        primary: rec.primary,
        acceptable: [...rec.acceptable],
        reasons: rec.reasons,
        numbers: rec.numbers,
        scnKey: d.ctx.scn ? d.ctx.scn.key : null,
        chart: rec.chart ? { raise: rec.chart.raise, call: rec.chart.call, freeCheck: rec.chart.freeCheck } : null,
        cls: rec.cls || C.handClass(d.ctx.hole[0], d.ctx.hole[1]),
        villainGrid: d.ctx.street !== 'preflop' ? villainGrid(d.ctx) : null,
      };
    });
  }

  // 主要对手（下注者或第一个对手）的范围网格
  function villainGrid(ctx) {
    let v = ctx.villains[0];
    if (ctx.toCall > 0) {
      const bettor = ctx.villains.find((x) => x.street === ctx.currentBet);
      if (bettor) v = bettor;
    }
    if (!v) return null;
    const t = new PT.RangeTracker(v.style);
    t.w = v.w;
    return { name: v.name, weights: t.classWeights(ctx.hole.concat(ctx.board)) };
  }

  // 实时建议（不评级）
  function advise(ctx) {
    const rec = analyze(ctx, { iters: 2000 });
    return { best: rec.bestText, reasons: rec.reasons, acceptable: [...rec.acceptable], primary: rec.primary, numbers: rec.numbers };
  }

  PT.coach = { snapshot, analyze, grade, reviewHand, advise, actionLabel, GRADE, LEAKS };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

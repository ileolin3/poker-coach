// 起手牌排序、组合、3人桌翻前策略表、对手风格定义
(function (PT) {
  'use strict';
  const { rankOf, suitOf, handClass, rankChar } = PT.cards;

  // 169 手起手牌由强到弱（tools/gen-order.js 用 3 人桌胜率 + 可玩性修正生成）
  const HAND_ORDER = ["AA","KK","QQ","JJ","TT","99","AKs","88","77","AQs","AKo","AJs","KQs","66","ATs","AQo","KJs","QJs","AJo","A9s","KTs","KQo","55","A8s","ATo","QTs","JTs","KJo","A7s","K9s","A5s","QJo","A6s","44","A9o","KTo","A4s","Q9s","K8s","A3s","A8o","J9s","QTo","K7s","T9s","JTo","A2s","A7o","K6s","Q8s","98s","33","K9o","K5s","A6o","J8s","A5o","T8s","A4o","Q9o","K4s","Q7s","K8o","Q6s","A3o","87s","J9o","K3s","K7o","T9o","K2s","J7s","Q5s","97s","A2o","22","Q8o","K6o","T7s","Q4s","76s","J6s","Q3s","J8o","98o","Q2s","K5o","Q7o","T8o","J5s","86s","T6s","J4s","96s","K4o","65s","Q6o","J3s","J7o","T5s","K3o","54s","T7o","75s","J2s","K2o","Q5o","87o","T4s","85s","97o","95s","T3s","J6o","Q4o","T2s","64s","Q3o","94s","T6o","76o","J5o","93s","96o","84s","Q2o","86o","74s","53s","92s","J4o","43s","J3o","83s","63s","73s","82s","T5o","65o","J2o","T4o","52s","95o","75o","85o","42s","T3o","32s","72s","54o","62s","T2o","64o","94o","74o","84o","93o","43o","53o","92o","83o","73o","63o","82o","52o","32o","72o","42o","62o"];

  function classCombos(label) {
    return label.length === 2 ? 6 : label[2] === 's' ? 4 : 12;
  }

  // 每个类别的百分位（取中点）：越小越强
  const CLASS_PCT = {};
  const CLASS_RANK = {};
  (function () {
    let cum = 0;
    HAND_ORDER.forEach((l, i) => {
      const n = classCombos(l);
      CLASS_PCT[l] = ((cum + n / 2) / 1326) * 100;
      CLASS_RANK[l] = i;
      cum += n;
    });
  })();

  // 1326 个组合
  const COMBOS = [];
  const COMBO_INDEX = new Int16Array(52 * 52).fill(-1);
  const COMBO_CLASS = [];
  const COMBO_PCT = new Float32Array(1326);
  for (let a = 51; a >= 0; a--) {
    for (let b = a - 1; b >= 0; b--) {
      const i = COMBOS.length;
      COMBOS.push([a, b]);
      COMBO_INDEX[a * 52 + b] = i;
      COMBO_INDEX[b * 52 + a] = i;
      const l = handClass(a, b);
      COMBO_CLASS.push(l);
      COMBO_PCT[i] = CLASS_PCT[l];
    }
  }

  function comboIndex(a, b) {
    return COMBO_INDEX[a * 52 + b];
  }

  // 13x13 网格标签（行 = 第一张，列 = 第二张；右上同花、左下非同花）
  function gridLabel(row, col) {
    const r1 = 14 - row, r2 = 14 - col;
    if (row === col) return rankChar(r1) + rankChar(r2);
    if (row < col) return rankChar(r1) + rankChar(r2) + 's';
    return rankChar(r2) + rankChar(r1) + 'o';
  }

  // 对手风格（同时用于机器人行为和范围估计）
  const STYLES = {
    balanced: {
      name: '均衡型', short: '均衡', desc: '接近标准打法，不容易被剥削',
      open: 1.0, threeBet: 1.0, call: 1.0, limpFrac: 0,
      valueThr: 0.6, bluff: 0.28, callAdj: 0, cbet: 0.6, aggr: 0.75, sizeMul: 1,
    },
    tag: {
      name: '紧凶型 (TAG)', short: '紧凶', desc: '入池少但下注凶，有牌才玩',
      open: 0.85, threeBet: 1.05, call: 0.8, limpFrac: 0,
      valueThr: 0.6, bluff: 0.22, callAdj: 0.02, cbet: 0.7, aggr: 0.85, sizeMul: 1,
    },
    lag: {
      name: '松凶型 (LAG)', short: '松凶', desc: '入池多、加注多、喜欢施压',
      open: 1.3, threeBet: 1.6, call: 1.15, limpFrac: 0,
      valueThr: 0.55, bluff: 0.42, callAdj: -0.02, cbet: 0.8, aggr: 0.9, sizeMul: 1.1,
    },
    station: {
      name: '跟注站', short: '跟注站', desc: '什么都跟，很少弃牌也很少加注',
      open: 1.35, threeBet: 0.5, call: 2.2, limpFrac: 0.65,
      valueThr: 0.7, bluff: 0.05, callAdj: -0.14, cbet: 0.35, aggr: 0.35, sizeMul: 0.8,
    },
    nit: {
      name: '紧弱型 (岩石)', short: '岩石', desc: '只玩好牌，遇到下注容易弃牌',
      open: 0.6, threeBet: 0.65, call: 0.6, limpFrac: 0.2,
      valueThr: 0.68, bluff: 0.06, callAdj: 0.08, cbet: 0.5, aggr: 0.55, sizeMul: 0.9,
    },
    maniac: {
      name: '疯子型', short: '疯子', desc: '极度激进，频繁加注和诈唬',
      open: 1.8, threeBet: 2.4, call: 1.3, limpFrac: 0,
      valueThr: 0.5, bluff: 0.6, callAdj: -0.06, cbet: 0.9, aggr: 0.95, sizeMul: 1.35,
    },
  };

  // ---------- 翻前场景识别 ----------
  // actions: 本手 preflop 的行动记录 [{seat,pos,type,to}]（不含 seat 当前这次行动）
  function preflopScenario(actions, seat, pos, bb) {
    const acts = actions.filter((a) => a.street === 'preflop' && a.type !== 'post');
    const raises = acts.filter((a) => a.type === 'raise' || a.type === 'bet');
    const firstRaiseIdx = acts.findIndex((a) => a.type === 'raise' || a.type === 'bet');
    const beforeRaise = firstRaiseIdx < 0 ? acts : acts.slice(0, firstRaiseIdx);
    const limpers = beforeRaise.filter((a) => a.type === 'call');
    const heroRaises = raises.filter((r) => r.seat === seat);
    const heroLimped = limpers.some((l) => l.seat === seat);
    const last = raises[raises.length - 1];
    const lastIdx = last ? acts.lastIndexOf(last) : -1;
    const callersAfterLast = last ? acts.slice(lastIdx + 1).filter((a) => a.type === 'call') : [];
    const s = {
      pos, nRaises: raises.length, limpers: limpers.length,
      opener: raises[0] ? raises[0].pos : null,
      lastRaiser: last ? last.pos : null,
      lastRaiseToBB: last ? last.to / bb : 1,
      lastRaiseAllIn: last ? !!last.allIn : false,
      callers: callersAfterLast.length,
      heroRaised: heroRaises.length > 0,
      heroLimped,
    };
    if (raises.length === 0) {
      if (pos === 'BTN') s.key = 'RFI_BTN';
      else if (pos === 'SB') s.key = limpers.length ? 'SB_VS_LIMP' : 'RFI_SB';
      else s.key = 'BB_VS_LIMP';
    } else if (raises.length === 1 && !s.heroRaised) {
      if (heroLimped) s.key = 'LIMP_VS_RAISE';
      else if (pos === 'SB') s.key = 'SB_VS_BTN';
      else if (s.opener === 'BTN') s.key = s.callers > 0 ? 'BB_VS_BTN_CALL' : 'BB_VS_BTN';
      else s.key = s.callers > 0 || limpers.length > 0 ? 'BB_VS_SB_MULTI' : 'BB_VS_SB';
    } else if (raises.length === 2) {
      s.key = s.heroRaised ? 'VS_3BET' : 'COLD_VS_3BET';
    } else {
      const prev = raises[raises.length - 2];
      s.key = prev && prev.seat === seat ? 'VS_4BET' : 'VS_5BET';
    }
    return s;
  }

  // 基础策略表：raise = 前 X% 加注；call = 前 Y% 及以内（且不在 raise 内）跟注
  // size: 推荐加注到的 bb（或相对上一次加注的倍数 mult）
  function baseChart(s) {
    const c = { raise: 0, call: 0, freeCheck: false };
    switch (s.key) {
      case 'RFI_BTN':
        Object.assign(c, { raise: 46, call: 46, size: [2.2, 3], sizeText: '2.5bb',
          name: '按钮位开池', why: '你是第一个行动的人，只需要击败两个盲注。3人桌按钮位翻后永远有位置优势，应该用很宽的范围加注开池（约前 46%）。' });
        break;
      case 'RFI_SB':
        Object.assign(c, { raise: 50, call: 50, size: [2.5, 3.5], sizeText: '3bb',
          name: '小盲位开池（按钮弃牌）', why: '按钮弃牌后只剩大盲一个对手，盲注争夺战中你可以宽范围进攻（约前 50%）。因为翻后不在位置，开池尺度稍大（约 3bb）。' });
        break;
      case 'SB_VS_LIMP':
        Object.assign(c, { raise: 22, call: 55, size: [3.5, 5], sizeText: '4bb',
          name: '小盲面对按钮平跟', why: '按钮平跟通常代表中等牌力。强牌（前 22%）应该加注隔离，有投机价值的牌可以便宜补盲。' });
        break;
      case 'BB_VS_LIMP':
        Object.assign(c, { raise: s.limpers > 1 ? 16 : 24, call: 100, freeCheck: true, size: [3.5 + s.limpers - 1, 5.5 + s.limpers - 1], sizeText: (4 + s.limpers - 1) + 'bb',
          name: '大盲面对平跟', why: '你可以免费看翻牌。强牌应该加注惩罚平跟者（平跟范围通常封顶，不含最强牌），其余牌直接过牌。' });
        break;
      case 'SB_VS_BTN':
        Object.assign(c, { raise: 12, call: 19, size: [3.6, 4.6], mult: true, sizeText: '约 4 倍开池',
          name: '小盲面对按钮开池', why: '小盲翻后不在位置，而且身后还有大盲可能挤压，所以主要策略是"3bet 或弃牌"：强牌 3bet（约前 12%），少量中等牌跟注。' });
        break;
      case 'BB_VS_BTN':
        Object.assign(c, { raise: 11, call: 50, size: [3.5, 4.6], mult: true, sizeText: '约 4 倍开池',
          name: '大盲面对按钮开池', why: '大盲已投入 1bb，面对 2.5bb 开池只需再付 1.5bb 去争 4bb 的底池，需要的胜率只有约 27%，所以要防守很宽（约前 50%）。' });
        break;
      case 'BB_VS_SB':
        Object.assign(c, { raise: 15, call: 55, size: [2.7, 3.6], mult: true, sizeText: '约 3 倍开池',
          name: '大盲面对小盲开池', why: '小盲开池范围很宽，而你翻后有位置优势，可以防守很宽（约前 55%），并更积极地 3bet。' });
        break;
      case 'BB_VS_SB_MULTI':
        Object.assign(c, { raise: 10, call: 38, size: [3.5, 5], mult: true, sizeText: '约 4 倍开池',
          name: '大盲面对加注（多人）', why: '已有多人入池，范围要收紧，用强牌挤压（squeeze）。' });
        break;
      case 'BB_VS_BTN_CALL':
        Object.assign(c, { raise: 8, call: 33, size: [4.5, 5.5], mult: true, sizeText: '约 5 倍开池',
          name: '大盲面对开池 + 跟注（挤压位）', why: '按钮开池、小盲跟注，底池里已有不少死钱。最强的牌挤压（squeeze）加注，能拿到好赔率的投机牌跟注，弱牌弃掉。多人底池中垃圾牌很难打。' });
        break;
      case 'LIMP_VS_RAISE':
        Object.assign(c, { raise: 5, call: 30, size: [3, 4], mult: true, sizeText: '约 3.5 倍',
          name: '平跟后遭遇加注', why: '你平跟后被加注。最强牌可以再加注，其余能拿到不错赔率的牌跟注。' });
        break;
      case 'VS_3BET': {
        const ip = s.pos === 'BTN';
        Object.assign(c, { raise: 5, call: ip ? 18 : 13, size: [2.1, 2.6], mult: true, sizeText: '约 2.3 倍 3bet',
          name: '开池后面对 3bet', why: ip
            ? '你在按钮开池后被 3bet。你有位置优势，可以用较多牌跟注（约前 18%），最强的牌 4bet。'
            : '你在小盲开池后被大盲 3bet，翻后不在位置，跟注范围要更紧（约前 13%），最强的牌 4bet。' });
        break;
      }
      case 'COLD_VS_3BET':
        Object.assign(c, { raise: 3, call: 5, size: [2.1, 2.6], mult: true, sizeText: '约 2.3 倍',
          name: '冷面对 3bet', why: '前面已经有开池和 3bet，两个对手的范围都很强。只用顶级牌继续。' });
        break;
      case 'VS_4BET':
        Object.assign(c, { raise: 2.7, call: 3.6, size: [99, 999], sizeText: '全下',
          name: '3bet 后面对 4bet', why: '对手 4bet 代表很强的范围（通常 QQ+/AK 加少量诈唬）。100bb 深度下通常用 QQ+/AK 全下，其余大多弃牌。' });
        break;
      default: // VS_5BET
        Object.assign(c, { raise: 2.2, call: 2.6, size: [99, 999], sizeText: '全下',
          name: '面对 4bet/5bet', why: '加注轮次越多，对手范围越接近坚果。只用 KK+/AK 级别的牌继续。' });
    }
    // 面对超大加注 / 全下：收紧跟注范围
    if (s.nRaises > 0 && s.key !== 'VS_4BET' && s.key !== 'VS_5BET') {
      const typical = s.nRaises === 1 ? (s.opener === 'SB' ? 3 : 2.5) : 10;
      const ratio = s.lastRaiseToBB / typical;
      if (s.lastRaiseAllIn || s.lastRaiseToBB >= 30) {
        c.raise = 0;
        c.call = s.lastRaiseToBB >= 60 ? 3.5 : 6;
        c.name += '（对手全下/超大加注）';
        c.why = '对手下注非常大，你需要很强的牌才能跟注。只有前 ' + c.call + '% 的牌（大对子、AK）值得继续。';
        c.allInSpot = true;
      } else if (ratio > 1.6) {
        const k = Math.pow(1 / ratio, 0.6);
        c.call = c.raise + (c.call - c.raise) * k;
        c.raise = c.raise * Math.max(0.6, k);
        c.why += ` 对手加注尺度偏大（${s.lastRaiseToBB.toFixed(1)}bb），所以你的继续范围要相应收紧。`;
      }
    }
    return c;
  }

  // 根据风格调整策略表（机器人和对手范围估计使用）
  function styledChart(s, style) {
    const c = baseChart(s);
    const st = typeof style === 'string' ? STYLES[style] : style;
    if (!st) return c;
    const out = Object.assign({}, c);
    const isRFI = s.key === 'RFI_BTN' || s.key === 'RFI_SB';
    if (isRFI) {
      const openPct = Math.min(95, c.raise * st.open);
      out.call = openPct;
      out.raise = openPct * (1 - st.limpFrac);
    } else if (s.key === 'BB_VS_LIMP') {
      out.raise = Math.min(60, c.raise * st.threeBet);
    } else {
      out.raise = Math.min(60, c.raise * st.threeBet);
      out.call = Math.min(95, out.raise + Math.max(0, c.call - c.raise) * st.call);
      if (s.key === 'SB_VS_LIMP') out.call = Math.min(95, c.call * st.open);
    }
    return out;
  }

  // 依据策略表判断某个百分位手牌应该做什么
  function chartAction(c, pct) {
    if (pct <= c.raise) return 'raise';
    if (pct <= c.call) return c.freeCheck ? 'check' : 'call';
    return c.freeCheck ? 'check' : 'fold';
  }

  function classPct(c1, c2) {
    return CLASS_PCT[handClass(c1, c2)];
  }

  PT.ranges = {
    HAND_ORDER, CLASS_PCT, CLASS_RANK, COMBOS, COMBO_CLASS, COMBO_PCT,
    comboIndex, classCombos, gridLabel, classPct,
    STYLES, preflopScenario, baseChart, styledChart, chartAction,
  };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

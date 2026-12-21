// 5~7 张牌的牌力评估。返回整数分数，越大越强。
// 分数 = 类别 << 20 | 踢脚(每个 4 bit)
(function (PT) {
  'use strict';

  const CAT = {
    HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4,
    FLUSH: 5, FULL_HOUSE: 6, QUADS: 7, STRAIGHT_FLUSH: 8,
  };
  const CAT_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];

  const rc = new Int8Array(15);
  const sc = new Int8Array(4);
  const sm = new Int32Array(4);

  function straightHigh(mask) {
    if (mask & (1 << 14)) mask |= 2; // A 当 1 用
    for (let h = 14; h >= 5; h--) {
      const m = 0x1f << (h - 4);
      if ((mask & m) === m) return h;
    }
    return 0;
  }

  function topBits(mask, n) {
    // 返回 mask 中最高的 n 个 rank（降序）打包
    let packed = 0, got = 0;
    for (let r = 14; r >= 2 && got < n; r--) {
      if (mask & (1 << r)) {
        packed = (packed << 4) | r;
        got++;
      }
    }
    while (got < n) { packed <<= 4; got++; }
    return packed;
  }

  function evaluate(cards) {
    rc.fill(0);
    sc.fill(0);
    sm.fill(0);
    let mask = 0;
    const n = cards.length;
    for (let i = 0; i < n; i++) {
      const c = cards[i];
      const r = (c >> 2) + 2, s = c & 3;
      rc[r]++;
      sc[s]++;
      sm[s] |= 1 << r;
      mask |= 1 << r;
    }
    let fs = -1;
    for (let s = 0; s < 4; s++) if (sc[s] >= 5) fs = s;
    if (fs >= 0) {
      const sh = straightHigh(sm[fs]);
      if (sh) return (CAT.STRAIGHT_FLUSH << 20) | (sh << 16);
    }
    let quad = 0, t1 = 0, t2 = 0, p1 = 0, p2 = 0, p3 = 0;
    for (let r = 14; r >= 2; r--) {
      const k = rc[r];
      if (k === 4) quad = r;
      else if (k === 3) { if (!t1) t1 = r; else if (!t2) t2 = r; }
      else if (k === 2) { if (!p1) p1 = r; else if (!p2) p2 = r; else if (!p3) p3 = r; }
    }
    if (quad) {
      const kick = topBits(mask & ~(1 << quad), 1);
      return (CAT.QUADS << 20) | (quad << 16) | (kick << 12);
    }
    if (t1 && (t2 || p1)) {
      const pr = Math.max(t2, p1);
      return (CAT.FULL_HOUSE << 20) | (t1 << 16) | (pr << 12);
    }
    if (fs >= 0) return (CAT.FLUSH << 20) | topBits(sm[fs], 5);
    const sh = straightHigh(mask);
    if (sh) return (CAT.STRAIGHT << 20) | (sh << 16);
    if (t1) {
      const k = topBits(mask & ~(1 << t1), 2);
      return (CAT.TRIPS << 20) | (t1 << 16) | (k << 8);
    }
    if (p1 && p2) {
      const k = topBits(mask & ~(1 << p1) & ~(1 << p2), 1);
      return (CAT.TWO_PAIR << 20) | (p1 << 16) | (p2 << 12) | (k << 8);
    }
    if (p1) {
      const k = topBits(mask & ~(1 << p1), 3);
      return (CAT.PAIR << 20) | (p1 << 16) | (k << 4);
    }
    return (CAT.HIGH << 20) | topBits(mask, 5);
  }

  function category(score) {
    return score >> 20;
  }

  function rankName(r) {
    return ({ 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: '10' })[r] || String(r);
  }

  function describe(score) {
    const cat = score >> 20;
    const a = (score >> 16) & 15, b = (score >> 12) & 15;
    switch (cat) {
      case CAT.STRAIGHT_FLUSH: return a === 14 ? '皇家同花顺' : `同花顺（${rankName(a)}高）`;
      case CAT.QUADS: return `四条 ${rankName(a)}`;
      case CAT.FULL_HOUSE: return `葫芦（${rankName(a)} 带 ${rankName(b)}）`;
      case CAT.FLUSH: return `同花（${rankName(a)}高）`;
      case CAT.STRAIGHT: return `顺子（${rankName(a)}高）`;
      case CAT.TRIPS: return `三条 ${rankName(a)}`;
      case CAT.TWO_PAIR: return `两对（${rankName(a)} 和 ${rankName(b)}）`;
      case CAT.PAIR: return `一对 ${rankName(a)}`;
      default: return `高牌 ${rankName(a)}`;
    }
  }

  PT.evaluator = { evaluate, category, describe, straightHigh, CAT, CAT_NAMES };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

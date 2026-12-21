// 根据公开行动估计每位玩家的手牌范围（不偷看底牌）
(function (PT) {
  'use strict';
  const R = PT.ranges;
  const EQ = PT.equity;
  const N = R.COMBOS.length;

  function ramp(pct, edge, soft) {
    // pct <= edge-soft → 1；pct >= edge+soft → 0
    if (pct <= edge - soft) return 1;
    if (pct >= edge + soft) return 0;
    return (edge + soft - pct) / (2 * soft);
  }

  class RangeTracker {
    constructor(style) {
      this.style = R.STYLES[style] || R.STYLES.balanced;
      this.w = new Float32Array(N).fill(1);
      this.notes = [];
    }

    clone() {
      const t = new RangeTracker();
      t.style = this.style;
      t.w = new Float32Array(this.w);
      t.notes = this.notes.slice();
      return t;
    }

    // scn: 该玩家行动前的翻前场景；type: fold/check/call/raise
    applyPreflop(scn, type) {
      const c = R.styledChart(scn, this.style);
      const soft = 3;
      const w = this.w;
      for (let i = 0; i < N; i++) {
        const p = R.COMBO_PCT[i];
        let m = 1;
        const inRaise = ramp(p, c.raise, soft);
        const inCall = ramp(p, c.call, soft);
        if (type === 'raise' || type === 'bet') {
          m = Math.max(inRaise, 0.03);
        } else if (type === 'call') {
          if (c.freeCheck) m = 1; // 不会发生
          // 跟注区间 + 少量慢打强牌
          m = Math.max(Math.min(inCall, 1 - inRaise * 0.75), 0.02);
        } else if (type === 'check') {
          m = 1 - inRaise * 0.75;
        }
        w[i] *= m;
      }
      const label = { raise: '加注', call: '跟注', check: '过牌', bet: '加注' }[type];
      if (label) this.notes.push(`翻前${label}（${c.name}）`);
    }

    // 翻后：根据下注/跟注/过牌收窄范围
    applyPostflop(board, street, type, info) {
      const st = EQ.boardStrengths(board);
      const sty = this.style;
      const w = this.w;
      const facing = info && info.facingBet;
      const bigBet = info && info.betFrac > 0.9;
      for (let i = 0; i < N; i++) {
        if (w[i] <= 0) continue;
        if (st.score[i] < 0) { w[i] = 0; continue; }
        const e = EQ.effStrength(st, i, street);
        const isDraw = st.drawCls[i] >= 2 && street !== 'river';
        let m = 1;
        if (type === 'bet' || type === 'raise') {
          let cut = (facing ? 0.8 : 0.66) - (sty.aggr - 0.75) * 0.15 + (bigBet ? 0.04 : 0);
          if (e >= cut) m = 1;
          else if (isDraw) m = facing ? 0.45 : 0.7;
          else if (e < 0.4) m = sty.bluff * (facing ? 0.5 : 0.9);
          else m = 0.18 + 0.4 * Math.max(0, (e - 0.4) / (cut - 0.4)) * (facing ? 0.5 : 1);
        } else if (type === 'call') {
          const callCut = Math.max(0.15, 0.45 + sty.callAdj * 1.5 + (bigBet ? 0.08 : 0));
          if (e >= 0.9) m = 0.5;
          else if (e >= callCut) m = 1;
          else if (isDraw) m = 0.95;
          else m = Math.max(0.03, 0.25 * (e / callCut)) * (sty.callAdj < -0.1 ? 2.5 : 1);
        } else if (type === 'check') {
          if (e >= 0.88) m = 0.35;
          else if (e >= 0.75) m = 0.7;
        }
        w[i] *= Math.min(1, m);
      }
      const label = { bet: '下注', raise: '加注', call: '跟注', check: '过牌' }[type];
      const sn = { flop: '翻牌', turn: '转牌', river: '河牌' }[street];
      if (label) this.notes.push(`${sn}${label}`);
    }

    removeCards(cards) {
      for (let i = 0; i < N; i++) {
        const [a, b] = R.COMBOS[i];
        if (cards.includes(a) || cards.includes(b)) this.w[i] = 0;
      }
    }

    // 汇总到 169 类别（0~1 的平均权重），用于网格展示
    classWeights(dead) {
      const sum = {}, cnt = {};
      for (let i = 0; i < N; i++) {
        const [a, b] = R.COMBOS[i];
        if (dead && (dead.includes(a) || dead.includes(b))) continue;
        const l = R.COMBO_CLASS[i];
        sum[l] = (sum[l] || 0) + this.w[i];
        cnt[l] = (cnt[l] || 0) + 1;
      }
      const out = {};
      let max = 0;
      for (const l in sum) { out[l] = sum[l] / cnt[l]; max = Math.max(max, out[l]); }
      if (max > 0) for (const l in out) out[l] /= max;
      return out;
    }

    // 范围宽度（占全部组合的百分比）
    widthPct(dead) {
      let s = 0, n = 0;
      for (let i = 0; i < N; i++) {
        const [a, b] = R.COMBOS[i];
        if (dead && (dead.includes(a) || dead.includes(b))) continue;
        s += this.w[i];
        n++;
      }
      return n ? (s / n) * 100 : 0;
    }
  }

  PT.RangeTracker = RangeTracker;
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

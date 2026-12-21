// 无限注德州扑克引擎（3 人桌，支持边池、最小加注、全下不完整加注）
(function (PT) {
  'use strict';
  const C = PT.cards;
  const E = PT.evaluator;

  const STREETS = ['preflop', 'flop', 'turn', 'river'];
  const STREET_NAMES = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' };
  const POS_NAMES = { BTN: '按钮位(BTN)', SB: '小盲位(SB)', BB: '大盲位(BB)' };

  class Game {
    constructor(opts) {
      this.bb = opts.bb || 100;
      this.sb = opts.sb || this.bb / 2;
      this.startStack = opts.startStack || 100 * this.bb;
      this.resetStacks = opts.resetStacks !== false;
      this.players = opts.players.map((p, i) => Object.assign({
        seat: i, stack: this.startStack, hole: [], folded: false, allIn: false,
        street: 0, total: 0, acted: false, actedRaiseCount: -1, pos: '',
      }, p));
      this.n = this.players.length;
      this.button = opts.button != null ? opts.button : Math.floor(C.random() * this.n);
      this.handNo = 0;
      this.handOver = true;
      this.rand = opts.rand || null;
    }

    seatOfPos(pos) {
      return this.players.find((p) => p.pos === pos).seat;
    }

    pot() {
      return this.players.reduce((s, p) => s + p.total, 0);
    }

    potBeforeStreet() {
      return this.players.reduce((s, p) => s + p.total - p.street, 0);
    }

    alive() {
      return this.players.filter((p) => !p.folded);
    }

    startHand(deck) {
      this.handNo++;
      this.button = (this.button + 1) % this.n;
      for (const p of this.players) {
        if (this.resetStacks || p.stack < this.bb) p.stack = this.startStack;
        Object.assign(p, { hole: [], folded: false, allIn: false, street: 0, total: 0, acted: false, actedRaiseCount: -1 });
        p.startStack = p.stack;
      }
      const btn = this.button, sbS = (btn + 1) % this.n, bbS = (btn + 2) % this.n;
      this.players[btn].pos = 'BTN';
      this.players[sbS].pos = 'SB';
      this.players[bbS].pos = 'BB';
      this.deck = deck ? deck.slice() : C.shuffle(C.newDeck(), this.rand || undefined);
      this.board = [];
      this.actions = [];
      this.street = 'preflop';
      this.result = null;
      this.handOver = false;
      for (let r = 0; r < 2; r++) {
        for (let k = 1; k <= this.n; k++) this.players[(btn + k) % this.n].hole.push(this.deck.pop());
      }
      this.currentBet = 0;
      this.lastRaiseSize = this.bb;
      this.fullRaiseCount = 0;
      this._post(sbS, this.sb);
      this._post(bbS, this.bb);
      this.currentBet = this.bb;
      this.lastRaiseSize = this.bb;
      this.preflopAggressor = -1;
      this.toAct = -1;
      this._setNextToAct(bbS);
      if (this.toAct < 0) this._endRound();
    }

    _post(seat, amt) {
      const p = this.players[seat];
      const a = Math.min(amt, p.stack);
      p.stack -= a;
      p.street += a;
      p.total += a;
      if (p.stack === 0) p.allIn = true;
      this.actions.push({ street: 'preflop', seat, pos: p.pos, type: 'post', to: p.street, add: a, allIn: p.allIn, pot: this.pot() });
    }

    legal(seat) {
      const p = this.players[seat];
      const toCall = Math.min(this.currentBet - p.street, p.stack);
      const others = this.players.filter((q) => q.seat !== seat && !q.folded && !q.allIn);
      const reopened = !p.acted || p.actedRaiseCount < this.fullRaiseCount;
      const maxTo = p.street + p.stack;
      let minTo = this.currentBet === 0 ? Math.min(this.bb, maxTo) : this.currentBet + this.lastRaiseSize;
      const canRaise = p.stack > toCall && reopened && others.length > 0;
      if (minTo > maxTo) minTo = maxTo;
      return {
        toCall, canCheck: toCall === 0, canFold: toCall > 0, canCall: toCall > 0,
        canRaise, minTo, maxTo, isBet: this.currentBet === 0,
        currentBet: this.currentBet,
      };
    }

    act(seat, action) {
      if (this.handOver) throw new Error('hand is over');
      if (seat !== this.toAct) throw new Error(`not seat ${seat}'s turn (toAct=${this.toAct})`);
      const p = this.players[seat];
      const lg = this.legal(seat);
      let type = action.type;
      const prevBet = this.currentBet;
      let add = 0;
      if (type === 'fold' && lg.canCheck) type = 'check';
      if ((type === 'raise' || type === 'bet') && !lg.canRaise) type = lg.canCheck ? 'check' : 'call';
      if (type === 'check' && !lg.canCheck) type = 'call';
      if (type === 'call' && lg.canCheck) type = 'check';

      if (type === 'fold') {
        p.folded = true;
      } else if (type === 'call') {
        add = lg.toCall;
      } else if (type === 'raise' || type === 'bet') {
        let to = Math.round(action.to || lg.minTo);
        to = Math.max(lg.minTo, Math.min(lg.maxTo, to));
        if (to <= this.currentBet) {
          type = 'call';
          add = lg.toCall;
        } else {
          add = to - p.street;
          const raiseSize = to - this.currentBet;
          if (raiseSize >= this.lastRaiseSize) {
            this.lastRaiseSize = raiseSize;
            this.fullRaiseCount++;
          }
          this.currentBet = to;
          type = prevBet === 0 ? 'bet' : 'raise';
          if (this.street === 'preflop') this.preflopAggressor = seat;
        }
      }
      if (add > 0) {
        p.stack -= add;
        p.street += add;
        p.total += add;
        if (p.stack === 0) p.allIn = true;
      }
      p.acted = true;
      p.actedRaiseCount = this.fullRaiseCount;
      const rec = {
        street: this.street, seat, pos: p.pos, type, to: p.street, add, allIn: p.allIn,
        facing: prevBet - (p.street - add), potBefore: this.pot() - add, pot: this.pot(),
      };
      this.actions.push(rec);
      this._advance(seat);
      return rec;
    }

    _needsAction(p) {
      return !p.folded && !p.allIn && (!p.acted || p.street < this.currentBet);
    }

    _setNextToAct(fromSeat) {
      this.toAct = -1;
      for (let k = 1; k <= this.n; k++) {
        const q = this.players[(fromSeat + k) % this.n];
        if (this._needsAction(q)) { this.toAct = q.seat; return; }
      }
    }

    _advance(fromSeat) {
      const alive = this.alive();
      if (alive.length === 1) return this._finish();
      this._setNextToAct(fromSeat);
      if (this.toAct >= 0) {
        // 只剩一个能行动的人且他已经跟平 → 无需继续
        const canAct = alive.filter((p) => !p.allIn);
        if (canAct.length === 1 && canAct[0].street >= this.currentBet && canAct[0].acted) this.toAct = -1;
      }
      if (this.toAct < 0) this._endRound();
    }

    _endRound() {
      const alive = this.alive();
      if (alive.length === 1) return this._finish();
      if (this.street === 'river') return this._finish();
      const canAct = alive.filter((p) => !p.allIn);
      this._nextStreet();
      if (canAct.length <= 1) {
        // 无人可继续下注：直接发完公共牌
        while (this.street !== 'river') this._nextStreet();
        return this._finish();
      }
      this._setNextToAct(this.button);
      if (this.toAct < 0) this._endRound();
    }

    _nextStreet() {
      const idx = STREETS.indexOf(this.street);
      this.street = STREETS[idx + 1];
      const nCards = this.street === 'flop' ? 3 : 1;
      for (let i = 0; i < nCards; i++) this.board.push(this.deck.pop());
      for (const p of this.players) {
        p.street = 0;
        p.acted = false;
        p.actedRaiseCount = -1;
      }
      this.currentBet = 0;
      this.lastRaiseSize = this.bb;
      this.fullRaiseCount = 0;
      this.actions.push({ street: this.street, type: 'deal', cards: this.board.slice() });
    }

    _finish() {
      this.toAct = -1;
      this.handOver = true;
      const ps = this.players;
      // 退回无人跟注的部分
      const sorted = ps.map((p) => p.total).sort((a, b) => b - a);
      const top = ps.find((p) => p.total === sorted[0]);
      let refund = 0;
      if (sorted[0] > sorted[1]) {
        refund = sorted[0] - sorted[1];
        top.total -= refund;
        top.street = Math.max(0, top.street - refund);
        top.stack += refund;
      }
      const alive = this.alive();
      const winnings = new Array(this.n).fill(0);
      const pots = [];
      const hands = {};
      let showdown = false;
      if (alive.length === 1) {
        const tot = this.pot();
        winnings[alive[0].seat] = tot;
        pots.push({ amount: tot, winners: [alive[0].seat], eligible: [alive[0].seat] });
      } else {
        showdown = true;
        for (const p of alive) {
          const sc = E.evaluate(p.hole.concat(this.board));
          hands[p.seat] = { score: sc, desc: E.describe(sc) };
        }
        // 按全下层级切分主池/边池（弃牌者的钱也计入对应层级）
        const levels = [...new Set(alive.map((p) => p.total))].sort((a, b) => a - b);
        let prev = 0;
        for (const L of levels) {
          let amount = 0;
          for (const p of ps) amount += Math.max(0, Math.min(p.total, L) - prev);
          const eligible = alive.filter((p) => p.total >= L).map((p) => p.seat);
          if (amount > 0) pots.push({ amount, eligible });
          prev = L;
        }
        let extra = 0;
        for (const p of ps) extra += Math.max(0, p.total - prev);
        if (extra > 0 && pots.length) pots[pots.length - 1].amount += extra;
        for (const pot of pots) {
          const best = Math.max(...pot.eligible.map((s) => hands[s].score));
          const ws = pot.eligible.filter((s) => hands[s].score === best);
          // 零头按按钮后顺序分配
          ws.sort((a, b) => ((a - this.button - 1 + this.n) % this.n) - ((b - this.button - 1 + this.n) % this.n));
          const share = Math.floor(pot.amount / ws.length);
          let rem = pot.amount - share * ws.length;
          for (const s of ws) {
            winnings[s] += share + (rem > 0 ? 1 : 0);
            if (rem > 0) rem--;
          }
          pot.winners = ws;
        }
      }
      for (const p of ps) p.stack += winnings[p.seat];
      this.result = {
        showdown, pots, hands, refund, winnings,
        net: ps.map((p) => p.stack - p.startStack),
        board: this.board.slice(),
      };
      return this.result;
    }
  }

  // 行动的中文描述
  function actionText(a, bb) {
    const f = (x) => fmtBB(x, bb);
    switch (a.type) {
      case 'post': return `下盲注 ${f(a.add)}`;
      case 'fold': return '弃牌';
      case 'check': return '过牌';
      case 'call': return `跟注 ${f(a.add)}` + (a.allIn ? '（全下）' : '');
      case 'bet': return `下注 ${f(a.to)}` + (a.allIn ? '（全下）' : '');
      case 'raise': return `加注到 ${f(a.to)}` + (a.allIn ? '（全下）' : '');
      default: return a.type;
    }
  }

  function fmtBB(x, bb) {
    const v = x / (bb || 100);
    return (Math.abs(v - Math.round(v)) < 1e-9 ? v.toFixed(0) : v.toFixed(1)) + 'bb';
  }

  PT.engine = { Game, STREETS, STREET_NAMES, POS_NAMES, actionText, fmtBB };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

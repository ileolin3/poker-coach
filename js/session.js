// 牌局控制器（不含 DOM）：驱动引擎、更新范围估计、记录你的决策、手牌结束后生成复盘
(function (PT) {
  'use strict';
  const { Game, actionText, fmtBB, STREET_NAMES } = PT.engine;
  const R = PT.ranges;
  const C = PT.cards;

  class Session {
    constructor(settings) {
      this.settings = settings;
      const players = [
        { name: settings.heroName || '你', isHero: true, style: 'balanced' },
        { name: settings.bots[0].name, isHero: false, style: settings.bots[0].style },
        { name: settings.bots[1].name, isHero: false, style: settings.bots[1].style },
      ];
      this.game = new Game({ players, bb: 100, startStack: (settings.stackBB || 100) * 100, rand: settings.rand });
      this.heroSeat = 0;
      this.trackers = [];
      this.decisions = [];
      this.hintsUsed = 0;
      this.sessionNet = 0;
      this.sessionHands = 0;
    }

    get bb() { return this.game.bb; }

    newHand(deck) {
      const g = this.game;
      g.startHand(deck);
      // 机器人眼中的你：按"均衡型"估计
      this.trackers = g.players.map((p) => new PT.RangeTracker(p.isHero ? 'balanced' : p.style));
      this.decisions = [];
      this.hintsUsed = 0;
      this._ctxCache = null;
      this.lastBoardLen = 0;
    }

    isHeroTurn() {
      return !this.game.handOver && this.game.toAct === this.heroSeat;
    }

    heroContext() {
      if (!this._ctxCache) this._ctxCache = PT.coach.snapshot(this, this.heroSeat);
      return this._ctxCache;
    }

    applyAction(seat, action) {
      const g = this.game;
      const street = g.street;
      const board = g.board.slice();
      let scn = null;
      if (street === 'preflop') scn = R.preflopScenario(g.actions, seat, g.players[seat].pos, g.bb);
      const rec = g.act(seat, action);
      const tr = this.trackers[seat];
      if (street === 'preflop') {
        tr.applyPreflop(scn, rec.type);
      } else if (rec.type !== 'fold') {
        tr.applyPostflop(board, street, rec.type, { facingBet: rec.facing > 0, betFrac: rec.add / Math.max(1, rec.potBefore) });
      }
      if (g.board.length !== this.lastBoardLen) {
        this.lastBoardLen = g.board.length;
        this.trackers.forEach((t) => t.removeCards(g.board));
      }
      this._ctxCache = null;
      return rec;
    }

    botStep() {
      const g = this.game;
      const seat = g.toAct;
      const p = g.players[seat];
      const decision = PT.bots.decide(g, seat, p.style, this.trackers);
      return this.applyAction(seat, decision);
    }

    heroAct(action) {
      const ctx = this.heroContext();
      const rec = this.applyAction(this.heroSeat, action);
      this.decisions.push({ ctx, action: rec, hinted: !!this._hinted });
      this._hinted = false;
      return rec;
    }

    markHint() {
      this._hinted = true;
      this.hintsUsed++;
    }

    // 手牌结束：复盘 + 统计标记 + 存档记录
    finishHand() {
      const g = this.game;
      const review = PT.coach.reviewHand(this.decisions);
      review.forEach((r, i) => { r.hinted = this.decisions[i].hinted; });
      const hero = g.players[this.heroSeat];
      const net = g.result.net[this.heroSeat] / g.bb;
      this.sessionNet += net;
      this.sessionHands++;
      const record = {
        id: Date.now().toString(36) + Math.floor(C.random() * 1e4).toString(36),
        time: Date.now(),
        heroPos: hero.pos,
        heroHole: hero.hole.slice(),
        heroClass: C.handClass(hero.hole[0], hero.hole[1]),
        board: g.board.slice(),
        net,
        players: g.players.map((p) => ({
          name: p.name, style: p.style, isHero: !!p.isHero, pos: p.pos, hole: p.hole.slice(),
          folded: p.folded, net: g.result.net[p.seat] / g.bb,
        })),
        actions: g.actions.map((a) => ({ s: a.street, seat: a.seat, t: a.type, to: a.to, add: a.add, ai: a.allIn ? 1 : 0, cards: a.cards })),
        showdown: g.result.showdown,
        hands: Object.fromEntries(Object.entries(g.result.hands).map(([k, v]) => [k, v.desc])),
        winners: g.result.pots.map((p) => ({ amount: p.amount / g.bb, winners: p.winners })),
        review,
        flags: PT.stats.handFlags(g, this.heroSeat),
      };
      return record;
    }
  }

  // 手牌文本（可复制给 AI 做深度分析）
  function handText(rec) {
    const lines = [];
    const name = (seat) => rec.players[seat].name + (rec.players[seat].isHero ? '(我)' : '');
    lines.push(`德州扑克 3人桌 现金局 盲注 0.5/1bb，起始筹码 ${rec.players.length ? '' : ''}100bb`);
    rec.players.forEach((p, i) => {
      lines.push(`${p.pos}: ${p.name}${p.isHero ? '(我)' : ''}${p.isHero ? '' : '（风格：' + (R.STYLES[p.style] ? R.STYLES[p.style].short : p.style) + '）'}`);
    });
    lines.push(`我的手牌：${rec.heroHole.map(C.cardToPretty).join(' ')}`);
    let street = '';
    for (const a of rec.actions) {
      if (a.t === 'deal') {
        lines.push(`--- ${STREET_NAMES[a.s]}：${a.cards.map(C.cardToPretty).join(' ')}`);
        continue;
      }
      if (a.s !== street && a.s === 'preflop' && !street) { lines.push('--- 翻前'); }
      street = a.s;
      lines.push(`${name(a.seat)}: ${actionText({ type: a.t, to: a.to, add: a.add, allIn: a.ai }, 100)}`);
    }
    if (rec.showdown) {
      lines.push('--- 摊牌');
      rec.players.forEach((p, i) => { if (!p.folded) lines.push(`${p.name}: ${p.hole.map(C.cardToPretty).join(' ')}（${rec.hands[i] || ''}）`); });
    }
    lines.push(`结果：我 ${rec.net >= 0 ? '+' : ''}${rec.net.toFixed(1)}bb`);
    return lines.join('\n');
  }

  PT.Session = Session;
  PT.handText = handText;
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

const { load } = require('./load');
const PT = load(['cards.js', 'evaluator.js', 'ranges.js', 'equity.js', 'rangeTracker.js', 'engine.js', 'bots.js', 'coach.js', 'stats.js', 'session.js']);
const assert = require('assert');
const C = PT.cards;
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('✓', name); } catch (e) { console.log('✗', name); console.log(e); process.exitCode = 1; }
}

// 构造牌堆：holes[seat] = 'AhAd'，board = '2c3d8h9sJd'；button 最终为 0（sb=1, bb=2）
function deckFor(holes, board) {
  const order = [];
  const h = holes.map((x) => C.parseCards(x));
  // 发牌顺序：r0: seat1, seat2, seat0; r1: seat1, seat2, seat0
  for (let r = 0; r < 2; r++) for (const s of [1, 2, 0]) order.push(h[s][r]);
  C.parseCards(board).forEach((c) => order.push(c));
  const used = new Set(order);
  const rest = C.newDeck().filter((c) => !used.has(c));
  return rest.concat(order.slice().reverse());
}
function mkGame(stacks) {
  const g = new PT.engine.Game({ players: [{ name: 'P0' }, { name: 'P1' }, { name: 'P2' }], bb: 100, startStack: 10000, resetStacks: false, button: 2 });
  if (stacks) g.players.forEach((p, i) => (p.stack = stacks[i]));
  return g;
}

test('边池：短码全下赢主池，中码赢边池', () => {
  const g = mkGame([1000, 5000, 10000]);
  g.startHand(deckFor(['AhAd', 'KhKd', '7h4c'], '2c3d8h9sJd'));
  assert.strictEqual(g.toAct, 0);
  g.act(0, { type: 'raise', to: 1000 }); // 全下 10bb
  g.act(1, { type: 'raise', to: 5000 }); // 全下 50bb
  g.act(2, { type: 'call' });
  assert(g.handOver);
  assert.deepStrictEqual(g.result.net, [2000, 3000, -5000]);
  assert.strictEqual(g.result.pots.length, 2);
});

test('不完整全下加注不重新开放加注', () => {
  const g = mkGame([10000, 10000, 1300]);
  g.startHand(deckFor(['AhAd', 'KhKd', '7h4c'], '2c3d8h9sJd'));
  g.act(0, { type: 'raise', to: 1000 });
  g.act(1, { type: 'fold' });
  g.act(2, { type: 'raise', to: 1300 }); // 全下 13bb，加注幅度不足
  assert.strictEqual(g.toAct, 0);
  const lg = g.legal(0);
  assert.strictEqual(lg.canRaise, false);
  assert.strictEqual(lg.toCall, 300);
  g.act(0, { type: 'call' });
  assert(g.handOver);
  assert.strictEqual(g.result.net[0], 1300 + 50);
});

test('最小加注 = 上次加注幅度', () => {
  const g = mkGame();
  g.startHand(deckFor(['AhAd', 'KhKd', '7h4c'], '2c3d8h9sJd'));
  g.act(0, { type: 'raise', to: 300 });
  const lg = g.legal(1);
  assert.strictEqual(lg.minTo, 500);
  g.act(1, { type: 'raise', to: 200 }); // 太小 → 自动提升到最小加注
  assert.strictEqual(g.currentBet, 500);
});

test('全部弃牌给大盲', () => {
  const g = mkGame();
  g.startHand(deckFor(['AhAd', 'KhKd', '7h4c'], '2c3d8h9sJd'));
  g.act(0, { type: 'fold' });
  g.act(1, { type: 'fold' });
  assert(g.handOver);
  assert.deepStrictEqual(g.result.net, [0, -50, 50]);
});

test('平跟后大盲有选择权；翻后小盲先行动', () => {
  const g = mkGame();
  g.startHand(deckFor(['AhAd', 'KhKd', '7h4c'], '2c3d8h9sJd'));
  g.act(0, { type: 'call' });
  g.act(1, { type: 'call' });
  assert.strictEqual(g.toAct, 2);
  assert(g.legal(2).canCheck && g.legal(2).canRaise);
  g.act(2, { type: 'check' });
  assert.strictEqual(g.street, 'flop');
  assert.strictEqual(g.toAct, 1);
});

test('平分底池', () => {
  const g = mkGame();
  g.startHand(deckFor(['AhKd', 'AcKs', '7h4c'], 'QcJdTh2s2d'));
  g.act(0, { type: 'raise', to: 300 });
  g.act(1, { type: 'call' });
  g.act(2, { type: 'fold' });
  for (const st of ['flop', 'turn', 'river']) { g.act(1, { type: 'check' }); g.act(0, { type: 'check' }); }
  assert(g.handOver);
  assert.deepStrictEqual(g.result.net, [50, 50, -100]);
});

// ---------- 教练 ----------
function heroSession(holes, board) {
  const s = new PT.Session({ heroName: '我', stackBB: 100, bots: [{ name: 'A', style: 'balanced' }, { name: 'B', style: 'balanced' }] });
  s.game.button = 2; // 下一手 button=0 → 英雄在 BTN
  s.newHand(deckFor(holes, board));
  return s;
}

test('翻前：按钮位 72o 开池应弃牌', () => {
  const s = heroSession(['7h2c', 'KhKd', '9h4c'], '2c3d8h9sJd');
  s.heroAct({ type: 'raise', to: 250 });
  const r = PT.coach.reviewHand(s.decisions)[0];
  assert.strictEqual(r.primary, 'fold');
  assert(r.tags.includes('PF_LOOSE'));
  assert(r.grade === 'mistake' || r.grade === 'blunder');
});

test('翻前：按钮位 AA 平跟 → 过于被动', () => {
  const s = heroSession(['AhAd', 'KhKd', '9h4c'], '2c3d8h9sJd');
  s.heroAct({ type: 'call' });
  const r = PT.coach.reviewHand(s.decisions)[0];
  assert.strictEqual(r.primary, 'raise');
  assert(r.tags.includes('PF_PASSIVE'));
});

test('翻前：大盲 K7o 面对按钮 2.5bb 开池应防守', () => {
  const s = new PT.Session({ heroName: '我', stackBB: 100, bots: [{ name: 'A', style: 'balanced' }, { name: 'B', style: 'balanced' }] });
  s.game.button = 0; // 下一手 button=1, sb=2, bb=0(英雄)
  s.newHand();
  const g = s.game;
  g.players[0].hole = C.parseCards('Kh7c');
  assert.strictEqual(g.players[0].pos, 'BB');
  s.applyAction(1, { type: 'raise', to: 250 });
  s.applyAction(2, { type: 'fold' });
  s.heroAct({ type: 'fold' });
  const r = PT.coach.reviewHand(s.decisions)[0];
  assert.strictEqual(r.scnKey, 'BB_VS_BTN');
  assert.strictEqual(r.primary, 'call');
  assert(r.tags.includes('PF_TIGHT'));
});

test('翻后：河牌拿空气面对满池下注应弃牌，跟注=跟注过松', () => {
  // 英雄 BTN: 6h5h，SB 弃牌，BB: AsKs；牌面 AcKd9c2s3d —— 英雄完全空气（无顺）
  const s = heroSession(['6h5h', 'QdQs', 'AsKs'], 'AcKd9c2sTd');
  s.heroAct({ type: 'raise', to: 250 });
  s.applyAction(1, { type: 'fold' });
  s.applyAction(2, { type: 'call' });
  s.applyAction(2, { type: 'check' }); s.heroAct({ type: 'bet', to: 200 }); s.applyAction(2, { type: 'call' });
  s.applyAction(2, { type: 'check' }); s.heroAct({ type: 'check' });
  s.applyAction(2, { type: 'bet', to: 900 });
  s.heroAct({ type: 'call' });
  const rv = PT.coach.reviewHand(s.decisions);
  const r = rv[rv.length - 1];
  assert.strictEqual(r.street, 'river');
  assert.strictEqual(r.primary, 'fold', JSON.stringify(r.numbers));
  assert(r.tags.includes('CALL_LOOSE') || r.tags.includes('DRAW_CHASE'));
  assert(r.evLoss > 0);
});

test('翻后：坚果面对下注应加注（价值）', () => {
  // 英雄 BTN: QhJh；牌面 AhKhTh 2c 3d → 皇家同花顺
  const s = heroSession(['QhJh', '7c7d', '9s8s'], 'AhKhTh2c3d');
  s.heroAct({ type: 'raise', to: 250 });
  s.applyAction(1, { type: 'fold' });
  s.applyAction(2, { type: 'call' });
  s.applyAction(2, { type: 'bet', to: 300 });
  s.heroAct({ type: 'call' });
  const rv = PT.coach.reviewHand(s.decisions);
  const r = rv[1];
  assert.strictEqual(r.primary, 'raise', JSON.stringify(r.numbers));
  assert(r.grade === 'ok');
});

test('翻后：顶对好踢脚无人下注 → 价值下注，过牌=错失价值', () => {
  const s = heroSession(['AhQd', '7c7d', '9s8s'], 'Ac7h2s4dKc');
  s.heroAct({ type: 'raise', to: 250 });
  s.applyAction(1, { type: 'fold' });
  s.applyAction(2, { type: 'call' });
  s.applyAction(2, { type: 'check' });
  s.heroAct({ type: 'check' });
  const r = PT.coach.reviewHand(s.decisions)[1];
  assert.strictEqual(r.primary, 'bet', JSON.stringify(r.numbers));
  assert(r.tags.includes('MISSED_VALUE'));
});

test('牌型描述', () => {
  const m = PT.equity.madeHandInfo(C.parseCards('AhQd'), C.parseCards('Ac7h2s'));
  assert(m.text.startsWith('顶对'), m.text);
  const m2 = PT.equity.madeHandInfo(C.parseCards('7c7d'), C.parseCards('Ac7h2s'));
  assert(m2.text.startsWith('暗三'), m2.text);
  const d = PT.equity.drawInfo(C.parseCards('9h8h'), C.parseCards('Tc7d2h'));
  assert(d.flushDraw === false && d.straightDraw === 2, JSON.stringify(d));
  const d2 = PT.equity.drawInfo(C.parseCards('9h8h'), C.parseCards('Th7h2c'));
  assert(d2.flushDraw && d2.straightDraw === 2 && d2.cls === 3, JSON.stringify(d2));
});

test('胜率：AA 对随机手牌约 85%', () => {
  const e = PT.equity.equity(C.parseCards('AhAd'), [], [null], 20000);
  assert(Math.abs(e - 0.852) < 0.015, e);
  const e2 = PT.equity.equity(C.parseCards('AhKh'), [], [null, null], 20000);
  assert(Math.abs(e2 - 0.509) < 0.02, e2);
});

console.log(`\n${passed} passed`);

// 模拟大量手牌：检查筹码守恒、引擎不崩溃、复盘和统计能正常生成
const { load } = require('./load');
const PT = load(['cards.js', 'evaluator.js', 'ranges.js', 'equity.js', 'rangeTracker.js', 'engine.js', 'bots.js', 'coach.js', 'stats.js', 'session.js']);
const assert = require('assert');

const N = +process.argv[2] || 300;
const styles = Object.keys(PT.ranges.STYLES);
const settings = { heroName: '我', stackBB: 100, bots: [{ name: 'A', style: 'lag' }, { name: 'B', style: 'station' }] };
const s = new PT.Session(settings);
let totalDecisions = 0, tReview = 0;
const gradeCount = {}, tagCount = {}, typeCount = {};
const hands = [];
let showdowns = 0, allins = 0;
for (let h = 0; h < N; h++) {
  // 轮换风格
  s.game.players[1].style = styles[h % styles.length];
  s.game.players[2].style = styles[(h * 7 + 3) % styles.length];
  s.newHand();
  let guard = 0;
  while (!s.game.handOver) {
    if (guard++ > 200) throw new Error('infinite loop');
    if (s.isHeroTurn()) {
      // 英雄用随机化的机器人逻辑（加入一些故意的错误）
      const g = s.game;
      let d = PT.bots.decide(g, 0, h % 3 === 0 ? 'station' : h % 3 === 1 ? 'maniac' : 'balanced', s.trackers);
      if (Math.random() < 0.1) d = { type: 'fold' };
      s.heroAct(d);
    } else s.botStep();
  }
  const g = s.game;
  const sumNet = g.result.net.reduce((a, b) => a + b, 0);
  assert.strictEqual(sumNet, 0, 'chips not conserved in hand ' + h);
  g.players.forEach((p) => assert(p.stack >= 0));
  if (g.result.showdown) showdowns++;
  if (g.actions.some((a) => a.allIn)) allins++;
  const t0 = Date.now();
  const rec = s.finishHand();
  tReview += Date.now() - t0;
  hands.push(rec);
  totalDecisions += rec.review.length;
  for (const r of rec.review) {
    gradeCount[r.grade] = (gradeCount[r.grade] || 0) + 1;
    r.tags.forEach((t) => (tagCount[t] = (tagCount[t] || 0) + 1));
    assert(r.best && r.reasons.length, 'review missing text');
  }
  rec.actions.forEach((a) => (typeCount[a.t] = (typeCount[a.t] || 0) + 1));
  JSON.stringify(rec);
}
const agg = PT.stats.aggregate(hands);
const leaks = PT.stats.leaks(hands);
console.log('hands', N, 'showdowns', showdowns, 'hands with all-in', allins);
console.log('decisions', totalDecisions, 'avg review ms/hand', (tReview / N).toFixed(1));
console.log('grades', gradeCount);
console.log('tags', tagCount);
console.log('action types', typeCount);
console.log('metrics', Object.fromEntries(Object.entries(agg.metrics).map(([k, v]) => [k, v.v == null ? null : +v.v.toFixed(1)])));
console.log('top leaks', leaks.slice(0, 4).map((l) => `${l.info.name} bad=${l.bad}/${l.opp} ev=${l.ev.toFixed(1)}`));
console.log('diagnose', PT.stats.diagnose(agg));
console.log('ALL OK');

// 生成 169 手起手牌强度排序（一次性工具）：HU 与 3 人底池对随机牌的胜率 + 可玩性修正
const PT = require('../tests/load').load(['cards.js', 'evaluator.js']);
const { makeCard, rankChar } = PT.cards;
const E = PT.evaluator;
const classes = [];
for (let a = 14; a >= 2; a--) for (let b = a; b >= 2; b--) {
  if (a === b) classes.push({ label: rankChar(a) + rankChar(b), c1: makeCard(a, 0), c2: makeCard(b, 1), pair: true, gap: 0 });
  else {
    classes.push({ label: rankChar(a) + rankChar(b) + 's', c1: makeCard(a, 0), c2: makeCard(b, 0), suited: true, gap: a - b - 1, hi: a, lo: b });
    classes.push({ label: rankChar(a) + rankChar(b) + 'o', c1: makeCard(a, 0), c2: makeCard(b, 1), suited: false, gap: a - b - 1, hi: a, lo: b });
  }
}
const N = 40000;
const deckBase = [];
function eq(c, nOpp) {
  let win = 0;
  const rest = [];
  for (let i = 0; i < 52; i++) if (i !== c.c1 && i !== c.c2) rest.push(i);
  const h = new Array(7), o = new Array(7);
  for (let it = 0; it < N; it++) {
    // partial shuffle of first 5 + 2*nOpp
    const need = 5 + 2 * nOpp;
    for (let i = 0; i < need; i++) { const j = i + Math.floor(Math.random() * (rest.length - i)); const t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
    h[0] = c.c1; h[1] = c.c2; for (let k = 0; k < 5; k++) h[k + 2] = rest[k];
    const hs = E.evaluate(h);
    let best = 0, ties = 0, lose = false;
    for (let p = 0; p < nOpp; p++) {
      o[0] = rest[5 + 2 * p]; o[1] = rest[6 + 2 * p]; for (let k = 0; k < 5; k++) o[k + 2] = rest[k];
      const os = E.evaluate(o);
      if (os > hs) { lose = true; break; }
      if (os === hs) ties++;
    }
    if (!lose) win += 1 / (ties + 1);
  }
  return win / N;
}
for (const c of classes) {
  c.eq1 = eq(c, 1); c.eq2 = eq(c, 2);
  let bonus = 0;
  if (c.suited) bonus += 0.012;
  if (!c.pair && c.gap === 0) bonus += 0.01; else if (!c.pair && c.gap === 1) bonus += 0.005;
  if (!c.pair && c.lo >= 10) bonus += 0.005;
  c.score = 0.5 * c.eq1 + 0.75 * c.eq2 + bonus;
}
classes.sort((x, y) => y.score - x.score);
console.log(JSON.stringify(classes.map(c => c.label)));
console.error(classes.map((c, i) => `${i + 1}.${c.label} ${c.eq1.toFixed(3)}/${c.eq2.toFixed(3)}`).join('  '));

// 牌的基础工具：牌用 0..51 的整数表示
// rank = (id >> 2) + 2  (2..14, 14 = A)   suit = id & 3
(function (PT) {
  'use strict';

  const RANK_CHARS = '23456789TJQKA';
  const SUIT_CHARS = 'shdc';
  const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];

  const rankOf = (c) => (c >> 2) + 2;
  const suitOf = (c) => c & 3;
  const makeCard = (rank, suit) => ((rank - 2) << 2) | suit;

  function rankChar(r) {
    return RANK_CHARS[r - 2];
  }

  function cardToString(c) {
    return rankChar(rankOf(c)) + SUIT_CHARS[suitOf(c)];
  }

  function cardToPretty(c) {
    const r = rankChar(rankOf(c));
    return (r === 'T' ? '10' : r) + SUIT_SYMBOLS[suitOf(c)];
  }

  function parseCard(s) {
    const r = RANK_CHARS.indexOf(s[0].toUpperCase());
    const su = SUIT_CHARS.indexOf(s[1].toLowerCase());
    if (r < 0 || su < 0) throw new Error('bad card ' + s);
    return makeCard(r + 2, su);
  }

  function parseCards(str) {
    const out = [];
    const clean = str.replace(/[\s,]/g, '');
    for (let i = 0; i < clean.length; i += 2) out.push(parseCard(clean.substr(i, 2)));
    return out;
  }

  // 加密级随机数（发牌用），测试中可注入可复现的随机源
  let rng = function () {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 4294967296;
    }
    return Math.random();
  };

  function setRng(fn) {
    rng = fn;
  }

  function random() {
    return rng();
  }

  function seededRng(seed) {
    // mulberry32
    let t = seed >>> 0;
    return function () {
      t = (t + 0x6d2b79f5) >>> 0;
      let x = t;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function newDeck() {
    const d = [];
    for (let i = 0; i < 52; i++) d.push(i);
    return d;
  }

  function shuffle(arr, rand) {
    const r = rand || random;
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  // 169 手牌分类标签，如 "AKs" / "QJo" / "77"
  function handClass(c1, c2) {
    let r1 = rankOf(c1), r2 = rankOf(c2);
    if (r1 < r2) { const t = r1; r1 = r2; r2 = t; }
    if (r1 === r2) return rankChar(r1) + rankChar(r2);
    return rankChar(r1) + rankChar(r2) + (suitOf(c1) === suitOf(c2) ? 's' : 'o');
  }

  PT.cards = {
    RANK_CHARS, SUIT_CHARS, SUIT_SYMBOLS,
    rankOf, suitOf, makeCard, rankChar,
    cardToString, cardToPretty, parseCard, parseCards,
    newDeck, shuffle, handClass,
    random, setRng, seededRng,
  };
})(typeof window !== 'undefined' ? (window.PT = window.PT || {}) : (globalThis.PT = globalThis.PT || {}));

// 在 Node 中加载浏览器脚本（共享 PT 命名空间）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(files) {
  const ctx = { console, Math, Date, JSON, crypto: globalThis.crypto, setTimeout, clearTimeout };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of files) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  return ctx.PT;
}
module.exports = { load };

// 按缓存清单里所有文件的内容计算哈希，写进 sw.js 的 VERSION。
// 同时检查 js/ 和 css/ 下的每个文件都在清单里，漏了就报错。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const SW = path.join(ROOT, 'sw.js');

function stamp() {
  let src = fs.readFileSync(SW, 'utf8');
  const list = src.match(/const ASSETS = \[([\s\S]*?)\];/);
  if (!list) throw new Error('sw.js 里找不到 ASSETS 清单');
  const assets = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const files = assets.map((a) => (a === './' ? 'index.html' : a));
  for (const dir of ['js', 'css']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      if (!files.includes(`${dir}/${f}`)) throw new Error(`sw.js 的 ASSETS 缺少 ${dir}/${f}`);
    }
  }
  const h = crypto.createHash('sha1');
  for (const f of [...new Set(files)]) {
    h.update(f);
    h.update(fs.readFileSync(path.join(ROOT, f)));
  }
  const version = h.digest('hex').slice(0, 10);
  const next = src.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`);
  if (next !== src) fs.writeFileSync(SW, next);
  return version;
}

module.exports = { stamp };
if (require.main === module) console.log('sw.js VERSION =', stamp());

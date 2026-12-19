// Loads pdf.js (legacy build) + src modules into globalThis for Node tests.
// Usage: const CC = require('./test/node_env.cjs')(['core.js','banks.js'])
// 'banks.js' stands for the card statement parsers: the registry plus every card_<id>.js, in build.py's order.
const path = require('path');
// one list: read build.py's ORDER rather than keep a copy here
const ORDER = /ORDER = \[([^\]]*)\]/.exec(require('fs').readFileSync(path.join(__dirname, '../build.py'), 'utf8'))[1].match(/[\w.]+\.js/g);
const CARDS = ORDER.filter((m) => m === 'banks.js' || /^card_\w+\.js$/.test(m));
module.exports = (mods) => {
  if (!globalThis.pdfjsLib) {
    const w = console.warn; console.warn = () => {};
    globalThis.pdfjsLib = require(path.join(__dirname, '../vendor/pkg/pdfjs-dist-3.11.174/package/legacy/build/pdf.js'));
    console.warn = w;
  }
  for (const m of mods.flatMap((x) => (x === 'banks.js' ? CARDS : [x]))) require(path.join(__dirname, '../src', m));
  return globalThis.CC;
};

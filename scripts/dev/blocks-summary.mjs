// One line per run of a saved blocks bench: the sizes of the descriptive and inferential blocks,
// and how many variables were left out of every block.
//   node scripts/dev/blocks-summary.mjs blocks2.txt
import fs from 'fs';
const t = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/);
let kase = '', run = null; const out = [];
for (const l of t) {
  const c = l.match(/^(\w+)  \(/); if (c) { kase = c[1]; continue; }
  const r = l.match(/^--- .* #(\d+) .*US\$ ([\d.]+)/); if (r) { run = { kase, n: r[1], cost: +r[2], d: [], i: [], idle: '' }; out.push(run); continue; }
  const b = l.match(/^  \[(\w+)\].*\((\d+) variaveis\)/); if (b && run) { (b[1] === 'INFERENCIAL' ? run.i : run.d).push(+b[2]); continue; }
  const id = l.match(/^  \((\d+) variavel/); if (id && run) run.idle = id[1];
}
let tot = 0;
for (const r of out) { tot += r.cost; console.log(r.kase.padEnd(8), '#' + r.n, 'desc', JSON.stringify(r.d).padEnd(16), 'inf', JSON.stringify(r.i).padEnd(14), 'fora', r.idle); }
console.log('custo total US$', tot.toFixed(3));

import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { createHash } from 'crypto';

// Read version from package.json for consistency
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = pkg.version || '0.0.0';
mkdirSync('dist', { recursive: true });
mkdirSync('bubble-html', { recursive: true });

// 1) bundle IIFE que expõe window.Statz
await build({
  entryPoints: ['index.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  charset: 'utf8',           // keep non-ASCII characters unescaped
  legalComments: 'none',     // strip license/comments
  sourcemap: false,
  // Stop esbuild rewriting 'a\nb' into a template literal holding a REAL newline. It does that to
  // save one character, and the flattening below then deletes every newline — which silently eats
  // the CONTENT of any multi-line string. `table_tsv` was the first such string here, and reached
  // the model as "Variável\tDescriçãoSexoa\t1": every row run together, a table nothing can read.
  // Without template literals the escape stays an escape and survives.
  supported: { 'template-literal': false },
  outfile: 'dist/statz-core.js'
});

// 2) versionar com hash para cache-busting
const built = readFileSync('dist/statz-core.js', 'utf8');
// Extra safety for inline usage: escape </script>, collapse newlines, and trim spaces between HTML tags in strings
const code = built
  .replace(/<\//g, '<\\/')
  .replace(/[\n\r]+/g, '')
  .replace(/>\s+</g, '><');

// Flattening is only safe while no whitespace is CONTENT, and the failure when it is not is
// invisible: the bundle still parses, still runs, and quietly ships a different string. So both
// bundles are run against the same input and compared, rather than trusting the option above to
// keep holding through a future esbuild or a changed target.
assertFlatteningLostNothing(built, code);

const hash = createHash('sha256').update(code).digest('hex').slice(0, 8);
const outFile = `dist/statz-core.v${version}.${hash}.js`;
writeFileSync(outFile, code);

// 3) gerar saída HTML inline (para colar no Bubble free)
const htmlOut = `<!-- statz bundle (v${version}, ${hash}) --><script>${code};(function(){try{var ns=(window.Statz||window.Utils);if(ns&&(ns.initDeps||(ns.loadDeps&&ns.loadStdlibStats))){var p=ns.initDeps?ns.initDeps():ns.loadDeps().then(function(){return ns.loadStdlibStats()});p.then(function(){try{console.log('Stat-z ready:',(ns.health?ns.health():{}))}catch(e){}}).catch(console.error)}else{console.warn('Stat-z: loader functions not found')}}catch(e){console.error(e)}})();</script>`;
writeFileSync('bubble-html/statz-bundle.html', htmlOut);

console.log('Build OK:', outFile, 'and bubble-html/statz-bundle.html');

/**
 * Run both bundles and fail the build if they no longer behave the same.
 *
 * Comparing rendered output rather than scanning for newlines: what matters is not whether a
 * newline survived, but whether the flattened bundle still produces the same values. That catches
 * the whole class — `>\s+<` eats spaces inside strings too — instead of the one string that
 * happened to expose it.
 *
 * `table_tsv` is the probe because it is the longest multi-line string the bundle builds, and the
 * one whose corruption is hardest to see downstream: a table with its rows run together still looks
 * like text, and a model asked to describe it will describe something.
 */
function assertFlatteningLostNothing(built, flattened) {
  const load = (src) => {
    const w = {};
    // eslint-disable-next-line no-new-func
    new Function('window', 'self', src)(w, w);
    return w.Statz;
  };
  const probe = {
    lang: 'pt_br',
    analysis: [{
      predictor: 'Sexo',
      table: {
        columns: ['Variável', 'Descrição'],
        rows: [{ 'Variável': 'a', 'Descrição': '1' }],
        lang: 'pt_br',
        summary: { total: 9, total_is_full: true }
      }
    }]
  };
  const before = load(built).buildDescribePayload(probe, { title: 'T' });
  const after = load(flattened).buildDescribePayload(probe, { title: 'T' });
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error(
      'Flattening the bundle changed a string constant.\n' +
      '  expected table_tsv: ' + JSON.stringify(before && before.table_tsv) + '\n' +
      '  got:                ' + JSON.stringify(after && after.table_tsv) + '\n' +
      'Whitespace inside a string was deleted. See the `supported` option in this file.'
    );
  }
}


// The practice spreadsheet of the help (dev-docs/HELP_SYSTEM.md, stage 2). Its rows are generated
// with a fixed seed, and each method topic's example must make the core run THAT test: the t-test
// example lands on t and not on Mann-Whitney. A change to the data, or to the routing, that moves an
// example fails here rather than in a help topic that names the wrong test.

import test from "node:test";
import assert from "node:assert/strict";
import helpTopics from "../json/help_topics.js";
import {
  PRACTICE_COLUMNS, PRACTICE_EXAMPLES, PRACTICE_LANGS, PRACTICE_ROWS, PRACTICE_SEED,
  buildPracticeRows, practiceTable
} from "../scripts/dev/practice-data.mjs";
import { practiceDatabase, runPracticeExample } from "../scripts/dev/practice-run.mjs";

const { HELP_TOPICS, getAvailableHelpTopics } = helpTopics;
const LANGS = Object.keys(PRACTICE_LANGS);

const TYPES = {
  id: 'n', group: 'q', sex: 'q', age: 'n', income: 'q', area: 'q', conditions: 'l',
  sbp1: 'n', sbp2: 'n', sbp3: 'n', walk1: 'q', walk2: 'q', walk3: 'q', minutes: 'n', park: 'n',
  adverse: 'q'
};

test("practice data: every help topic has an example (HELP_SYSTEM.md, stage 5)", () => {
  const needed = Object.keys(HELP_TOPICS).sort();
  assert.deepEqual(Object.keys(PRACTICE_EXAMPLES).sort(), needed);
  for (const [id, ex] of Object.entries(PRACTICE_EXAMPLES)) {
    for (const key of [...ex.predictors, ...ex.responses]) {
      assert.ok(PRACTICE_COLUMNS.includes(key), `${id}: unknown column ${key}`);
    }
  }
});

test("practice data: the same seed gives the same rows, and the languages share the numbers", () => {
  const rows = buildPracticeRows();
  assert.equal(rows.length, PRACTICE_ROWS);
  assert.deepEqual(buildPracticeRows(PRACTICE_SEED), rows);
  const tables = LANGS.map((lang) => practiceTable(lang, rows));
  const numeric = PRACTICE_COLUMNS.map((k, i) => (TYPES[k] === 'n' ? i : -1)).filter((i) => i >= 0);
  for (const t of tables) {
    assert.equal(t.header.length, PRACTICE_COLUMNS.length);
    assert.equal(new Set(t.header).size, t.header.length, 'column names must be unique');
    for (const i of numeric) {
      assert.deepEqual(t.cells.map((r) => r[i]), tables[0].cells.map((r) => r[i]));
    }
  }
});

test("practice data: the walking answer agrees with the minutes, row by row", () => {
  for (const r of buildPracticeRows()) {
    if (r.minutes === null) { assert.equal(r.walk3, null); continue; }
    assert.equal(r.walk3 === 0, r.minutes >= 150, `row ${r.id}`);
  }
});

for (const lang of LANGS) {
  test(`practice data (${lang}): the import infers every column's type, the list included`, () => {
    const db = practiceDatabase(lang);
    assert.deepEqual(db.columns.map((c) => c.col_type), PRACTICE_COLUMNS.map((k) => TYPES[k]));
  });

  test(`practice data (${lang}): each example runs its topic's test and offers its topic`, () => {
    const database = practiceDatabase(lang);
    for (const [id, ex] of Object.entries(PRACTICE_EXAMPLES)) {
      const { result, flags, testKeys } = runPracticeExample(id, lang, { database });
      // A descriptive table runs no test.
      assert.deepEqual(testKeys, ex.testKey ? [ex.testKey] : [], `${id} ran ${testKeys.join(',')}`);
      if (ex.flag) assert.ok(flags.includes(ex.flag), `${id}: no ${ex.flag} in ${flags.join(',')}`);
      // The options as the analysis ran with them: the defaults (residuals on) and the example's.
      const options = globalThis.Statz.getDefaultAnalysisOptions({ lang, mode: 'table', ...(ex.options || {}) });
      const offered = getAvailableHelpTopics(flags, result, options).map((t) => t.id);
      assert.ok(offered.includes(id), `${id} is not offered: ${offered.join(',')}`);
    }
  });
}

test("practice data: every method's example but Fisher's is significant, so the topic has a result to read", () => {
  const database = practiceDatabase('en_us');
  const methods = Object.keys(PRACTICE_EXAMPLES)
    .filter((id) => ['method', 'posthoc'].includes(HELP_TOPICS[id].category));
  assert.equal(methods.length, 17);
  for (const id of methods) {
    if (id === 'fisherExact') continue;
    const p = runPracticeExample(id, 'en_us', { database }).result.analysis[0].table.p_value;
    assert.ok(p < 0.05, `${id}: p = ${p}`);
  }
});

// ---------------------------------------------------------------------------
// The .xlsx files (the import takes only .xlsx).
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { columnLetter, readXlsxParts, writeXlsx } from "../scripts/dev/xlsx.mjs";
import { practiceXlsx } from "../scripts/dev/practice-data.mjs";

const decodeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&');

/** The sheet's cells back as a grid, through the shared strings. */
async function readGrid(buf) {
  const parts = await readXlsxParts(buf);
  const strings = [...parts.get('xl/sharedStrings.xml').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
    .map((m) => decodeXml(m[1]));
  const grid = [];
  for (const row of parts.get('xl/worksheets/sheet1.xml').matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)) {
    const line = [];
    for (const c of row[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*)><v>([^<]*)<\/v><\/c>/g)) {
      const col = [...c[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      line[col] = c[2].includes('t="s"') ? strings[Number(c[3])] : Number(c[3]);
    }
    grid[Number(row[1]) - 1] = line;
  }
  return { parts, grid };
}

test("xlsx: column letters past Z", () => {
  assert.deepEqual([0, 15, 25, 26, 27, 51, 52, 701, 702].map(columnLetter),
    ['A', 'P', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
});

test("xlsx: text is escaped, numbers stay numbers, empty cells are left out", async () => {
  const buf = writeXlsx({ sheetName: 'A & B', header: ['x <1>', 'y'], cells: [[1.5, null], ['"q"', 2]] });
  const { parts, grid } = await readGrid(buf);
  assert.deepEqual(grid, [['x <1>', 'y'], [1.5], ['"q"', 2]]);
  assert.match(parts.get('xl/workbook.xml'), /name="A &amp; B"/);
  assert.ok(!parts.get('xl/worksheets/sheet1.xml').includes('<c r="B2"'), 'an empty cell is no cell');
});

for (const lang of LANGS) {
  test(`practice xlsx (${lang}): holds exactly the table, and is the same bytes every build`, async () => {
    const buf = practiceXlsx(lang);
    const { header, cells } = practiceTable(lang);
    const { parts, grid } = await readGrid(buf);
    const expected = [header, ...cells].map((line) => {
      const out = [];
      line.forEach((v, k) => { if (v !== null) out[k] = v; });
      return out;
    });
    assert.deepEqual(grid, expected);
    assert.match(parts.get('xl/workbook.xml'), new RegExp(`name="${PRACTICE_LANGS[lang].sheet}"`));
    assert.ok(buf.equals(practiceXlsx(lang)), 'the output must be deterministic');
  });
}

test("practice xlsx: the files in dev-docs/help are the generator's current output", () => {
  // The files uploaded to Bubble's storage are copies of these. When the core is checked out
  // without dev-docs alongside, there is nothing to compare.
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../../dev-docs/help');
  for (const lang of LANGS) {
    const file = join(dir, PRACTICE_LANGS[lang].file);
    if (!existsSync(file)) continue;
    assert.ok(readFileSync(file).equals(practiceXlsx(lang)),
      `${PRACTICE_LANGS[lang].file} is stale: run node scripts/dev/practice-data.mjs and upload it again`);
  }
});

// ---------------------------------------------------------------------------
// The examples as the help shows them (HELP_SYSTEM.md, stage 3).
// ---------------------------------------------------------------------------

import { practiceExampleView } from "../scripts/dev/practice-run.mjs";

test("practice examples: a group comparison puts the factor in the response, as the app names it", () => {
  // Response = the table's columns, predictor = its rows. Read backwards, the help would teach the
  // reader to pick Group as the predictor, the opposite of Panel_manage_variables.
  const FACTORS = ['group', 'income', 'area'];
  for (const [id, ex] of Object.entries(PRACTICE_EXAMPLES)) {
    for (const key of ex.predictors) assert.ok(!FACTORS.includes(key), id + ': ' + key + ' is a factor, so a response');
  }
  assert.deepEqual(PRACTICE_EXAMPLES.tStudent.responses, ['group']);
});

for (const lang of LANGS) {
  test(`practice examples (${lang}): each view names its columns and carries the Element's table`, () => {
    const labels = practiceTable(lang).header;
    for (const id of Object.keys(PRACTICE_EXAMPLES)) {
      const view = practiceExampleView(id, lang);
      const ex = PRACTICE_EXAMPLES[id];
      assert.deepEqual(view.predictors, ex.predictors.map((k) => labels[PRACTICE_COLUMNS.indexOf(k)]));
      assert.deepEqual(view.responses, ex.responses.map((k) => labels[PRACTICE_COLUMNS.indexOf(k)]));
      assert.match(view.table, /^<table><thead>/, id);
      // A descriptive table has no test to name; the counts' footer says what the % are of.
      if (ex.testKey) assert.match(view.table, /<tfoot>/, id + ': the footer names the test');
      assert.ok(!/undefined|NaN/.test(view.table), id + ': ' + view.table);
    }
    // The bold row names the measured variable, now that it is the predictor.
    assert.ok(practiceExampleView('tStudent', lang).table.includes('<b>' + labels[PRACTICE_COLUMNS.indexOf('sbp3')] + '</b>'));
  });
}

// ---------------------------------------------------------------------------
// The examples of the concepts and summaries (HELP_SYSTEM.md, stage 5).
// ---------------------------------------------------------------------------

import { PRACTICE_SAME_AS } from "../scripts/dev/practice-data.mjs";
import { translate } from "../i18n/index.js";

/** The table's body rows as arrays of cell texts, tags stripped. */
const rowsOf = (html) => [...html.replace(/<tfoot>[\s\S]*$/, '').matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
  .map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => c[1].replace(/<[^>]+>/g, '')));

test("stage 5: a concept read in a method's table runs exactly that method's example", () => {
  assert.equal(Object.keys(PRACTICE_SAME_AS).length, 8);
  for (const [id, method] of Object.entries(PRACTICE_SAME_AS)) {
    assert.ok(['method'].includes(HELP_TOPICS[method]?.category), id + ': ' + method + ' is no method');
    const { sameAs, ...ex } = PRACTICE_EXAMPLES[id];
    assert.equal(sameAs, method);
    assert.deepEqual(ex, PRACTICE_EXAMPLES[method], id + ' drifted from ' + method);
    for (const lang of LANGS) {
      const view = practiceExampleView(id, lang);
      assert.equal(view.sameAs, method);
      assert.equal(view.table, practiceExampleView(method, lang).table);
    }
  }
  // The methods and the post-hoc topics have their own table: no link.
  for (const id of ['tStudent', 'anova', 'tukey', 'dunn', 'meanSd', 'effectSize']) {
    assert.equal(practiceExampleView(id, 'en_us').sameAs, null, id);
  }
});

for (const lang of LANGS) {
  test(`stage 5 (${lang}): each own table shows what its concept is about`, () => {
    const labels = practiceTable(lang).header;
    const label = (k) => labels[PRACTICE_COLUMNS.indexOf(k)];
    const T = (key) => translate(key, lang);
    const view = (id) => practiceExampleView(id, lang);
    const noP = (id) => assert.ok(!view(id).table.includes(T('table.columns.pValue')), id + ' shows a p-value');

    // Mean ± SD: a descriptive table, both variables, each with its n.
    noP('meanSd');
    const mean = rowsOf(view('meanSd').table);
    for (const k of ['age', 'sbp1']) assert.ok(mean.some((r) => r[0] === label(k)), k);
    assert.equal(mean.filter((r) => r[0] === T('stats.labels.mean_sd')).length, 2);
    assert.equal(mean.filter((r) => r[0] === T('stats.labels.n')).length, 2);

    // Median ± IQR, then Mean ± SD right below it, apart on the skewed minutes; the missing answer.
    noP('medianIqr');
    const median = rowsOf(view('medianIqr').table);
    const at = median.findIndex((r) => r[0] === T('stats.labels.median_iqr'));
    assert.ok(at > 0, 'no Median ± IQR row');
    assert.equal(median[at + 1][0], T('stats.labels.mean_sd'));
    const centre = (cell) => Number(cell.split('±')[0].trim().replace(',', '.'));
    assert.ok(centre(median[at + 1][1]) > centre(median[at][1]) * 1.3, 'the mean must sit well above the median');
    assert.deepEqual(median.find((r) => r[0] === T('stats.labels.n_missing')).slice(1), ['1']);

    // Frequencies: counts and %, the one missing answer on a row of its own, no p.
    noP('frequencyPercent');
    const freq = rowsOf(view('frequencyPercent').table).slice(2);
    assert.equal(freq.length, 3);
    for (const r of freq) assert.match(r[1], /^\d+ \(\d+[.,]\d%\)$/);
    assert.equal(freq[2][0], T('table.missing'));
    assert.match(freq[2][1], /^1 /);

    // Effect size: the 2×2 table with its odds ratio and interval, the reference on the first row.
    const effect = view('effectSize').table;
    assert.ok(effect.includes('<th>' + T('table.columns.oddsRatio') + '</th>'), effect.slice(0, 200));
    const effectRows = rowsOf(effect).slice(2);
    assert.equal(effectRows.length, 2);
    assert.match(effectRows[1][3], /^\d+[.,]\d+$/);
    assert.match(effectRows[1][4], /^\d+[.,]\d+–\d+[.,]\d+$/);
    assert.ok(!rowsOf(view('chiSquare').table)[0].includes(T('table.columns.oddsRatio')), 'the chi-square example has no OR');

    // List expansion: one block per condition, each a yes/no pair.
    const list = rowsOf(view('listExpansion').table);
    const blocks = list.filter((r) => r[0].startsWith(label('conditions') + ': '));
    assert.deepEqual(blocks.map((r) => r[0].slice(label('conditions').length + 2)).sort(),
      [...PRACTICE_LANGS[lang].conditions].sort());
  });
}

test("stage 5: the numeric examples show the group sizes, and the rank tests the median then the mean", () => {
  for (const [id, ex] of Object.entries(PRACTICE_EXAMPLES)) {
    const stats = ex.options?.stat_options_by_group || ex.options?.stat_options_numeric;
    if (!stats) continue;
    assert.equal(stats[stats.length - 1], 'n', id + ': n comes last');
  }
  for (const id of ['mannWhitney', 'kruskalWallis', 'dunn', 'wilcoxonSigned', 'friedman', 'normality']) {
    assert.deepEqual(PRACTICE_EXAMPLES[id].options.stat_options_by_group, ['median_iqr', 'mean_sd', 'n'], id);
  }
  for (const id of ['tStudent', 'anova', 'welchAnova', 'pairedT', 'tukey', 'gamesHowell']) {
    assert.deepEqual(PRACTICE_EXAMPLES[id].options.stat_options_by_group, ['mean_sd', 'n'], id);
  }
  const rows = rowsOf(practiceExampleView('mannWhitney', 'en_us').table).map((r) => r[0]);
  assert.deepEqual(rows.slice(2), ['Median ± IQR', 'Mean ± SD', 'n']);
});

// ---------------------------------------------------------------------------
// "Include missing" off (2026-12-14): the missing row hidden, the percentages are of the valid
// records and the footer says so, in the table, the list and the chart.
// ---------------------------------------------------------------------------

import { chart_q } from "../json/charts/q.js";
import { chart_l } from "../json/charts/l.js";

for (const lang of LANGS) {
  test(`include missing off (${lang}): the percentages are of the valid records, and the footer says so`, () => {
    const T = (key) => translate(key, lang);
    const on = runPracticeExample('frequencyPercent', lang).result;
    const off = runPracticeExample('frequencyPercent', lang, { options: { include_missing: false } }).result;
    const html = (r) => globalThis.Statz.exportCombinedAsHTML(globalThis.Statz.combineAnalysisAsSingleTable(r));
    // On: three rows over the 36 records, the old note.
    assert.ok(html(on).includes(T('table.legends.percentTotalFull')));
    assert.ok(!html(on).includes(T('table.legends.percentTotalValid')));
    // Off: two rows over the 35 who answered, adding up to 100%, and the new note only.
    const rows = rowsOf(html(off)).slice(2);
    assert.equal(rows.length, 2);
    const pct = rows.map((r) => Number(r[1].match(/\(([\d.,]+)%\)/)[1].replace(',', '.')));
    assert.ok(Math.abs(pct[0] + pct[1] - 100) < 0.15, pct.join(' + '));
    assert.ok(!html(off).includes(T('table.legends.percentTotalFull')), 'the note that names the missing goes');
    assert.ok(html(off).includes(T('table.legends.percentTotalValid')));
    assert.equal(off.analysis[0].table.summary.total, 35);
    assert.equal(off.analysis[0].table.summary.total_is_full, false);
  });
}

test("include missing off: a list's percentages and the bar charts' follow the valid records too", () => {
  const values = ['a;b', 'a', null, ''];
  const list = globalThis.Statz.summarize_l(values, ';', null, { lang: 'en_us', include_missing: false });
  assert.deepEqual(list.rows.map((r) => r.Description), ['2 (100.0%)', '1 (50.0%)']);
  assert.deepEqual(list.summary, { total: 2, total_is_full: false });
  const kept = globalThis.Statz.summarize_l(values, ';', null, { lang: 'en_us' });
  assert.deepEqual(kept.rows.map((r) => r.Description), ['2 (50.0%)', '1 (25.0%)', '2 (50.0%)']);
  const pctOf = (spec) => spec.spec.data[0].text.join(' ');
  const opts = { lang: 'en_us' };
  assert.match(pctOf(chart_q(['x', 'y', null, null], { ...opts, include_missing: false })), /50/);
  assert.doesNotMatch(pctOf(chart_q(['x', 'y', null, null], { ...opts, include_missing: false })), /25/);
  assert.match(pctOf(chart_q(['x', 'y', null, null], opts)), /25/);
  assert.doesNotMatch(pctOf(chart_l(values, ';', { ...opts, include_missing: false })), /25/);
});

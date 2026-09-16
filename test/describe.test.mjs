import test from "node:test";
import assert from "node:assert/strict";
import { Statz } from "../index.js";
import describe from "../json/describe.js";
import { parseFixture } from "../scripts/dev/load-fixture.mjs";
import statistics from "./helpers/stdlib_stats.mjs";
import jStat from "jstat";
import * as simpleStatistics from "simple-statistics";

globalThis.Statz = Statz;
Statz.stdlibStats = statistics;
Statz.jStat = jStat;
Statz.simpleStatistics = simpleStatistics;

const { buildDescribePayload } = describe;

const { parsed } = parseFixture();
const col = (hash) => Statz.getColumnValues(parsed, hash);
const sex = col("col_sex_hash");
const outcome = col("col_outcome_hash");
const score = col("col_score_hash");
const biomarker = col("col_biomarker_hash");
const clinics = col("col_clinics_hash");
const dbs = { db: { columns: [sex.column, outcome.column, score.column, biomarker.column, clinics.column] } };

const sig = (c, label, role) => JSON.stringify({
  database_id: "db", col_hash: c.column.col_hash, col_var_index: null, col_label: label, role
});
const run = (preds, resps, over = {}) => Statz.runAnalysis(
  preds.map(([c, l]) => sig(c, l, "predictor")),
  resps.map(([c, l]) => sig(c, l, "response")),
  dbs,
  { lang: "pt_br", mode: "table", ...over }
);

const N_BY_Q = run([[score, "Escore"]], [[sex, "Sexo"]]);          // group comparison
const Q_BY_Q = run([[outcome, "Desfecho"]], [[sex, "Sexo"]]);      // contingency
const Q_ALONE = run([[sex, "Sexo"]], []);                          // descriptive, no test
const L_BY_Q = run([[clinics, "Clínica"]], [[sex, "Sexo"]]);       // list expansion, many entries

// ---------------------------------------------------------------------------
// What is describable at all
// ---------------------------------------------------------------------------

test("an element with no analysis has nothing to describe", () => {
  assert.equal(buildDescribePayload(null), null);
  assert.equal(buildDescribePayload({}), null);
  assert.equal(buildDescribePayload({ analysis: [] }), null);
});

test("an element whose every entry is a rejection warning returns null, not an empty payload", () => {
  // Paired analysis with a single moment: the driver rejects it and the entry carries only a
  // warning — no columns, no rows, no p. There is no finding to describe, and `null` is what tells
  // the caller to disable the button instead of sending a table that says nothing.
  const rejected = run([], [[score, "Escore"]]);
  assert.ok(rejected.result.analysis.every((e) => e.table?.warning), "expected a warning-only result");
  assert.equal(buildDescribePayload(rejected.result), null);
});

test("a chart element whose every entry is a rejection warning returns null too", () => {
  // The gate is "is there a figure", not "is the mode chart": an element can be in chart mode and
  // have nothing plotted, and then there is no figure to introduce.
  const rejected = run([], [[score, "Escore"]], { mode: "chart" }).result;
  assert.ok(rejected.analysis.every((e) => !e.chart), "expected no figures");
  assert.equal(buildDescribePayload(rejected), null);
});

// ---------------------------------------------------------------------------
// Chart mode: an introductory sentence, and nothing that contradicts the figure
// ---------------------------------------------------------------------------

const asChart = (preds, resps, over = {}) => run(preds, resps, { mode: "chart", ...over }).result;

test("a chart payload carries the figure's kind and labels — and no numbers at all", () => {
  // The whole point of the shape. A figure answers to controls the table does not (box vs points,
  // median vs mean, counts vs percentages), so any statistic in the prose risks contradicting what
  // the reader is looking at. Asserting the EXACT key sets is what keeps a number from being added
  // later without this decision being revisited.
  const payload = buildDescribePayload(asChart([[score, "Escore"]], [[sex, "Sexo"]]), { title: "T" });
  assert.equal(payload.shape, "chart");
  assert.deepEqual(Object.keys(payload).sort(),
    ["charts", "footer", "hash", "lang", "shape", "title", "truncated", "version"]);
  assert.deepEqual(payload.charts, [{
    kind: "individual_values_grouped",
    predictor: "Escore", response: "Sexo",
    predictor_type: "n", response_type: "q"
  }]);
  // Belt and braces against a future field: nothing in the payload may carry a statistic.
  for (const key of ["facts", "table_tsv", "alpha", "p", "significant", "n", "total"]) {
    assert.ok(!(key in payload), `${key} must not reach a chart payload`);
  }
});

test("the same analysis as a Table and as a Graph describe differently, on purpose", () => {
  // This revokes an earlier contract. The payloads were once required to be IDENTICAL, the caller
  // re-running a Graph in table mode to obtain one. That manufactured a p-value for a figure that
  // prints no test, no legend and no footnote symbol to tie it to — a claim the reader cannot
  // check on the page in front of them. The two are now deliberately different documents.
  const table = buildDescribePayload(run([[score, "Escore"]], [[sex, "Sexo"]]).result, { title: "T" });
  const chart = buildDescribePayload(asChart([[score, "Escore"]], [[sex, "Sexo"]]), { title: "T" });
  assert.equal(table.shape, "single");
  assert.equal(chart.shape, "chart");
  assert.ok(typeof table.facts.entries[0].p === "string", "the table payload does carry the p-value");
  assert.notEqual(table.hash, chart.hash);
});

test("percent_by reaches a cross-tab figure, because it decides which variable groups the bars", () => {
  // Without it, "the distribution of outcome across sexes" and "the distribution of sexes within
  // each outcome" are two different sentences about one figure, and nothing else distinguishes
  // them: chart mode records the grouping only as trace names and axis categories.
  const build = (percent_by) => buildDescribePayload(
    asChart([[outcome, "Desfecho"]], [[sex, "Sexo"]], { percent_by }), { title: "T" });
  assert.equal(build("col").percent_by, "col");
  assert.equal(build("row").percent_by, "row", "a non-default value proves the option is read");
  assert.equal(build("total").percent_by, "total");
  // And it moves the hash: re-grouping the bars invalidates the sentence about them, which is what
  // marks a stored paragraph stale.
  assert.notEqual(build("col").hash, build("row").hash);

  // Absent where the option is inert. An inert field is not neutral — it is one more thing in the
  // payload for the prose to reach for.
  const numeric = buildDescribePayload(asChart([[score, "Escore"]], [[sex, "Sexo"]]), { title: "T" });
  assert.equal(numeric.charts[0].kind, "individual_values_grouped");
  assert.ok(!("percent_by" in numeric), "not a cross-tab figure");
});

test("a figure with no response omits the key rather than sending it null", () => {
  // Same lesson as the descriptive table payload, where `test_key: null` was read as a subject and
  // written about. An absent `response` cannot become "no response variable was analysed", which
  // is a remark about the design rather than a description of the figure.
  const payload = buildDescribePayload(asChart([[sex, "Sexo"], [outcome, "Desfecho"]], []), { title: "T" });
  assert.equal(payload.charts.length, 2, "Profile A multi-entry: one figure per predictor");
  assert.deepEqual(payload.charts, [
    { kind: "bar", predictor: "Sexo", predictor_type: "q" },
    { kind: "bar", predictor: "Desfecho", predictor_type: "q" }
  ]);
  for (const chart of payload.charts) {
    assert.ok(!("response" in chart) && !("response_type" in chart), "omitted, not null");
  }
});

test("a list expansion is marked as one, and the cap reports what it dropped", () => {
  // Taken from the flags, not the entry count: three predictors and one three-item list produce the
  // same count and want opposite sentences — "for each clinic reported" against an enumeration.
  const result = asChart([[clinics, "Clínica"]], [[sex, "Sexo"]]);
  const flags = run([[clinics, "Clínica"]], [[sex, "Sexo"]], { mode: "chart" }).flags;
  assert.ok(result.analysis.length > 3, "expected a fan-out");

  const full = buildDescribePayload(result, { title: "T", flags });
  assert.equal(full.list_expanded, true);
  assert.equal(full.truncated, null);
  assert.ok(full.charts.every((c) => c.kind === "grouped_bar"));

  const capped = buildDescribePayload(result, { title: "T", flags, maxEntries: 3 });
  assert.equal(capped.charts.length, 3);
  assert.deepEqual(capped.truncated, { kept: 3, total: result.analysis.length });

  // Without the flags there is no way to tell the two apart, so the mark stays off rather than
  // being guessed from the count.
  assert.ok(!("list_expanded" in buildDescribePayload(result, { title: "T" })));
});

test("a Likert figure is one entry with the items joined, and the payload takes it as it comes", () => {
  // The one chart shape with no table counterpart: the dispatcher short-circuits several q
  // predictors into a single stacked figure, so the entry count differs from the same analysis as
  // a table. Found by comparing the two modes; it is why the re-run contract could never have held.
  const LEVELS = ["Discordo", "Neutro", "Concordo"];
  const mk = (label, hash, seed) => Statz.makeColumn(
    Array.from({ length: 60 }, (_, i) => LEVELS[(i * seed + seed) % 3]),
    { col_type: "q", col_sep: "", col_name: hash, col_label: label, col_hash: hash,
      includeBaseVariant: false, meta: { replacements: [], processing: {} } }
  );
  const items = [mk("Item A", "h1", 1), mk("Item B", "h2", 2), mk("Item C", "h3", 5)];
  const likertDbs = { db: { columns: items } };
  const preds = items.map((c) => JSON.stringify({
    database_id: "db", col_hash: c.col_hash, col_var_index: null, col_label: c.col_label, role: "predictor"
  }));
  const opts = { lang: "pt_br", mode: "chart", chart_likert_enabled: true };
  const result = Statz.runAnalysis(preds, [], likertDbs, opts).result;

  const payload = buildDescribePayload(result, { title: "T" });
  assert.deepEqual(payload.charts, [
    { kind: "likert", predictor: "Item A / Item B / Item C", predictor_type: "q" }
  ]);
  assert.ok(!("percent_by" in payload), "a Likert figure is normalised per item, not by an option");

  // Same columns without the opt-in: three separate bars. The payload follows the figures.
  const separate = Statz.runAnalysis(preds, [], likertDbs, { ...opts, chart_likert_enabled: false }).result;
  assert.equal(buildDescribePayload(separate, { title: "T" }).charts.length, 3);
});

// ---------------------------------------------------------------------------
// The facts block
// ---------------------------------------------------------------------------

test("significance is computed from the raw p, not read from the printed one", () => {
  // The reason this module exists. Both p-values print as "0,050" at three decimals, and they fall
  // on opposite sides of alpha. A model reading the cell cannot tell them apart; the facts can.
  const table = (p) => ({
    analysis: [{ predictor: "Sexo", table: {
      columns: ["Grupo", "p-valor"], rows: [{ Grupo: "F", "p-valor": "" }],
      p_value: p, test_key: "chiSquare", test_used: "Qui-quadrado", lang: "pt_br"
    } }],
    lang: "pt_br", alpha: 0.05
  });
  const below = buildDescribePayload(table(0.0496));
  const above = buildDescribePayload(table(0.0504));
  assert.equal(below.facts.entries[0].p, above.facts.entries[0].p, "both must print the same");
  assert.equal(below.facts.entries[0].p, "0,050");
  assert.equal(below.facts.entries[0].significant, true);
  assert.equal(above.facts.entries[0].significant, false);
});

test("alpha decides the verdict and then stays behind", () => {
  const withAlpha = (alpha) => buildDescribePayload({
    analysis: [{ predictor: "Sexo", table: {
      columns: ["Grupo", "p-valor"], rows: [{ Grupo: "F", "p-valor": "" }],
      p_value: 0.06, test_key: "chiSquare", lang: "pt_br"
    } }],
    lang: "pt_br", alpha
  });
  assert.equal(withAlpha(0.05).facts.entries[0].significant, false);
  assert.equal(withAlpha(0.10).facts.entries[0].significant, true, "same table, different threshold");
  // A payload from before `alpha` rode on the result was analysed at 0.05.
  assert.equal(withAlpha(undefined).facts.entries[0].significant, false);
  // And the threshold itself is never shipped. `significant` already carries the verdict, so the
  // number has no reader — and sending it is what put "at the 5% significance level" into
  // paragraphs where the printed p-value already said everything the reader needs.
  const json = JSON.stringify(withAlpha(0.05));
  assert.ok(!json.includes("alpha"), json);
  assert.ok(!json.includes("0.05"), json);
});

test("a descriptive element carries nothing inferential at all", () => {
  // Sent as `test_key: null, significant: null`, the empty fields became a subject: the models
  // wrote sentences about the test that did not happen ("no significance test was performed for
  // this variable"), which is a remark about the method rather than a description of the data.
  // A key that is absent cannot be commented on.
  const payload = buildDescribePayload(Q_ALONE.result, { title: "Sexo" });
  assert.equal(payload.shape, "descriptive");
  const entry = payload.facts.entries[0];
  assert.ok(!("test_key" in entry), JSON.stringify(entry));
  assert.ok(!("p" in entry), JSON.stringify(entry));
  assert.ok(!("significant" in entry), JSON.stringify(entry));
  assert.ok(!("all_non_significant" in payload.facts), JSON.stringify(payload.facts));
  // What a descriptive element does carry: how to read its denominator.
  assert.equal(entry.total_is_full, true);
  assert.equal(typeof entry.total, "number");
});

test("the percentage denominator is a fact, not a footnote", () => {
  // "12 (60%)" means three different things depending on percent_by, and the legend that says which
  // is a line under the table the model has to remember to apply to every cell.
  const payload = buildDescribePayload(Q_BY_Q.result);
  assert.ok(["row", "col", "total"].includes(payload.facts.entries[0].percent_by));
  assert.equal(payload.facts.entries[0].percent_by, Q_BY_Q.result.analysis[0].table.percent_by);
});

test("the denominator's treatment of missing values reaches the facts", () => {
  const payload = buildDescribePayload(Q_ALONE.result);
  assert.equal(payload.facts.entries[0].total_is_full, true);
  assert.equal(typeof payload.facts.entries[0].total, "number");
});

test("the test is identified by its stable key, not by its translated name", () => {
  // What lets one language-neutral prompt carry a per-test editorial note while the output language
  // stays a parameter.
  const pt = buildDescribePayload(N_BY_Q.result);
  const en = buildDescribePayload(
    run([[score, "Escore"]], [[sex, "Sexo"]], { lang: "en_us" }).result
  );
  assert.equal(pt.facts.entries[0].test_key, en.facts.entries[0].test_key);
  assert.ok(pt.facts.entries[0].test_key, "a group comparison must name its test");
  assert.notEqual(pt.lang, en.lang);
});

// ---------------------------------------------------------------------------
// The table text
// ---------------------------------------------------------------------------

test("the legend superscript is cut from the p-value, and only from there", () => {
  // The cell prints as "0,020¹" — the superscript points at the legend. Left in, the model
  // transcribes it into the prose as if it were part of the number.
  const symbol = N_BY_Q.result.test_legend[0].symbol;
  assert.ok(symbol, "this analysis should have produced a legend symbol");
  const payload = buildDescribePayload(N_BY_Q.result);
  assert.ok(!payload.table_tsv.includes(symbol), "the symbol survived into the TSV: " + payload.table_tsv);
  // And the p-value itself did not go with it.
  assert.ok(payload.table_tsv.includes(payload.facts.entries[0].p), "the p-value must still be there");
});

test("the superscript is cut from the p-value column and nowhere else", () => {
  // The cut is anchored on the column, not just on the character: a level label that happens to end
  // in the same superscript is data, and losing its last character would be silent corruption.
  const payload = buildDescribePayload({
    analysis: [{ predictor: "Dose", table: {
      columns: ["Grupo", "p-valor"], rows: [{ Grupo: "Nível¹", "p-valor": "" }],
      p_value: 0.01, test_key: "chiSquare", test_used: "Qui-quadrado", test_symbol: "¹", lang: "pt_br"
    } }],
    lang: "pt_br", alpha: 0.05
  });
  assert.ok(payload.table_tsv.includes("Nível¹"), "the label kept its own character: " + payload.table_tsv);
  assert.ok(!payload.table_tsv.includes("0,010¹"), "the p-value lost the legend pointer");
  assert.ok(payload.table_tsv.includes("0,010"));
});

test("the table text carries no markup", () => {
  const payload = buildDescribePayload(Q_BY_Q.result, { footer: "Nota do usuário." });
  assert.ok(!/<[^>]+>/.test(payload.table_tsv), payload.table_tsv);
  assert.ok(!/<[^>]+>/.test(payload.footer), payload.footer);
  assert.ok(payload.footer.includes("Nota do usuário."), "the element's own footer belongs in it");
});

test("a predictor heading is a heading line, not a row of empty columns", () => {
  // The intro row carries the item's name AND its p-value, and the columns between them are empty.
  // Joined naively that is a line of stray tabs; here it collapses to the two fields that have
  // content, which is what a section heading is.
  const payload = buildDescribePayload(L_BY_Q.result);
  const lines = payload.table_tsv.split("\n");
  const width = lines[0].split("\t").length;
  assert.ok(width >= 3, "the column header should carry the whole table width");

  const headings = lines.filter((l) => l.startsWith("Clínica: "));
  assert.equal(headings.length, payload.facts.entries.length, "one heading per described item");
  assert.equal(headings[0].split("\t").length, 2, "name and p only: " + headings[0]);
  assert.ok(headings.every((l) => l.split("\t").length === 2));

  const data = lines.filter((l) => l !== lines[0] && !l.startsWith("Clínica: "));
  assert.ok(data.length > 0);
  assert.ok(data.every((l) => l.split("\t").length === width), "data rows keep the full width");
  assert.ok(!lines.some((l) => l.split("\t").every((f) => f === "")), "no line of empty fields");
});

// ---------------------------------------------------------------------------
// Shape and truncation
// ---------------------------------------------------------------------------

test("shape distinguishes one finding from many, and both from none", () => {
  assert.equal(buildDescribePayload(N_BY_Q.result).shape, "single");
  const multi = run([[score, "Escore"], [biomarker, "Biomarcador"]], [[sex, "Sexo"]]);
  assert.equal(buildDescribePayload(multi.result).shape, "multi_predictor");
  // With no test anywhere there is no significance to rank by, and the branch that would ask the
  // model to weigh findings has nothing to weigh.
  assert.equal(buildDescribePayload(Q_ALONE.result).shape, "descriptive");
});

test("a list expansion is its own shape, and the flags are what say so", () => {
  // Three predictors and one three-item list produce the same entry count and want opposite
  // paragraphs, so the shape is read from the Element's own flags rather than inferred.
  const entry = (i, p) => ({ predictor: "Clínica: item " + i, table: {
    columns: ["Grupo", "p-valor"], rows: [{ Grupo: "a", "p-valor": "" }],
    p_value: p, test_key: "chiSquare", lang: "pt_br"
  } });
  const result = { analysis: [entry(1, 0.9), entry(2, 0.01)], lang: "pt_br", alpha: 0.05 };
  assert.equal(buildDescribePayload(result, { flags: ["has_lq"] }).shape, "list_expanded");
  assert.equal(buildDescribePayload(result, { flags: [] }).shape, "multi_predictor",
    "without the flags the same result is merely multi-predictor");
  assert.equal(buildDescribePayload(result, { flags: ["has_qq"] }).shape, "multi_predictor",
    "and an unrelated flag does not make it one");
});

test("nothing significant outranks every other shape", () => {
  // The real l x q in the fixture is exactly this case: ten expanded items, not one of them
  // significant. "Condense, do not enumerate" is a stronger instruction than "this is a list", so
  // it has to win — otherwise the paragraph walks through ten non-findings.
  assert.ok(L_BY_Q.flags.includes("has_lq"), "fixture should expand a list");
  const payload = buildDescribePayload(L_BY_Q.result, { flags: L_BY_Q.flags });
  assert.equal(payload.facts.entries.every((e) => e.significant === false), true);
  assert.equal(payload.shape, "all_non_significant");
});

test("a within-subject design says so, and says how many measurements", () => {
  // Given only `test_key: "mcnemar"` and a label joined with "×", a model wrote that "the
  // prevalence of headache was higher among those with overweight" — an association between two
  // variables, which McNemar does not test and which the table, holding only the two marginals,
  // does not contain. The shape is what lets the prompt forbid that reading.
  const paired = (test_key, k) => buildDescribePayload({
    analysis: [{ predictor: null, response: "T0 × T1", table: {
      columns: ["Variável", "T0", "T1", "p-valor"], rows: [{ "Variável": "Sim", T0: "1", T1: "2" }],
      p_value: 0.002, test_key, k, n: 100, lang: "pt_br"
    } }],
    lang: "pt_br", alpha: 0.05
  });
  // Split by measurement type: a numeric paired table reports one figure per moment, a binary one
  // prints a row per level and those rows are complements, so the two want opposite paragraphs.
  for (const key of ["pairedT", "wilcoxonSigned", "friedman"]) {
    assert.equal(paired(key, 2).shape, "paired_n", key);
  }
  for (const key of ["mcnemar", "cochranQ"]) {
    assert.equal(paired(key, 2).shape, "paired_q", key);
  }
  assert.equal(paired("mcnemar", 2).facts.entries[0].moments, 2);
  assert.equal(paired("friedman", 3).facts.entries[0].moments, 3, "three moments, not two");
  // An unpaired test on the same table shape must NOT be called paired.
  assert.equal(paired("chiSquare", 2).shape, "single");
});

test("the paired framing outranks the concision rule", () => {
  // A non-significant paired result is still a within-subject design. Describing it as a comparison
  // of two variables is a worse failure than describing it at length, so the framing wins.
  const payload = buildDescribePayload({
    analysis: [{ predictor: null, response: "T0 × T1", table: {
      columns: ["Variável", "T0", "T1", "p-valor"], rows: [{ "Variável": "Sim", T0: "1", T1: "2" }],
      p_value: 0.8, test_key: "pairedT", k: 2, lang: "pt_br"
    } }],
    lang: "pt_br", alpha: 0.05
  });
  assert.equal(payload.facts.all_non_significant, true, "it did fail to reach significance");
  assert.equal(payload.shape, "paired_n", "and the design still decides how it is described");
});

test("everything non-significant is a shape of its own", () => {
  // The strongest editorial instruction there is: condense, do not enumerate thirty non-findings.
  const entry = (p) => ({ predictor: "P" + p, table: {
    columns: ["Grupo", "p-valor"], rows: [{ Grupo: "a", "p-valor": "" }],
    p_value: p, test_key: "chiSquare", lang: "pt_br"
  } });
  const none = buildDescribePayload({ analysis: [entry(0.4), entry(0.7)], lang: "pt_br", alpha: 0.05 });
  assert.equal(none.shape, "all_non_significant");
  assert.equal(none.facts.all_non_significant, true);
  const one = buildDescribePayload({ analysis: [entry(0.4), entry(0.01)], lang: "pt_br", alpha: 0.05 });
  assert.equal(one.facts.all_non_significant, false, "one finding is enough to change the instruction");
  assert.equal(one.shape, "multi_predictor");
});

test("truncation keeps the findings and reports what it dropped", () => {
  // Dropping a significant comparison to make room for a non-significant one would be the worst
  // possible cut, and an unreported cut invites the model to invent a total.
  const entry = (i, p) => ({ predictor: "Item " + i, table: {
    columns: ["Grupo", "p-valor"], rows: [{ Grupo: "a", "p-valor": "" }],
    p_value: p, test_key: "chiSquare", lang: "pt_br"
  } });
  const analysis = [entry(1, 0.9), entry(2, 0.9), entry(3, 0.001), entry(4, 0.9)];
  const payload = buildDescribePayload({ analysis, lang: "pt_br", alpha: 0.05 }, { maxEntries: 2 });
  assert.deepEqual(payload.facts.truncated, { kept: 2, total: 4 });
  assert.equal(payload.facts.entries.length, 2);
  assert.ok(payload.facts.entries.some((e) => e.label === "Item 3"), "the significant one must survive");
  // Kept entries stay in table order, so the paragraph follows the table.
  assert.deepEqual(payload.facts.entries.map((e) => e.label), ["Item 1", "Item 3"]);
  // And the TSV describes the same entries the facts do.
  assert.ok(payload.table_tsv.includes("Item 3"));
  assert.ok(!payload.table_tsv.includes("Item 4"));
});

test("an uncapped payload says so by carrying no truncation at all", () => {
  const payload = buildDescribePayload(N_BY_Q.result, { maxEntries: 0 });
  assert.equal(payload.facts.truncated, null);
});

// ---------------------------------------------------------------------------
// The hash
// ---------------------------------------------------------------------------

test("the hash ignores how the result was assembled and notices what it says", () => {
  const base = { analysis: N_BY_Q.result.analysis, lang: "pt_br", alpha: 0.05 };
  const reordered = { alpha: 0.05, lang: "pt_br", analysis: N_BY_Q.result.analysis };
  assert.equal(buildDescribePayload(base).hash, buildDescribePayload(reordered).hash,
    "key order is not a change");

  const moved = JSON.parse(JSON.stringify(base));
  moved.analysis[0].table.p_value = 0.9;
  assert.notEqual(buildDescribePayload(base).hash, buildDescribePayload(moved).hash);
});

test("the hash follows the verdict, not the threshold that produced it", () => {
  // A paragraph is stale when what it SAYS stops being true. Moving alpha without flipping any
  // verdict leaves every sentence accurate, so it must not raise the mark and spend a regeneration;
  // moving it across a p-value changes what the paragraph claims, and must.
  const borderline = (alpha) => buildDescribePayload({
    analysis: [{ predictor: "Sexo", table: {
      columns: ["Grupo", "p-valor"], rows: [{ Grupo: "F", "p-valor": "" }],
      p_value: 0.06, test_key: "chiSquare", lang: "pt_br"
    } }],
    lang: "pt_br", alpha
  });
  assert.equal(borderline(0.05).hash, borderline(0.01).hash, "verdict unchanged, paragraph still true");
  assert.notEqual(borderline(0.05).hash, borderline(0.10).hash, "verdict flipped");
});

test("the payload declares its schema version", () => {
  // The endpoint checks it, so an older core degrades to a documented fallback instead of reading
  // `undefined` and writing a paragraph with a hole in it.
  assert.equal(buildDescribePayload(N_BY_Q.result).version, describe.DESCRIBE_PAYLOAD_VERSION);
  assert.equal(typeof describe.DESCRIBE_PAYLOAD_VERSION, "number");
});

// ---------------------------------------------------------------------------
// The title payload: what the Element is ABOUT
// ---------------------------------------------------------------------------

const { buildTitlePayload } = describe;

test("a title payload carries the variables and their relation — and nothing else", () => {
  // A title is not a short paragraph. It names the subject, so it needs the structure and none of
  // the data: a title citing a p-value goes stale the moment the analysis is re-run.
  const payload = buildTitlePayload(N_BY_Q.result);
  assert.deepEqual(Object.keys(payload).sort(), ["hash", "lang", "truncated", "variables", "version"]);
  assert.deepEqual(payload.variables, [
    { predictor: "Escore", response: "Sexo", predictor_type: "n", response_type: "q" }
  ]);
  for (const key of ["facts", "table_tsv", "charts", "shape", "title", "footer", "alpha"]) {
    assert.ok(!(key in payload), `${key} must not reach a title payload`);
  }
});

test("the response VARIABLE reaches the title payload, which is why it is not the describe one", () => {
  // The reason this is a separate function rather than a trimmed describe payload. In the paragraph
  // payload an entry's `label` is the predictor and the response survives only as column headings
  // inside the rendered table — enough to read percentages from, useless for naming the Element.
  const describePayload = buildDescribePayload(N_BY_Q.result, { title: "T" });
  assert.deepEqual(describePayload.facts.entries.map((e) => e.label), ["Escore"]);
  assert.ok(!JSON.stringify(describePayload.facts).includes("Sexo"), "the facts never name the response");
  assert.equal(buildTitlePayload(N_BY_Q.result).variables[0].response, "Sexo");
});

test("a Graph and a Table of the same analysis get the SAME title payload", () => {
  // Unlike the paragraph, which is deliberately different per mode: a figure and a table are the
  // same Element with the same subject, so the name must not depend on how it is drawn today.
  const asTable = run([[score, "Escore"]], [[sex, "Sexo"]]);
  const asChart = run([[score, "Escore"]], [[sex, "Sexo"]], { mode: "chart" });
  assert.ok(asChart.result.analysis.every((e) => e.chart), "expected figures");
  assert.deepEqual(
    buildTitlePayload(asTable.result, { flags: asTable.flags }),
    buildTitlePayload(asChart.result, { flags: asChart.flags }));
});

test("a paired element says so, and carries no placeholder predictor", () => {
  // Its label — "Escore (T1) × Escore (T2)" — reads exactly like two separate variables, and a
  // model that believes that names the Element after a relationship nobody tested. The predictor is
  // OMITTED rather than sent as an em dash: a magic string is a string the model can reproduce.
  const paired = run([], [[score, "Escore (T1)"], [biomarker, "Escore (T2)"]]);
  const payload = buildTitlePayload(paired.result, { flags: paired.flags });
  assert.equal(payload.paired, true);
  assert.deepEqual(payload.variables, [
    { response: "Escore (T1) × Escore (T2)", response_type: "n" }
  ]);
  assert.ok(!JSON.stringify(payload).includes("—"), "no em-dash placeholder anywhere");

  // And an ordinary analysis does not claim to be paired.
  assert.ok(!("paired" in buildTitlePayload(N_BY_Q.result)));
});

test("a list expansion is marked, so the title names the variable and not ten items", () => {
  const payload = buildTitlePayload(L_BY_Q.result, { flags: L_BY_Q.flags });
  assert.equal(payload.list_expanded, true);
  assert.ok(payload.variables.length > 3);
  // Flags-driven, as everywhere else: three predictors and one three-item list produce the same
  // count and want opposite titles.
  assert.ok(!("list_expanded" in buildTitlePayload(L_BY_Q.result)));
  assert.ok(!("list_expanded" in buildTitlePayload(Q_ALONE.result, { flags: Q_ALONE.flags })));
});

test("nothing to name returns null, and the cap reports what it dropped", () => {
  assert.equal(buildTitlePayload(null), null);
  assert.equal(buildTitlePayload({ analysis: [] }), null);
  const rejected = run([], [[score, "Escore"]]);
  assert.ok(rejected.result.analysis.every((e) => e.table?.warning), "expected warning-only");
  assert.equal(buildTitlePayload(rejected.result), null);

  const capped = buildTitlePayload(L_BY_Q.result, { flags: L_BY_Q.flags, maxEntries: 4 });
  assert.equal(capped.variables.length, 4);
  assert.deepEqual(capped.truncated, { kept: 4, total: L_BY_Q.result.analysis.length });
});

test("the hash follows the subject, not the findings", () => {
  // What makes a title stale is a change of subject. Re-running the same variables against more
  // rows moves every p-value and must NOT invalidate the title; swapping a variable must.
  const a = buildTitlePayload(run([[score, "Escore"]], [[sex, "Sexo"]]).result);
  const b = buildTitlePayload(run([[score, "Escore"]], [[sex, "Sexo"]]).result);
  const c = buildTitlePayload(run([[biomarker, "Biomarcador"]], [[sex, "Sexo"]]).result);
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.hash, c.hash);
  // The language is part of it: the same Element in es_es wants a Spanish title.
  assert.notEqual(a.hash, buildTitlePayload(run([[score, "Escore"]], [[sex, "Sexo"]], { lang: "es_es" }).result).hash);
});

test("n x n collapses to one symmetric pair, because the entry names a variable twice", () => {
  // The driver composes the predictor of an `n x n` cell as "A × B" and leaves the response as "B".
  // Sent as it comes, the payload says the element describes "Escore × Biomarcador" BY
  // "Biomarcador" — and a model applying the rules faithfully titled it "Escore e biomarcador por
  // biomarcador". The payload contradicted itself; the model did not fail.
  const raw = run([[score, "Escore"]], [[biomarker, "Biomarcador"]]).result;
  assert.equal(raw.analysis[0].predictor, "Escore × Biomarcador", "the driver composes both sides");
  assert.equal(raw.analysis[0].response, "Biomarcador", "and repeats one of them here");

  const payload = buildTitlePayload(raw);
  assert.deepEqual(payload.variables, [
    { predictor: "Escore × Biomarcador", predictor_type: "n", pair: true }
  ]);

  // `pair` is what keeps it apart from a univariate numeric. Without it the two would differ only
  // by a "×" inside a user-facing label, which is the magic-string trap the em-dash placeholder was.
  const univariate = buildTitlePayload(run([[score, "Escore"]], []).result);
  assert.deepEqual(univariate.variables, [{ predictor: "Escore", predictor_type: "n" }]);
  assert.ok(!("pair" in univariate.variables[0]));

  // Every other cell keeps both sides: the collapse is for the symmetric one only.
  assert.equal(buildTitlePayload(N_BY_Q.result).variables[0].response, "Sexo");
  assert.ok(!("pair" in buildTitlePayload(N_BY_Q.result).variables[0]));
});

test("the figure payload collapses the same pair, from the same extractor", () => {
  // The scatter sentence reads right today because its own rule says "two numeric variables plotted
  // against each other" — the redundancy was neutralised, not absent. One extractor, one fix.
  const payload = buildDescribePayload(asChart([[score, "Escore"]], [[biomarker, "Biomarcador"]]), { title: "T" });
  assert.deepEqual(payload.charts, [
    { kind: "scatter", predictor: "Escore × Biomarcador", predictor_type: "n", pair: true }
  ]);
});

test("renaming an Element does not make its text stale", () => {
  // The hash decides whether a warning icon appears beside the stored text. `title` and `footer` are
  // IN the payload — the model needs the context — but hashing them would raise that warning on a
  // rename, when nothing the paragraph asserts has moved. The cost of getting this wrong is not a
  // bad hash: it is an ignored one, because a warning that cries wolf gets dismissed unread.
  const result = run([[score, "Escore"]], [[sex, "Sexo"]]).result;
  const hash = (meta) => buildDescribePayload(result, meta).hash;

  assert.equal(hash({ title: "Escore por sexo" }), hash({ title: "Tabela 1 — desfecho primário" }));
  assert.equal(hash({ title: "A", footer: "" }), hash({ title: "A", footer: "Fonte: coorte de 2024." }));

  // Both still travel to the model, which is the point of sending them at all.
  const payload = buildDescribePayload(result, { title: "Escore por sexo", footer: "Fonte: X." });
  assert.equal(payload.title, "Escore por sexo");
  assert.match(payload.footer, /Fonte: X\./);

  // And what the text IS answerable to still moves it: a different analysis, a different language.
  assert.notEqual(hash({ title: "A" }), buildDescribePayload(
    run([[biomarker, "Biomarcador"]], [[sex, "Sexo"]]).result, { title: "A" }).hash);
  assert.notEqual(hash({ title: "A" }), buildDescribePayload(
    run([[score, "Escore"]], [[sex, "Sexo"]], { lang: "es_es" }).result, { title: "A" }).hash);
});

test("the same holds for a figure and for a title", () => {
  // One helper, three payloads: the rule must not be something only the paragraph enjoys.
  const chart = asChart([[score, "Escore"]], [[sex, "Sexo"]]);
  assert.equal(
    buildDescribePayload(chart, { title: "A", footer: "x" }).hash,
    buildDescribePayload(chart, { title: "B", footer: "y" }).hash);

  // A title payload never carried either field, so it is already immune — asserted so that adding
  // one later cannot quietly reintroduce the problem.
  const titled = buildTitlePayload(run([[score, "Escore"]], [[sex, "Sexo"]]).result);
  assert.ok(!("title" in titled) && !("footer" in titled));
});

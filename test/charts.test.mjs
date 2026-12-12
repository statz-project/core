import test from "node:test";
import assert from "node:assert/strict";
import { Statz } from "../index.js";
import { parseFixture } from '../scripts/dev/load-fixture.mjs';
import driver from "../json/driver.js";
import charts from "../json/charts/index.js";
import optionsMetadata from "../json/options_metadata.js";
import { chart_n_n } from "../json/charts/n_n.js";
import { getThemePalette, getDivergingPalette } from "../json/charts/_shared.js";
import statistics from "./helpers/stdlib_stats.mjs";
import jStat from "jstat";
import * as simpleStatistics from "simple-statistics";

globalThis.Statz = Statz;
Statz.stdlibStats = statistics;   // runAnalysis refuses to run without its libraries
Statz.jStat = jStat;
Statz.simpleStatistics = simpleStatistics;

const { parsed } = parseFixture();

// ---------------------------------------------------------------------------
// chart_n_n — unit
// ---------------------------------------------------------------------------

test("chart_n_n: returns spec with points + linear fit traces", () => {
  const xs = [1, 2, 3, 4, 5, 6, 7, 8];
  const ys = [2, 4, 5, 4, 5, 7, 8, 9];
  const out = chart_n_n(xs, ys, {}, { predictorLabel: "X", responseLabel: "Y" });
  assert.ok(out);
  assert.equal(out.type, "scatter");
  assert.equal(out.spec.data.length, 2, "points + fit");
  assert.equal(out.spec.data[0].mode, "markers");
  assert.deepEqual(out.spec.data[0].x, xs);
  assert.deepEqual(out.spec.data[0].y, ys);
  assert.equal(out.spec.data[1].mode, "lines");
  assert.equal(out.spec.data[1].x.length, 2);
});

test("chart_n_n: drops non-finite pairs before building spec", () => {
  const xs = [1, 2, "abc", 4, null, 6];
  const ys = [10, 20, 30, 40, 50, 60];
  const out = chart_n_n(xs, ys, {}, {});
  assert.ok(out);
  assert.deepEqual(out.spec.data[0].x, [1, 2, 4, 6]);
  assert.deepEqual(out.spec.data[0].y, [10, 20, 40, 60]);
});

test("chart_n_n: returns null when fewer than 2 finite pairs", () => {
  assert.equal(chart_n_n([1], [2], {}, {}), null);
  assert.equal(chart_n_n([], [], {}, {}), null);
  assert.equal(chart_n_n(["a", "b"], [1, 2], {}, {}), null);
});

test("chart_n_n: axis titles populated from meta labels", () => {
  const out = chart_n_n([1, 2, 3], [4, 5, 6], {}, { predictorLabel: "Age (yrs)", responseLabel: "BMI" });
  assert.equal(out.spec.layout.xaxis.title.text, "Age (yrs)");
  assert.equal(out.spec.layout.yaxis.title.text, "BMI");
});

test("chart_n_n: chart_point_size and chart_theme apply", () => {
  const out = chart_n_n([1, 2, 3], [4, 5, 6], { chart_point_size: 14, chart_theme: "blue" }, {});
  assert.equal(out.spec.data[0].marker.size, 14);
  assert.equal(out.spec.data[0].marker.color, "#1f77b4", "blue theme point color");
});

test("chart_n_n: chart_include_zero=false drops rangemode tozero", () => {
  const out = chart_n_n([10, 20, 30], [100, 200, 300], { chart_include_zero: false }, {});
  assert.equal(out.spec.layout.xaxis.rangemode, undefined);
  assert.equal(out.spec.layout.yaxis.rangemode, undefined);
});

// ---------------------------------------------------------------------------
// runAnalysis mode='chart' — integration
// ---------------------------------------------------------------------------

test("runAnalysis mode='chart': n × n entry carries chart spec instead of table", () => {
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const fakeCol = { ...biomarker.column, col_hash: "biomarker_copy" };
  const dbs = { test_db: { columns: [biomarker.column, fakeCol] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: "biomarker_copy", col_var_index: null, col_label: "Biomarker (copy)", role: "response"
  })];

  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_nn"));
  const entry = result.analysis[0];
  assert.equal(entry.predictor_type, "n");
  assert.equal(entry.response_type, "n");
  assert.equal(entry.table, undefined, "table absent in chart mode");
  assert.ok(entry.chart, "chart present");
  assert.equal(entry.chart.type, "scatter");
  assert.ok(Array.isArray(entry.chart.spec.data));
  assert.ok(entry.chart.spec.data.length >= 1);
  assert.equal(entry.chart.spec.layout.xaxis.title.text, "Biomarker");
  assert.equal(entry.chart.spec.layout.yaxis.title.text, "Biomarker (copy)");
});

test("runAnalysis default mode='table': n × n entry carries table (regression guard)", () => {
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const fakeCol = { ...biomarker.column, col_hash: "biomarker_copy" };
  const dbs = { test_db: { columns: [biomarker.column, fakeCol] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: "biomarker_copy", col_var_index: null, col_label: "Biomarker (copy)", role: "response"
  })];

  // No mode option → defaults to 'table'.
  const { result } = driver.runAnalysis(predictors, responses, dbs, {});
  const entry = result.analysis[0];
  assert.ok(entry.table, "table present in default mode");
  assert.equal(entry.chart, undefined, "chart absent in table mode");
});

// ---------------------------------------------------------------------------
// Profile A — chart_q, chart_n, chart_l (univariate)
// ---------------------------------------------------------------------------

import { chart_q } from "../json/charts/q.js";
import { chart_n } from "../json/charts/n.js";
import { chart_l } from "../json/charts/l.js";

// chart_q -------------------------------------------------------------------

test("chart_q: vertical bar by default, sorted by frequency desc", () => {
  const out = chart_q(["a","a","a","b","b","c"], {}, { varLabel: "Group" });
  assert.ok(out);
  assert.equal(out.type, "bar");
  assert.equal(out.spec.data[0].orientation, "v");
  assert.deepEqual(out.spec.data[0].x, ["a", "b", "c"]);
  assert.deepEqual(out.spec.data[0].y, [3, 2, 1]);
  assert.equal(out.spec.layout.xaxis.title.text, "Group");
});

test("chart_q: preset labels preserve factor order even when count differs", () => {
  const out = chart_q(["male","female","female"], {}, { varLabel: "Sex", labels: ["female","male"] });
  assert.deepEqual(out.spec.data[0].x, ["female", "male"]);
  assert.deepEqual(out.spec.data[0].y, [2, 1]);
});

test("chart_q: switches to horizontal when n_categories > 6", () => {
  const out = chart_q(["a","b","c","d","e","f","g"], {}, {});
  assert.equal(out.spec.data[0].orientation, "h");
  // In horizontal layout, counts are on x, labels on y.
  assert.deepEqual(out.spec.data[0].x, [1,1,1,1,1,1,1]);
  assert.equal(out.spec.data[0].y.length, 7);
});

test("chart_q: chart_label_format='p' produces percent labels", () => {
  const out = chart_q(["a","a","a","b"], { chart_label_format: "p" }, {});
  assert.deepEqual(out.spec.data[0].text, ["75.0%", "25.0%"]);
});

test("chart_q: chart_label_format='np' produces combined labels", () => {
  const out = chart_q(["a","a","a","b"], { chart_label_format: "np" }, {});
  assert.deepEqual(out.spec.data[0].text, ["3 (75.0%)", "1 (25.0%)"]);
});

test("chart_q: missing values appended as a separate bar (include_missing default)", () => {
  const out = chart_q(["a","a",null,"","b"], { lang: "en_us" }, {});
  // Frequency: a=2, b=1; missing=2 (null + "")
  const last = out.spec.data[0].x.at(-1);
  assert.ok(last && last !== "a" && last !== "b", `last bar should be missing label, got "${last}"`);
});

test("chart_q: include_missing=false drops the missing bar", () => {
  const out = chart_q(["a","b",null], { include_missing: false }, {});
  assert.deepEqual(out.spec.data[0].x, ["a", "b"]);
});

test("chart_q: empty input returns null", () => {
  assert.equal(chart_q([], {}, {}), null);
  assert.equal(chart_q([null, ""], { include_missing: false }, {}), null);
});

// chart_n -------------------------------------------------------------------

test("chart_n: produces markers trace + mean crossbar trace", () => {
  const out = chart_n([1, 2, 3, 4, 5], {}, { varLabel: "Age" });
  assert.ok(out);
  assert.equal(out.type, "individual_values");
  // No boxplot by default → 2 traces.
  assert.equal(out.spec.data.length, 2);
  const points = out.spec.data[0];
  assert.equal(points.mode, "markers");
  assert.equal(points.y.length, 5);
  // All x close to 1 (jittered)
  points.x.forEach((x) => assert.ok(x >= 0.7 && x <= 1.3, `x ${x} out of jitter band`));
  const meanLine = out.spec.data[1];
  assert.equal(meanLine.mode, "lines");
  assert.equal(meanLine.y[0], 3); // mean of 1..5
  assert.equal(meanLine.y[1], 3);
});

test("chart_n: chart_show_boxplot=true prepends a box trace", () => {
  const out = chart_n([1, 2, 3, 4, 5], { chart_show_boxplot: true }, {});
  assert.equal(out.spec.data.length, 3);
  assert.equal(out.spec.data[0].type, "box");
});

test("chart_n: filters non-numeric, returns null when empty", () => {
  const out = chart_n(["1.5", "abc", null, "2.5"], {}, {});
  assert.equal(out.spec.data[0].y.length, 2);
  assert.equal(chart_n(["abc", null], {}, {}), null);
});

test("chart_n: deterministic jitter (same input → same x positions)", () => {
  const a = chart_n([1, 2, 3], {}, {});
  const b = chart_n([1, 2, 3], {}, {});
  assert.deepEqual(a.spec.data[0].x, b.spec.data[0].x);
});

test("chart_n: chart_show_points=false drops points+crossbar traces", () => {
  const out = chart_n([1, 2, 3, 4, 5], { chart_show_points: false }, {});
  assert.equal(out.spec.data.length, 0, "no traces when points AND box are off");
  // Layout still present (axes visible as placeholder for the user).
  assert.ok(out.spec.layout.xaxis);
  assert.ok(out.spec.layout.yaxis);
});

test("chart_n: chart_show_points=false with boxplot=true → only box trace", () => {
  const out = chart_n([1, 2, 3, 4, 5], { chart_show_points: false, chart_show_boxplot: true }, {});
  assert.equal(out.spec.data.length, 1);
  assert.equal(out.spec.data[0].type, "box");
});

test("chart_n: chart_central_tendency='median' places crossbar at the median", () => {
  // Skewed set: mean=6.4 vs median=3. Crossbar y should be the median.
  const out = chart_n([1, 2, 3, 4, 22], { chart_central_tendency: "median" }, {});
  const crossbar = out.spec.data[1];
  assert.equal(crossbar.mode, "lines");
  assert.equal(crossbar.y[0], 3, "median of [1,2,3,4,22] = 3");
  assert.equal(crossbar.y[1], 3);
  assert.equal(crossbar.name, "median", "trace name reflects the chosen tendency");
});

test("chart_n: chart_central_tendency defaults to 'mean' (crossbar at arithmetic mean)", () => {
  const out = chart_n([1, 2, 3, 4, 22], {}, {});
  const crossbar = out.spec.data[1];
  assert.equal(crossbar.y[0], 6.4);
  assert.equal(crossbar.name, "mean");
});

// chart_l -------------------------------------------------------------------

test("chart_l: counts items across rows, sorted by frequency desc", () => {
  const values = ["fever;cough", "fever", "cough;headache", "fever;cough;headache"];
  const out = chart_l(values, ";", {}, { varLabel: "Symptoms" });
  assert.ok(out);
  assert.equal(out.type, "bar");
  // fever:3, cough:3, headache:2 → sorted desc, ties alphabetically.
  assert.deepEqual(out.spec.data[0].x, ["cough", "fever", "headache"]);
  assert.deepEqual(out.spec.data[0].y, [3, 3, 2]);
});

test("chart_l: percent labels compute over row count (can exceed 100% combined)", () => {
  const out = chart_l(["a;b", "a;b", "a"], ";", { chart_label_format: "p" }, {});
  // total rows = 3. a in 3 rows = 100%, b in 2 = 66.7%.
  assert.deepEqual(out.spec.data[0].text, ["100.0%", "66.7%"]);
});

test("chart_l: empty items dropped; returns null when there is nothing left to draw", () => {
  // An all-empty column is not nothing when include_missing is on — it is one missing bar,
  // which is what summarize_l renders for the same input. Only an actually empty result
  // (no items and no missing bar to draw) yields null, matching chart_q.
  assert.equal(chart_l([], ";", {}, {}), null);
  assert.equal(chart_l([null, "", "   "], ";", { include_missing: false }, {}), null);
  // The same all-empty column WITH include_missing on still has a bar to draw, so the emptiness
  // check has to run after the missing category is appended, not before.
  const allEmpty = chart_l([null, "", "   "], ";", { lang: "en_us" }, {});
  assert.ok(allEmpty, 'an all-missing column still charts its missing bar');
  assert.deepEqual(allEmpty.spec.data[0].x, [Statz.getDefaultMissingLabel("en_us")]);
  assert.deepEqual(allEmpty.spec.data[0].y, [3]);
  const out = chart_l(["a"], ";", {}, {});
  assert.deepEqual(out.spec.data[0].x, ["a"]);
});

test("chart_l honours include_missing, like its table counterpart and like chart_q", () => {
  // Reported: getAvailableOptions offers include_missing for has_l in both modes, and the
  // TABLE rendered the missing category, but chart_l discarded empty rows outright — so the
  // option was inert on the chart. A blank cell and a separator-only one ("; ") both count,
  // since chart_l and summarize_l share the same `isMissingValue(v, 'l', sep)` guard.
  const values = ["a;b", "a", null, "", " ; ", "b;c"];
  const opts = { lang: "en_us" };

  const chart = chart_l(values, ";", opts, {});
  const bars = Object.fromEntries(chart.spec.data[0].x.map((label, i) => [label, chart.spec.data[0].y[i]]));
  const table = driver.summarize_l(values, ";", null, opts);
  const rows = Object.fromEntries(table.rows.map((r) => [r[table.columns[0]], r[table.columns[1]]]));

  // Same missing label, same count, in both renderings.
  const missingLabel = Statz.getDefaultMissingLabel("en_us");
  assert.equal(bars[missingLabel], 3, "null, empty and separator-only rows all count as missing");
  assert.match(rows[missingLabel], /^3 /, "and the table agrees");
  assert.deepEqual(Object.keys(bars), Object.keys(rows), "chart bars and table rows line up");

  // The missing bar goes last, after the frequency sort — never ranked among real items.
  assert.equal(chart.spec.data[0].x.at(-1), missingLabel);
  assert.deepEqual(chart.spec.data[0].x.slice(0, -1), ["a", "b", "c"]);

  // Turning it off drops the bar without disturbing the items.
  const off = chart_l(values, ";", { ...opts, include_missing: false }, {});
  assert.deepEqual(off.spec.data[0].x, ["a", "b", "c"]);

  // A custom label reaches the chart too.
  const custom = chart_l(values, ";", { ...opts, missing_label: "Sem resposta" }, {});
  assert.equal(custom.spec.data[0].x.at(-1), "Sem resposta");

  // Percentages stay over the row total (items may co-occur), so the missing share is honest.
  const pct = chart_l(values, ";", { ...opts, chart_label_format: "p" }, {});
  assert.equal(pct.spec.data[0].text.at(-1), "50.0%", "3 missing of 6 rows");
});

// ---------------------------------------------------------------------------
// runAnalysis mode='chart' Profile A integration
// ---------------------------------------------------------------------------

test("runAnalysis mode='chart' Profile A: q predictor → chart_q bar", () => {
  const sex = Statz.getColumnValues(parsed, "col_sex_hash");
  const dbs = { test_db: { columns: [sex.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: sex.column.col_hash, col_var_index: null, col_label: "Sex", role: "predictor"
  })];
  const { result, flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(flags.includes("has_q"));
  const entry = result.analysis[0];
  assert.equal(entry.predictor_type, "q");
  assert.equal(entry.table, undefined);
  assert.ok(entry.chart);
  assert.equal(entry.chart.type, "bar");
});

test("runAnalysis mode='chart' Profile A: n predictor → chart_n individual_values", () => {
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const dbs = { test_db: { columns: [biomarker.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "predictor"
  })];
  const { result, flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(flags.includes("has_n"));
  const entry = result.analysis[0];
  assert.equal(entry.chart.type, "individual_values");
  // Title consolidation: yaxis title is the generic "Value" (i18n en_us default) instead
  // of duplicating the var label — the varLabel already lives in the x-axis tick text at x=1.
  assert.equal(entry.chart.spec.layout.yaxis.title.text, "Value");
  // x-axis tick still carries the var label at its single position.
  assert.deepEqual(entry.chart.spec.layout.xaxis.ticktext, ["Biomarker"]);
});

test("runAnalysis mode='chart' Profile A: l predictor → chart_l bar", () => {
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const dbs = { test_db: { columns: [clinics.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics", role: "predictor"
  })];
  const { result, flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(flags.includes("has_l"));
  const entry = result.analysis[0];
  assert.equal(entry.chart.type, "bar");
  // l input is split into items, so bar count > 1 expected for non-trivial fixture
  assert.ok(entry.chart.spec.data[0].x.length >= 1);
});

// ---------------------------------------------------------------------------
// Profile C direct cells — chart_q_q, chart_n_q, chart_q_n
// ---------------------------------------------------------------------------

import { chart_q_q } from "../json/charts/q_q.js";
import { chart_n_q, chart_q_n } from "../json/charts/n_q.js";

test("chart_q_q: grouped bar with one trace per response level", () => {
  const pred = ["a","a","a","b","b","b","b"];
  const resp = ["x","x","y","x","y","y","y"];
  const out = chart_q_q(pred, resp, {}, { predictorLabel: "Group", responseLabel: "Outcome" });
  assert.ok(out);
  assert.equal(out.type, "grouped_bar");
  assert.equal(out.spec.layout.barmode, "group");
  assert.equal(out.spec.data.length, 2);
  assert.equal(out.spec.data[0].name, "x");
  assert.equal(out.spec.data[1].name, "y");
  assert.deepEqual(out.spec.data[0].x, ["a", "b"]);
  assert.deepEqual(out.spec.data[0].y, [2, 1]);
  assert.deepEqual(out.spec.data[1].y, [1, 3]);
});

test("chart_q_q: preset labels preserve factor order", () => {
  const pred = ["male","female","female","male"];
  const resp = ["yes","no","yes","no"];
  const out = chart_q_q(pred, resp, {}, { predictorLabels: ["female","male"], responseLabels: ["yes","no"] });
  assert.deepEqual(out.spec.data[0].x, ["female", "male"]);
  assert.equal(out.spec.data[0].name, "yes");
  assert.equal(out.spec.data[1].name, "no");
});

test("chart_q_q: label format p computes row percentages per predictor level", () => {
  const pred = ["a","a","a","a","b","b"];
  const resp = ["x","x","y","y","x","y"];
  const out = chart_q_q(pred, resp, { chart_label_format: "p" }, {});
  assert.deepEqual(out.spec.data[0].text, ["50.0%", "50.0%"]);
});

test("chart_q_q: distinct colors per response trace", () => {
  const pred = ["a","b","a","b"];
  const resp = ["x","y","y","x"];
  const out = chart_q_q(pred, resp, { chart_theme: "blue" }, {});
  assert.notEqual(out.spec.data[0].marker.color, out.spec.data[1].marker.color);
});

test("chart_q_q: empty input returns null", () => {
  assert.equal(chart_q_q([], [], {}, {}), null);
  assert.equal(chart_q_q([null, ""], ["", null], {}, {}), null);
});

test("chart_n_q: produces 2 traces per group (points + mean) by default", () => {
  const nums = [1, 2, 3, 10, 20, 30];
  const groups = ["a","a","a","b","b","b"];
  const out = chart_n_q(nums, groups, {}, { numericLabel: "Value", groupLabel: "Group" });
  assert.ok(out);
  assert.equal(out.type, "individual_values_grouped");
  assert.equal(out.spec.data.length, 4);
  const meanA = out.spec.data[1];
  const meanB = out.spec.data[3];
  assert.equal(meanA.y[0], 2);
  assert.equal(meanB.y[0], 20);
});

test("chart_n_q: chart_show_boxplot=true adds box trace per group", () => {
  const out = chart_n_q([1,2,3,10,20,30], ["a","a","a","b","b","b"], { chart_show_boxplot: true }, {});
  assert.equal(out.spec.data.length, 6);
  assert.equal(out.spec.data[0].type, "box");
  assert.equal(out.spec.data[3].type, "box");
});

test("chart_n_q: x-axis tickvals/ticktext match group positions", () => {
  const out = chart_n_q([1,2,3], ["g1","g2","g3"], {}, { groupLabel: "Cohort" });
  assert.deepEqual(out.spec.layout.xaxis.tickvals, [1, 2, 3]);
  assert.deepEqual(out.spec.layout.xaxis.ticktext, ["g1", "g2", "g3"]);
});

test("chart_n_q: drops non-numeric and empty-group rows", () => {
  const out = chart_n_q([1, "abc", 3, null, 5], ["a", "a", "b", "b", ""], {}, {});
  assert.ok(out);
  assert.deepEqual(out.spec.data[0].y, [1]);
  assert.deepEqual(out.spec.data[2].y, [3]);
});

test("chart_n_q: returns null when no valid pairs", () => {
  assert.equal(chart_n_q([null, "abc"], ["a", "b"], {}, {}), null);
  assert.equal(chart_n_q([1, 2], ["", null], {}, {}), null);
});

test("chart_n_q: chart_show_points=false drops all point+crossbar traces (both toggles off → data:[])", () => {
  const out = chart_n_q([1, 2, 3, 10, 20, 30], ["a","a","a","b","b","b"], { chart_show_points: false }, {});
  assert.equal(out.spec.data.length, 0, "no traces per group when both layer toggles off");
  // Layout still emitted — axes visible as placeholder.
  assert.equal(out.spec.layout.xaxis.tickvals.length, 2, "still 2 group ticks");
});

test("chart_n_q: chart_show_points=false + boxplot=true → only box traces (1 per group)", () => {
  const out = chart_n_q([1, 2, 3, 10, 20, 30], ["a","a","a","b","b","b"],
    { chart_show_points: false, chart_show_boxplot: true }, {});
  assert.equal(out.spec.data.length, 2, "one box trace per group, no points/crossbar");
  out.spec.data.forEach((tr) => assert.equal(tr.type, "box"));
});

test("chart_n_q: chart_central_tendency='median' places per-group crossbar at each group's median", () => {
  // Group a=[1,2,3] median 2; group b=[10,20,30] median 20 (both = means but the test verifies wiring)
  // Group c=[1,1,1,100] median 1 (asymmetric)
  const out = chart_n_q(
    [1,2,3, 10,20,30, 1,1,1,100],
    ["a","a","a", "b","b","b", "c","c","c","c"],
    { chart_central_tendency: "median" }, {}
  );
  // Data shape per group (no box): [points, crossbar]. 3 groups × 2 traces = 6.
  assert.equal(out.spec.data.length, 6);
  // Crossbar trace y-values per group (indices 1, 3, 5) — lines mode.
  const crossbars = out.spec.data.filter((tr) => tr.mode === "lines");
  assert.equal(crossbars.length, 3);
  assert.equal(crossbars[0].y[0], 2, "group a median");
  assert.equal(crossbars[1].y[0], 20, "group b median");
  assert.equal(crossbars[2].y[0], 1, "group c median (asymmetric — outlier doesn't pull it)");
  crossbars.forEach((cb) => assert.ok(cb.name.endsWith("(median)"), `trace name reflects tendency: ${cb.name}`));
});

test("chart_q_n: wrapper places q on x-axis and n on y-axis", () => {
  const pred = ["a","a","b","b"];
  const resp = [1, 2, 10, 20];
  const out = chart_q_n(pred, resp, {}, { predictorLabel: "Group", responseLabel: "Value" });
  assert.ok(out);
  assert.equal(out.type, "individual_values_grouped");
  assert.equal(out.spec.layout.xaxis.title.text, "Group");
  assert.equal(out.spec.layout.yaxis.title.text, "Value");
});

test("runAnalysis mode=chart Profile C: q x q grouped_bar", () => {
  const sex = Statz.getColumnValues(parsed, "col_sex_hash");
  const outcome = Statz.getColumnValues(parsed, "col_outcome_hash");
  const dbs = { test_db: { columns: [sex.column, outcome.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: sex.column.col_hash, col_var_index: null, col_label: "Sex", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: outcome.column.col_hash, col_var_index: null, col_label: "Outcome", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_qq"));
  const entry = result.analysis[0];
  assert.equal(entry.chart.type, "grouped_bar");
  assert.equal(entry.chart.spec.layout.barmode, "group");
});

test("runAnalysis mode=chart Profile C: n x q individual_values_grouped", () => {
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const sex = Statz.getColumnValues(parsed, "col_sex_hash");
  const dbs = { test_db: { columns: [biomarker.column, sex.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: sex.column.col_hash, col_var_index: null, col_label: "Sex", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_nq"));
  const entry = result.analysis[0];
  assert.equal(entry.chart.type, "individual_values_grouped");
  assert.equal(entry.chart.spec.layout.yaxis.title.text, "Biomarker");
  assert.equal(entry.chart.spec.layout.xaxis.title.text, "Sex");
});

test("runAnalysis mode=chart Profile C: q x n placed q on x and n on y", () => {
  const sex = Statz.getColumnValues(parsed, "col_sex_hash");
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const dbs = { test_db: { columns: [sex.column, biomarker.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: sex.column.col_hash, col_var_index: null, col_label: "Sex", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_qn"));
  const entry = result.analysis[0];
  assert.equal(entry.chart.type, "individual_values_grouped");
  assert.equal(entry.chart.spec.layout.xaxis.title.text, "Sex");
  assert.equal(entry.chart.spec.layout.yaxis.title.text, "Biomarker");
});

// ---------------------------------------------------------------------------
// Profile C list-expand — chart_l_q, chart_q_l, chart_l_n, chart_n_l, chart_l_l
// ---------------------------------------------------------------------------

import { chart_l_q } from "../json/charts/l_q.js";
import { chart_q_l } from "../json/charts/q_l.js";
import { chart_l_n, chart_n_l } from "../json/charts/l_n.js";
import { chart_l_l } from "../json/charts/l_l.js";

test("chart_l_q: returns one entry per list item", () => {
  const list = ["fever;cough", "fever", "cough;headache", "fever;cough;headache"];
  const resp = ["yes", "no", "yes", "no"];
  const out = chart_l_q(list, resp, {}, { separator: ";", predictorLabel: "Symptoms", responseLabel: "Outcome" });
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 3);
  out.forEach((entry) => {
    assert.equal(entry.chart.type, "grouped_bar");
    assert.ok(entry.display_label.startsWith("Symptoms:"));
  });
});

test("chart_l_q: includePrefix=false drops the variable prefix from display_label", () => {
  const out = chart_l_q(["a;b", "a"], ["yes", "no"], {}, { separator: ";", predictorLabel: "Sym", includePrefix: false });
  out.forEach((entry) => assert.ok(!entry.display_label.startsWith("Sym:")));
});

test("chart_q_l: returns one entry per response item (axis inverted)", () => {
  const pred = ["male", "female", "male", "female"];
  const resp = ["fever;cough", "fever", "cough", "fever;headache"];
  const out = chart_q_l(pred, resp, {}, { separator: ";", predictorLabel: "Sex", responseLabel: "Symptoms" });
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 3);
  out.forEach((entry) => {
    assert.equal(entry.chart.type, "grouped_bar");
    assert.ok(entry.display_label.startsWith("Symptoms:"));
  });
});

test("chart_l_n: returns one entry per list item with individual_values_grouped chart", () => {
  const list = ["fever;cough", "fever", "cough", "fever;cough"];
  const nums = [10, 20, 30, 40];
  const out = chart_l_n(list, nums, {}, { separator: ";", predictorLabel: "Symptoms", responseLabel: "Value" });
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 2);
  out.forEach((entry) => {
    assert.equal(entry.chart.type, "individual_values_grouped");
    assert.ok(entry.display_label.startsWith("Symptoms:"));
  });
});

test("chart_n_l: inverted wrapper keeps the item on x and the numeric on y", () => {
  const nums = [10, 20, 30, 40];
  const list = ["fever;cough", "fever", "cough", "fever;cough"];
  const out = chart_n_l(nums, list, {}, { separator: ";", predictorLabel: "Value", responseLabel: "Symptoms" });
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 2);
  out.forEach((entry) => {
    assert.equal(entry.chart.type, "individual_values_grouped");
    // The LIST label prefixes the item whichever axis it was assigned to.
    assert.ok(entry.display_label.startsWith("Symptoms:"), `got ${entry.display_label}`);
    assert.equal(entry.chart.spec.layout.xaxis.title.text, entry.display_label);
    assert.equal(entry.chart.spec.layout.yaxis.title.text, "Value");
  });
});

test("chart_n_l produces the same specs as chart_l_n with the axes swapped", () => {
  const nums = [10, 20, 30, 40];
  const list = ["fever;cough", "fever", "cough", "fever;cough"];
  const forward = chart_l_n(list, nums, {}, { separator: ";", predictorLabel: "Symptoms", responseLabel: "Value" });
  const inverse = chart_n_l(nums, list, {}, { separator: ";", predictorLabel: "Value", responseLabel: "Symptoms" });
  assert.deepEqual(inverse, forward);
});

test("chart_l_l: returns one entry per (predSubset x respSubset) pair", () => {
  const pred = ["a;b", "a", "b", "a;b"];
  const resp = ["x;y", "x", "y", "x;y"];
  const out = chart_l_l(pred, resp, {}, {
    predictorSep: ";", responseSep: ";",
    predictorLabel: "Pred", responseLabel: "Resp",
    predSubset: ["a", "b"], respSubset: ["x", "y"]
  });
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 4);
  out.forEach((entry) => {
    assert.equal(entry.chart.type, "grouped_bar");
    assert.ok(entry.display_predictor.startsWith("Pred:"));
    assert.ok(entry.display_response.startsWith("Resp:"));
  });
});

test("chart_l_l: empty when subset is missing", () => {
  const pred = ["a;b"];
  const resp = ["x;y"];
  assert.deepEqual(chart_l_l(pred, resp, {}, { predSubset: [], respSubset: ["x"] }), []);
  assert.deepEqual(chart_l_l(pred, resp, {}, { predSubset: ["a"], respSubset: [] }), []);
});

test("chart_l_l: skips items not present in the data silently", () => {
  const pred = ["a;b"];
  const resp = ["x;y"];
  const out = chart_l_l(pred, resp, {}, {
    predSubset: ["a", "ghost"], respSubset: ["x", "ghost"]
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].predictor_item, "a");
  assert.equal(out[0].response_item, "x");
});

test("runAnalysis mode=chart Profile C: l x q yields array of chart entries", () => {
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const outcome = Statz.getColumnValues(parsed, "col_outcome_hash");
  const dbs = { test_db: { columns: [clinics.column, outcome.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: outcome.column.col_hash, col_var_index: null, col_label: "Outcome", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_lq"));
  assert.ok(result.analysis.length >= 1);
  result.analysis.forEach((entry) => {
    assert.equal(entry.table, undefined);
    assert.equal(entry.chart.type, "grouped_bar");
    assert.ok(entry.predictor.startsWith("Clinics:"));
  });
});

test("runAnalysis mode=chart Profile C: q x l yields array of chart entries", () => {
  const sex = Statz.getColumnValues(parsed, "col_sex_hash");
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const dbs = { test_db: { columns: [sex.column, clinics.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: sex.column.col_hash, col_var_index: null, col_label: "Sex", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_ql"));
  assert.ok(result.analysis.length >= 1);
  result.analysis.forEach((entry) => {
    assert.equal(entry.chart.type, "grouped_bar");
    assert.ok(entry.response.startsWith("Clinics:"));
  });
});

test("runAnalysis mode=chart Profile C: l x n yields array of individual_values_grouped", () => {
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const dbs = { test_db: { columns: [clinics.column, biomarker.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_ln"));
  assert.ok(result.analysis.length >= 1);
  result.analysis.forEach((entry) => {
    assert.equal(entry.chart.type, "individual_values_grouped");
  });
});

test("runAnalysis mode=chart Profile C: n x l inverts into per-item grouped charts", () => {
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const biomarker = Statz.getColumnValues(parsed, "col_biomarker_hash");
  const dbs = { test_db: { columns: [clinics.column, biomarker.column] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: biomarker.column.col_hash, col_var_index: null, col_label: "Biomarker", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_nl"));
  assert.ok(result.analysis.length >= 1);
  result.analysis.forEach((entry) => {
    assert.equal(entry.chart.type, "individual_values_grouped");
    // Entry header names both axes; the chart's own x-axis keeps just the item.
    assert.match(entry.predictor, /^Biomarker × Clinics: /, `got ${entry.predictor}`);
    assert.ok(entry.chart.spec.layout.xaxis.title.text.startsWith("Clinics: "));
    assert.equal(entry.chart.spec.layout.yaxis.title.text, "Biomarker");
  });
});

test("runAnalysis mode=chart Profile C: l x l with subsets yields chart grid", () => {
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const clinicsCopy = { ...clinics.column, col_hash: "clinics_copy" };
  const dbs = { test_db: { columns: [clinics.column, clinicsCopy] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics A", role: "predictor",
    subset_items: ["fever", "cough"]
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: "clinics_copy", col_var_index: null, col_label: "Clinics B", role: "response",
    subset_items: ["fever", "cough"]
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_ll"));
  assert.ok(result.analysis.length >= 1);
  result.analysis.forEach((entry) => {
    assert.equal(entry.chart.type, "grouped_bar");
  });
});

test("runAnalysis mode=chart Profile C: l x l without subsets emits warning (table-shaped)", () => {
  const clinics = Statz.getColumnValues(parsed, "col_clinics_hash");
  const clinicsCopy = { ...clinics.column, col_hash: "clinics_copy" };
  const dbs = { test_db: { columns: [clinics.column, clinicsCopy] } };
  const predictors = [JSON.stringify({
    database_id: "test_db", col_hash: clinics.column.col_hash, col_var_index: null, col_label: "Clinics A", role: "predictor"
  })];
  const responses = [JSON.stringify({
    database_id: "test_db", col_hash: "clinics_copy", col_var_index: null, col_label: "Clinics B", role: "response"
  })];
  const { result, flags } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_ll"));
  assert.equal(result.analysis.length, 1);
  assert.ok(result.analysis[0].table?.warning);
});

// ---------------------------------------------------------------------------
// Profile B paired — chart_paired_n, chart_paired_q
// ---------------------------------------------------------------------------

import { chart_paired_n } from "../json/charts/paired_n.js";
import { chart_paired_q } from "../json/charts/paired_q.js";

// chart_paired_n ------------------------------------------------------------

test("chart_paired_n: K=2 produces subject lines + per-moment points + per-moment means", () => {
  const t0 = [10, 12, 14, 16, 18];
  const t1 = [11, 13, 14, 17, 20];
  const out = chart_paired_n([t0, t1], ["T0", "T1"], {}, {});
  assert.ok(out);
  assert.equal(out.type, "paired_individual_values");
  // 5 subject lines + 2 moments * (points + mean) = 5 + 4 = 9
  assert.equal(out.spec.data.length, 9);
  // First 5 traces are subject lines
  for (let i = 0; i < 5; i++) {
    assert.equal(out.spec.data[i].mode, "lines");
    assert.equal(out.spec.data[i].x.length, 2);
    assert.equal(out.spec.data[i].y.length, 2);
  }
  // Mean trace for T0: y = mean(t0) = 14
  const meanT0 = out.spec.data[6];
  assert.equal(meanT0.y[0], 14);
  // Mean for T1: y = mean(t1) = 15
  const meanT1 = out.spec.data[8];
  assert.equal(meanT1.y[0], 15);
});

test("chart_paired_n: chart_paired_show_lines=false drops subject lines", () => {
  const out = chart_paired_n([[1,2,3],[2,3,4]], ["A","B"], { chart_paired_show_lines: false }, {});
  // Only 2 moments * (points + mean) = 4 traces
  assert.equal(out.spec.data.length, 4);
  out.spec.data.forEach((trace) => {
    if (trace.mode === "lines") assert.equal(trace.x.length, 2, "only mean crossbars, not subject lines");
  });
});

test("chart_paired_n: chart_show_boxplot=true prepends box per moment", () => {
  const out = chart_paired_n([[1,2,3],[4,5,6]], ["A","B"], { chart_show_boxplot: true, chart_paired_show_lines: false }, {});
  // 2 boxes + 2 moments * (points + mean) = 6
  assert.equal(out.spec.data.length, 6);
  assert.equal(out.spec.data[0].type, "box");
  assert.equal(out.spec.data[1].type, "box");
});

test("chart_paired_n: complete-case row alignment drops incomplete subjects", () => {
  const t0 = [1, 2, 3, 4];
  const t1 = [10, "abc", 30, null];
  const out = chart_paired_n([t0, t1], ["A","B"], { chart_paired_show_lines: false }, {});
  // Only subjects 1 and 3 survive (values 1,3 in t0; 10,30 in t1)
  // Find the points trace for T0 (after no subject lines, no boxes)
  const t0Points = out.spec.data[0];
  assert.deepEqual(t0Points.y, [1, 3]);
});

test("chart_paired_n: deterministic jitter; same subject offset across moments", () => {
  const out = chart_paired_n([[1,2,3],[10,20,30]], ["A","B"], {}, {});
  // Subject 0's line is the first trace; its x should match between moments at the same offset
  const subject0 = out.spec.data[0];
  // Offset for subject 0
  const offset0 = subject0.x[0] - 1;
  assert.ok(Math.abs((subject0.x[1] - 2) - offset0) < 1e-9, "subject 0 offset constant across moments");
});

test("chart_paired_n: returns null for K < 2 or empty input", () => {
  assert.equal(chart_paired_n([[1,2,3]], ["A"], {}, {}), null);
  assert.equal(chart_paired_n([[], []], ["A","B"], {}, {}), null);
});

test("chart_paired_n: chart_show_points=false drops point markers + crossbars (subject lines independent)", () => {
  const t0 = [1, 2, 3, 4, 5];
  const t1 = [2, 4, 6, 8, 10];
  const out = chart_paired_n([t0, t1], ["A", "B"], { chart_show_points: false }, {});
  // Only subject lines remain (5 subjects) — no scatter markers, no crossbar lines per moment.
  const markers = out.spec.data.filter((tr) => tr.mode === "markers");
  assert.equal(markers.length, 0, "no markers when show_points off");
  // Subject lines are `mode:'lines'` with name starting "subject_" — 5 of them.
  const subjectLines = out.spec.data.filter((tr) => tr.mode === "lines" && String(tr.name || '').startsWith("subject_"));
  assert.equal(subjectLines.length, 5);
  // Per-moment crossbar lines (mode:'lines', name '(mean)'/'(median)') — 0.
  const crossbars = out.spec.data.filter((tr) => tr.mode === "lines" && /\((mean|median)\)$/.test(String(tr.name || '')));
  assert.equal(crossbars.length, 0);
});

test("chart_paired_n: all 3 layer toggles off → data:[] (empty axes placeholder)", () => {
  const out = chart_paired_n([[1,2,3],[4,5,6]], ["A","B"],
    { chart_show_points: false, chart_paired_show_lines: false, chart_show_boxplot: false }, {});
  assert.equal(out.spec.data.length, 0);
  // Layout still present.
  assert.equal(out.spec.layout.xaxis.tickvals.length, 2);
});

test("chart_paired_n: chart_central_tendency='median' → per-moment crossbar at median", () => {
  // Moment A: [1,2,3,4,22] median 3 (mean 6.4). Moment B: [10,10,10,10,50] median 10 (mean 18).
  const out = chart_paired_n([[1,2,3,4,22],[10,10,10,10,50]], ["A","B"], { chart_central_tendency: "median" }, {});
  const crossbars = out.spec.data.filter((tr) => tr.mode === "lines" && String(tr.name || '').includes("(median)"));
  assert.equal(crossbars.length, 2, "one crossbar per moment");
  assert.equal(crossbars[0].y[0], 3, "moment A median");
  assert.equal(crossbars[1].y[0], 10, "moment B median (asymmetric — outlier doesn't pull it)");
});

// chart_paired_q ------------------------------------------------------------

test("chart_paired_q: K=2 binary yields 2 grouped bar traces", () => {
  const t0 = ["no","no","no","no","yes"];
  const t1 = ["no","yes","yes","yes","yes"];
  const out = chart_paired_q([t0, t1], ["T0","T1"], {}, { qualitativeLabel: "Outcome" });
  assert.ok(out);
  assert.equal(out.type, "paired_grouped_bar");
  assert.equal(out.spec.layout.barmode, "group");
  // 2 traces (no, yes — alphabetical inferred)
  assert.equal(out.spec.data.length, 2);
  assert.equal(out.spec.data[0].name, "no");
  assert.equal(out.spec.data[1].name, "yes");
  // T0: 4 no, 1 yes; T1: 1 no, 4 yes
  assert.deepEqual(out.spec.data[0].y, [4, 1]);
  assert.deepEqual(out.spec.data[1].y, [1, 4]);
});

test("chart_paired_q: meta.levels preserves order even if first response is monovariate", () => {
  const t0 = ["no","no","no","no","no"]; // all no
  const t1 = ["no","yes","yes","yes","yes"];
  const out = chart_paired_q([t0, t1], ["T0","T1"], {}, { levels: ["no","yes"] });
  assert.equal(out.spec.data[0].name, "no");
  assert.equal(out.spec.data[1].name, "yes");
  assert.deepEqual(out.spec.data[0].y, [5, 1]);
  assert.deepEqual(out.spec.data[1].y, [0, 4]);
});

test("chart_paired_q: returns null when fewer than 2 unique binary levels", () => {
  const t0 = ["no","no","no"];
  const t1 = ["no","no","no"];
  assert.equal(chart_paired_q([t0, t1], ["T0","T1"], {}, {}), null);
});

test("chart_paired_q: label format p computes within-moment percentages", () => {
  const t0 = ["no","no","yes","yes"]; // 50/50
  const t1 = ["yes","yes","yes","no"]; // 25/75
  const out = chart_paired_q([t0, t1], ["T0","T1"], { chart_label_format: "p" }, {});
  // no trace: T0 50%, T1 25%
  assert.deepEqual(out.spec.data[0].text, ["50.0%", "25.0%"]);
  // yes trace: T0 50%, T1 75%
  assert.deepEqual(out.spec.data[1].text, ["50.0%", "75.0%"]);
});

// ---------------------------------------------------------------------------
// runAnalysis mode='chart' Profile B integration
// ---------------------------------------------------------------------------

test("runAnalysis mode=chart Profile B: paired n yields paired_individual_values", () => {
  const t0Vals = [10, 12, 14, 16, 18, 20];
  const t1Vals = [11, 13, 14, 17, 20, 22];
  const t0Col = {
    col_hash: "col_t0", col_label: "Creatinine pre", col_type: "n", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: t0Vals },
    col_vars: []
  };
  const t1Col = { ...t0Col, col_hash: "col_t1", col_label: "Creatinine post",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: t1Vals } };
  const dbs = { db: { columns: [t0Col, t1Col] } };
  const responses = [
    JSON.stringify({ database_id: "db", col_hash: "col_t0", col_var_index: null, col_label: "Creatinine pre" }),
    JSON.stringify({ database_id: "db", col_hash: "col_t1", col_var_index: null, col_label: "Creatinine post" })
  ];
  const { result, flags } = driver.runAnalysis([], responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_paired_n"));
  const entry = result.analysis[0];
  assert.equal(entry.predictor, null);
  assert.equal(entry.table, undefined);
  assert.equal(entry.chart.type, "paired_individual_values");
});

test("runAnalysis mode=chart Profile B: paired q binary yields paired_grouped_bar", () => {
  const t0Vals = ["no","no","no","no","yes","no","no","yes"];
  const t1Vals = ["no","yes","yes","yes","yes","yes","no","yes"];
  const t0Col = {
    col_hash: "col_t0", col_label: "Symptom T0", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: ["no","yes"], codes: null, raw_values: t0Vals },
    col_vars: []
  };
  const t1Col = { ...t0Col, col_hash: "col_t1", col_label: "Symptom T1",
    col_values: { col_compact: false, labels: ["no","yes"], codes: null, raw_values: t1Vals } };
  const dbs = { db: { columns: [t0Col, t1Col] } };
  const responses = [
    JSON.stringify({ database_id: "db", col_hash: "col_t0", col_var_index: null, col_label: "Symptom T0" }),
    JSON.stringify({ database_id: "db", col_hash: "col_t1", col_var_index: null, col_label: "Symptom T1" })
  ];
  const { result, flags } = driver.runAnalysis([], responses, dbs, { mode: "chart" });
  assert.ok(flags.includes("has_paired_q"));
  const entry = result.analysis[0];
  assert.equal(entry.predictor, null);
  assert.equal(entry.table, undefined);
  assert.equal(entry.chart.type, "paired_grouped_bar");
  assert.equal(entry.chart.spec.layout.barmode, "group");
});

test("runAnalysis mode=chart Profile B: paired rejection (mixed types) still emits warning", () => {
  const numCol = {
    col_hash: "h_num", col_label: "X", col_type: "n", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["1","2","3","4","5"] },
    col_vars: []
  };
  const qCol = {
    col_hash: "h_q", col_label: "Y", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [numCol, qCol] } };
  const responses = [
    JSON.stringify({ database_id: "db", col_hash: "h_num", col_var_index: null, col_label: "X" }),
    JSON.stringify({ database_id: "db", col_hash: "h_q",   col_var_index: null, col_label: "Y" })
  ];
  const { result, flags } = driver.runAnalysis([], responses, dbs, { mode: "chart" });
  // Warning is emitted in table form (renderer handles via isWarningRow); chart not produced.
  assert.ok(flags.includes("has_paired"));
  const entry = result.analysis[0];
  assert.ok(entry.table?.warning);
  assert.equal(entry.chart, undefined);
});

// ---------------------------------------------------------------------------
// Phase 6 — exportCombinedAsChartHTML + chart_likert
// ---------------------------------------------------------------------------

import exporters from "../json/exporters.js";
import { chart_likert } from "../json/charts/likert.js";

// exportCombinedAsChartHTML -------------------------------------------------

test("exportCombinedAsChartHTML: emits grid container + one cell per chart entry", () => {
  const result = {
    analysis: [
      { predictor: "A", response: "B", chart: { type: "scatter", spec: { data: [{x:[1,2],y:[3,4]}], layout: {} } } },
      { predictor: "C", response: "D", chart: { type: "bar", spec: { data: [{x:["a"],y:[1]}], layout: {} } } }
    ]
  };
  const html = exporters.exportCombinedAsChartHTML(result, "Test", false);
  assert.match(html, /<div class="statz-chart-grid">/);
  // 2 cells, both with data-spec attribute
  const cellMatches = html.match(/<div class="statz-chart"/g) || [];
  assert.equal(cellMatches.length, 2);
  assert.match(html, /data-spec="[^"]+"/);
  // CSS responsive media query present
  assert.match(html, /@media \(max-width:768px\)/);
});

test("exportCombinedAsChartHTML: title from predictor; falls back to response when null", () => {
  const result = {
    analysis: [
      { predictor: null, response: "T0 × T1", chart: { type: "x", spec: { data: [], layout: {} } } }
    ]
  };
  const html = exporters.exportCombinedAsChartHTML(result);
  assert.match(html, /<div class="statz-chart-title">T0 × T1<\/div>/);
});

test("exportCombinedAsChartHTML: warning entries render as amber banner instead of chart cell", () => {
  const result = {
    analysis: [
      { predictor: null, response: "Foo", table: { warning: "List × list requires subsets" } }
    ]
  };
  const html = exporters.exportCombinedAsChartHTML(result);
  assert.match(html, /class="statz-warning">⚠ List × list requires subsets/);
  assert.equal((html.match(/<div class="statz-chart"/g) || []).length, 0);
});

test("exportCombinedAsChartHTML: escapes HTML in titles and warnings", () => {
  const result = {
    analysis: [
      { predictor: "<script>x</script>", chart: { type: "x", spec: { data: [], layout: {} } } },
      { response: "evil", table: { warning: "Some <b>warning</b> & stuff" } }
    ]
  };
  const html = exporters.exportCombinedAsChartHTML(result);
  // Title escaped — no raw <script>
  assert.equal(html.includes("<script>x</script>"), false);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  // Warning text escaped
  assert.match(html, /Some &lt;b&gt;warning&lt;\/b&gt; &amp; stuff/);
});

test("exportCombinedAsChartHTML: spec attribute round-trips back to original spec via JSON.parse", () => {
  const originalSpec = { data: [{ name: 'has "quotes" inside', x: [1, 2], y: [3, 4] }], layout: { title: "T & X" } };
  const result = { analysis: [{ predictor: "P", chart: { type: "x", spec: originalSpec } }] };
  const html = exporters.exportCombinedAsChartHTML(result);
  // Browser runtime: JSON.parse(div.getAttribute('data-spec')). Simulate by extracting and decoding.
  const m = html.match(/data-spec="([^"]*)"/);
  assert.ok(m, "data-spec attribute present");
  const decoded = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  assert.deepEqual(JSON.parse(decoded), originalSpec);
});

test("exportCombinedAsChartHTML: footerFree appended with terminal period", () => {
  const result = { analysis: [{ predictor: "A", chart: { type: "x", spec: { data: [], layout: {} } } }] };
  const html = exporters.exportCombinedAsChartHTML(result, "Title", false, "User footer text");
  assert.match(html, /<div class="statz-chart-footer">User footer text\.<\/div>/);
});

test("exportCombinedAsChartHTML: footerFree empty/whitespace produces no footer div", () => {
  const result = { analysis: [{ predictor: "A", chart: { type: "x", spec: { data: [], layout: {} } } }] };
  const html = exporters.exportCombinedAsChartHTML(result, "Title", false, "   ");
  // The CSS rule .statz-chart-footer always appears in <style>; check the actual <div>.
  assert.equal(html.includes('<div class="statz-chart-footer">'), false);
});

test("exportCombinedAsChartHTML: wrap=true emits full HTML document", () => {
  const result = { analysis: [{ predictor: "A", chart: { type: "x", spec: { data: [], layout: {} } } }] };
  const html = exporters.exportCombinedAsChartHTML(result, "My Title", true);
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /<h4>My Title<\/h4>/);
});

test("exportCombinedAsChartHTML: empty analysis returns empty grid + styles", () => {
  const html = exporters.exportCombinedAsChartHTML({ analysis: [] });
  assert.match(html, /<div class="statz-chart-grid"><\/div>/);
});

test("exportCombinedAsChartHTML: invalid input returns empty string", () => {
  assert.equal(exporters.exportCombinedAsChartHTML(null), "");
  assert.equal(exporters.exportCombinedAsChartHTML({}), "");
});

// chart_likert --------------------------------------------------------------

test("chart_likert: stacked-horizontal bar with one trace per shared level", () => {
  const vars = [
    { label: "Q1", values: ["agree","neutral","agree","disagree","neutral","agree"] },
    { label: "Q2", values: ["neutral","neutral","disagree","disagree","agree","agree"] },
    { label: "Q3", values: ["agree","agree","agree","neutral","neutral","disagree"] }
  ];
  const out = chart_likert(vars, {}, {});
  assert.ok(out);
  assert.equal(out.type, "likert");
  assert.equal(out.spec.layout.barmode, "stack");
  // 3 levels (agree, disagree, neutral — alphabetical)
  assert.equal(out.spec.data.length, 3);
  out.spec.data.forEach((trace) => {
    assert.equal(trace.orientation, "h");
    assert.equal(trace.y.length, 3, "one y entry per variable");
    assert.equal(trace.x.length, 3, "one x entry per variable");
  });
});

test("chart_likert: percentages sum to ~100 per variable across traces", () => {
  const vars = [
    { label: "Q1", values: ["a","a","b","c","c"] },
    { label: "Q2", values: ["a","b","b","c","c"] }
  ];
  const out = chart_likert(vars, {}, {});
  for (let v = 0; v < vars.length; v++) {
    let sum = 0;
    out.spec.data.forEach((trace) => { sum += trace.x[v]; });
    assert.ok(Math.abs(sum - 100) < 1e-9, `variable ${v} sum=${sum}`);
  }
});

test("chart_likert: meta.levels preserves custom order", () => {
  const vars = [
    { label: "Q1", values: ["agree","disagree","neutral"] },
    { label: "Q2", values: ["neutral","agree","disagree"] }
  ];
  const out = chart_likert(vars, {}, { levels: ["disagree","neutral","agree"] });
  assert.equal(out.spec.data[0].name, "disagree");
  assert.equal(out.spec.data[1].name, "neutral");
  assert.equal(out.spec.data[2].name, "agree");
});

test("chart_likert: returns null when levels don't intersect across all vars", () => {
  const vars = [
    { label: "Q1", values: ["a","b","c"] },
    { label: "Q2", values: ["x","y","z"] }
  ];
  assert.equal(chart_likert(vars, {}, {}), null);
});

test("chart_likert: returns null for fewer than 2 vars", () => {
  assert.equal(chart_likert([{ label: "Q1", values: ["a","b"] }], {}, {}), null);
  assert.equal(chart_likert([], {}, {}), null);
});

// ---------------------------------------------------------------------------
// runAnalysis mode='chart' Likert short-circuit integration
// ---------------------------------------------------------------------------

test("runAnalysis mode=chart Profile A: chart_likert_enabled produces a single likert entry", () => {
  // Two q variables with shared levels (agree/neutral/disagree)
  const q1 = {
    col_hash: "h_q1", col_label: "Statement 1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: ["agree","neutral","disagree"], codes: null,
      raw_values: ["agree","neutral","agree","disagree","neutral","agree"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "Statement 2", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: ["agree","neutral","disagree"], codes: null,
      raw_values: ["neutral","neutral","disagree","disagree","agree","agree"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Statement 1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Statement 2", role: "predictor" })
  ];
  const { result, flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_likert_enabled: true });
  assert.ok(flags.includes("has_q"));
  // Single combined entry (not one per predictor)
  assert.equal(result.analysis.length, 1);
  const entry = result.analysis[0];
  assert.equal(entry.chart.type, "likert");
  assert.match(entry.predictor, /Statement 1.*Statement 2/);
});

test("runAnalysis mode=chart Profile A: chart_likert_enabled=false falls back to per-predictor bars", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b"] },
    col_vars: []
  };
  const q2 = { ...q1, col_hash: "h_q2", col_label: "S2",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","a","b","b"] } };
  const dbs = { db: { columns: [q1, q2] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "S2", role: "predictor" })
  ];
  // No chart_likert_enabled → per-predictor chart_q
  const { result } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.equal(result.analysis.length, 2);
  result.analysis.forEach((entry) => assert.equal(entry.chart.type, "bar"));
});

// ---------------------------------------------------------------------------
// has_likert_eligible flag — gates the chart_likert_enabled UI toggle. Emitted
// on data eligibility only (≥2 q predictors, no response, ≥2 shared levels);
// independent of options.mode and options.chart_likert_enabled so the toggle
// is visible / hidden precisely.
// ---------------------------------------------------------------------------

test("has_likert_eligible: emitted when ≥2 q predictors share ≥2 levels (regardless of mode/opt-in)", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: ["a","b","c"], codes: null,
      raw_values: ["a","b","c","a","b"] },
    col_vars: []
  };
  const q2 = { ...q1, col_hash: "h_q2", col_label: "S2",
    col_values: { col_compact: false, labels: ["a","b","c"], codes: null,
      raw_values: ["b","a","c","b","a"] } };
  const dbs = { db: { columns: [q1, q2] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "S2", role: "predictor" })
  ];
  // table mode, no opt-in → flag still fires (data-side only).
  const { flags: fTable } = driver.runAnalysis(predictors, [], dbs, { mode: "table" });
  assert.ok(fTable.includes("has_likert_eligible"), "flag emitted in table mode");
  // chart mode, no opt-in → flag still fires.
  const { flags: fChartNoOpt } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(fChartNoOpt.includes("has_likert_eligible"), "flag emitted in chart mode without opt-in");
  // chart mode + opt-in → flag fires AND short-circuit dispatches.
  const { flags: fChartOpt } = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_likert_enabled: true });
  assert.ok(fChartOpt.includes("has_likert_eligible"), "flag emitted with opt-in");
});

test("has_likert_eligible: NOT emitted with a single q predictor", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" })
  ];
  const { flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(!flags.includes("has_likert_eligible"), "single predictor → toggle would be a no-op → flag absent");
});

test("has_likert_eligible: NOT emitted when predictor types are mixed", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b"] },
    col_vars: []
  };
  const n1 = {
    col_hash: "h_n1", col_label: "N1", col_type: "n", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["1","2"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, n1] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_n1", col_var_index: null, col_label: "N1", role: "predictor" })
  ];
  const { flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(!flags.includes("has_likert_eligible"), "mixed types → toggle would be a no-op → flag absent");
});

test("has_likert_eligible: NOT emitted when q predictors have disjoint levels", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["north","south","north"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "S2", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["cat","dog","cat"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "S2", role: "predictor" })
  ];
  const { flags } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  assert.ok(!flags.includes("has_likert_eligible"), "no shared levels → toggle would be a no-op → flag absent");
});

test("has_likert_eligible: NOT emitted in Profile B or Profile C (responses present)", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const q2 = { ...q1, col_hash: "h_q2", col_label: "S2",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["b","a","b"] } };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" })
  ];
  const resps = [
    JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "S2", role: "response" })
  ];
  // Profile C — 1 pred + 1 resp.
  const { flags } = driver.runAnalysis(preds, resps, dbs, { mode: "chart" });
  assert.ok(!flags.includes("has_likert_eligible"), "response present → not Profile A → flag absent");
});

test("has_likert_eligible options gate: chart_likert_enabled visible only when the flag is present", () => {
  const meta = Statz.OPTION_METADATA.chart_likert_enabled;
  assert.deepEqual(meta.appliesTo, ["has_likert_eligible"], "gates on the new precise flag, not the broad has_q");
  // getAvailableOptions in chart mode: flag missing → toggle hidden.
  const noFlag = Statz.getAvailableOptions(["has_q"], "chart").map((o) => o.name);
  assert.ok(!noFlag.includes("chart_likert_enabled"), "has_q alone must not surface the toggle anymore");
  // Flag present → toggle visible.
  const withFlag = Statz.getAvailableOptions(["has_q", "has_likert_eligible"], "chart").map((o) => o.name);
  assert.ok(withFlag.includes("chart_likert_enabled"), "toggle visible when eligibility flag present");
});

test("runAnalysis mode=chart Profile A: chart_likert_enabled but mixed types falls back", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b"] },
    col_vars: []
  };
  const n1 = {
    col_hash: "h_n1", col_label: "N1", col_type: "n", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["1","2"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, n1] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_n1", col_var_index: null, col_label: "N1", role: "predictor" })
  ];
  const { result } = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_likert_enabled: true });
  // Falls back: 2 per-predictor entries (chart_q + chart_n)
  assert.equal(result.analysis.length, 2);
  assert.equal(result.analysis[0].chart.type, "bar");
  assert.equal(result.analysis[1].chart.type, "individual_values");
});

// ---------------------------------------------------------------------------
// chart_interactive — injects spec.config.staticPlot on every chart entry.
// Default false → staticPlot: true (no hover / zoom / pan). Opt-in inverts it.
// ---------------------------------------------------------------------------

test("chart_interactive default false: every chart entry.spec.config.staticPlot is true", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" })
  ];
  const { result } = driver.runAnalysis(predictors, [], dbs, { mode: "chart" });
  const spec = result.analysis[0].chart.spec;
  assert.ok(spec.config, "config bag emitted on every chart spec");
  assert.equal(spec.config.staticPlot, true, "static-by-default");
});

test("chart_interactive: true → spec.config.staticPlot is false", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "S1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const predictors = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "S1", role: "predictor" })
  ];
  const { result } = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_interactive: true });
  const spec = result.analysis[0].chart.spec;
  assert.equal(spec.config.staticPlot, false, "interactive opt-in disables staticPlot");
});

test("chart_interactive: config injected on every entry of a multi-cell result (l × q)", () => {
  const l1 = {
    col_hash: "h_l1", col_label: "Symptoms", col_type: "l", col_sep: ";",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["fever;cough","fever","cough","fever;cough"] },
    col_vars: []
  };
  const q1 = {
    col_hash: "h_q1", col_label: "Outcome", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["yes","no","yes","no"] },
    col_vars: []
  };
  const dbs = { db: { columns: [l1, q1] } };
  const predictors = [JSON.stringify({ database_id: "db", col_hash: "h_l1", col_var_index: null, col_label: "Symptoms", role: "predictor" })];
  const responses = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Outcome", role: "response" })];
  const { result } = driver.runAnalysis(predictors, responses, dbs, { mode: "chart" });
  assert.ok(result.analysis.length >= 2, "l × q emits ≥2 sub-charts");
  for (const entry of result.analysis) {
    assert.equal(entry.chart?.spec?.config?.staticPlot, true, "static injected on every sub-chart");
  }
});

test("chart_interactive: default normalization is false", () => {
  const merged = Statz.getDefaultAnalysisOptions({});
  assert.equal(merged.chart_interactive, false, "default: static (chart_interactive=false)");
  const explicit = Statz.getDefaultAnalysisOptions({ chart_interactive: true });
  assert.equal(explicit.chart_interactive, true, "explicit opt-in preserved");
  // Non-boolean coerced to false (only strict === true enables).
  const truthyNonBool = Statz.getDefaultAnalysisOptions({ chart_interactive: 1 });
  assert.equal(truthyNonBool.chart_interactive, false, "non-boolean coerced to false");
});

test("renderCharts: spec.config.staticPlot forwarded to Plotly.newPlot config arg", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const newPlotCalls = [];
  const fakeDiv = {
    nodeType: 1, isConnected: true,
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({
      data: [{}], layout: {}, config: { staticPlot: true }
    })
  };
  globalThis.document = /** @type {any} */ ({ querySelectorAll: () => [fakeDiv] });
  globalThis.window = /** @type {any} */ ({
    Plotly: {
      newPlot: (_div, data, layout, config) => { newPlotCalls.push({ data, layout, config }); return Promise.resolve(); },
      Plots: { resize: () => {} }
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (cb) => cb()
  });
  try {
    loader.renderCharts();
    assert.equal(newPlotCalls.length, 1);
    // Defaults still present + spec.config wins on overlapping keys.
    assert.equal(newPlotCalls[0].config.responsive, true, "responsive default preserved");
    assert.equal(newPlotCalls[0].config.displayModeBar, false, "displayModeBar default preserved");
    assert.equal(newPlotCalls[0].config.staticPlot, true, "spec.config.staticPlot forwarded");
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

test("renderCharts: without spec.config the defaults still apply (no staticPlot)", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const newPlotCalls = [];
  const fakeDiv = {
    nodeType: 1, isConnected: true,
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  };
  globalThis.document = /** @type {any} */ ({ querySelectorAll: () => [fakeDiv] });
  globalThis.window = /** @type {any} */ ({
    Plotly: {
      newPlot: (_div, data, layout, config) => { newPlotCalls.push({ data, layout, config }); return Promise.resolve(); },
      Plots: { resize: () => {} }
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (cb) => cb()
  });
  try {
    loader.renderCharts();
    assert.equal(newPlotCalls[0].config.responsive, true);
    assert.equal(newPlotCalls[0].config.displayModeBar, false);
    assert.equal(newPlotCalls[0].config.staticPlot, undefined, "no config in spec → no staticPlot forwarded");
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

// ---------------------------------------------------------------------------
// Title consolidation — bar-family numeric-axis titles + chart_n "Value" +
// 3 title-visibility toggles (chart_show_title / _xaxis_title / _yaxis_title).
// Consolidates axis titles across all chart types per the ANALYSIS.md matrix.
// ---------------------------------------------------------------------------

test("chart_q (vertical bar): y-axis title follows chart_label_format", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const predictors = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const { result } = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_label_format: "n" });
  const layout = result.analysis[0].chart.spec.layout;
  // Vertical: x carries varLabel, y carries numeric label. Both non-empty now.
  assert.equal(layout.xaxis.title.text, "Group");
  assert.equal(layout.yaxis.title.text, "Count", "y-axis title = i18n Count when chart_label_format='n'");
});

test("chart_q: y-axis label follows chart_label_format ('p' → '%', 'np' → 'n (%)')", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const predictors = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const pct = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_label_format: "p" });
  assert.equal(pct.result.analysis[0].chart.spec.layout.yaxis.title.text, "%");
  const combined = driver.runAnalysis(predictors, [], dbs, { mode: "chart", chart_label_format: "np" });
  assert.equal(combined.result.analysis[0].chart.spec.layout.yaxis.title.text, "n (%)");
});

test("chart_q_q: y-axis (bar heights) labeled per chart_label_format — previously empty", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Sex", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["m","f","m","f","m","f"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "Outcome", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["yes","no","yes","yes","no","no"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Sex", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Outcome", role: "response" })];
  const chart = (extra) => driver.runAnalysis(preds, resps, dbs, { mode: "chart", ...extra })
    .result.analysis[0].chart.spec;
  // Default percent_by 'col' normalizes over the response, so the response is what groups the
  // bars — the axis follows the denominator so each group sums to 100%.
  const byCol = chart({ chart_label_format: "n" }).layout;
  assert.equal(byCol.xaxis.title.text, "Outcome");
  assert.equal(byCol.yaxis.title.text, "Count", "grouped_bar y-axis carries numeric label");
  assert.equal(chart({}).layout.legend.title.text, "Sex", "and the predictor becomes the series");
  // 'row' normalizes over the predictor, so the two swap back.
  const byRow = chart({ percent_by: "row", chart_label_format: "n" }).layout;
  assert.equal(byRow.xaxis.title.text, "Sex");
  assert.equal(byRow.legend.title.text, "Outcome");
  assert.equal(byRow.yaxis.title.text, "Count", "the numeric axis is unaffected either way");
});

test("chart_paired_q: y-axis carries 'Count' label — previously empty", () => {
  // 2 momentos × binary yes/no.
  const t0 = {
    col_hash: "h_t0", col_label: "T0", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["yes","no","yes","yes"] },
    col_vars: []
  };
  const t1 = {
    col_hash: "h_t1", col_label: "T1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["no","no","yes","no"] },
    col_vars: []
  };
  const dbs = { db: { columns: [t0, t1] } };
  const resps = [
    JSON.stringify({ database_id: "db", col_hash: "h_t0", col_var_index: null, col_label: "T0", role: "response" }),
    JSON.stringify({ database_id: "db", col_hash: "h_t1", col_var_index: null, col_label: "T1", role: "response" })
  ];
  const { result } = driver.runAnalysis([], resps, dbs, { mode: "chart", chart_label_format: "n" });
  const layout = result.analysis[0].chart.spec.layout;
  assert.equal(layout.yaxis.title.text, "Count");
});

test("chart_show_xaxis_title=false: blanks xaxis.title.text on every chart entry", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const { result } = driver.runAnalysis(preds, [], dbs, { mode: "chart", chart_show_xaxis_title: false, chart_label_format: "n" });
  assert.equal(result.analysis[0].chart.spec.layout.xaxis.title.text, "", "x-axis title blanked");
  // y-axis unaffected.
  assert.equal(result.analysis[0].chart.spec.layout.yaxis.title.text, "Count");
});

test("chart_show_yaxis_title=false: blanks yaxis.title.text on every chart entry", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const { result } = driver.runAnalysis(preds, [], dbs, { mode: "chart", chart_show_yaxis_title: false });
  assert.equal(result.analysis[0].chart.spec.layout.yaxis.title.text, "");
  // x-axis unaffected.
  assert.equal(result.analysis[0].chart.spec.layout.xaxis.title.text, "Group");
});

test("chart_show_xaxis_title=false: reclaims margin.b (previously reserved for the title)", () => {
  // chart_q_q emits `margin: { t:60, r:30, b:80, l:60 }`. Hiding the x-axis title
  // should reclaim ~25px from margin.b so the plot area recovers vertical space.
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "Outcome", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["y","n","y","n"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Outcome", role: "response" })];
  // Baseline (title visible): margin.b = 80 as emitted by chart_q_q.
  const shown = driver.runAnalysis(preds, resps, dbs, { mode: "chart" });
  assert.equal(shown.result.analysis[0].chart.spec.layout.margin.b, 80);
  // Hidden: margin.b reduced by 25 → 55.
  const hidden = driver.runAnalysis(preds, resps, dbs, { mode: "chart", chart_show_xaxis_title: false });
  assert.equal(hidden.result.analysis[0].chart.spec.layout.margin.b, 55);
});

test("chart_show_yaxis_title=false: reclaims margin.l (min-clamped for numeric tick room)", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "Outcome", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["y","n","y","n"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Outcome", role: "response" })];
  // chart_q_q emits margin.l = 60. Reduced by 25 → 35 → clamped to min 40.
  const hidden = driver.runAnalysis(preds, resps, dbs, { mode: "chart", chart_show_yaxis_title: false });
  assert.equal(hidden.result.analysis[0].chart.spec.layout.margin.l, 40, "clamped to MIN_MARGIN_L to keep room for numeric tick text");
});

test("axis titles hidden: charts without a title object (chart_n xaxis) DON'T reduce margin", () => {
  // chart_n uses xaxis tick text for the var label, no xaxis.title.text is set.
  // The post-processor guard `layout.xaxis?.title` prevents margin reduction here.
  const n1 = {
    col_hash: "h_n1", col_label: "Age", col_type: "n", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["25","30","35","40"] },
    col_vars: []
  };
  const dbs = { db: { columns: [n1] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_n1", col_var_index: null, col_label: "Age", role: "predictor" })];
  const hidden = driver.runAnalysis(preds, [], dbs, { mode: "chart", chart_show_xaxis_title: false });
  // chart_n emits margin: { t:30, r:30, b:50, l:70 } — b unchanged since xaxis has no title.
  assert.equal(hidden.result.analysis[0].chart.spec.layout.margin.b, 50, "no title → no margin reduction");
});

test("chart_show_title (default false): result.chart_options.show_title carries the flag", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const off = driver.runAnalysis(preds, [], dbs, { mode: "chart" });
  assert.equal(off.result.chart_options?.show_title, false, "default false");
  const on = driver.runAnalysis(preds, [], dbs, { mode: "chart", chart_show_title: true });
  assert.equal(on.result.chart_options?.show_title, true);
});

test("exportCombinedAsChartHTML: show_title=false omits .statz-chart-title for chart cells", () => {
  const result = {
    analysis: [{ predictor: "MyVar", chart: { type: "bar", spec: { data: [], layout: {} } } }],
    chart_options: { show_title: false }
  };
  const html = exporters.exportCombinedAsChartHTML(result);
  assert.equal(html.includes('class="statz-chart-title"'), false, "no title div in chart cell");
  // The data-spec div still emitted.
  assert.match(html, /<div class="statz-chart" data-spec="/);
});

test("exportCombinedAsChartHTML: show_title=false still keeps heading on WARNING cells", () => {
  const result = {
    analysis: [
      { predictor: "Rejected", table: { warning: "paired analysis skipped" } },
      { predictor: "OK", chart: { type: "bar", spec: { data: [], layout: {} } } }
    ],
    chart_options: { show_title: false }
  };
  const html = exporters.exportCombinedAsChartHTML(result);
  // Warning cell keeps its heading (statz-chart-title is INSIDE the warning cell).
  assert.match(html, /statz-chart-cell--warning[\s\S]*statz-chart-title[^>]*>Rejected/);
  // Regular chart cell has NO title div even though it has a predictor label.
  assert.equal(/<div class="statz-chart-cell"><div class="statz-chart-title"/.test(html), false);
});

test("exportCombinedAsChartHTML: show_title defaults to visible when chart_options absent (legacy payload compat)", () => {
  const result = {
    analysis: [{ predictor: "MyVar", chart: { type: "bar", spec: { data: [], layout: {} } } }]
    // no chart_options key at all — represents pre-toggle result payloads
  };
  const html = exporters.exportCombinedAsChartHTML(result);
  assert.match(html, /<div class="statz-chart-title">MyVar<\/div>/, "legacy payloads keep the heading");
});

test("title-visibility options: default normalization matches spec (title hidden, axes visible)", () => {
  const merged = Statz.getDefaultAnalysisOptions({});
  assert.equal(merged.chart_show_title, false, "main title hidden by default");
  assert.equal(merged.chart_show_xaxis_title, true, "x-axis title visible by default");
  assert.equal(merged.chart_show_yaxis_title, true, "y-axis title visible by default");
  // Non-boolean coerced by === true / !== false.
  const custom = Statz.getDefaultAnalysisOptions({
    chart_show_title: 1, // truthy but not true → false
    chart_show_xaxis_title: 0, // falsy but not explicit false → still true (!== false)
    chart_show_yaxis_title: false // explicit false → false
  });
  assert.equal(custom.chart_show_title, false);
  assert.equal(custom.chart_show_xaxis_title, true, "0 !== false, so still visible");
  assert.equal(custom.chart_show_yaxis_title, false);
});

test("chart_show_points / chart_central_tendency: default normalization", () => {
  const def = Statz.getDefaultAnalysisOptions({});
  assert.equal(def.chart_show_points, true, "points layer visible by default (backward compat)");
  assert.equal(def.chart_central_tendency, "mean", "mean by default");
  // Coercion:
  // - chart_show_points uses `!== false` → any non-false value stays true.
  // - chart_central_tendency uses strict equality with 'median' → anything else falls back to 'mean'.
  const off = Statz.getDefaultAnalysisOptions({ chart_show_points: false });
  assert.equal(off.chart_show_points, false);
  const median = Statz.getDefaultAnalysisOptions({ chart_central_tendency: "median" });
  assert.equal(median.chart_central_tendency, "median");
  const garbage = Statz.getDefaultAnalysisOptions({ chart_central_tendency: "mode" });
  assert.equal(garbage.chart_central_tendency, "mean", "unknown values fall back to 'mean'");
});

// ---------------------------------------------------------------------------
// Legend layout consolidation — chart_legend_position / chart_show_legend_title /
// chart_legend_title_wrap / chart_legend_labels_wrap. Applies to chart_q_q,
// chart_paired_q, chart_likert.
// ---------------------------------------------------------------------------

test("chart_q_q default legend: top-oriented, small font, title present, wrap applied to trace names + title", () => {
  // Trigger via runAnalysis so normalized defaults flow through.
  const q1 = {
    col_hash: "h_q1", col_label: "Group", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b","a","b"] },
    col_vars: []
  };
  // 5-word title triggers wrapping at the default title_wrap=4.
  // 3-word trace names ("positive test result") trigger wrapping at default labels_wrap=2.
  const q2 = {
    col_hash: "h_q2", col_label: "Final Post Intervention Outcome Result", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null,
      raw_values: ["positive test result","negative test result","positive test result","negative test result","positive test result","negative test result"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Group", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Final Post Intervention Outcome Result", role: "response" })];
  // percent_by 'row' keeps the RESPONSE in the legend, where this test's long label and
  // multi-word levels live. The default 'col' puts the response on the category axis instead,
  // which would leave these wrap assertions inspecting a one-word predictor and pass vacuously.
  const { result } = driver.runAnalysis(preds, resps, dbs, { mode: "chart", percent_by: "row" });
  const legend = result.analysis[0].chart.spec.layout.legend;
  // Position default 'top': horizontal orientation + centered above the plot.
  assert.equal(legend.orientation, "h");
  assert.equal(legend.xanchor, "center");
  assert.equal(legend.yanchor, "bottom");
  assert.ok(legend.y > 1, "legend y anchored above the plot area");
  // Fixed small font.
  assert.equal(legend.font.size, 11);
  // Title wrapped at default 4 words: 5 words → "Final Post Intervention Outcome<br>Result".
  assert.equal(legend.title.text, "Final Post Intervention Outcome<br>Result");
  // Trace names wrapped at default 2 words: 3-word entries → "<first two words><br><third>".
  const traces = result.analysis[0].chart.spec.data;
  // Both traces (positive/negative) should wrap identically. Order is alpha-sorted.
  assert.equal(traces.length, 2);
  traces.forEach((tr) => assert.match(tr.name, /^\S+ \S+<br>\S+$/, `entry "${tr.name}" wrapped at 2 words`));
});

test("chart_q_q chart_legend_position='right' restores vertical/right (previous default)", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "G", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "R", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["y","n","y"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "G", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "R", role: "response" })];
  const { result } = driver.runAnalysis(preds, resps, dbs, { mode: "chart", chart_legend_position: "right" });
  const legend = result.analysis[0].chart.spec.layout.legend;
  assert.equal(legend.orientation, "v", "right position → vertical orientation");
  // No horizontal-position anchors when right (Plotly default).
  assert.equal(legend.xanchor, undefined);
  assert.equal(legend.yanchor, undefined);
});

test("chart_q_q chart_legend_position='bottom' → horizontal below plot", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "G", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "R", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["y","n"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "G", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "R", role: "response" })];
  const { result } = driver.runAnalysis(preds, resps, dbs, { mode: "chart", chart_legend_position: "bottom" });
  const legend = result.analysis[0].chart.spec.layout.legend;
  assert.equal(legend.orientation, "h");
  // Anchored to the figure's bottom edge, not offset below the plot area — see the bottom-legend
  // clearance test for why a paper-referenced offset cannot hold.
  assert.equal(legend.yref, "container");
  assert.equal(legend.y, 0);
  assert.equal(legend.yanchor, "bottom");
});

test("chart_q_q chart_show_legend_title=false blanks the legend title text", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "G", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "Long Response Name", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["y","n"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "G", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Long Response Name", role: "response" })];
  const { result } = driver.runAnalysis(preds, resps, dbs, { mode: "chart", chart_show_legend_title: false });
  assert.equal(result.analysis[0].chart.spec.layout.legend.title.text, "");
});

test("chart_q_q: chart_legend_title_wrap and chart_legend_labels_wrap gate independently", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "G", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["a","b","a","b"] },
    col_vars: []
  };
  // Title "Very Long Response Variable" (4 words), trace level "Extremely Long Response Level" (4 words).
  const q2 = {
    col_hash: "h_q2", col_label: "Very Long Response Variable", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null,
      raw_values: ["Extremely Long Response Level","Short","Extremely Long Response Level","Short"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "G", role: "predictor" })];
  const resps = [JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Very Long Response Variable", role: "response" })];

  // Case A: title_wrap=3 (wraps 4-word title), labels_wrap=10 (leaves 4-word entries intact).
  const caseA = driver.runAnalysis(preds, resps, dbs, {
    mode: "chart", percent_by: "row", chart_legend_title_wrap: 3, chart_legend_labels_wrap: 10
  });
  const legendA = caseA.result.analysis[0].chart.spec.layout.legend;
  assert.equal(legendA.title.text, "Very Long Response<br>Variable", "title wrapped at 3");
  const wrappedInA = caseA.result.analysis[0].chart.spec.data.find((tr) => tr.name.includes("<br>"));
  assert.equal(wrappedInA, undefined, "entries NOT wrapped when labels_wrap=10");

  // Case B: title_wrap=10 (leaves 4-word title intact), labels_wrap=2 (wraps 4-word entries).
  const caseB = driver.runAnalysis(preds, resps, dbs, {
    mode: "chart", percent_by: "row", chart_legend_title_wrap: 10, chart_legend_labels_wrap: 2
  });
  const legendB = caseB.result.analysis[0].chart.spec.layout.legend;
  assert.equal(legendB.title.text, "Very Long Response Variable", "title NOT wrapped when title_wrap=10");
  const wrappedInB = caseB.result.analysis[0].chart.spec.data.find((tr) => tr.name.includes("<br>"));
  assert.equal(wrappedInB.name, "Extremely Long<br>Response Level", "entries wrapped at 2");
});

test("chart_paired_q: legend layout uses the same helper (top by default)", () => {
  const t0 = {
    col_hash: "h_t0", col_label: "T0", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["yes","no","yes"] },
    col_vars: []
  };
  const t1 = {
    col_hash: "h_t1", col_label: "T1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ["no","no","yes"] },
    col_vars: []
  };
  const dbs = { db: { columns: [t0, t1] } };
  const resps = [
    JSON.stringify({ database_id: "db", col_hash: "h_t0", col_var_index: null, col_label: "T0", role: "response" }),
    JSON.stringify({ database_id: "db", col_hash: "h_t1", col_var_index: null, col_label: "T1", role: "response" })
  ];
  const { result } = driver.runAnalysis([], resps, dbs, { mode: "chart" });
  const legend = result.analysis[0].chart.spec.layout.legend;
  assert.equal(legend.orientation, "h", "paired_q also gets top-horizontal by default");
  assert.equal(legend.font.size, 11);
});

test("chart_likert: legend uses shared helper; no title (levels are self-describing)", () => {
  const q1 = {
    col_hash: "h_q1", col_label: "Statement 1", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null,
      raw_values: ["agree","neutral","agree","disagree","neutral","agree"] },
    col_vars: []
  };
  const q2 = {
    col_hash: "h_q2", col_label: "Statement 2", col_type: "q", col_sep: "",
    col_values: { col_compact: false, labels: null, codes: null,
      raw_values: ["neutral","neutral","disagree","disagree","agree","agree"] },
    col_vars: []
  };
  const dbs = { db: { columns: [q1, q2] } };
  const preds = [
    JSON.stringify({ database_id: "db", col_hash: "h_q1", col_var_index: null, col_label: "Statement 1", role: "predictor" }),
    JSON.stringify({ database_id: "db", col_hash: "h_q2", col_var_index: null, col_label: "Statement 2", role: "predictor" })
  ];
  const { result } = driver.runAnalysis(preds, [], dbs, { mode: "chart", chart_likert_enabled: true });
  const legend = result.analysis[0].chart.spec.layout.legend;
  // Likert passes no meta.title to buildLegendLayout → title stays empty regardless of show_legend_title.
  assert.equal(legend.title.text, "", "likert legend has no title (levels self-describe)");
  // Font size and orientation still consistent with the helper.
  assert.equal(legend.font.size, 11);
  assert.equal(legend.orientation, "h");
});

test("legend options: gated on multi-trace flags only — has_q alone must NOT surface them", () => {
  // has_q alone (Profile A chart_q single-bar) has no legend → controls hidden.
  const qAlone = Statz.getAvailableOptions(['has_q'], 'chart').map((o) => o.name);
  assert.ok(!qAlone.includes('chart_legend_position'), 'legend_position hidden for has_q alone');
  assert.ok(!qAlone.includes('chart_legend_labels_wrap'), 'legend_labels_wrap hidden for has_q alone');
  assert.ok(!qAlone.includes('chart_show_legend_title'));
  assert.ok(!qAlone.includes('chart_legend_title_wrap'));
  // has_likert_eligible → position + labels_wrap visible (likert chart has a legend).
  const likert = Statz.getAvailableOptions(['has_q', 'has_likert_eligible'], 'chart').map((o) => o.name);
  assert.ok(likert.includes('chart_legend_position'));
  assert.ok(likert.includes('chart_legend_labels_wrap'));
  // title + title_wrap remain hidden even under likert — likert has no meta.title.
  assert.ok(!likert.includes('chart_show_legend_title'));
  assert.ok(!likert.includes('chart_legend_title_wrap'));
  // has_qq (Profile C) → all 4 legend options visible.
  const qq = Statz.getAvailableOptions(['has_qq'], 'chart').map((o) => o.name);
  ['chart_legend_position', 'chart_show_legend_title', 'chart_legend_title_wrap', 'chart_legend_labels_wrap']
    .forEach((name) => assert.ok(qq.includes(name), `${name} must surface for has_qq`));
});

test("legend options: default normalization", () => {
  const def = Statz.getDefaultAnalysisOptions({});
  assert.equal(def.chart_legend_position, "top");
  assert.equal(def.chart_show_legend_title, true);
  assert.equal(def.chart_legend_title_wrap, 4, "title default higher — title has more room in top/bottom legends");
  assert.equal(def.chart_legend_labels_wrap, 2, "entries default 2 — trace pills stay compact");
  // Enum coercion for position: unknown values fall back to 'top'.
  const bad = Statz.getDefaultAnalysisOptions({ chart_legend_position: "left" });
  assert.equal(bad.chart_legend_position, "top", "unknown positions fall back to default");
  // Number coercion for wraps.
  const titleBad = Statz.getDefaultAnalysisOptions({ chart_legend_title_wrap: "abc" });
  assert.equal(titleBad.chart_legend_title_wrap, 4);
  const labelsBad = Statz.getDefaultAnalysisOptions({ chart_legend_labels_wrap: "abc" });
  assert.equal(labelsBad.chart_legend_labels_wrap, 2);
});

// ---------------------------------------------------------------------------
// Phase 7 — DOCX export primitives (chartSpecToImage and friends)
// ---------------------------------------------------------------------------

import * as loader from "../loader.js";

// Existence + signature ------------------------------------------------------

test("loader: exports chartSpecToImage / chartSpecsToImages / analysisResultToImages", () => {
  assert.equal(typeof loader.chartSpecToImage, "function");
  assert.equal(typeof loader.chartSpecsToImages, "function");
  assert.equal(typeof loader.analysisResultToImages, "function");
});

// Browser-environment guard --------------------------------------------------

test("chartSpecToImage: rejects in Node (no document) with a clear message", async () => {
  const prevDoc = globalThis.document;
  delete globalThis.document;
  try {
    await assert.rejects(
      () => loader.chartSpecToImage({ data: [], layout: {} }),
      /requires a browser environment/
    );
  } finally {
    if (prevDoc) globalThis.document = prevDoc;
  }
});

test("chartSpecToImage: rejects when Plotly absent (with browser shim, no window.Plotly)", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  // Minimal shim: document exists, window exists, but no Plotly.
  globalThis.document = /** @type {any} */ ({ createElement: () => ({}), body: { appendChild: () => {} } });
  globalThis.window = /** @type {any} */ ({});
  try {
    await assert.rejects(
      () => loader.chartSpecToImage({ data: [], layout: {} }),
      /window\.Plotly not available/
    );
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

test("chartSpecToImage: rejects with clear message on invalid spec", async () => {
  // Need browser shim WITH Plotly mock so we get past the env/lib checks
  // and reach the spec validation.
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = /** @type {any} */ ({ createElement: () => ({}), body: { appendChild: () => {} } });
  globalThis.window = /** @type {any} */ ({
    Plotly: { newPlot: () => Promise.resolve(), toImage: () => Promise.resolve('data:'), purge: () => {} }
  });
  try {
    await assert.rejects(
      () => loader.chartSpecToImage(null),
      /invalid spec/
    );
    await assert.rejects(
      () => loader.chartSpecToImage({ notData: true }),
      /invalid spec/
    );
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

// chartSpecsToImages -------------------------------------------------------

test("chartSpecsToImages: empty input returns empty array", async () => {
  assert.deepEqual(await loader.chartSpecsToImages([]), []);
  assert.deepEqual(await loader.chartSpecsToImages(null), []);
});

test("chartSpecsToImages: with shim renders specs serially and returns data URLs in order", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const renderOrder = [];
  const removed = [];
  let plotCalls = 0;
  globalThis.document = /** @type {any} */ ({
    createElement: () => {
      const el = { style: {}, remove: () => removed.push(el) };
      return el;
    },
    body: { appendChild: () => {} }
  });
  globalThis.window = /** @type {any} */ ({
    Plotly: {
      newPlot: (host, data) => { plotCalls++; renderOrder.push(data[0]?.id); return Promise.resolve(); },
      toImage: () => Promise.resolve(`data:image/png;base64,X${plotCalls}`),
      purge: () => {}
    }
  });
  try {
    const specs = [
      { data: [{ id: "a" }], layout: {} },
      { data: [{ id: "b" }], layout: {} },
      { data: [{ id: "c" }], layout: {} }
    ];
    const images = await loader.chartSpecsToImages(specs);
    assert.deepEqual(renderOrder, ["a", "b", "c"], "rendered serially in input order");
    assert.equal(images.length, 3);
    assert.equal(removed.length, 3, "host divs cleaned up after each render");
    images.forEach((url) => assert.match(url, /^data:image\/png;base64,/));
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

// analysisResultToImages ---------------------------------------------------

test("analysisResultToImages: empty / invalid input → []", async () => {
  assert.deepEqual(await loader.analysisResultToImages(null), []);
  assert.deepEqual(await loader.analysisResultToImages({}), []);
  assert.deepEqual(await loader.analysisResultToImages({ analysis: [] }), []);
});

test("analysisResultToImages: passes through warning entries with image=null", async () => {
  // No Plotly needed because the only entries are warnings (image branch not reached).
  const result = {
    analysis: [
      { predictor: null, response: "T0 × T1", table: { warning: "mixed types" } },
      { predictor: "L1", response: "L2", table: { warning: "list × list requires subsets" } }
    ]
  };
  const out = await loader.analysisResultToImages(result);
  assert.equal(out.length, 2);
  out.forEach((entry) => {
    assert.equal(entry.image, null);
    assert.ok(entry.warning);
  });
  assert.equal(out[0].response, "T0 × T1");
});

test("analysisResultToImages: mixes warning + chart entries; preserves order", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = /** @type {any} */ ({
    createElement: () => ({ style: {}, remove: () => {} }),
    body: { appendChild: () => {} }
  });
  let counter = 0;
  globalThis.window = /** @type {any} */ ({
    Plotly: {
      newPlot: () => Promise.resolve(),
      toImage: () => Promise.resolve(`data:image/png;base64,IMG${++counter}`),
      purge: () => {}
    }
  });
  try {
    const result = {
      analysis: [
        { predictor: "A", chart: { type: "scatter", spec: { data: [{}], layout: {} } } },
        { predictor: null, response: "rejected", table: { warning: "nope" } },
        { predictor: "B", chart: { type: "bar", spec: { data: [{}], layout: {} } } }
      ]
    };
    const out = await loader.analysisResultToImages(result);
    assert.equal(out.length, 3);
    assert.equal(out[0].image, "data:image/png;base64,IMG1");
    assert.equal(out[0].predictor, "A");
    assert.equal(out[0].warning, null);
    assert.equal(out[1].image, null);
    assert.equal(out[1].warning, "nope");
    assert.equal(out[2].image, "data:image/png;base64,IMG2");
    assert.equal(out[2].predictor, "B");
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

// ---------------------------------------------------------------------------
// exportCombinedAsChartHTML — no inline scripts (MutationObserver drives rendering)
// ---------------------------------------------------------------------------

test("exportCombinedAsChartHTML: emits NO inline <script> — rendering flows via startAutoRender's MutationObserver", () => {
  // Regression guard against reintroducing the self-rendering <script>: browsers strip
  // scripts injected via innerHTML (Bubble's HTML element mount path), so the observer
  // path in core/loader.js is the sole driver. Keeping the HTML script-free simplifies
  // the payload and makes the render lifecycle single-sourced.
  const result = { analysis: [{ predictor: "A", chart: { type: "x", spec: { data: [], layout: {} } } }] };
  const html = exporters.exportCombinedAsChartHTML(result);
  assert.equal(html.includes('<script'), false, 'no <script> in the fragment output');
  // Grid + cells still present — the payload the observer consumes.
  assert.match(html, /<div class="statz-chart-grid">/);
  assert.match(html, /<div class="statz-chart"[^>]*data-spec="/);
});

test("exportCombinedAsChartHTML: chart container has fixed height (not min-height + flex)", () => {
  // Rationale: `.statz-chart { min-height: 320px; flex: 1 }` (previous shape) let Plotly's
  // fallback 700x450 render (when clientWidth=0 at newPlot time) grow the flex parent to
  // 450px, and ResizeObserver then locked the container at 450 forever. A fixed height
  // caps the container so any fallback render collapses back to the intended size on the
  // first resize call. Also gives Plotly enough top margin to render axis / category
  // labels that were cropped at 320.
  const html = exporters.exportCombinedAsChartHTML({ analysis: [] });
  assert.match(html, /\.statz-chart\{height:400px;width:100%;\}/);
  // Regression guard: the old `flex:1;min-height:320px` shape must not reappear on
  // `.statz-chart` — either would re-enable the fallback-locks-container bug.
  assert.equal(html.includes('.statz-chart{flex:1'), false, 'no flex:1 on .statz-chart');
  assert.equal(html.includes('min-height:320px'), false, 'no min-height on .statz-chart');
});

test("exportCombinedAsChartHTML: the trailing-odd chart cell is centred and capped by aspect", () => {
  // An odd count leaves the last row half-empty. The cell spans both columns and centres, but the
  // cap comes from PROPORTION rather than from matching the siblings: cell height is fixed at
  // 400px, so a full-bleed chart on a wide element renders near 3:1 — stretched. 760px lands
  // around 2:1 while still reclaiming most of the empty half. Pure CSS, no JS branching.
  const html = exporters.exportCombinedAsChartHTML({ analysis: [] });
  assert.match(html, /\.statz-chart-cell:last-child:nth-child\(odd\)/);
  assert.match(html, /grid-column:1 \/ -1/);
  assert.match(html, /justify-self:center/);
  assert.match(html, /max-width:min\(75%, 760px\)/);
  // The 75% floor is load-bearing: an absolute cap alone collapses to full width on any element
  // narrower than it, which made 'auto' indistinguishable from 'full' on an 800px element.
  assert.equal(html.includes('max-width:min(100%, 760px)'), false);
  // Single-column layout lifts the cap — 75% of a lone column would leave the last chart
  // narrower than its siblings.
  assert.match(html, /@media \(max-width:768px\)\{\.statz-chart-cell:last-child:nth-child\(odd\)\{max-width:none;\}\}/);
  // The cell must not be pinned to the sibling column width any more.
  assert.equal(html.includes('max-width:calc(50% - 8px)'), false);
});

// ---------------------------------------------------------------------------
// startAutoRender — MutationObserver-based auto-render for the Bubble HTML
// element (which injects our fragment via innerHTML, stripping <script> execution).
// ---------------------------------------------------------------------------

test("loader: exports startAutoRender", () => {
  assert.equal(typeof loader.startAutoRender, "function");
});

test("startAutoRender: returns {installed:false} in Node (no document)", () => {
  const prevDoc = globalThis.document;
  delete globalThis.document;
  loader._resetAutoRenderForTests();
  try {
    const result = loader.startAutoRender();
    assert.deepEqual(result, { installed: false });
  } finally {
    if (prevDoc) globalThis.document = prevDoc;
    loader._resetAutoRenderForTests();
  }
});

test("startAutoRender: idempotent — second call is a no-op even with a fresh document", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const calls = [];
  class MockMO { constructor() { calls.push('ctor'); } observe() { calls.push('observe'); } }
  globalThis.document = /** @type {any} */ ({
    body: {},
    querySelectorAll: () => [],
    addEventListener: () => {}
  });
  globalThis.window = /** @type {any} */ ({ MutationObserver: MockMO });
  loader._resetAutoRenderForTests();
  try {
    const a = loader.startAutoRender();
    const b = loader.startAutoRender();
    assert.deepEqual(a, { installed: true }, "first call installs");
    assert.deepEqual(b, { installed: false }, "second call no-ops");
    assert.equal(calls.filter(c => c === 'ctor').length, 1, "only one observer created");
    assert.equal(calls.filter(c => c === 'observe').length, 1);
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
    loader._resetAutoRenderForTests();
  }
});

test("startAutoRender: no crash when window.MutationObserver is missing", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = /** @type {any} */ ({
    body: {},
    querySelectorAll: () => []
  });
  globalThis.window = /** @type {any} */ ({}); // no MutationObserver
  loader._resetAutoRenderForTests();
  try {
    const result = loader.startAutoRender();
    // Installed=true because guard flipped, but no observer was attached — safe fallback.
    assert.deepEqual(result, { installed: true });
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
    loader._resetAutoRenderForTests();
  }
});

test("startAutoRender: performs initial sweep on install (renders pre-existing placeholders)", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  let newPlotCalls = 0;
  const preRendered = { classList: { contains: (c) => c === 'statz-chart' } }; // pretend absent dataset.rendered
  const fakeDiv = {
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  };
  globalThis.document = /** @type {any} */ ({
    body: {},
    querySelectorAll: (sel) => sel === '.statz-chart' ? [fakeDiv] : []
  });
  globalThis.window = /** @type {any} */ ({
    MutationObserver: class { observe() {} },
    Plotly: {
      newPlot: () => { newPlotCalls++; return Promise.resolve(); }
    }
  });
  loader._resetAutoRenderForTests();
  try {
    loader.startAutoRender();
    assert.equal(newPlotCalls, 1, "initial sweep called Plotly.newPlot on the pre-existing placeholder");
    assert.equal(fakeDiv.dataset.rendered, '1', "placeholder marked as rendered");
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
    loader._resetAutoRenderForTests();
  }
});

test("startAutoRender: observer callback re-sweeps when a new .statz-chart mounts", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  let observerCallback = null;
  let placeholders = [];
  let renderCallCount = 0;
  const makeDiv = () => ({
    nodeType: 1,   // ELEMENT_NODE — the observer callback filters non-elements out
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  });
  globalThis.document = /** @type {any} */ ({
    body: {},
    querySelectorAll: () => placeholders
  });
  globalThis.window = /** @type {any} */ ({
    MutationObserver: class {
      constructor(cb) { observerCallback = cb; }
      observe() {}
    },
    Plotly: {
      newPlot: () => { renderCallCount++; return Promise.resolve(); }
    }
  });
  loader._resetAutoRenderForTests();
  try {
    loader.startAutoRender();
    assert.equal(renderCallCount, 0, "no placeholders yet → no render");
    // Simulate Bubble mounting a new placeholder via innerHTML.
    const newDiv = makeDiv();
    placeholders = [newDiv];
    // Fire the observer as the browser would.
    observerCallback([{ addedNodes: [newDiv] }]);
    assert.equal(renderCallCount, 1, "new placeholder triggered a sweep");
    // Firing again on the same rendered placeholder → idempotent skip.
    observerCallback([{ addedNodes: [newDiv] }]);
    assert.equal(renderCallCount, 1, "already-rendered placeholder not re-plotted");
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
    loader._resetAutoRenderForTests();
  }
});

// ---------------------------------------------------------------------------
// renderCharts — ResizeObserver install (keeps SVG sized to container)
// ---------------------------------------------------------------------------

test("renderCharts: installs a ResizeObserver on each successfully rendered placeholder", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const observed = [];
  class MockRO {
    constructor(cb) { this.cb = cb; this.disconnected = false; }
    observe(el) { observed.push(el); this.el = el; }
    disconnect() { this.disconnected = true; }
  }
  const fakeDiv = {
    nodeType: 1,
    isConnected: true,
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  };
  globalThis.document = /** @type {any} */ ({
    querySelectorAll: (sel) => sel === '.statz-chart' ? [fakeDiv] : []
  });
  globalThis.window = /** @type {any} */ ({
    Plotly: {
      newPlot: () => Promise.resolve(),
      Plots: { resize: () => {} }
    },
    ResizeObserver: MockRO,
    requestAnimationFrame: (cb) => setTimeout(cb, 0)
  });
  try {
    const s = loader.renderCharts();
    assert.equal(s.rendered, 1);
    assert.equal(observed.length, 1, 'ResizeObserver.observe was called once on the div');
    assert.equal(observed[0], fakeDiv);
    assert.ok(fakeDiv._statzResizeObserver, 'observer stashed on the div for cleanup / de-dup');
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

test("renderCharts: idempotent — a second call does not re-attach an observer", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  let observerCtors = 0;
  class MockRO { constructor() { observerCtors++; } observe() {} disconnect() {} }
  const fakeDiv = {
    nodeType: 1, isConnected: true,
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  };
  globalThis.document = /** @type {any} */ ({
    querySelectorAll: () => [fakeDiv]
  });
  globalThis.window = /** @type {any} */ ({
    Plotly: { newPlot: () => Promise.resolve(), Plots: { resize: () => {} } },
    ResizeObserver: MockRO,
    requestAnimationFrame: (cb) => cb()
  });
  try {
    loader.renderCharts();
    assert.equal(observerCtors, 1);
    // Second call — div already marked data-rendered='1', re-attach guarded by _statzResizeObserver.
    loader.renderCharts();
    assert.equal(observerCtors, 1, 'no duplicate observer installed');
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

test("renderCharts: ResizeObserver callback triggers Plotly.Plots.resize (debounced via rAF)", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const resizeCalls = [];
  let capturedCallback = null;
  class MockRO {
    constructor(cb) { capturedCallback = cb; }
    observe() {}
    disconnect() {}
  }
  const fakeDiv = {
    nodeType: 1, isConnected: true,
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  };
  globalThis.document = /** @type {any} */ ({ querySelectorAll: () => [fakeDiv] });
  globalThis.window = /** @type {any} */ ({
    Plotly: {
      newPlot: () => Promise.resolve(),
      Plots: { resize: (el) => resizeCalls.push(el) }
    },
    ResizeObserver: MockRO,
    requestAnimationFrame: (cb) => cb()
  });
  try {
    loader.renderCharts();
    assert.ok(capturedCallback, 'observer got a callback');
    // Simulate a browser layout change firing the observer.
    capturedCallback();
    assert.equal(resizeCalls.length, 1, 'Plotly.Plots.resize called once');
    assert.equal(resizeCalls[0], fakeDiv);
    // Two rapid successive fires within the same tick collapse into one rAF-batched resize.
    capturedCallback();
    capturedCallback();
    // (requestAnimationFrame stub is synchronous; both extra fires still reach resize since pending
    // flag flips false after each rAF. What matters is: no crash, no infinite loop.)
    assert.ok(resizeCalls.length >= 1);
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

test("renderCharts: ResizeObserver self-disconnects when div is detached from DOM", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  let capturedCallback = null;
  let disconnected = false;
  class MockRO {
    constructor(cb) { capturedCallback = cb; }
    observe() {}
    disconnect() { disconnected = true; }
  }
  const fakeDiv = {
    nodeType: 1, isConnected: true,
    classList: { contains: (c) => c === 'statz-chart' },
    dataset: {},
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} })
  };
  globalThis.document = /** @type {any} */ ({ querySelectorAll: () => [fakeDiv] });
  globalThis.window = /** @type {any} */ ({
    Plotly: { newPlot: () => Promise.resolve(), Plots: { resize: () => {} } },
    ResizeObserver: MockRO,
    requestAnimationFrame: (cb) => cb()
  });
  try {
    loader.renderCharts();
    // Simulate the div being detached (Bubble reorder or unmount).
    fakeDiv.isConnected = false;
    capturedCallback();
    assert.ok(disconnected, 'observer disconnected itself when div left the DOM');
    assert.equal(fakeDiv._statzResizeObserver, undefined, 'stashed ref cleaned up');
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
  }
});

test("startAutoRender: MutationObserver disconnects ResizeObservers on removedNodes (Bubble reorder cleanup)", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  let observerCallback = null;
  let disconnected = false;
  const detachedDiv = {
    nodeType: 1,
    classList: { contains: (c) => c === 'statz-chart' },
    _statzResizeObserver: { disconnect: () => { disconnected = true; } }
  };
  globalThis.document = /** @type {any} */ ({
    body: {},
    querySelectorAll: () => []
  });
  globalThis.window = /** @type {any} */ ({
    MutationObserver: class {
      constructor(cb) { observerCallback = cb; }
      observe() {}
    }
  });
  loader._resetAutoRenderForTests();
  try {
    loader.startAutoRender();
    // Simulate Bubble removing a chart element from the DOM.
    observerCallback([{ addedNodes: [], removedNodes: [detachedDiv] }]);
    assert.ok(disconnected, 'ResizeObserver disconnected on removedNodes');
    assert.equal(detachedDiv._statzResizeObserver, undefined, 'stashed ref cleared');
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
    loader._resetAutoRenderForTests();
  }
});

test("chart_title_wrap breaks the variable label in axis titles, on every chart shape", () => {
  // The reported case: a long variable label rendered on one line. chart_x_label_wrap only ever
  // touched the CATEGORY tick labels, so a chart whose levels are short ("female"/"male") showed
  // no effect however the option was set — the long text lives in layout.*.title.text.
  const LONG = 'Internacao por doenca relacionada ao tabagismo com agravo sanitario de ultima urgencia';
  const sig = (hash) => JSON.stringify({ database_id: 'dbA', col_hash: hash, col_label: LONG, col_var_index: null });
  const spec = (type, values, sep, options) => {
    const col = Statz.makeColumn(values, { col_type: type, col_sep: sep, var_label: LONG, includeBaseVariant: true });
    col.col_hash = 'h'; col.col_label = LONG;
    return Statz.runAnalysis([sig('h')], [], { dbA: { columns: [col] } },
      Statz.getDefaultAnalysisOptions({ mode: 'chart', ...options })).result.analysis[0].chart.spec;
  };
  // Wherever the variable label lands — x title, y title, or n's ticktext — it must be wrapped.
  const labelText = (s) => [s.layout.xaxis?.title?.text, s.layout.yaxis?.title?.text, s.layout.xaxis?.ticktext?.[0]]
    .find((t) => String(t ?? '').includes('Internacao')) ?? '';

  const shapes = [
    ['q, few levels (vertical bar)', 'q', Array.from({ length: 8 }, (_, i) => ['sim', 'nao'][i % 2]), undefined],
    ['q, many levels (horizontal)', 'q', Array.from({ length: 30 }, (_, i) => `n${i % 10}`), undefined],
    ['l', 'l', Array.from({ length: 8 }, () => 'a;b;c'), ';'],
    ['n (label sits in ticktext)', 'n', Array.from({ length: 8 }, (_, i) => String(i + 1)), undefined]
  ];
  for (const [name, type, values, sep] of shapes) {
    assert.ok(labelText(spec(type, values, sep, {})).includes('<br>'), `${name}: wrapped by default`);
    assert.equal(labelText(spec(type, values, sep, { chart_title_wrap: 0 })).includes('<br>'), false,
      `${name}: 0 disables wrapping`);
  }

  // Independent knobs: the title wrap must not disturb the category ticks, and vice versa.
  const multiWordLevels = Array.from({ length: 8 }, (_, i) => ['dor de cabeca forte', 'febre alta continua'][i % 2]);
  const ticks = (options) => spec('q', multiWordLevels, undefined, options).data[0].x[0];
  assert.equal(ticks({ chart_title_wrap: 0 }).includes('<br>'), true, 'ticks follow chart_x_label_wrap alone');
  assert.equal(ticks({ chart_x_label_wrap: 0 }).includes('<br>'), false);
  assert.ok(labelText(spec('q', multiWordLevels, undefined, { chart_x_label_wrap: 0 })).includes('<br>'),
    'and the title still wraps when the category wrap is off');
});

test("chart_width_mode: 'full' gives every chart a row of its own", () => {
  // A proportion-based cap covers the ordinary case, but a chart with many categories or long
  // level names sometimes wants the whole element. Layout choice about the grid, not about any
  // analysis shape — hence a container modifier rather than per-cell logic.
  const chart = (i) => ({ predictor: `V${i}`, response: null, chart: { type: 'bar', spec: { data: [], layout: {} } } });
  const html = (mode, n) => exporters.exportCombinedAsChartHTML({
    analysis: Array.from({ length: n }, (_, i) => chart(i)),
    lang: 'pt_br', chart_options: { show_title: false, width_mode: mode }
  });

  assert.match(html('full', 3), /<div class="statz-chart-grid statz-chart-grid--full"/);
  assert.match(html('auto', 3), /<div class="statz-chart-grid"/);
  // Absent or unknown values fall back to the two-column grid, so legacy payloads keep working.
  assert.match(exporters.exportCombinedAsChartHTML({ analysis: [chart(0)], chart_options: {} }),
    /<div class="statz-chart-grid"/);
  assert.match(exporters.exportCombinedAsChartHTML({ analysis: [chart(0)] }), /<div class="statz-chart-grid"/);

  // The modifier must undo the trailing-odd cap, or the last chart would come out NARROWER than
  // its siblings — the opposite of what this mode is for.
  const css = html('full', 3);
  assert.match(css, /\.statz-chart-grid--full\{grid-template-columns:1fr;\}/);
  assert.match(css, /\.statz-chart-grid--full \.statz-chart-cell:last-child:nth-child\(odd\)\{justify-self:stretch;max-width:none;\}/);
});

test("chart_width_mode: normalised and carried on result.chart_options", () => {
  assert.equal(Statz.getDefaultAnalysisOptions({}).chart_width_mode, 'auto');
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_width_mode: 'full' }).chart_width_mode, 'full');
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_width_mode: 'nonsense' }).chart_width_mode, 'auto');

  const col = Statz.makeColumn(['a', 'b', 'a'], { col_type: 'q', var_label: 'V', includeBaseVariant: true });
  col.col_hash = 'h'; col.col_label = 'V';
  const { result } = Statz.runAnalysis(
    [JSON.stringify({ database_id: 'dbA', col_hash: 'h', col_label: 'V', col_var_index: null })], [],
    { dbA: { columns: [col] } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_width_mode: 'full' }));
  assert.equal(result.chart_options.width_mode, 'full', 'the exporter reads it from here');
});

test("percent_by rides on result.chart_options — once per element, not once per sub-chart", () => {
  // Chart mode honours percent_by (it picks which variable groups the bars), but a chart result
  // records nothing else about it: the grouping survives only as trace names and axis categories,
  // which are wrapped, localised and interleaved with synthetic traces. So the value is carried
  // declaratively. The AI description of a figure is the consumer that needs it — "the
  // distribution of outcome across sexes" and "the distribution of sexes within each outcome"
  // describe the same bars and differ only by this option.
  const mk = (values, hash) => {
    const col = Statz.makeColumn(values, { col_type: 'q', var_label: hash, includeBaseVariant: true });
    col.col_hash = hash; col.col_label = hash;
    return col;
  };
  const list = Statz.makeColumn(['a;b', 'b;c', 'a;c', 'a;b'], { col_type: 'l', col_sep: ';', var_label: 'items', includeBaseVariant: true });
  list.col_hash = 'items'; list.col_label = 'items';
  const sex = mk(['f', 'm', 'f', 'm'], 'sex');
  const dbs = { dbA: { columns: [list, sex] } };
  const sig = (h) => JSON.stringify({ database_id: 'dbA', col_hash: h, col_label: h, col_var_index: null });

  const run = (over) => Statz.runAnalysis([sig('items')], [sig('sex')], dbs,
    Statz.getDefaultAnalysisOptions({ mode: 'chart', ...over })).result;

  // Every accepted value round-trips. Default is 'col', so asserting only 'col' would pass
  // against a builder that hardcoded the default and never read the option at all.
  assert.equal(run({}).chart_options.percent_by, 'col', 'default');
  assert.equal(run({ percent_by: 'row' }).chart_options.percent_by, 'row');
  assert.equal(run({ percent_by: 'total' }).chart_options.percent_by, 'total');

  // The storage argument, asserted rather than assumed: a list arm fans out to one entry per
  // item, and the option must NOT be copied onto each of them. Result_json is stored as text.
  const fanned = run({ percent_by: 'row' });
  assert.ok(fanned.analysis.length > 1, 'the list arm fanned out');
  assert.deepEqual(
    fanned.analysis.filter((e) => 'percent_by' in e), [],
    'percent_by belongs to the element, not to each sub-chart');

  // Table mode keeps it where it always was — on the table, per entry — and emits no chart bag.
  const asTable = Statz.runAnalysis([sig('items')], [sig('sex')], dbs,
    Statz.getDefaultAnalysisOptions({ mode: 'table', percent_by: 'row' })).result;
  assert.equal(asTable.chart_options, undefined, 'no chart bag on a table result');
  assert.equal(asTable.analysis[0].table.percent_by, 'row', 'table mode is untouched');
});

test("bar orientation follows the WRAPPED label width, not the raw one", () => {
  // The two features used to fight: chart_x_label_wrap broke a long level into short lines, and
  // the orientation heuristic still measured the unwrapped string and flipped horizontal anyway —
  // ignoring the wrap it had just applied. The width that matters is the one the label renders at.
  const levels = ['female - At vero eos et accusamus et iusto odio', 'male - Nam libero tempore, cum soluta'];
  const col = Statz.makeColumn(Array.from({ length: 20 }, (_, i) => levels[i % 2]),
    { col_type: 'q', var_label: 'sex', includeBaseVariant: true });
  col.col_hash = 'h'; col.col_label = 'sex';
  const sig = JSON.stringify({ database_id: 'dbA', col_hash: 'h', col_label: 'sex', col_var_index: null });
  const orientation = (chart_x_label_wrap) => Statz.runAnalysis([sig], [], { dbA: { columns: [col] } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_x_label_wrap }))
    .result.analysis[0].chart.spec.data[0].orientation;

  // Wrapped to 4 words or fewer per line, the labels fit side by side.
  for (const wrap of [1, 3, 4]) assert.equal(orientation(wrap), 'v', `wrap=${wrap}`);
  // Above the threshold the flip is still correct — the lines really are too wide.
  for (const wrap of [5, 99]) assert.equal(orientation(wrap), 'h', `wrap=${wrap}`);
  // Wrap disabled: nothing is broken up, so the raw 10-word width is the honest measure.
  assert.equal(orientation(0), 'h', 'a disabled wrap must not read as "zero words per line"');

  // The category-count arm is untouched: 10 short levels still flip regardless of the wrap.
  const many = Statz.makeColumn(Array.from({ length: 30 }, (_, i) => `n${i % 10}`),
    { col_type: 'q', var_label: 'm', includeBaseVariant: true });
  many.col_hash = 'h2'; many.col_label = 'm';
  assert.equal(Statz.runAnalysis(
    [JSON.stringify({ database_id: 'dbA', col_hash: 'h2', col_label: 'm', col_var_index: null })], [],
    { dbA: { columns: [many] } }, Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_x_label_wrap: 3 }))
    .result.analysis[0].chart.spec.data[0].orientation, 'h');
});

test("chart_bar_orientation drives every bar chart, and auto means one thing everywhere", () => {
  // The option exists because the heuristic cannot know the reader's intent. `auto` had to be
  // unified first: it used to mean "measure the labels" in the univariate builder and "always
  // vertical" in the grouped ones, so the same word described two behaviours.
  const N = 24;
  const mkCol = (hash, label, type, values, sep) => {
    const col = Statz.makeColumn(values, { col_type: type, col_sep: sep, var_label: label, includeBaseVariant: true });
    col.col_hash = hash; col.col_label = label;
    return col;
  };
  const sig = (hash, label) => JSON.stringify({ database_id: 'dbA', col_hash: hash, col_label: label, col_var_index: null });
  const alternating = (a, b) => Array.from({ length: N }, (_, i) => [a, b][i % 2]);
  const db = { columns: [
    mkCol('f', 'Few', 'q', alternating('sim', 'nao')),
    mkCol('m', 'Many', 'q', Array.from({ length: N }, (_, i) => `nivel${i % 9}`)),
    mkCol('r', 'Resp', 'q', alternating('a', 'b')),
    mkCol('l', 'List', 'l', Array.from({ length: N }, () => 'x;y'), ';'),
    mkCol('t1', 'T1', 'q', alternating('sim', 'nao')),
    mkCol('t2', 'T2', 'q', alternating('nao', 'sim'))
  ] };
  // percent_by 'row' keeps the PREDICTOR on the category axis (see the axis-follows-percent_by
  // test): the heuristic reads the axis levels, so under the 'col' default the 9-level predictor
  // would move to the legend and these fixtures would stop testing "many categories".
  const orientation = (preds, resps, chart_bar_orientation) => Statz.runAnalysis(preds, resps, { dbA: db },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', percent_by: 'row', ...(chart_bar_orientation ? { chart_bar_orientation } : {}) }))
    .result.analysis[0].chart.spec.data[0].orientation ?? 'v';

  const shapes = [
    ['q univariate, 2 levels', [sig('f', 'Few')], [], 'v'],
    ['q univariate, 9 levels', [sig('m', 'Many')], [], 'h'],
    ['q x q, 2 predictor levels', [sig('f', 'Few')], [sig('r', 'Resp')], 'v'],
    ['q x q, 9 predictor levels', [sig('m', 'Many')], [sig('r', 'Resp')], 'h'],
    ['l x q (delegates to q_q)', [sig('l', 'List')], [sig('r', 'Resp')], 'v'],
    ['paired q', [], [sig('t1', 'T1'), sig('t2', 'T2')], 'v']
  ];
  for (const [name, preds, resps, expectedAuto] of shapes) {
    assert.equal(orientation(preds, resps), expectedAuto, `${name}: auto`);
    assert.equal(orientation(preds, resps, 'vertical'), 'v', `${name}: forced vertical`);
    assert.equal(orientation(preds, resps, 'horizontal'), 'h', `${name}: forced horizontal`);
  }

  // Forcing horizontal must move the axis titles with the bars, not leave them on the old axis.
  const spec = Statz.runAnalysis([sig('f', 'Few')], [sig('r', 'Resp')], { dbA: db },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', percent_by: 'row', chart_bar_orientation: 'horizontal' }))
    .result.analysis[0].chart.spec;
  assert.equal(spec.layout.yaxis.title.text, 'Few', 'the category label follows to the y axis');
  assert.ok(spec.layout.xaxis.title.text, 'and the count label takes the x axis');
});

test("chart_bar_orientation: normalised, and Likert stays horizontal by definition", () => {
  assert.equal(Statz.getDefaultAnalysisOptions({}).chart_bar_orientation, 'auto');
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_bar_orientation: 'nonsense' }).chart_bar_orientation, 'auto');
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_bar_orientation: 'horizontal' }).chart_bar_orientation, 'horizontal');

  // A 100% stacked Likert bar is horizontal by construction; `vertical` must not break it.
  const levels = ['discordo', 'neutro', 'concordo'];
  const cols = ['A', 'B'].map((name, k) => {
    const col = Statz.makeColumn(Array.from({ length: 12 }, (_, i) => levels[(i + k) % 3]),
      { col_type: 'q', var_label: name, includeBaseVariant: true });
    col.col_hash = `h${k}`; col.col_label = name;
    return col;
  });
  const sigs = cols.map((c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null }));
  const likert = (chart_bar_orientation) => Statz.runAnalysis(sigs, [], { dbA: { columns: cols } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_likert_enabled: true, chart_bar_orientation }))
    .result.analysis[0].chart;
  assert.equal(likert('auto').type, 'likert');
  assert.equal(likert('vertical').spec.data[0].orientation, 'h', 'Likert ignores the option');
});

test("Profile B names the moments axis, so the axis-title toggle has something to toggle", () => {
  // Reported: switching chart_show_xaxis_title on a has_paired_q element added a band of blank
  // space under the X axis. The chart shipped `title: { text: '' }` there, so the ON state
  // reserved title-sized margin for a title that never drew, while the OFF state reclaimed it.
  const N = 12;
  const col = (hash, label, type, values) => {
    const c = Statz.makeColumn(values, { col_type: type, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const pairedChart = (type, v0, v1, options) => {
    const a = col('h0', 'Time 1', type, v0), b = col('h1', 'Time 2', type, v1);
    return Statz.runAnalysis([], [a, b].map(sig), { dbA: { columns: [a, b] } },
      Statz.getDefaultAnalysisOptions({ mode: 'chart', ...options })).result.analysis[0].chart;
  };
  const qA = Array.from({ length: N }, (_, i) => (i < 9 ? 'no' : 'yes'));
  const qB = Array.from({ length: N }, (_, i) => (i < 3 ? 'no' : 'yes'));
  const nA = Array.from({ length: N }, (_, i) => String(i + 1));
  const nB = Array.from({ length: N }, (_, i) => String(i + 3));

  const q = pairedChart('q', qA, qB, { lang: 'pt_br' });
  assert.equal(q.type, 'paired_grouped_bar');
  assert.equal(q.spec.layout.xaxis.title.text, 'Momento', 'moments are named, and translated');

  // Forced horizontal: the moments move to the y axis and the label must follow them there.
  const qh = pairedChart('q', qA, qB, { lang: 'pt_br', chart_bar_orientation: 'horizontal' });
  assert.equal(qh.spec.layout.yaxis.title.text, 'Momento');
  assert.ok(qh.spec.layout.xaxis.title.text, 'and the count label takes the x axis');

  // paired_n set no title key at all, which left chart_show_xaxis_title silently inert on it.
  const n = pairedChart('n', nA, nB, { lang: 'pt_br' });
  assert.equal(n.type, 'paired_individual_values');
  assert.equal(n.spec.layout.xaxis.title.text, 'Momento');
  const nOff = pairedChart('n', nA, nB, { lang: 'pt_br', chart_show_xaxis_title: false });
  assert.equal(nOff.spec.layout.xaxis.title.text, '', 'and the toggle now reaches it');
});

test("hiding an axis title reclaims margin only where a title was actually drawn", () => {
  // The general form of the paired_q defect: the driver keyed its 25px reclaim on a `title`
  // OBJECT existing, so any axis shipping `title: { text: '' }` shifted the plot on a toggle
  // that changed nothing visible. Likert's y axis (variable names live in the ticks) is the
  // remaining case. Assert the invariant across every shape rather than that one chart.
  const N = 16;
  const col = (hash, label, type, values, sep) => {
    const c = Statz.makeColumn(values, { col_type: type, col_sep: sep, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const q = col('hq', 'Sexo', 'q', Array.from({ length: N }, (_, i) => ['sim', 'nao'][i % 2]));
  const q3 = col('hq3', 'Faixa', 'q', Array.from({ length: N }, (_, i) => ['a', 'b', 'c'][i % 3]));
  const n1 = col('hn', 'Peso', 'n', Array.from({ length: N }, (_, i) => String((i * 7) % 23 + 1)));
  const n2 = col('hn2', 'Altura', 'n', Array.from({ length: N }, (_, i) => String((i * 3) % 19 + 2)));
  const l1 = col('hl', 'Sintomas', 'l', Array.from({ length: N }, (_, i) => ['x;y', 'y;z', 'x;z'][i % 3]), ';');
  const t0 = col('ht0', 'Time 1', 'q', Array.from({ length: N }, (_, i) => (i < 12 ? 'no' : 'yes')));
  const t1 = col('ht1', 'Time 2', 'q', Array.from({ length: N }, (_, i) => (i < 4 ? 'no' : 'yes')));
  const p0 = col('hp0', 'Peso T1', 'n', Array.from({ length: N }, (_, i) => String(i + 1)));
  const p1 = col('hp1', 'Peso T2', 'n', Array.from({ length: N }, (_, i) => String(i + 4)));
  const lk = ['discordo', 'neutro', 'concordo'];
  const k0 = col('hk0', 'Item A', 'q', Array.from({ length: N }, (_, i) => lk[i % 3]));
  const k1 = col('hk1', 'Item B', 'q', Array.from({ length: N }, (_, i) => lk[(i + 1) % 3]));
  const all = [q, q3, n1, n2, l1, t0, t1, p0, p1, k0, k1];

  const shapes = [
    ['q', [q], []], ['l', [l1], []], ['n', [n1], []],
    ['q x q', [q], [q3]], ['n x q', [n1], [q3]], ['q x n', [q], [n1]], ['n x n', [n1], [n2]],
    ['l x q', [l1], [q3]], ['q x l', [q], [l1]], ['l x n', [l1], [n1]], ['n x l', [n1], [l1]],
    ['paired q', [], [t0, t1]], ['paired n', [], [p0, p1]],
    ['likert', [k0, k1], [], { chart_likert_enabled: true }]
  ];
  const run = (preds, resps, extra, show) => Statz.runAnalysis(
    preds.map(sig), resps.map(sig), { dbA: { columns: all } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_show_xaxis_title: show, chart_show_yaxis_title: show, ...(extra || {}) })
  ).result.analysis[0].chart;

  for (const [name, preds, resps, extra] of shapes) {
    const on = run(preds, resps, extra, true), off = run(preds, resps, extra, false);
    assert.ok(on?.spec, `${name}: produced a chart`);
    for (const [axis, side] of [['xaxis', 'b'], ['yaxis', 'l']]) {
      const shown = String(on.spec.layout[axis]?.title?.text ?? '');
      const shrank = (on.spec.layout.margin?.[side] ?? 0) !== (off.spec.layout.margin?.[side] ?? 0);
      if (shrank) assert.notEqual(shown, '', `${name}: margin.${side} moved but ${axis} drew no title`);
      if (shown !== '') {
        assert.equal(String(off.spec.layout[axis].title.text), '', `${name}: ${axis} title hidden when off`);
        assert.ok(shrank, `${name}: ${axis} title hidden but margin.${side} kept its space`);
      }
    }
  }
});

test("a bottom legend reserves room for everything stacked above it", () => {
  // Reported in two rounds. First: chart_show_xaxis_title drew the title on top of the legend.
  // Then, after an offset that grew per title line: more wrapped CATEGORY labels pushed the
  // title down into the legend again, and a heavily wrapped title (5+ lines) re-collided
  // because the legend "moved down more slowly" than the stack grew.
  //
  // Both follow from `legend.y` being a fraction of PLOT HEIGHT: every extra line makes Plotly
  // grow the bottom margin, which shrinks the plot area, which shrinks that same fraction. The
  // legend is now anchored to the figure instead, and the room above it is reserved in margin.b.
  const N = 12;
  const col = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'q', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const LONG = 'Internacao por doenca relacionada ao tabagismo com agravo sanitario de ultima urgencia grave';
  const WIDE = ['grupo controle sem intervencao alguma', 'grupo tratado com protocolo completo'];
  const r = col('hr', 'Desfecho', Array.from({ length: N }, (_, i) => ['sim', 'nao'][i % 2]));
  // percent_by 'row' keeps the predictor on the category axis, so the long label and the wide
  // categories below stay where this test needs them — on the axis, feeding the x-axis title and
  // the tick stack the legend has to clear. Under the 'col' default they would move to the legend.
  const layout = (label, cats, extra) => {
    const g = col('hg', label, Array.from({ length: N }, (_, i) => cats[i % cats.length]));
    return Statz.runAnalysis([sig(g)], [sig(r)], { dbA: { columns: [g, r] } },
      Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_legend_position: 'bottom', percent_by: 'row', ...extra }))
      .result.analysis[0].chart.spec.layout;
  };

  // Anchored to the figure, so the offset no longer has to track anything.
  const base = layout('Grupo', ['a', 'b'], {});
  assert.equal(base.legend.yref, 'container');
  assert.equal(base.legend.y, 0);
  assert.equal(base.legend.yanchor, 'bottom');

  // Reserved room grows with the x-axis title's line count, and keeps growing past the point
  // where the previous per-line offset had stopped keeping up.
  const t2 = layout(LONG, ['a', 'b'], {});
  const t4 = layout(LONG, ['a', 'b'], { chart_title_wrap: 4 });
  const t7 = layout(LONG, ['a', 'b'], { chart_title_wrap: 2 });
  assert.equal(t2.xaxis.title.text.split('<br>').length, 2);
  assert.equal(t7.xaxis.title.text.split('<br>').length, 7);
  assert.ok(base.margin.b <= t2.margin.b && t2.margin.b < t4.margin.b && t4.margin.b < t7.margin.b,
    'more title lines reserve more room');

  // ...and with the CATEGORY labels, which sit between the plot and the title and push it down.
  // This is the source the earlier fix ignored entirely.
  const wide = layout('Grupo', WIDE, {});
  assert.ok(wide.margin.b > base.margin.b, 'wrapped category ticks reserve room too');
  assert.ok(layout(LONG, WIDE, { chart_title_wrap: 2 }).margin.b > t7.margin.b,
    'and the two sources add up rather than one masking the other');

  // A hidden title costs nothing: counted after the hide pass, so the room is given back.
  const hidden = layout(LONG, WIDE, { chart_show_xaxis_title: false });
  assert.equal(hidden.xaxis.title.text, '');
  assert.ok(hidden.margin.b < wide.margin.b, 'hiding the title returns its reserved room');

  // Only a bottom legend competes for this band; the other positions must not pay for it.
  for (const position of ['top', 'right']) {
    const plain = layout('Grupo', ['a', 'b'], { chart_legend_position: position });
    const wrapped = layout(LONG, WIDE, { chart_legend_position: position, chart_title_wrap: 2 });
    assert.equal(plain.margin.b, wrapped.margin.b, `${position} legend reserves no extra room`);
    assert.equal(plain.legend.yref, undefined, `${position} legend keeps Plotly's paper default`);
  }
});

test("horizontal bars read top-down: the categorical axis is reversed, the data order is not", () => {
  // Plotly draws a categorical axis bottom-up, so turning the bars horizontal silently inverted
  // whatever ordering the chart had just computed — chart_l's frequency-desc came out
  // least-frequent-first, and a factor's level order came out backwards. The fix is the axis
  // direction, not the data: chart_likert (always horizontal) has always set this.
  const N = 24;
  const qv = Array.from({ length: N }, (_, i) => ['baixo', 'medio', 'alto'][i % 3]);
  const lv = Array.from({ length: N }, (_, i) => (i < 12 ? 'a' : i < 18 ? 'b;c' : i < 22 ? 'c' : ''));
  const resp = Array.from({ length: N }, (_, i) => ['sim', 'nao'][i % 2]);
  const t1 = Array.from({ length: N }, (_, i) => (i < 18 ? 'no' : 'yes'));
  const t2 = Array.from({ length: N }, (_, i) => (i < 6 ? 'no' : 'yes'));
  const at = (chart_bar_orientation) => ({
    q: chart_q(qv, { chart_bar_orientation, lang: 'pt_br' }, {}),
    l: chart_l(lv, ';', { chart_bar_orientation, lang: 'pt_br' }, {}),
    qq: chart_q_q(qv, resp, { chart_bar_orientation }, {}),
    paired: chart_paired_q([t1, t2], ['Time 1', 'Time 2'], { chart_bar_orientation }, {})
  });
  const v = at('vertical'), h = at('horizontal');

  for (const shape of ['q', 'l', 'qq', 'paired']) {
    assert.equal(v[shape].spec.data[0].orientation, 'v', `${shape}: vertical`);
    assert.equal(h[shape].spec.data[0].orientation, 'h', `${shape}: horizontal`);
    // Horizontal reverses the axis the categories sit on; vertical leaves both alone.
    assert.equal(h[shape].spec.layout.yaxis.autorange, 'reversed', `${shape}: y reversed when horizontal`);
    assert.equal(v[shape].spec.layout.xaxis.autorange, undefined, `${shape}: x untouched when vertical`);
    assert.equal(v[shape].spec.layout.yaxis.autorange, undefined, `${shape}: the numeric y is never reversed`);
    // The categories themselves keep the order the chart computed — only the drawing direction flips.
    assert.deepEqual(h[shape].spec.data[0].y, v[shape].spec.data[0].x, `${shape}: same order, different axis`);
  }

  // The orderings this protects, spelled out.
  assert.deepEqual(h.l.spec.data[0].y.slice(0, 3), ['a', 'c', 'b'], 'frequency desc, most frequent first');
  assert.equal(h.l.spec.data[0].y.at(-1), Statz.getDefaultMissingLabel('pt_br'), 'missing stays last');
  assert.deepEqual(h.paired.spec.data[0].y, ['Time 1', 'Time 2'], 'moments in sequence');

  // Likert is horizontal by construction and already relied on this; it must not regress.
  const lk = ['discordo', 'neutro', 'concordo'];
  const likert = chart_likert(['Item A', 'Item B'].map((label, k) => ({
    label, values: Array.from({ length: 9 }, (_, i) => lk[(i + k) % 3]) })), {}, {});
  assert.equal(likert.spec.layout.yaxis.autorange, 'reversed');
});

test("chart_q_q percentages use the same denominator as the table, per percent_by", () => {
  // Reported: an element switched from table to chart showed different percentages for the same
  // cross-tab. The table honoured percent_by (driver-normalized to 'col'); the chart divided by
  // the row total, hardcoded. The reporter's own case: origin x income.
  const cell = { foreign: { high: 2, low: 0, middle: 51 }, local: { high: 38, low: 5, middle: 0 } };
  const pred = [], resp = [];
  for (const [origin, byIncome] of Object.entries(cell)) {
    for (const [income, n] of Object.entries(byIncome)) {
      for (let k = 0; k < n; k++) { pred.push(origin); resp.push(income); }
    }
  }
  // en_us on both sides: the table formats percentages through the locale, the chart through
  // toFixed, so only en_us lets the two be compared as strings.
  const opts = (percent_by) => ({ lang: 'en_us', percent_by, with_residuals: false });

  // Looked up by NAME, not by position: percent_by also decides which variable groups the bars,
  // so the trace/category axes swap between modes. The value for a given pair must not.
  const chartCell = (chart, origin, income) => {
    const vertical = chart.spec.data[0].orientation !== 'h';
    const cats = vertical ? chart.spec.data[0].x : chart.spec.data[0].y;
    for (const tr of chart.spec.data) {
      for (let i = 0; i < cats.length; i++) {
        const pair = new Set([tr.name, cats[i]]);
        if (pair.has(origin) && pair.has(income)) return tr.text[i];
      }
    }
    return undefined;
  };

  for (const percent_by of ['col', 'row', 'total']) {
    const chart = chart_q_q(pred, resp, { ...opts(percent_by), chart_label_format: 'np' }, {});
    const table = Statz.summarize_q_q(pred, resp, null, opts(percent_by));
    const groupCol = table.columns[0];
    for (const income of ['high', 'low', 'middle']) {
      for (const origin of ['foreign', 'local']) {
        const fromTable = table.rows.find((r) => r[groupCol] === origin)[income];
        assert.equal(chartCell(chart, origin, income), fromTable,
          `${percent_by}: ${origin} x ${income} must read the same in both renderings`);
      }
    }
  }

  // The three modes are actually distinct here — the assertion above would be vacuous otherwise.
  const textFor = (percent_by) => chartCell(
    chart_q_q(pred, resp, { ...opts(percent_by), chart_label_format: 'p' }, {}), 'foreign', 'high');
  assert.equal(textFor('col'), '5.0%', 'over the high column (40)');
  assert.equal(textFor('row'), '3.8%', 'over the foreign row (53) — the old hardcoded behaviour');
  assert.equal(textFor('total'), '2.1%', 'over the complete-case grand total (96)');

  // Unset falls back to 'row', matching summarize_q_q's own fallback for direct callers; the
  // driver normalizes both to 'col' before either builder sees them.
  assert.equal(chartCell(chart_q_q(pred, resp, { lang: 'en_us', chart_label_format: 'p' }, {}),
    'foreign', 'high'), '3.8%');
  assert.equal(Statz.getDefaultAnalysisOptions({}).percent_by, 'col');
});

test("chart number formatting follows the language, like the tables", () => {
  // A pt_br element read `5,0%` in the table and `3.8%` on the bars of the same cross-tab: two
  // separate defects. The denominator is fixed elsewhere; this covers the separator, which came
  // from formatBarLabel's bare toFixed(1). Plotly's own numbers (ticks, hover) never pass through
  // our formatters at all, so layout.separators carries the locale to them.
  const cell = { foreign: { high: 2, low: 0, middle: 51 }, local: { high: 38, low: 5, middle: 0 } };
  const pred = [], resp = [];
  for (const [origin, byIncome] of Object.entries(cell)) {
    for (const [income, n] of Object.entries(byIncome)) {
      for (let k = 0; k < n; k++) { pred.push(origin); resp.push(income); }
    }
  }
  const col = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'q', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const p = col('hp', 'origin', pred), r = col('hr', 'income', resp);
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const run = (extra) => Statz.runAnalysis([sig(p)], [sig(r)], { dbA: { columns: [p, r] } },
    Statz.getDefaultAnalysisOptions({ with_residuals: false, ...extra })).result.analysis[0];

  for (const [lang, expected, separators] of [
    ['pt_br', '2 (5,0%)', ',.'],
    ['en_us', '2 (5.0%)', '.,'],
    ['es_es', '2 (5,0%)', ',.']
  ]) {
    const table = run({ mode: 'table', lang }).table;
    const chart = run({ mode: 'chart', chart_label_format: 'np', lang }).chart;
    assert.equal(table.rows.find((x) => x[table.columns[0]] === 'foreign').high, expected, `${lang}: table`);
    assert.equal(chart.spec.data[0].text[0], expected, `${lang}: bar label matches the table`);
    assert.equal(chart.spec.layout.separators, separators, `${lang}: Plotly's own numbers too`);
  }

  // Univariate and paired bars share the formatter, so they follow as well.
  const q = Statz.runAnalysis([sig(p)], [], { dbA: { columns: [p, r] } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', lang: 'pt_br', chart_label_format: 'p' }))
    .result.analysis[0].chart;
  assert.ok(q.spec.data[0].text.every((t) => !t.includes('.')), `univariate bars localized: ${q.spec.data[0].text}`);

  // An unset language resolves through the runtime default (en_us), the same normalization the
  // summaries do — formatNumberLocale's own pt_br fallback would have split the two apart again.
  assert.equal(chart_q(['a', 'a', 'b'], { chart_label_format: 'p' }, {}).spec.data[0].text[0], '66.7%');
});

test("the category axis follows percent_by, so each group sums to 100%", () => {
  // Reported: a q x q switched from table to chart put the predictor on the axis while the default
  // denominator normalized over the response, so the bars grouped under one category added to 105%
  // and 195% — unreadable as parts of a whole. The grouping variable has to be the one the
  // denominator normalizes over; anything else is arithmetically incoherent, whichever is "the
  // natural" axis. One control, not two: pinning the axis separately would let the pair disagree
  // again from the other side.
  const cell = { foreign: { high: 2, low: 0, middle: 51 }, local: { high: 38, low: 5, middle: 0 } };
  const pred = [], resp = [];
  for (const [origin, byIncome] of Object.entries(cell)) {
    for (const [income, n] of Object.entries(byIncome)) {
      for (let k = 0; k < n; k++) { pred.push(origin); resp.push(income); }
    }
  }
  const col = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'q', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const p = col('hp', 'origin', pred), r = col('hr', 'income', resp);
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const spec = (percent_by) => Statz.runAnalysis([sig(p)], [sig(r)], { dbA: { columns: [p, r] } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', lang: 'en_us', chart_label_format: 'np', percent_by }))
    .result.analysis[0].chart.spec;
  const groupSums = (s) => s.data[0].x.map((_, i) =>
    Math.round(s.data.reduce((sum, tr) => sum + Number(tr.text[i].replace(/.*\(([\d.]+)%\).*/, '$1')), 0)));

  const byCol = spec('col');
  assert.equal(byCol.layout.xaxis.title.text, 'income', "'col' normalizes over the response");
  assert.equal(byCol.layout.legend.title.text, 'origin');
  assert.deepEqual(byCol.data[0].x, ['high', 'low', 'middle']);
  assert.deepEqual(groupSums(byCol), [100, 100, 100]);

  const byRow = spec('row');
  assert.equal(byRow.layout.xaxis.title.text, 'origin', "'row' normalizes over the predictor");
  assert.equal(byRow.layout.legend.title.text, 'income');
  assert.deepEqual(groupSums(byRow), [100, 100]);

  // 'total' normalizes over neither, so no group can sum to 100 — the whole chart does instead.
  // It keeps the predictor on the axis, matching the table's row ordering.
  const byTotal = spec('total');
  assert.equal(byTotal.layout.xaxis.title.text, 'origin');
  assert.equal(groupSums(byTotal).reduce((a, b) => a + b, 0), 100);

  // The counts themselves never move — only which variable groups them.
  const cellCount = (s, origin, income) => {
    const cats = s.data[0].x;
    for (const tr of s.data) {
      for (let i = 0; i < cats.length; i++) {
        const pair = new Set([tr.name, cats[i]]);
        if (pair.has(origin) && pair.has(income)) return (tr.orientation === 'h' ? tr.x : tr.y)[i];
      }
    }
    return undefined;
  };
  for (const [origin, byIncome] of Object.entries(cell)) {
    for (const [income, n] of Object.entries(byIncome)) {
      for (const s of [byCol, byRow, byTotal]) assert.equal(cellCount(s, origin, income), n);
    }
  }
});

test("paired_q legend title names every moment, and breaks between them", () => {
  // Reported: the legend title was the FIRST moment's column label ("Time 1") while the entries
  // are the binary levels shared by ALL moments — the title claimed something untrue about the
  // other bars. It now matches the entry's `response`, which is also the cell heading.
  const N = 20;
  const col = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'q', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const moments = (k) => Array.from({ length: k }, (_, m) =>
    col(`h${m}`, `Time ${m + 1}`, Array.from({ length: N }, (_, i) => (i < 15 - m * 5 ? 'no' : 'yes'))));
  const run = (k, extra) => {
    const cols = moments(k);
    return Statz.runAnalysis([], cols.map(sig), { dbA: { columns: cols } },
      Statz.getDefaultAnalysisOptions({ mode: 'chart', ...extra })).result.analysis[0];
  };

  for (const k of [2, 3, 4]) {
    const entry = run(k, {});
    const title = entry.chart.spec.layout.legend.title.text;
    assert.equal(title.replace(/<br>/g, ' '), entry.response, `${k} moments: legend title == response`);
    // Breaks fall BETWEEN moments, never inside one — a word-count wrap split "Time 1 × Time 2"
    // as "Time 1 × Time<br>2".
    for (const line of title.split('<br>')) {
      assert.match(line, /^Time \d+( ×)?$/, `${k} moments: "${line}" is a whole moment`);
    }
    // The entries stay the binary levels, shared across every moment.
    assert.deepEqual(entry.chart.spec.data.map((t) => t.name), ['no', 'yes']);
  }

  // The break budget is still chart_legend_title_wrap: raise it and the moments share a line.
  const wide = run(2, { chart_legend_title_wrap: 20 }).chart.spec.layout.legend.title.text;
  assert.equal(wide, 'Time 1 × Time 2', 'no break needed within a generous budget');
  assert.ok(run(4, { chart_legend_title_wrap: 20 }).chart.spec.layout.legend.title.text.split('<br>').length < 4);

  // And chart_show_legend_title still removes it outright.
  assert.equal(run(3, { chart_show_legend_title: false }).chart.spec.layout.legend.title.text, '');
});

test("joinLabelsWrapped keeps labels intact and never drops the separator", () => {
  const join = charts.joinLabelsWrapped;
  assert.equal(join(['Time 1', 'Time 2'], ' × ', 20), 'Time 1 × Time 2', 'fits: no break');
  assert.equal(join(['Time 1', 'Time 2'], ' × ', 4), 'Time 1 ×<br>Time 2', 'separator ends the line it breaks after');
  assert.equal(join(['a', 'b', 'c'], ' × ', 5), 'a × b × c', 'three one-word labels fit in five tokens');
  // A label longer than the whole budget still gets a line to itself rather than being chopped.
  assert.equal(join(['one two three four five', 'x'], ' × ', 2), 'one two three four five ×<br>x');
  assert.equal(join([], ' × ', 4), '');
  assert.equal(join(['solo'], ' × ', 4), 'solo');
  assert.equal(join(['a', 'b'], ' × ', 0), 'a × b', 'a non-positive budget means no wrapping');
});

test("paired_n labels its value axis generically, not after one moment's column", () => {
  // The moments are separate columns, so the first one's label ("Peso T1") was wrong for every
  // other moment's points on the same axis. The moment names are already the tick text on the
  // category axis, so a generic i18n "Value" loses nothing — the same call chart_n makes.
  const N = 12;
  const col = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'n', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const cols = ['Peso T1', 'Peso T2', 'Peso T3'].map((label, m) =>
    col(`h${m}`, label, Array.from({ length: N }, (_, i) => String(60 + i + m * 3))));
  const run = (lang) => Statz.runAnalysis([], cols.map(sig), { dbA: { columns: cols } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', lang })).result.analysis[0];

  for (const [lang, moment, value] of [['pt_br', 'Momento', 'Valor'], ['en_us', 'Moment', 'Value'], ['es_es', 'Momento', 'Valor']]) {
    const entry = run(lang);
    const layout = entry.chart.spec.layout;
    assert.equal(entry.chart.type, 'paired_individual_values');
    assert.equal(layout.yaxis.title.text, value, `${lang}: generic value label`);
    assert.equal(layout.xaxis.title.text, moment, `${lang}: and the moment label opposite it`);
    // No column label survives on either axis title — the names live in the ticks and the heading.
    for (const title of [layout.yaxis.title.text, layout.xaxis.title.text]) {
      assert.ok(!title.includes('Peso'), `${lang}: "${title}" must not name one moment`);
    }
    assert.deepEqual(layout.xaxis.ticktext, ['Peso T1', 'Peso T2', 'Peso T3']);
    assert.equal(entry.response, 'Peso T1 × Peso T2 × Peso T3');
  }
});

test("list-expansion labels reach the chart, not just the table", () => {
  // The evidence behind opening label_list_with_column / yes_label / no_label to chart mode: each
  // one changes something on screen. Asserted through runAnalysis so the driver's own wiring —
  // which builds the cell heading from `predictor` — is covered too.
  const N = 24;
  const mk = (hash, label, type, values, sep) => {
    const c = Statz.makeColumn(values, { col_type: type, col_sep: sep, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const list = mk('hl', 'Sintomas', 'l', Array.from({ length: N }, (_, i) => ['febre;tosse', 'tosse', 'febre'][i % 3]), ';');
  const q = mk('hq', 'Desfecho', 'q', Array.from({ length: N }, (_, i) => ['alta', 'obito'][i % 2]));
  const num = mk('hn', 'Idade', 'n', Array.from({ length: N }, (_, i) => String(40 + i)));
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const run = (resp, extra) => Statz.runAnalysis([sig(list)], [sig(resp)], { dbA: { columns: [list, q, num] } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart', lang: 'pt_br', ...extra })).result.analysis[0];
  const series = (e) => e.chart.spec.data.map((t) => t.name);
  const ticks = (e) => e.chart.spec.layout.xaxis.ticktext ?? e.chart.spec.data[0].x;

  // label_list_with_column: the prefix shows in all three places the reporter named.
  const on = run(q, {}), off = run(q, { label_list_with_column: false });
  assert.match(on.predictor, /^Sintomas: /, 'cell heading carries the prefix');
  assert.match(on.chart.spec.layout.legend.title.text, /^Sintomas: /, "and the legend title under percent_by 'col'");
  assert.match(run(q, { percent_by: 'row' }).chart.spec.layout.xaxis.title.text, /^Sintomas: /,
    "and the axis title under 'row'");
  assert.equal(off.predictor, 'febre', 'turned off, the bare item remains');
  assert.equal(off.chart.spec.layout.legend.title.text, 'febre');

  // yes_label / no_label: the series names under 'col', the axis categories under 'row'.
  const custom = { yes_label: 'Presente', no_label: 'Ausente' };
  assert.deepEqual(series(run(q, {})), ['Não', 'Sim']);
  assert.deepEqual(series(run(q, custom)), ['Ausente', 'Presente']);
  assert.deepEqual(ticks(run(q, { percent_by: 'row' })), ['Não', 'Sim']);
  assert.deepEqual(ticks(run(q, { percent_by: 'row', ...custom })), ['Ausente', 'Presente']);
  // has_ln routes through chart_n_q instead, where they land on the category axis.
  assert.deepEqual(ticks(run(num, custom)), ['Ausente', 'Presente']);
});

test("chart_include_zero is opt-in, and never governs a bar baseline", () => {
  // Flipped from true: a numeric variable is not assumed to be a magnitude measured from zero, so
  // forcing the baseline squeezed weights in the 60-90 range into the top of the plot. Safe to
  // flip only because the option reaches the point/scatter charts alone — the bar families pin
  // `rangemode: 'tozero'` unconditionally, where a truncated baseline would misstate the data.
  assert.equal(Statz.getDefaultAnalysisOptions({}).chart_include_zero, false);
  assert.equal(optionsMetadata.getOptionDefault('chart_include_zero', 'en_us'), false,
    'the metadata default must agree, it is what the panel seeds the widget from');

  const N = 24;
  const mk = (hash, label, type, values) => {
    const c = Statz.makeColumn(values, { col_type: type, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const peso = mk('hn', 'Peso', 'n', Array.from({ length: N }, (_, i) => String(60 + i)));
  const alt = mk('hn2', 'Altura', 'n', Array.from({ length: N }, (_, i) => String(150 + (i * 3) % 40)));
  const sexo = mk('hq', 'Sexo', 'q', Array.from({ length: N }, (_, i) => ['f', 'm'][i % 2]));
  const desf = mk('hq2', 'Desfecho', 'q', Array.from({ length: N }, (_, i) => ['alta', 'obito'][(i >> 1) % 2]));
  const t1 = mk('ht1', 'T1', 'n', Array.from({ length: N }, (_, i) => String(60 + i)));
  const t2 = mk('ht2', 'T2', 'n', Array.from({ length: N }, (_, i) => String(63 + i)));
  const b1 = mk('hb1', 'B1', 'q', Array.from({ length: N }, (_, i) => (i < 18 ? 'no' : 'yes')));
  const b2 = mk('hb2', 'B2', 'q', Array.from({ length: N }, (_, i) => (i < 6 ? 'no' : 'yes')));
  const db = { dbA: { columns: [peso, alt, sexo, desf, t1, t2, b1, b2] } };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const modes = (preds, resps, extra) => {
    const l = Statz.runAnalysis(preds.map(sig), resps.map(sig), db,
      Statz.getDefaultAnalysisOptions({ mode: 'chart', ...extra })).result.analysis[0].chart.spec.layout;
    return [l.xaxis?.rangemode, l.yaxis?.rangemode];
  };

  // Point and scatter charts: off by default, and the option still turns it back on.
  for (const [name, preds, resps] of [
    ['n', [peso], []], ['n x q', [peso], [sexo]], ['n x n', [peso], [alt]], ['paired_n', [], [t1, t2]]
  ]) {
    assert.ok(!modes(preds, resps, {}).includes('tozero'), `${name}: no forced baseline by default`);
    assert.ok(modes(preds, resps, { chart_include_zero: true }).includes('tozero'), `${name}: opt back in`);
  }

  // Bar families: pinned either way — the option must not be able to truncate a bar.
  for (const [name, preds, resps] of [['q x q', [sexo], [desf]], ['paired_q', [], [b1, b2]]]) {
    for (const chart_include_zero of [true, false]) {
      assert.ok(modes(preds, resps, { chart_include_zero }).includes('tozero'),
        `${name}: zero baseline holds with chart_include_zero=${chart_include_zero}`);
    }
  }

  // A builder called directly with no options must agree with the driver's normalization, or the
  // two disagree about the default the way formatBarLabel once did about the language.
  assert.equal(chart_n(['60', '70', '80'], {}, {}).spec.layout.yaxis.rangemode, undefined);
  assert.equal(chart_n(['60', '70', '80'], { chart_include_zero: true }, {}).spec.layout.yaxis.rangemode, 'tozero');
});

test("point and scatter charts let Plotly size the margin for their axis text", () => {
  // Reported on has_nq: the wrapped category labels printed on top of the x-axis title. The bar
  // family has always carried automargin on its categorical axis; the point/scatter family had it
  // on neither, so a 4-line tick stack under a 3-line title had to fit in a fixed margin.b of 70.
  // The fixed margin is a floor; only Plotly knows the rendered height of the text.
  const N = 30;
  const mk = (hash, label, type, values, sep) => {
    const c = Statz.makeColumn(values, { col_type: type, col_sep: sep, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const LONG_Q = 'sex - sit at tornet sit at tornet sit at tornet sit at tornet sit at tornet';
  const cols = {
    n: mk('hn', 'Escore', 'n', Array.from({ length: N }, (_, i) => String(3 + i % 7))),
    n2: mk('hn2', 'Idade', 'n', Array.from({ length: N }, (_, i) => String(40 + i))),
    q: mk('hq', LONG_Q, 'q', Array.from({ length: N }, (_, i) =>
      ['female - At vero eos et accusamus et iusto odio', 'male - Nam libero tempore, cum soluta'][i % 2])),
    l: mk('hl', 'Sintomas', 'l', Array.from({ length: N }, () => 'x;y'), ';'),
    t1: mk('ht1', 'Peso T1', 'n', Array.from({ length: N }, (_, i) => String(60 + i))),
    t2: mk('ht2', 'Peso T2', 'n', Array.from({ length: N }, (_, i) => String(63 + i)))
  };
  const db = { dbA: { columns: Object.values(cols) } };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const entry = (preds, resps) => Statz.runAnalysis(preds.map((k) => sig(cols[k])), resps.map((k) => sig(cols[k])), db,
    Statz.getDefaultAnalysisOptions({ mode: 'chart', lang: 'pt_br' })).result.analysis[0];

  // Every shape whose axis text comes from user data — wrapped category ticks, or a title built
  // from a variable label — must let the margin grow to fit it.
  for (const [name, preds, resps] of [
    ['n', ['n'], []], ['n x q', ['n'], ['q']], ['q x n', ['q'], ['n']],
    ['n x n', ['n'], ['n2']], ['l x n', ['l'], ['n']], ['paired_n', [], ['t1', 't2']]
  ]) {
    const layout = entry(preds, resps).chart.spec.layout;
    assert.equal(layout.xaxis.automargin, true, `${name}: x axis`);
    assert.equal(layout.yaxis.automargin, true, `${name}: y axis`);
  }

  // The reported case really does stack more text than the fixed margin could hold: the wrapped
  // ticks alone are several lines, and the title is several more.
  const reported = entry(['n'], ['q']).chart.spec.layout;
  assert.ok(reported.xaxis.ticktext.some((t) => t.split('<br>').length >= 3), 'ticks wrap to 3+ lines');
  assert.ok(reported.xaxis.title.text.split('<br>').length >= 2, 'and the title wraps too');
  assert.ok(reported.margin.b < 100, 'over a fixed floor that could not have held both');

  // The bar family keeps the automargin it already had on its categorical axis.
  assert.equal(entry(['q'], []).chart.spec.layout.xaxis.automargin, true);
});

test("jitter coordinates are rounded; data-scaled values are not", () => {
  // Result_json is stored as text in Bubble, and for a 100-row point chart the full-precision
  // jitter coordinates were 38-43% of the payload. They are display positions in a bounded range
  // (group index ± the jitter width), so 0.001 of a category unit — a fraction of a pixel — is
  // all the precision they can use.
  const N = 60;
  const mk = (hash, label, type, values) => {
    const c = Statz.makeColumn(values, { col_type: type, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const num = mk('hn', 'Escore', 'n', Array.from({ length: N }, (_, i) => String(3 + i % 7)));
  const grp = mk('hq', 'Sexo', 'q', Array.from({ length: N }, (_, i) => ['female', 'male'][i % 2]));
  const t1 = mk('ht1', 'Peso T1', 'n', Array.from({ length: N }, (_, i) => String(60 + i % 30)));
  const t2 = mk('ht2', 'Peso T2', 'n', Array.from({ length: N }, (_, i) => String(63 + i % 30)));
  const db = { dbA: { columns: [num, grp, t1, t2] } };
  const spec = (preds, resps) => Statz.runAnalysis(preds.map(sig), resps.map(sig), db,
    Statz.getDefaultAnalysisOptions({ mode: 'chart' })).result.analysis[0].chart.spec;
  const decimals = (v) => String(v).split('.')[1]?.length ?? 0;

  for (const [name, s] of [['n', spec([num], [])], ['n x q', spec([num], [grp])], ['paired_n', spec([], [t1, t2])]]) {
    const xs = s.data.flatMap((tr) => tr.x ?? []).filter((v) => typeof v === 'number');
    assert.ok(xs.length > N, `${name}: there are coordinates to check`);
    for (const x of xs) assert.ok(decimals(x) <= 3, `${name}: ${x} kept full precision`);
    // Still inside the jitter band around its category, so nothing moved visibly.
    for (const x of xs) assert.ok(x > 0.6 && x < s.layout.xaxis.range[1], `${name}: ${x} left the plot`);
    // ...and the jitter still SPREADS. Rounding is only free while it stays far below the band:
    // round hard enough and every point in a group snaps onto the tick, which is precisely the
    // overlap the jitter exists to break up.
    const points = s.data.filter((tr) => tr.mode === 'markers');
    assert.ok(points.length > 0, `${name}: has point traces`);
    for (const tr of points) {
      const spread = Math.max(...tr.x) - Math.min(...tr.x);
      assert.ok(spread > 0.1, `${name}: jitter collapsed to a spread of ${spread}`);
      assert.ok(new Set(tr.x).size > 5, `${name}: only ${new Set(tr.x).size} distinct positions`);
    }
  }

  // The safety line: a central-tendency crossbar carries the DATA's scale, so a fixed-decimal
  // round would destroy it. With concentrations around 0.0003, rounding to 3 decimals would put
  // the trend line on zero — these must keep every digit.
  const tiny = mk('ht', 'Concentracao', 'n', Array.from({ length: 20 }, (_, i) => (0.0003 + i * 0.00001).toFixed(6)));
  const tinySpec = Statz.runAnalysis([sig(tiny)], [sig(grp)], { dbA: { columns: [tiny, grp] } },
    Statz.getDefaultAnalysisOptions({ mode: 'chart' })).result.analysis[0].chart.spec;
  const crossbars = tinySpec.data.filter((tr) => tr.mode === 'lines');
  assert.ok(crossbars.length > 0);
  for (const bar of crossbars) {
    assert.ok(bar.y[0] > 0, `crossbar at ${bar.y[0]} was rounded away`);
    assert.ok(bar.y[0] < 0.001, 'the fixture really is below a 3-decimal floor');
  }
  // ...while that same chart's coordinates are still rounded.
  for (const x of tinySpec.data.flatMap((tr) => tr.x ?? [])) assert.ok(decimals(x) <= 3);
});

test("chart_options is a chart-mode payload, and only chart mode carries it", () => {
  // It was attached unconditionally, so a table result advertised chart display flags it has no
  // charts to apply them to — noise in a Result_json that Bubble stores as text.
  const N = 20;
  const mk = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'n', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const x = mk('hx', 'Predictor', Array.from({ length: N }, (_, i) => String(i + 1)));
  const y = mk('hy', 'Response', Array.from({ length: N }, (_, i) => String((2 * (i + 1)) + ((i % 5) * 0.4))));
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const run = (mode) => Statz.runAnalysis([sig(x)], [sig(y)], { dbA: { columns: [x, y] } },
    Statz.getDefaultAnalysisOptions({ mode, lang: 'pt_br' })).result;

  const table = run('table');
  assert.ok(!('chart_options' in table), `table mode carries ${Object.keys(table)}`);
  // `alpha` is the mirror image: table mode carries it so the exporter can emphasise a p-value that
  // cleared the reader's own threshold, and chart mode does not, having no p-values to mark.
  assert.deepEqual(Object.keys(table), ['analysis', 'test_legend', 'lang', 'alpha']);
  assert.equal(table.alpha, 0.05);

  // Chart mode still carries it: the two flags the exporter reads, plus `percent_by`, which no
  // exporter reads — it is there for a consumer describing the figure in prose.
  const chart = run('chart');
  assert.ok(!('alpha' in chart), `chart mode carries ${Object.keys(chart)}`);
  assert.deepEqual(Object.keys(chart.chart_options).sort(), ['percent_by', 'show_title', 'width_mode']);
  assert.equal(chart.chart_options.show_title, false, 'chart_show_title default');
  assert.equal(chart.chart_options.width_mode, 'auto', 'chart_width_mode default');
  assert.equal(chart.chart_options.percent_by, 'col', 'percent_by default');

  // A univariate table result too — the gate is on the mode, not on the analysis shape.
  const univariate = Statz.runAnalysis([sig(x)], [], { dbA: { columns: [x, y] } },
    Statz.getDefaultAnalysisOptions({ mode: 'table' })).result;
  assert.ok(!('chart_options' in univariate));
});

test("chart_include_zero reaches every numeric axis it claims, scatter included", () => {
  // Reported as "offered for n x n but not used there". It IS used — measurably — but the label
  // said "Y axis" while a scatter has data on BOTH axes and gets `rangemode: 'tozero'` on each,
  // so the control did something the wording did not describe.
  const N = 30;
  const mk = (hash, label, values) => {
    const c = Statz.makeColumn(values, { col_type: 'n', includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const x = mk('hx', 'Peso', Array.from({ length: N }, (_, i) => String(60 + i)));
  const y = mk('hy', 'Altura', Array.from({ length: N }, (_, i) => String(150 + ((i * 3) % 40))));
  const q = mk('hq', 'Sexo', Array.from({ length: N }, (_, i) => ['f', 'm'][i % 2]));
  q.col_type = 'q';
  const db = { dbA: { columns: [x, y, q] } };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const layoutOf = (preds, resps, chart_include_zero) => Statz.runAnalysis(preds.map(sig), resps.map(sig), db,
    Statz.getDefaultAnalysisOptions({ mode: 'chart', chart_include_zero })).result.analysis[0].chart.spec.layout;

  // Scatter: both axes carry data, so both respond.
  assert.equal(layoutOf([x], [y], false).xaxis.rangemode, undefined);
  assert.equal(layoutOf([x], [y], false).yaxis.rangemode, undefined);
  assert.equal(layoutOf([x], [y], true).xaxis.rangemode, 'tozero');
  assert.equal(layoutOf([x], [y], true).yaxis.rangemode, 'tozero');

  // Where the other axis is categorical, only the value axis responds — the case the old wording
  // described, and the reason it had to become generic rather than name the y axis.
  const grouped = layoutOf([x], [q], true);
  assert.equal(grouped.yaxis.rangemode, 'tozero');
  assert.equal(grouped.xaxis.rangemode, undefined, 'the category axis is untouched');

  // The wording now covers both, in every language, and no longer promises only the y axis.
  for (const lang of ['pt_br', 'en_us', 'es_es']) {
    const label = optionsMetadata.getOptionLabel('chart_include_zero', lang);
    const description = optionsMetadata.getOptionDescription('chart_include_zero', lang);
    // Token comparison, not a regex: an escaped word boundary does not survive the trip through
    // a template literal, and silently became a literal backspace here once already.
    const words = label.split(/[^A-Za-zÀ-ɏ]+/).filter(Boolean);
    for (const axis of ['Y', 'X']) {
      assert.ok(!words.includes(axis), `${lang}: label still names the ${axis} axis (${label})`);
    }
    assert.ok(description.length > 0, `${lang}: the option keeps a description`);
  }
});


test("the Likert chart honours the options the panel offers for it", () => {
  // Four were being offered and could not act: no y-axis title for `chart_show_yaxis_title` to
  // hide or `chart_title_wrap` to break, no data labels for `chart_label_format` to shape, and a
  // legend centred on the plot area rather than the figure — which on this chart means it started
  // at the 0% gridline, leaving the 140px of variable labels beside it as dead space.
  const LEVELS = ['discordo totalmente', 'discordo', 'neutro', 'concordo', 'concordo totalmente'];
  const mk = (hash, label, step) => {
    const c = Statz.makeColumn(Array.from({ length: 40 }, (_, i) => LEVELS[(i * step) % 5]),
      { col_type: 'q', var_label: label, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const cols = [mk('h1', 'O atendimento foi rapido', 1), mk('h2', 'As instalacoes estavam limpas', 2),
                mk('h3', 'Recomendaria a familiares', 3)];
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const spec = (opts) => {
    const entry = Statz.runAnalysis(cols.map(sig), [], { dbA: { columns: cols } },
      Statz.getDefaultAnalysisOptions({ lang: 'pt_br', mode: 'chart', chart_likert_enabled: true, ...opts }))
      .result.analysis[0].chart;
    assert.equal(entry.type, 'likert', 'still the Likert short-circuit');
    return entry.spec;
  };

  // No y-axis title, and the option that would control it is not offered. A generic "Variable"
  // was tried here and could not be made to default OFF: the panel creates the element in TABLE
  // mode and pre-populates every option, so this chart-only key arrives carrying an explicit
  // `true` that was never a choice, and a default is only consulted when the key is ABSENT. The
  // title would have shown on every Likert chart until unchecked by hand.
  assert.equal(spec({}).layout.yaxis.title.text, '');
  assert.equal(spec({ chart_show_yaxis_title: true }).layout.yaxis.title.text, '', 'not even on request');
  const likertOn = { chart_likert_enabled: true };
  const offered = (opts) => optionsMetadata.getAvailableOptions(['has_q', 'has_likert_eligible'], 'chart', opts)
    .map((o) => o.name);
  for (const name of ['chart_show_yaxis_title', 'chart_title_wrap']) {
    assert.ok(!offered(likertOn).includes(name), `${name} must not be offered under Likert`);
    assert.ok(offered({ chart_likert_enabled: false }).includes(name), `${name} stays elsewhere`);
  }
  // No bag means no hiding, which is what every existing caller gets.
  assert.deepEqual(offered(undefined), offered({ chart_likert_enabled: false }));
  // A plain bar chart still has its title and its controls.
  const bars = Statz.runAnalysis([sig(cols[0])], [], { dbA: { columns: cols } },
    Statz.getDefaultAnalysisOptions({ lang: 'pt_br', mode: 'chart' })).result.analysis[0].chart.spec;
  assert.ok(bars.layout.yaxis.title.text, 'a plain bar chart is untouched');

  // Data labels, in all three formats, localised and only on segments that have something in them.
  assert.deepEqual(spec({ chart_label_format: 'n' }).data[0].text, ['8', '8', '8']);
  assert.deepEqual(spec({ chart_label_format: 'p' }).data[0].text, ['20,0%', '20,0%', '20,0%']);
  assert.deepEqual(spec({ chart_label_format: 'np' }).data[0].text, ['8 (20,0%)', '8 (20,0%)', '8 (20,0%)']);
  assert.equal(spec({}).data[0].textposition, 'inside');
  // An empty level prints nothing rather than a 0 landing on its neighbours. Reachable only with a
  // DECLARED level order, where a level can be listed and unobserved — an inferred order is the
  // intersection of what each variable actually shows, so it can never contain an empty segment.
  const withGap = charts.chart_likert(
    [{ label: 'A', values: [LEVELS[0], LEVELS[0], LEVELS[1], LEVELS[1]] },
     { label: 'B', values: [LEVELS[0], LEVELS[0], LEVELS[0], LEVELS[1]] }],
    { lang: 'pt_br', chart_label_format: 'n' },
    { levels: [LEVELS[0], LEVELS[1], LEVELS[2]] }
  ).spec;
  const empty = withGap.data.find((tr) => tr.name === LEVELS[2]);
  assert.deepEqual(empty.text, ['', ''], 'a level nobody chose is labelled with nothing');
  assert.deepEqual(withGap.data[0].text, ['2', '3'], 'and the others still count');

  // The legend reads in the same direction as the bars. Plotly forces `traceorder: 'reversed'` on
  // any bar trace under `barmode: 'stack'` — correct for a VERTICAL stack, where the first trace is
  // the bottom segment and a legend read top-to-bottom follows the column. This stack is
  // horizontal: the first trace is the LEFTMOST segment, so the default ran the legend backwards
  // against both the bars and the level order the factor defines.
  const stacked = spec({});
  assert.equal(stacked.layout.barmode, 'stack', 'the condition that triggers Plotly default');
  assert.equal(stacked.layout.legend.traceorder, 'normal');
  // Trace order IS the segment order, left to right, and the legend now follows it. With no
  // declared level order the set is the alphabetical intersection of what the variables show —
  // which is what the x axis reads, so the two agree either way.
  assert.deepEqual(stacked.data.map((t) => String(t.name).replace(/<br>/g, ' ')), [...LEVELS].sort());
  // A DECLARED order is followed instead, and the legend still tracks it rather than inverting.
  const declared = charts.chart_likert(
    [{ label: 'A', values: [LEVELS[0], LEVELS[1], LEVELS[2]] },
     { label: 'B', values: [LEVELS[0], LEVELS[1], LEVELS[2]] }],
    { lang: 'pt_br' },
    { levels: [LEVELS[2], LEVELS[0], LEVELS[1]] }
  ).spec;
  assert.equal(declared.layout.legend.traceorder, 'normal');
  assert.deepEqual(declared.data.map((t) => String(t.name).replace(/<br>/g, ' ')),
    [LEVELS[2], LEVELS[0], LEVELS[1]]);

  // The legend is centred and horizontal, and carries NO `xref`. Container-referencing it looks
  // like the cure for the dead space the left margin leaves beside it, and is not: in the pinned
  // Plotly the width the entries wrap within is the plot area regardless, and at the top position
  // the reposition feeds automargin until the plot is squeezed and every entry sits on its own row.
  for (const position of ['top', 'bottom']) {
    const legend = spec({ chart_legend_position: position }).layout.legend;
    assert.equal(legend.orientation, 'h', position);
    assert.equal(legend.x, 0.5, position);
    assert.equal(legend.xanchor, 'center', position);
    assert.ok(!('xref' in legend), `${position} must not reference the container horizontally`);
  }
  // The bottom position still pins its VERTICAL reference to the container — a different attribute,
  // and the one that keeps it clear of the wrapped tick stack.
  assert.equal(spec({ chart_legend_position: 'bottom' }).layout.legend.yref, 'container');
  assert.ok(!('yref' in spec({ chart_legend_position: 'top' }).layout.legend));

  // The left margin is a FLOOR, and `automargin` is what sizes it. At 140 — the widest floor of
  // any builder — a chart of short variable names paid for labels it does not have, and every one
  // of those pixels comes off the plot area, which is also the width a centred horizontal legend
  // wraps within. The floor cannot be verified by rendering here, so this pins the two facts that
  // make it a floor: the number, and the automargin that overrides it upward.
  assert.equal(spec({ chart_show_yaxis_title: true }).layout.margin.l, 70);
  assert.equal(spec({}).layout.yaxis.automargin, true, 'Plotly does the measuring');
  // No reclaim happens: the driver only takes back the 25px when a title was actually being drawn,
  // and this chart never draws one. The floor stands as written.
  assert.equal(spec({}).layout.margin.l, 70);
  // Long labels are unaffected by the floor: automargin asks for what it needs either way, so the
  // emitted number is the same and only the rendered margin differs.
  const long = [mk('h1', 'Likert one: Nam libero tempore cum soluta nobis est eligendi optio', 1),
                mk('h2', 'Likert two', 2), mk('h3', 'Likert three', 3)];
  const longSpec = Statz.runAnalysis(long.map(sig), [], { dbA: { columns: long } },
    Statz.getDefaultAnalysisOptions({ lang: 'pt_br', mode: 'chart', chart_likert_enabled: true }))
    .result.analysis[0].chart.spec;
  assert.equal(longSpec.layout.margin.l, 70);

  // And the wrapping option names what it actually wraps HERE: the variable labels.
  const label = (opts) => Statz.getOptionLabel('chart_x_label_wrap', 'pt_br', 'chart', opts);
  const describe = (opts) => Statz.getOptionDescription('chart_x_label_wrap', 'pt_br', 'chart', opts);
  assert.notEqual(label({ chart_likert_enabled: true }), label({ chart_likert_enabled: false }));
  assert.match(label({ chart_likert_enabled: true }), /variáveis/);
  assert.notEqual(describe({ chart_likert_enabled: true }), describe({ chart_likert_enabled: false }));
  // Keyed on the option VALUE, not on eligibility: with the toggle off the axis really does hold
  // categories, and a caller with no options bag keeps the previous wording.
  assert.match(label({ chart_likert_enabled: false }), /categoria/);
  assert.equal(Statz.getOptionLabel('chart_x_label_wrap', 'pt_br', 'chart'), label({ chart_likert_enabled: false }));
  // Only this option is Likert-aware; the rest still resolve by mode alone.
  assert.equal(Statz.getOptionLabel('percent_by', 'pt_br', 'chart', { chart_likert_enabled: true }),
    Statz.getOptionLabel('percent_by', 'pt_br', 'chart'));
});


test("Likert wording resolves per option, and only where it was registered", () => {
  // Reported from the panel: passing the options bag to `getOptionDescription` did not change
  // `chart_show_yaxis_title`. Nothing was broken — only `chart_x_label_wrap` had Likert wording
  // registered, so every other option correctly fell through to its default text.
  const on = { chart_likert_enabled: true };
  const off = { chart_likert_enabled: false };
  const desc = (name, opts) => optionsMetadata.getOptionDescription(name, 'pt_br', 'chart', opts);
  const label = (name, opts) => optionsMetadata.getOptionLabel(name, 'pt_br', 'chart', opts);

  // One option carries it now. `chart_show_yaxis_title` and `chart_title_wrap` had wording too and
  // lost it: they are hidden under Likert instead, which is what an option that cannot act deserves.
  assert.notEqual(label('chart_x_label_wrap', on), label('chart_x_label_wrap', off));
  assert.notEqual(desc('chart_x_label_wrap', on), desc('chart_x_label_wrap', off));
  assert.equal(desc('chart_show_yaxis_title', on), desc('chart_show_yaxis_title', off));

  // `chart_title_wrap` no longer carries Likert wording: it is hidden there instead, which also
  // settled the collision it had with the label above — the two were a plural apart while acting
  // on different things. An option that cannot act is removed, not renamed.
  assert.equal(label('chart_title_wrap', on), label('chart_title_wrap', off));

  // Everything else falls through, which is what made the report look like a bug.
  for (const name of ['chart_title_wrap', 'chart_show_yaxis_title', 'chart_legend_position', 'chart_label_format', 'percent_by']) {
    assert.equal(label(name, on), label(name, off), name);
    assert.equal(desc(name, on), desc(name, off), name);
  }

  // And the lang argument is the reader's, not `DEFAULT_LANG` — the panel expression that prompted
  // this passed the constant and would have got English whatever else it did.
  assert.equal(Statz.DEFAULT_LANG, 'en_us');
  assert.notEqual(optionsMetadata.getOptionDescription('chart_show_yaxis_title', 'pt_br', 'chart', on),
    optionsMetadata.getOptionDescription('chart_show_yaxis_title', Statz.DEFAULT_LANG, 'chart', on));
});


test("a bottom legend keeps its clearance whether or not an axis title sits above it", () => {
  // Reported on Likert: with `chart_show_xaxis_title` off and a wrapped legend entry, the tick
  // labels ran into the top of the legend. The reservation was doing its arithmetic correctly —
  // the flaw was that nothing separated the axis stack from the legend except the legend's OWN
  // padding. With a title present the slack came from that title's line being short and centred;
  // hide it and the ticks became the last element with nothing between them and the entries.
  const LEVELS = ['agree', 'high agree', 'low agree', 'neutral', 'super high agree', 'super low agree'];
  const mk = (hash, label, off) => {
    const c = Statz.makeColumn(Array.from({ length: 60 }, (_, i) => LEVELS[(i + off) % 6]),
      { col_type: 'q', var_label: label, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const cols = [mk('h1', 'Likert one', 0), mk('h2', 'Likert two', 1), mk('h3', 'Likert three', 2)];
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const bottom = (opts) => {
    const spec = Statz.runAnalysis(cols.map(sig), [], { dbA: { columns: cols } },
      Statz.getDefaultAnalysisOptions({ lang: 'pt_br', mode: 'chart', chart_likert_enabled: true,
        chart_legend_position: 'bottom', ...opts })).result.analysis[0].chart.spec;
    return { b: spec.layout.margin.b, lines: Math.max(...spec.data.map((t) => String(t.name).split('<br>').length)) };
  };

  const wrapped = { chart_legend_labels_wrap: 2 };
  const flat = { chart_legend_labels_wrap: 9 };
  assert.equal(bottom({ ...wrapped, chart_show_xaxis_title: false }).lines, 2, 'the entries do wrap');
  assert.equal(bottom({ ...flat, chart_show_xaxis_title: false }).lines, 1);

  // 1. Hiding the title costs exactly the title — its line plus its standoff — and nothing more.
  //    That difference being constant is what says the legend's clearance is not coming from it.
  const titleCost = 30;
  for (const wrap of [wrapped, flat]) {
    assert.equal(bottom({ ...wrap, chart_show_xaxis_title: true }).b
      - bottom({ ...wrap, chart_show_xaxis_title: false }).b, titleCost, JSON.stringify(wrap));
  }
  // 2. Each extra line of legend text costs one line, whatever else is on the chart.
  const lineCost = 18;
  for (const showTitle of [true, false]) {
    assert.equal(bottom({ ...wrapped, chart_show_xaxis_title: showTitle }).b
      - bottom({ ...flat, chart_show_xaxis_title: showTitle }).b, lineCost, `title=${showTitle}`);
  }
  // 3. The reported configuration: one line of numeric ticks, no title, a two-line legend. The
  //    clearance is the term that used to be missing — without it this reserved 66 and the text met.
  assert.equal(bottom({ ...wrapped, chart_show_xaxis_title: false }).b, 78);
});


test("chart_label_format 'none' drops the bar labels and nothing else", () => {
  // The reader can take the magnitudes from the bar lengths and the axis ticks; the per-bar text is
  // sometimes just clutter. 'none' is 'n' with the labels withheld — same axis title, same ticks.
  const mk = (hash, label, values) => {
    const c = Statz.makeColumn(values.map(String), { col_type: 'q', var_label: label, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const q = mk('hq', 'Sexo', Array.from({ length: 30 }, (_, i) => ['f', 'm'][i % 2]));
  const r = mk('hr', 'Desfecho', Array.from({ length: 30 }, (_, i) => (i % 3 ? 'vivo' : 'óbito')));
  const LV = ['a', 'b', 'c'];
  const lk = [0, 1, 2].map((o) => mk(`l${o}`, `V${o}`, Array.from({ length: 30 }, (_, i) => LV[(i + o) % 3])));
  const opts = (format, extra) => Statz.getDefaultAnalysisOptions({ lang: 'pt_br', mode: 'chart', chart_label_format: format, ...extra });
  const bar = (f) => Statz.runAnalysis([sig(q)], [], { dbA: { columns: [q] } }, opts(f)).result.analysis[0].chart.spec;
  const grouped = (f) => Statz.runAnalysis([sig(q)], [sig(r)], { dbA: { columns: [q, r] } }, opts(f)).result.analysis[0].chart.spec;
  const likert = (f) => Statz.runAnalysis(lk.map(sig), [], { dbA: { columns: lk } },
    opts(f, { chart_likert_enabled: true })).result.analysis[0].chart.spec;

  // It survives normalisation — an unknown value still falls back to 'n'.
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_label_format: 'none' }).chart_label_format, 'none');
  // An unknown value falls back to the DEFAULT, which is percentages — not to 'n'.
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_label_format: 'xyz' }).chart_label_format, 'p');
  assert.equal(Statz.getDefaultAnalysisOptions({}).chart_label_format, 'p');
  assert.deepEqual(optionsMetadata.OPTION_METADATA.chart_label_format.enum, ['n', 'p', 'np', 'none']);

  // Every bar family goes quiet, and only the text does.
  for (const build of [bar, grouped, likert]) {
    const silent = build('none');
    assert.ok(silent.data.every((t) => t.text.every((v) => v === '')), 'no label text');
    // The bars themselves are untouched: same values, same count of traces as with labels on.
    const loud = build('n');
    assert.deepEqual(silent.data.map((t) => t.x), loud.data.map((t) => t.x));
    assert.equal(silent.data.length, loud.data.length);
  }

  // The axis still says what the lengths mean, and says it the way 'n' does — the reading moved to
  // the axis, so removing its title too would leave the chart unreadable.
  assert.equal(bar('none').layout.yaxis.title.text, bar('n').layout.yaxis.title.text);
  assert.equal(bar('none').layout.yaxis.title.text, Statz.translate('chart.axisLabels.count', 'pt_br'));
  assert.notEqual(bar('p').layout.yaxis.title.text, bar('none').layout.yaxis.title.text);
  assert.equal(grouped('none').layout.yaxis.title.text, grouped('n').layout.yaxis.title.text);
  // Likert's percentage axis is fixed and owes nothing to this option.
  assert.equal(likert('none').layout.xaxis.title.text, '%');
  assert.equal(likert('p').layout.xaxis.title.text, '%');

  // A builder called DIRECTLY never sees `getDefaultAnalysisOptions`, so it carries its own
  // resolution — one shared helper rather than the five copies of the whitelist that used to sit
  // in the bar family, each with its own hardcoded fallback. Absent and junk both land on the
  // documented default, which is what makes those copies safe to have removed.
  const direct = (format) => charts.chart_likert(
    [{ label: 'A', values: ['x', 'x', 'y', 'y'] }, { label: 'B', values: ['x', 'y', 'y', 'y'] }],
    format === undefined ? { lang: 'pt_br' } : { lang: 'pt_br', chart_label_format: format }
  ).spec;
  assert.deepEqual(direct(undefined).data[0].text, ['50,0%', '25,0%'], 'absent falls to the default');
  assert.deepEqual(direct('xyz').data[0].text, direct(undefined).data[0].text, 'and so does junk');
  assert.deepEqual(direct('n').data[0].text, ['2', '1'], 'a named format still wins');
});


test("palettes give every series its own colour, and the default theme stops promising grey", () => {
  // Every palette was four colours long and CYCLED, so from the fifth series on two levels rendered
  // identically while the legend claimed they differed. An ordinary six-point Likert scale hit it
  // — "agree" and "super low agree" both came out #d62728 — and so did any grouped bar with five
  // or more levels. Sampling the ramp instead of cycling it is the fix.
  const THEMES = optionsMetadata.OPTION_METADATA.chart_theme.enum;
  assert.deepEqual(THEMES, ['default', 'blue', 'red', 'green', 'vivid', 'pastel', 'earth', 'ocean']);
  assert.equal(optionsMetadata.OPTION_METADATA.chart_theme.default, 'default');

  for (const theme of THEMES) {
    for (let n = 2; n <= 12; n++) {
      const colours = getThemePalette(theme, n);
      assert.equal(colours.length, n, `${theme} n=${n}`);
      assert.equal(new Set(colours).size, n, `${theme} n=${n} repeats: ${colours}`);
      assert.ok(colours.every((c) => /^#[0-9a-f]{6}$/.test(c)), `${theme} n=${n}: ${colours}`);
    }
  }
  // Sampling leaves the anchors alone at the sizes the old cycling already covered, so nothing
  // that fitted in four colours changes appearance.
  assert.deepEqual(getThemePalette('blue', 4), ['#1f77b4', '#5b9bd5', '#9ec5e8', '#cce0f4']);
  assert.deepEqual(getThemePalette('default', 4), ['#525252', '#969696', '#bdbdbd', '#d9d9d9']);
  assert.deepEqual(getThemePalette('vivid', 3), ['#4269d0', '#efb118', '#ff725c']);
  assert.deepEqual(getThemePalette('blue', 0), []);

  // The diverging ramp keeps its poles, and its neutral stays in the MIDDLE — that is what makes it
  // diverging, and why the grey does not move to the front to justify a theme name.
  assert.deepEqual(getDivergingPalette(5), ['#d62728', '#fdae61', '#cccccc', '#92c5de', '#1f77b4']);
  for (const n of [3, 5, 7, 9]) {
    const ramp = getDivergingPalette(n);
    assert.equal(ramp[0], '#d62728');
    assert.equal(ramp[n - 1], '#1f77b4');
    assert.equal(ramp[(n - 1) / 2], '#cccccc', `n=${n}: the neutral sits in the middle`);
  }
  assert.equal(new Set(getDivergingPalette(6)).size, 6, 'six-point scales no longer repeat');

  // Likert takes the diverging ramp under the default theme and the chosen one otherwise.
  const LV = ['a', 'b', 'c', 'd', 'e', 'f'];
  const mk = (hash, label, off) => {
    const c = Statz.makeColumn(Array.from({ length: 60 }, (_, i) => LV[(i + off) % 6]),
      { col_type: 'q', var_label: label, includeBaseVariant: true });
    c.col_hash = hash; c.col_label = label; return c;
  };
  const cols = [mk('l0', 'A', 0), mk('l1', 'B', 1), mk('l2', 'C', 2)];
  const sig = (c) => JSON.stringify({ database_id: 'dbA', col_hash: c.col_hash, col_label: c.col_label, col_var_index: null });
  const likertColours = (theme) => Statz.runAnalysis(cols.map(sig), [], { dbA: { columns: cols } },
    Statz.getDefaultAnalysisOptions({ lang: 'pt_br', mode: 'chart', chart_likert_enabled: true, ...(theme ? { chart_theme: theme } : {}) }))
    .result.analysis[0].chart.spec.data.map((t) => t.marker.color);
  assert.deepEqual(likertColours(undefined), getDivergingPalette(6));
  assert.deepEqual(likertColours('default'), getDivergingPalette(6));
  assert.deepEqual(likertColours('vivid'), getThemePalette('vivid', 6), 'a named theme is honoured');

  // The rename carries no alias: a bag still saying 'gray' falls out of the whitelist onto the
  // default, which is what keeps an element saved under the old name looking the same.
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_theme: 'gray' }).chart_theme, 'default');
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_theme: 'nonsense' }).chart_theme, 'default');
  assert.equal(Statz.getDefaultAnalysisOptions({ chart_theme: 'ocean' }).chart_theme, 'ocean');
  assert.deepEqual(likertColours('gray'), likertColours('default'));
});

// ---------------------------------------------------------------------------
// Lazy drawing (2026-12-12): startAutoRender draws only the charts near the screen.
// ---------------------------------------------------------------------------

/** A placeholder with a position on the page (top, in px from the window's top). */
function lazyDiv(top) {
  return {
    nodeType: 1, isConnected: true, dataset: {},
    classList: { contains: (c) => c === 'statz-chart' },
    getAttribute: () => JSON.stringify({ data: [{}], layout: {} }),
    getBoundingClientRect: () => ({ top, bottom: top + 400 })
  };
}

/** Fake browser: a document holding `divs`, an IntersectionObserver the test drives by hand. */
function lazyEnv(divs, { withIO = true, drawMs = 0 } = {}) {
  const drawn = [];
  const io = { observed: new Set(), callback: null, options: null };
  const mo = { callback: null };
  globalThis.document = /** @type {any} */ ({
    body: {}, addEventListener: () => {},
    querySelectorAll: () => divs
  });
  const win = {
    innerHeight: 800,
    MutationObserver: class { constructor(cb) { mo.callback = cb; } observe() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    Plotly: {
      newPlot: (div) => {
        const t0 = Date.now();
        while (Date.now() - t0 < drawMs) { /* a slow chart */ }
        drawn.push(div);
        return Promise.resolve();
      },
      Plots: { resize: () => {} }
    }
  };
  if (withIO) {
    win.IntersectionObserver = class {
      constructor(cb, options) { io.callback = cb; io.options = options; }
      observe(d) { io.observed.add(d); }
      unobserve(d) { io.observed.delete(d); }
    };
  }
  globalThis.window = /** @type {any} */ (win);
  /** The browser reports these divs as near the screen. */
  const enter = (...ds) => io.callback(ds.map((target) => ({ target, isIntersecting: true })));
  return { drawn, io, mo, enter };
}

async function withLazyEnv(divs, opts, body) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  loader._resetAutoRenderForTests();
  try {
    await body(lazyEnv(divs, opts));
  } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevWin) globalThis.window = prevWin; else delete globalThis.window;
    loader._resetAutoRenderForTests();
  }
}

const lazyTurns = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test("lazy drawing: on mount nothing is drawn; every placeholder is watched", async () => {
  const divs = [lazyDiv(0), lazyDiv(5000), lazyDiv(9000)];
  await withLazyEnv(divs, {}, async ({ drawn, io }) => {
    loader.startAutoRender();
    await lazyTurns();
    assert.equal(drawn.length, 0, "no chart drawn before the browser says it is near");
    assert.equal(io.observed.size, 3);
    assert.equal(io.options.rootMargin, "100% 0px 100% 0px", "one screen above and below");
    assert.equal(io.options.scrollMargin, "100% 0px 100% 0px", "scrolling groups too");
  });
});

test("lazy drawing: only the charts near the screen are drawn, once", async () => {
  const divs = [lazyDiv(0), lazyDiv(500), lazyDiv(9000)];
  await withLazyEnv(divs, {}, async ({ drawn, io, enter }) => {
    loader.startAutoRender();
    enter(divs[0], divs[1]);
    await lazyTurns();
    assert.deepEqual(drawn, [divs[0], divs[1]]);
    assert.equal(io.observed.has(divs[0]), false, "a queued chart stops being watched");
    assert.equal(io.observed.has(divs[2]), true, "the far one waits");
    assert.equal(divs[0].dataset.rendered, "1");
    enter(divs[0]);
    await lazyTurns();
    assert.equal(drawn.length, 2, "a drawn chart is not drawn again");
  });
});

test("lazy drawing: the chart scrolled to is drawn when it arrives", async () => {
  const divs = [lazyDiv(0), lazyDiv(9000)];
  await withLazyEnv(divs, {}, async ({ drawn, enter }) => {
    loader.startAutoRender();
    enter(divs[0]);
    await lazyTurns();
    enter(divs[1]);
    await lazyTurns();
    assert.deepEqual(drawn, [divs[0], divs[1]]);
  });
});

test("lazy drawing: slow charts are drawn one per turn, those on screen first", async () => {
  const below = lazyDiv(1200);   // in the margin, under the window
  const onScreen = lazyDiv(100);
  const above = lazyDiv(-900);   // in the margin, over the window
  const divs = [below, above, onScreen];
  await withLazyEnv(divs, { drawMs: 30 }, async ({ drawn, enter }) => {
    loader.startAutoRender();
    enter(below, above, onScreen);
    await lazyTurns(5);
    assert.ok(drawn.length < 3, "the page gets the thread back between slow charts");
    await lazyTurns(300);
    assert.equal(drawn.length, 3);
    assert.equal(drawn[0], onScreen, "the visible chart comes first");
  });
});

test("lazy drawing: a placeholder removed before its turn is skipped and unwatched", async () => {
  const kept = lazyDiv(0);
  const gone = lazyDiv(100);
  await withLazyEnv([kept, gone], {}, async ({ drawn, io, mo, enter }) => {
    loader.startAutoRender();
    enter(kept, gone);
    gone.isConnected = false;
    await lazyTurns();
    assert.deepEqual(drawn, [kept]);

    const far = lazyDiv(9000);
    loader._resetAutoRenderForTests();
    await withLazyEnv([far], {}, async (env) => {
      loader.startAutoRender();
      assert.equal(env.io.observed.has(far), true);
      env.mo.callback([{ removedNodes: [far], addedNodes: [] }]);
      assert.equal(env.io.observed.has(far), false, "a removed chart stops being watched");
    });
  });
});

test("lazy drawing: a new placeholder is watched once, however many sweeps see it", async () => {
  const first = lazyDiv(0);
  const divs = [first];
  await withLazyEnv(divs, {}, async ({ io, mo }) => {
    let observeCalls = 0;
    const observe = io.observed.add.bind(io.observed);
    loader.startAutoRender();
    const added = lazyDiv(300);
    divs.push(added);
    io.observed.add = (d) => { observeCalls += 1; return observe(d); };
    mo.callback([{ removedNodes: [], addedNodes: [added] }]);
    mo.callback([{ removedNodes: [], addedNodes: [added] }]);
    assert.equal(observeCalls, 1, "only the new chart, and only once");
    assert.equal(io.observed.has(added), true);
  });
});

test("lazy drawing: without IntersectionObserver everything is drawn at once, as before", async () => {
  const divs = [lazyDiv(0), lazyDiv(9000)];
  await withLazyEnv(divs, { withIO: false }, async ({ drawn }) => {
    loader.startAutoRender();
    assert.equal(drawn.length, 2);
  });
});

test("lazy drawing: renderCharts still draws everything at once", async () => {
  const divs = [lazyDiv(0), lazyDiv(9000)];
  await withLazyEnv(divs, {}, async ({ drawn }) => {
    const summary = loader.renderCharts();
    assert.deepEqual(summary, { rendered: 2, skipped: 0, failed: 0 });
    assert.equal(drawn.length, 2);
  });
});

test("lazy drawing: a waiting chart shows its reserved space; the report's images do not", () => {
  const html = exporters.exportCombinedAsChartHTML({ analysis: [] });
  assert.match(html, /\.statz-chart\{height:400px;width:100%;\}/, "the height is fixed before drawing");
  assert.match(html, /\.statz-chart:not\(\[data-rendered\]\):not\(\.statz-chart--static\)\{background:#f5f6fa;/);
});

test("lazy drawing: a chart in a scrolling group is watched from that group", async () => {
  const style = new Map();
  const page = { scrollHeight: 900, clientHeight: 900 };
  const scroller = { parentElement: page, scrollHeight: 70000, clientHeight: 800 };
  const result = { parentElement: scroller, scrollHeight: 400, clientHeight: 400 };   // overflow set, never scrolls
  style.set(page, "visible").set(scroller, "auto").set(result, "scroll");
  const doc = { body: page, documentElement: {} };
  const inGroup = { ...lazyDiv(0), parentElement: result, ownerDocument: doc };
  const loose = { ...lazyDiv(0), parentElement: page, ownerDocument: doc };
  await withLazyEnv([inGroup, loose], {}, async () => {
    const roots = [];
    const IO = globalThis.window.IntersectionObserver;
    globalThis.window.IntersectionObserver = class extends IO {
      constructor(cb, options) { super(cb, options); roots.push(options.root); }
    };
    globalThis.window.getComputedStyle = (el) => ({ overflowY: style.get(el) || "visible" });
    loader.startAutoRender();
    assert.equal(roots.length, 2, "one observer for the group, one for the window");
    assert.equal(roots[0], scroller, "the group that scrolls, not the result that only clips");
    assert.equal(roots[1], null, "a chart outside any scrolling group uses the window");
  });
});

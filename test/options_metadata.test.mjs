import test from "node:test";
import assert from "node:assert/strict";
import driver from "../json/driver.js";
import { Statz } from "../index.js";
import optionsMetadata from "../json/options_metadata.js";
import { KNOWN_FLAGS } from "./_known_flags.mjs";

const { OPTION_METADATA, getAvailableOptions } = optionsMetadata;


// Options whose default is resolved at runtime via i18n (lang, missing_label, yes_label,
// no_label, residual_symbols). They declare `default: null` + `defaultI18nKey` sentinel;
// the drift check asserts the runtime value is defined rather than strictly equal.
const I18N_RESOLVED = new Set(['lang', 'missing_label', 'yes_label', 'no_label', 'residual_symbols']);

// ---------------------------------------------------------------------------
// Coverage: every option in getDefaultAnalysisOptions is catalogued, and nothing extra.
// ---------------------------------------------------------------------------

test("OPTION_METADATA covers every key in getDefaultAnalysisOptions({})", () => {
  const defaults = driver.getDefaultAnalysisOptions({});
  const defaultKeys = Object.keys(defaults).sort();
  const metaKeys = Object.keys(OPTION_METADATA).sort();
  assert.deepEqual(metaKeys, defaultKeys,
    `Drift detected. Defaults: ${defaultKeys.length}; metadata: ${metaKeys.length}. Add/remove entries in OPTION_METADATA to match.`);
});

// ---------------------------------------------------------------------------
// Defaults parity: static defaults equal the runtime; i18n-resolved defaults are just defined.
// ---------------------------------------------------------------------------

test("OPTION_METADATA.default matches getDefaultAnalysisOptions runtime defaults", () => {
  const defaults = driver.getDefaultAnalysisOptions({ lang: 'en_us' });
  for (const [name, meta] of Object.entries(OPTION_METADATA)) {
    const runtime = defaults[name];
    if (I18N_RESOLVED.has(name)) {
      assert.equal(meta.default, null, `${name}: i18n-resolved options must declare default: null`);
      assert.ok(meta.defaultI18nKey, `${name}: i18n-resolved options must declare defaultI18nKey`);
      assert.ok(runtime !== undefined, `${name}: runtime default should be defined`);
      continue;
    }
    assert.deepEqual(runtime, meta.default,
      `${name}: metadata.default (${JSON.stringify(meta.default)}) != runtime (${JSON.stringify(runtime)})`);
  }
});

// ---------------------------------------------------------------------------
// appliesTo references only known flags.
// ---------------------------------------------------------------------------

test("OPTION_METADATA.appliesTo entries reference only known has_* flags", () => {
  for (const [name, meta] of Object.entries(OPTION_METADATA)) {
    for (const flag of meta.appliesTo) {
      assert.ok(KNOWN_FLAGS.has(flag),
        `${name}.appliesTo contains unknown flag "${flag}". Add it to KNOWN_FLAGS or fix the metadata.`);
    }
  }
});

// ---------------------------------------------------------------------------
// Required fields are present for every entry.
// ---------------------------------------------------------------------------

test("every OPTION_METADATA entry has the required schema fields", () => {
  const REQUIRED = ['category', 'type', 'enum', 'appliesTo', 'modeGate', 'labelKey', 'descriptionKey'];
  const CATEGORIES = new Set(['inferential', 'descriptive', 'table', 'chart', 'output', 'i18n']);
  const TYPES = new Set(['boolean', 'number', 'string', 'enum', 'multiselect', 'object']);
  const MODE_GATES = new Set(['table', 'chart', null]);
  for (const [name, meta] of Object.entries(OPTION_METADATA)) {
    REQUIRED.forEach((field) => assert.ok(field in meta, `${name}: missing ${field}`));
    assert.ok(CATEGORIES.has(meta.category), `${name}: invalid category "${meta.category}"`);
    assert.ok(TYPES.has(meta.type), `${name}: invalid type "${meta.type}"`);
    assert.ok(Array.isArray(meta.appliesTo), `${name}: appliesTo must be an array`);
    assert.ok(MODE_GATES.has(meta.modeGate), `${name}: invalid modeGate "${meta.modeGate}"`);
    if (meta.type === 'enum' || meta.type === 'multiselect') {
      assert.ok(Array.isArray(meta.enum) && meta.enum.length > 0,
        `${name}: type=${meta.type} requires a non-empty enum`);
    }
  }
});

// ---------------------------------------------------------------------------
// getAvailableOptions gating logic.
// ---------------------------------------------------------------------------

test("getAvailableOptions([], 'table') returns only mode-agnostic + table-mode options without appliesTo gate", () => {
  const out = getAvailableOptions([], 'table');
  const names = out.map((o) => o.name);
  // mode=table → chart-only options excluded.
  for (const o of out) {
    assert.ok(o.modeGate === null || o.modeGate === 'table', `${o.name}: leaked through table-mode filter`);
    // No flags → only options with empty appliesTo should appear.
    assert.equal(o.appliesTo.length, 0, `${o.name}: appliesTo non-empty but no flags supplied`);
  }
  // Always-relevant options: at minimum mode, lang, symbol_style, chart_x_label_wrap (well, that's chart-only).
  assert.ok(names.includes('mode'));
  assert.ok(names.includes('lang'));
});

test("getAvailableOptions(['has_qq'], 'table') includes effect_size_type + alpha; excludes chart_*", () => {
  const out = getAvailableOptions(['has_qq'], 'table');
  const names = new Set(out.map((o) => o.name));
  // with_residuals is NOT here: the shape alone does not mean this analysis has residuals to
  // show. It follows has_residuals — see the residual-options test below.
  assert.ok(!names.has('with_residuals'), 'with_residuals waits for has_residuals');
  assert.ok(names.has('effect_size_type'), 'effect_size_type applies to has_qq');
  assert.ok(names.has('alpha'), 'alpha applies to has_qq');
  assert.ok(names.has('percent_by'), 'percent_by applies to has_qq');
  for (const o of out) {
    assert.ok(!o.name.startsWith('chart_'), `${o.name}: chart-only option leaked through mode=table filter`);
  }
});

test("getAvailableOptions(['has_qq'], 'chart') includes chart_label_format + chart_theme; excludes with_residuals", () => {
  const out = getAvailableOptions(['has_qq'], 'chart');
  const names = new Set(out.map((o) => o.name));
  assert.ok(names.has('chart_label_format'), 'chart_label_format applies to has_qq');
  assert.ok(names.has('chart_theme'), 'chart_theme is always-relevant in chart mode');
  assert.equal(names.has('with_residuals'), false, 'with_residuals is table-only');
  assert.ok(names.has('percent_by'), 'percent_by reaches chart mode — chart_q_q honours it too');
});

test("getAvailableOptions(['has_n'], 'chart') includes chart_show_boxplot + chart_include_zero", () => {
  const out = getAvailableOptions(['has_n'], 'chart');
  const names = new Set(out.map((o) => o.name));
  assert.ok(names.has('chart_show_boxplot'));
  assert.ok(names.has('chart_include_zero'));
  assert.ok(names.has('chart_point_size'));
});

test("getAvailableOptions(['has_paired_n'], 'chart') includes chart_paired_show_lines", () => {
  const out = getAvailableOptions(['has_paired_n'], 'chart');
  const names = out.map((o) => o.name);
  assert.ok(names.includes('chart_paired_show_lines'));
});

// ---------------------------------------------------------------------------
// appliesTo alignment with runtime consumption. Guards against the historic
// drift where options declared appliesTo flags they didn't actually influence
// (e.g., yes_label on has_l, missing_label on has_n) and vice versa.
// ---------------------------------------------------------------------------

test("include_missing / missing_label: gated on has_q + has_l only (numeric expresses missing via stat_options_* → n_missing)", () => {
  // has_n alone → neither option surfaces.
  const nOnly = getAvailableOptions(['has_n'], 'table').map((o) => o.name);
  assert.ok(!nOnly.includes('include_missing'), 'include_missing not applicable to has_n');
  assert.ok(!nOnly.includes('missing_label'), 'missing_label not applicable to has_n');
  // has_q or has_l → both surface.
  const qTable = getAvailableOptions(['has_q'], 'table').map((o) => o.name);
  assert.ok(qTable.includes('include_missing') && qTable.includes('missing_label'));
  const lTable = getAvailableOptions(['has_l'], 'table').map((o) => o.name);
  assert.ok(lTable.includes('include_missing') && lTable.includes('missing_label'));
});

test("missing_label modeGate: null (surfaces in BOTH table and chart) — chart_q consumes it", () => {
  const qChart = getAvailableOptions(['has_q'], 'chart').map((o) => o.name);
  assert.ok(qChart.includes('missing_label'),
    'missing_label must surface in chart mode — chart_q renders the "Not informed" bucket label');
});

test("yes_label / no_label: gated on the 4 list-expand flags only (never on has_l descriptive)", () => {
  // has_l alone (Profile A univariate list) → NOT applicable — summarize_l never binarizes.
  const lOnly = getAvailableOptions(['has_l'], 'table').map((o) => o.name);
  assert.ok(!lOnly.includes('yes_label'), 'yes_label not applicable to descriptive has_l');
  assert.ok(!lOnly.includes('no_label'), 'no_label not applicable to descriptive has_l');
  // Each list-expand flag surfaces both labels.
  for (const flag of ['has_lq', 'has_ql', 'has_ln', 'has_nl', 'has_ll']) {
    const names = getAvailableOptions([flag], 'table').map((o) => o.name);
    assert.ok(names.includes('yes_label'), `yes_label must surface for ${flag}`);
    assert.ok(names.includes('no_label'), `no_label must surface for ${flag}`);
  }
});

test("binary_min_count: gated on ALL 4 list-expand flags + modeGate null (chart callers filter items too)", () => {
  const lOnly = getAvailableOptions(['has_l'], 'table').map((o) => o.name);
  assert.ok(!lOnly.includes('binary_min_count'), 'binary_min_count not applicable to descriptive has_l');
  // All 5 list-expand flags surface it — previously has_ql and has_ln were missing.
  for (const flag of ['has_lq', 'has_ql', 'has_ln', 'has_nl', 'has_ll']) {
    const names = getAvailableOptions([flag], 'table').map((o) => o.name);
    assert.ok(names.includes('binary_min_count'), `binary_min_count must surface for ${flag}`);
  }
  // modeGate: null → surfaces in chart mode too (decomposeListAsBinaryCols is called by chart_l_* helpers).
  const chartLq = getAvailableOptions(['has_lq'], 'chart').map((o) => o.name);
  assert.ok(chartLq.includes('binary_min_count'), 'binary_min_count must surface in chart mode too');
});

test("getAvailableOptions(flags, mode) returned entries carry name + all metadata fields", () => {
  const out = getAvailableOptions(['has_qq'], 'table');
  assert.ok(out.length > 0);
  for (const o of out) {
    assert.ok(typeof o.name === 'string');
    assert.ok(typeof o.category === 'string');
    assert.ok(typeof o.type === 'string');
    assert.ok(typeof o.labelKey === 'string');
  }
});

// ---------------------------------------------------------------------------
// i18n keys exist for every option.
// ---------------------------------------------------------------------------

test("getOptionDefault: static defaults returned directly", () => {
  assert.equal(optionsMetadata.getOptionDefault('alpha', 'en_us'), 0.05);
  assert.equal(optionsMetadata.getOptionDefault('with_residuals', 'en_us'), true);
  assert.equal(optionsMetadata.getOptionDefault('effect_size_type', 'en_us'), 'odds_ratio');
  assert.equal(optionsMetadata.getOptionDefault('mode', 'en_us'), 'table');
  assert.deepEqual(optionsMetadata.getOptionDefault('stat_options_numeric', 'en_us'),
    ['min', 'max', 'mean_sd', 'n_missing']);
});

test("getOptionDefault: i18n-resolved defaults return the translated runtime value", () => {
  // missing_label: 'Not informed' (en) / 'Não informado' (pt) / 'No informado' (es)
  assert.equal(optionsMetadata.getOptionDefault('missing_label', 'en_us'), 'Not informed');
  assert.equal(optionsMetadata.getOptionDefault('missing_label', 'pt_br'), 'Não informado');
  assert.equal(optionsMetadata.getOptionDefault('missing_label', 'es_es'), 'No informado');
  // yes/no labels follow binary translation
  assert.equal(optionsMetadata.getOptionDefault('yes_label', 'en_us'), 'Yes');
  assert.equal(optionsMetadata.getOptionDefault('yes_label', 'pt_br'), 'Sim');
  assert.equal(optionsMetadata.getOptionDefault('no_label', 'pt_br'), 'Não');
  // residual_symbols is an object with greater/lower keys
  const sym = optionsMetadata.getOptionDefault('residual_symbols', 'en_us');
  assert.equal(typeof sym, 'object');
  assert.ok(sym.greater);
  assert.ok(sym.lower);
});

test("getOptionDefault: unknown option returns undefined", () => {
  assert.equal(optionsMetadata.getOptionDefault('not_a_real_option', 'en_us'), undefined);
});

test("getOptionDefault output matches getDefaultAnalysisOptions for every option", () => {
  // The whole point of the helper: a per-option call should produce the same value as
  // reading from the normalized defaults bag.
  const bag = driver.getDefaultAnalysisOptions({ lang: 'en_us' });
  for (const name of Object.keys(OPTION_METADATA)) {
    assert.deepEqual(optionsMetadata.getOptionDefault(name, 'en_us'), bag[name],
      `getOptionDefault('${name}', 'en_us') drift vs getDefaultAnalysisOptions`);
  }
});

test("getOptionLabel / getOptionDescription resolve all options in en_us, pt_br, es_es", () => {
  const langs = ['en_us', 'pt_br', 'es_es'];
  for (const name of Object.keys(OPTION_METADATA)) {
    for (const lang of langs) {
      const label = optionsMetadata.getOptionLabel(name, lang);
      const desc = optionsMetadata.getOptionDescription(name, lang);
      assert.ok(label && label !== `options.${name}.label`,
        `Missing i18n label for ${name} in ${lang}; got "${label}"`);
      assert.ok(desc && desc !== `options.${name}.description`,
        `Missing i18n description for ${name} in ${lang}; got "${desc}"`);
    }
  }
});

test("effect-size options surface for every flag whose tables can be 2x2", () => {
  // l x l decomposes BOTH sides into binaries, so its per-pair tables are always 2x2 and do carry
  // Odds Ratio columns — has_ll used to be missing from effect_size_type's appliesTo.
  for (const flag of ['has_qq', 'has_lq', 'has_ql', 'has_ll']) {
    const names = optionsMetadata.getAvailableOptions([flag], 'table').map(o => o.name);
    assert.ok(names.includes('with_effect_sizes'), `with_effect_sizes missing for ${flag}`);
    assert.ok(names.includes('effect_size_type'), `effect_size_type missing for ${flag}`);
  }
});

test("symbol_style is offered only where a test actually runs", () => {
  // Footnote symbols tie a p-value to the test named in the legend. It used to carry an empty
  // appliesTo, which the resolver reads as "universal" (the convention `lang` and `mode` rely on),
  // so a Profile A element offered a style for symbols it would never print.
  const has = (flags) => optionsMetadata.getAvailableOptions(flags, 'table').some((o) => o.name === 'symbol_style');

  assert.equal(has(['has_q', 'has_n']), false, 'Profile A is descriptive — no test, no symbol');
  assert.equal(has(['has_paired']), false, 'a rejected paired analysis carries only a warning');

  // Every shape that produces a test keeps it, paired included.
  for (const flag of ['has_qq', 'has_nq', 'has_qn', 'has_nn', 'has_lq', 'has_ql',
                      'has_ln', 'has_nl', 'has_ll', 'has_paired_n', 'has_paired_q']) {
    assert.equal(has([flag]), true, flag);
  }
});

test("chart_x_label_wrap is offered only where the x-axis carries categorical labels", () => {
  // Measured per chart type, not assumed: toggling the option between 1 and 99 either changes the
  // chart spec or it does not. Numeric axes put numbers on x, and the list-EXPANDED profiles draw
  // one chart per item whose x-axis is the short yes/no pair — the item name sits in the title.
  const offered = (flag) =>
    getAvailableOptions([flag], 'chart').some((o) => o.name === 'chart_x_label_wrap');

  for (const flag of ['has_q', 'has_l', 'has_qq', 'has_nq', 'has_qn', 'has_ql',
                      'has_paired_q', 'has_paired_n']) {
    assert.equal(offered(flag), true, `${flag} shows categorical tick labels`);
  }
  for (const flag of ['has_n', 'has_nn', 'has_lq', 'has_ln', 'has_nl', 'has_ll']) {
    assert.equal(offered(flag), false, `${flag} has nothing to wrap`);
  }
});

test("the remaining empty appliesTo options are genuinely universal", () => {
  // `appliesTo: []` reads as "always available", so it is a claim worth pinning: each of these
  // either has no analysis shape at all (lang, mode) or was verified to affect every chart type.
  const universal = Object.entries(OPTION_METADATA)
    .filter(([, meta]) => meta.appliesTo.length === 0)
    .map(([name]) => name)
    .sort();

  assert.deepEqual(universal, [
    'chart_interactive', 'chart_show_title', 'chart_show_xaxis_title', 'chart_show_yaxis_title',
    'chart_theme', 'chart_title_wrap', 'chart_width_mode', 'lang', 'mode'
  ], 'a new universal option needs the same per-shape check symbol_style and x_label_wrap got');
});

test("alpha and adjust_kruskal are table-only, and only where a gate reads them", () => {
  // Both decide which results count as significant — residual symbols and post-hoc pairs — and
  // both live entirely in the table. Neither appears in any chart builder, so offering them in
  // chart mode asked the user to set a threshold that changes nothing they can see.
  const offered = (flag, mode, name) => getAvailableOptions([flag], mode).some((o) => o.name === name);
  const everyFlag = ['has_q', 'has_n', 'has_l', 'has_qq', 'has_nq', 'has_qn', 'has_nn', 'has_lq',
    'has_ql', 'has_ln', 'has_nl', 'has_ll', 'has_paired_n', 'has_paired_q', 'has_kruskal_sign'];
  for (const flag of everyFlag) {
    assert.equal(offered(flag, 'chart', 'alpha'), false, `alpha in chart mode (${flag})`);
    assert.equal(offered(flag, 'chart', 'adjust_kruskal'), false, `adjust_kruskal in chart mode (${flag})`);
  }

  // alpha: every analysis that produces a p-value. Residuals and post-hoc reach only some of them,
  // and the confidence intervals only two, but the exporter's bold p-value reaches all — so a flag
  // left out here would still have a threshold applied to its table with no way to set it. A paired
  // test reporting p = 0.060 to a reader working at 0.075 is the case that made this concrete.
  for (const flag of ['has_qq', 'has_lq', 'has_ql', 'has_ll', 'has_nq', 'has_qn', 'has_ln', 'has_nl',
                      'has_nn', 'has_paired_n', 'has_paired_q']) {
    assert.equal(offered(flag, 'table', 'alpha'), true, flag);
  }
  // The descriptive shapes have no p-value to judge.
  for (const flag of ['has_q', 'has_n', 'has_l']) {
    assert.equal(offered(flag, 'table', 'alpha'), false, flag);
  }

  // adjust_kruskal narrows further than alpha does: it corrects the Dunn pairwise step, so the
  // shape of the cell is not enough — Dunn has to have actually run. See the dedicated test below.
  assert.equal(offered('has_kruskal_sign', 'table', 'adjust_kruskal'), true);
  for (const flag of ['has_nq', 'has_qn', 'has_ln', 'has_nl', 'has_qq', 'has_tukey']) {
    assert.equal(offered(flag, 'table', 'adjust_kruskal'), false, `${flag}: shape alone is not enough`);
  }
});

test("residual options follow has_residuals, and the toggle cannot switch itself off the panel", () => {
  // Reported: a q x q whose test is not significant computes no residuals, yet the panel still
  // offered "Mostrar resíduos" — a control with nothing to control.
  //
  // The naive fix (gate with_residuals on has_residuals) is a trap while the flag is derived
  // from `used_resid_*`, which is only set when the option is ON: turning it off would remove
  // the flag, which would remove the option, with no way back. `has_residuals` therefore means
  // "this table HAS residuals to show", computed independently of the toggle, so the two cases
  // stay distinguishable.
  const bothOff = getAvailableOptions(['has_qq'], 'table').map((o) => o.name);
  assert.ok(!bothOff.includes('with_residuals'), 'no residuals → no display toggle');
  assert.ok(!bothOff.includes('residual_symbols'), 'and no symbol pickers');

  const withResid = getAvailableOptions(['has_qq', 'has_residuals'], 'table').map((o) => o.name);
  assert.ok(withResid.includes('with_residuals'), 'residuals available → the toggle appears');
  assert.ok(withResid.includes('residual_symbols'), 'and so do the symbol pickers');

  // Both stay table-only; neither leaks into chart mode.
  const chart = getAvailableOptions(['has_qq', 'has_residuals'], 'chart').map((o) => o.name);
  assert.ok(!chart.includes('with_residuals') && !chart.includes('residual_symbols'));
});

test("percent_by presents itself differently in chart mode, where it does more", () => {
  // In chart mode the option also decides which variable groups the bars, and a label reading only
  // "Percent by" never said so — the user had no way to discover that this is the axis control.
  // Same option, same values; only the wording changes with the mode.
  assert.equal(optionsMetadata.getOptionLabel('percent_by', 'en_us', 'table'), 'Percent by');
  assert.equal(optionsMetadata.getOptionLabel('percent_by', 'en_us', 'chart'), 'Group by');
  assert.match(optionsMetadata.getOptionDescription('percent_by', 'en_us', 'chart'), /100%/);
  assert.ok(!optionsMetadata.getOptionDescription('percent_by', 'en_us', 'table').includes('100%'));

  // Omitting the mode keeps the pre-existing text, so a caller that never passes one is unaffected.
  assert.equal(optionsMetadata.getOptionLabel('percent_by', 'en_us'), optionsMetadata.getOptionLabel('percent_by', 'en_us', 'table'));
  assert.equal(optionsMetadata.getOptionDescription('percent_by', 'en_us'), optionsMetadata.getOptionDescription('percent_by', 'en_us', 'table'));

  // Every language carries both wordings, and options without a chart variant ignore the argument.
  for (const lang of ['pt_br', 'en_us', 'es_es']) {
    const table = optionsMetadata.getOptionLabel('percent_by', lang, 'table');
    const chart = optionsMetadata.getOptionLabel('percent_by', lang, 'chart');
    assert.ok(table && chart && table !== chart, `${lang}: both wordings present and distinct`);
    assert.ok(!chart.startsWith('options.'), `${lang}: chart key resolves`);
    assert.ok(!optionsMetadata.getOptionDescription('percent_by', lang, 'chart').startsWith('options.'), `${lang}: chart description resolves`);
    assert.equal(optionsMetadata.getOptionLabel('chart_theme', lang, 'chart'), optionsMetadata.getOptionLabel('chart_theme', lang, 'table'),
      `${lang}: an option with no chart variant is unaffected`);
  }
});

test("the list-expansion options reach chart mode, because they change what the chart shows", () => {
  // Reported for has_lq: chart mode offered only binary_min_count, yet the other three visibly
  // change the chart. The prefix rides on the entry's `predictor` — cell heading, legend title
  // (percent_by 'col'), category-axis title ('row') — and the yes/no labels become the series
  // names or the axis categories depending on the same option.
  const LIST_EXPAND = ['has_lq', 'has_ql', 'has_ln', 'has_nl', 'has_ll'];
  const SHARED = ['label_list_with_column', 'yes_label', 'no_label', 'binary_min_count'];
  for (const flag of LIST_EXPAND) {
    for (const mode of ['table', 'chart']) {
      const names = getAvailableOptions([flag], mode).map((o) => o.name);
      for (const option of SHARED) {
        assert.ok(names.includes(option), `${flag} in ${mode} mode must offer ${option}`);
      }
    }
  }
  // And nowhere else: a shape that never binarizes a list has nothing for them to control.
  for (const flag of ['has_q', 'has_l', 'has_n', 'has_qq', 'has_nq', 'has_paired_q']) {
    for (const mode of ['table', 'chart']) {
      const names = getAvailableOptions([flag], mode).map((o) => o.name);
      for (const option of SHARED) {
        assert.ok(!names.includes(option), `${flag} in ${mode} mode must not offer ${option}`);
      }
    }
  }
});

test("adjust_kruskal is offered only where Dunn actually ran", () => {
  // Reported: has_nq offered the multiple-comparison correction for a two-group comparison, where
  // the test is Mann-Whitney (or t) and there are no pairwise comparisons to correct. The shape
  // flag says "numeric by qualitative"; it says nothing about the group count, the parametric
  // route, or whether the omnibus test was significant. `has_kruskal_sign` says all three.
  const offered = (flags) => getAvailableOptions(flags, 'table').some((o) => o.name === 'adjust_kruskal');

  assert.equal(offered(['has_nq', 'has_kruskal_sign']), true, 'Kruskal significant → Dunn ran → correctable');
  assert.equal(offered(['has_nq']), false, 'two groups, or a non-significant omnibus: nothing to correct');
  assert.equal(offered(['has_nq', 'has_tukey']), false, 'the ANOVA route uses Tukey, which corrects itself');

  // The list-expanded cells delegate to summarize_n_q, so they reach it the same way — through the
  // post-hoc flag, not through their own shape.
  for (const shape of ['has_qn', 'has_ln', 'has_nl']) {
    assert.equal(offered([shape]), false, `${shape} alone`);
    assert.equal(offered([shape, 'has_kruskal_sign']), true, `${shape} with Dunn`);
  }
});


test("an option the Likert chart cannot act on is hidden, not defaulted", () => {
  // A conditional DEFAULT was tried first and cannot work in this panel: the element is created in
  // table mode, where every option is pre-populated, so a chart-only key reaches the chart carrying
  // an explicit value and `getDefaultAnalysisOptions` never reaches a default for it. Hiding the
  // option is the workable form of the same intent, and it is honest — the chart really does give
  // these two nothing to act on.
  const flags = ['has_q', 'has_likert_eligible'];
  const names = (opts) => optionsMetadata.getAvailableOptions(flags, 'chart', opts).map((o) => o.name);
  const hidden = names({ chart_likert_enabled: false }).filter((n) => !names({ chart_likert_enabled: true }).includes(n));
  assert.deepEqual(hidden.sort(), ['chart_show_yaxis_title', 'chart_title_wrap']);

  // Gated on the VALUE, and absent bag means no hiding — existing callers are unaffected.
  assert.deepEqual(names(undefined), names({ chart_likert_enabled: false }));
  assert.deepEqual(names({}), names({ chart_likert_enabled: false }));
  // Table mode is untouched: these are chart-only options and were never listed there anyway.
  assert.deepEqual(optionsMetadata.getAvailableOptions(flags, 'table', { chart_likert_enabled: true }),
    optionsMetadata.getAvailableOptions(flags, 'table'));

  // And `getOptionDefault` takes no context: there is no context-dependent default left to ask about.
  assert.equal(optionsMetadata.getOptionDefault.length, 2);
  assert.equal(optionsMetadata.getOptionDefault('chart_show_yaxis_title', 'pt_br'), true);
});

test("a blank label or residual symbol falls back to its default", () => {
  // Reported: emptying the residual symbols in the panel kept the previous ones, and an empty
  // string reaching the core printed no mark at all. Blank means "the default" for these texts.
  const defaults = Statz.getDefaultAnalysisOptions({ lang: 'pt_br' });
  const blank = Statz.getDefaultAnalysisOptions({
    lang: 'pt_br', missing_label: '', yes_label: '   ', no_label: '',
    residual_symbols: { greater: '', lower: ' ' }
  });
  assert.equal(blank.missing_label, defaults.missing_label);
  assert.equal(blank.yes_label, defaults.yes_label);
  assert.equal(blank.no_label, defaults.no_label);
  assert.deepEqual(blank.residual_symbols, defaults.residual_symbols);
  assert.ok(defaults.residual_symbols.greater && defaults.residual_symbols.lower, 'the defaults are not blank');
  // A typed value is kept as typed, one-character symbols included.
  const typed = Statz.getDefaultAnalysisOptions({ lang: 'pt_br', yes_label: 'Presente', residual_symbols: { greater: 'p', lower: 'l' } });
  assert.equal(typed.yes_label, 'Presente');
  assert.deepEqual(typed.residual_symbols, { greater: 'p', lower: 'l' });
});

test("a blank or out-of-range alpha falls back to 0.05; an emptied stat list to its default", () => {
  // Reported: an emptied alpha input kept the previous value, and Number(null) = 0 would have
  // made every test non-significant had it reached the core.
  for (const alpha of [null, '', undefined, 0, 1, 1.5, -0.1, 'abc']) {
    assert.equal(Statz.getDefaultAnalysisOptions({ alpha }).alpha, 0.05, 'alpha ' + JSON.stringify(alpha));
  }
  assert.equal(Statz.getDefaultAnalysisOptions({ alpha: 0.2 }).alpha, 0.2);
  assert.equal(Statz.getDefaultAnalysisOptions({ alpha: '0.1' }).alpha, 0.1);
  // An emptied multiselect reads as its default, the value the panel writes back.
  const o = Statz.getDefaultAnalysisOptions({ stat_options_by_group: [], stat_options_numeric: [] });
  assert.deepEqual(o.stat_options_by_group, Statz.getOptionDefault('stat_options_by_group'));
  assert.deepEqual(o.stat_options_numeric, Statz.getOptionDefault('stat_options_numeric'));
  // getOptionDefault hands out a copy, so a caller's change cannot alter the catalogue.
  Statz.getOptionDefault('stat_options_by_group').push('n');
  assert.deepEqual(Statz.getOptionDefault('stat_options_by_group'), ['mean_sd']);
});

test("setOptionsLanguage translates the defaults left from the old language and keeps typed values", () => {
  // Normalized options store i18n defaults as text, so changing `lang` alone left "Sim" and
  // "Não informado" in an English table.
  const pt = Statz.getDefaultAnalysisOptions({ lang: 'pt_br', alpha: 0.1 });
  const en = Statz.setOptionsLanguage(pt, 'en_us');
  const enDefaults = Statz.getDefaultAnalysisOptions({ lang: 'en_us' });
  assert.equal(en.lang, 'en_us');
  assert.equal(en.missing_label, enDefaults.missing_label);
  assert.equal(en.yes_label, enDefaults.yes_label);
  assert.equal(en.no_label, enDefaults.no_label);
  assert.deepEqual(en.residual_symbols, enDefaults.residual_symbols);
  assert.equal(en.alpha, 0.1, 'other options untouched');
  assert.notEqual(en.yes_label, pt.yes_label, 'the fixture really differs by language');

  // A typed label stays, and a customized symbol stays while its sibling follows the language.
  const typed = Statz.setOptionsLanguage(
    { ...pt, yes_label: 'Presente', residual_symbols: { ...pt.residual_symbols, greater: 'p' } }, 'es_es');
  const esDefaults = Statz.getDefaultAnalysisOptions({ lang: 'es_es' });
  assert.equal(typed.yes_label, 'Presente');
  assert.equal(typed.no_label, esDefaults.no_label);
  assert.equal(typed.residual_symbols.greater, 'p');
  assert.equal(typed.residual_symbols.lower, esDefaults.residual_symbols.lower);

  // Input not mutated; an unknown language falls back as normalizeLanguage does.
  assert.equal(pt.lang, 'pt_br');
  assert.equal(Statz.setOptionsLanguage({ lang: 'pt_br' }, 'xx_yy').lang,
    Statz.getDefaultAnalysisOptions({ lang: 'xx_yy' }).lang);
});

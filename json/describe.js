// @ts-check
// Builds the payload an LLM is given when it writes an Element's descriptive paragraph.
//
// The division of labour this file exists to enforce: **the model writes the prose, it does not
// find the numbers**. Handing it the table alone is how the reference R pipeline worked, and it
// has one failure that is not hypothetical — `p_value` is stored at 4 decimals and printed at 3,
// so `p = 0,0504` and `p = 0,0496` both reach the page as `0,050` with opposite significance. No
// reader of the rendered cell can tell them apart. So the payload carries a FACTS block computed
// from the raw fields beside the table, and the prompt's rule is that on conflict the facts win.
//
// What is deliberately NOT here: the prompt, any editorial wording, and the network call. This
// module only reads `Result_json`, which is the core's own contract — the same category of work as
// `buildCombinedTableModel` and `computeElementSnapshot`. Everything about the paragraph as a
// product (request body, response normalisation, describe-all) belongs to `bubblescripts`.

import exporters from './exporters.js';
import { formatPValue, PVALUE_DECIMALS, PVALUE_THRESHOLD } from './_env.js';
import { normalizeLanguage, translate } from '../i18n/index.js';
import { fnv1a, canonicalStringify } from './hashing.js';

const ns = {};

/**
 * Payload schema version, sent with every payload and checked by the endpoint.
 *
 * It exists so the prompt can start asking for a field the core does not send yet without a core
 * release being the bottleneck: the endpoint sees an older version and falls back, instead of
 * reading `undefined` and producing a paragraph with a hole in it.
 */
ns.DESCRIBE_PAYLOAD_VERSION = 1;

/** Entries kept by default before the payload is truncated. See `ns.buildDescribePayload`. */
ns.DESCRIBE_MAX_ENTRIES = 12;

/**
 * Flags that mean "one predictor was expanded into one entry per list item".
 *
 * Taken from the Element's own `Analysis_flags` rather than inferred from the entry count, because
 * three predictors and one three-item list produce the same count and want opposite paragraphs.
 */
const LIST_EXPANDED_FLAGS = ['has_lq', 'has_ql', 'has_ln', 'has_nl', 'has_ll'];

/**
 * The five tests that only a Profile B (paired) analysis can produce.
 *
 * Read from `test_key` rather than from the flags because it is intrinsic to the result: these come
 * from `summarize_n_paired` and `summarize_q_binary_paired`, which nothing but `summarizePaired`
 * calls. A payload with no flags passed still knows what it is.
 *
 * Saying so matters more than it looks. Given only `test_key: "mcnemar"` and a label joined with
 * "×", a model wrote that "the prevalence of headache was higher among those with overweight" — an
 * association between two variables, which McNemar does not test and which the table, holding only
 * the two marginals, does not contain.
 *
 * Split by measurement type, because the two want opposite paragraphs. A numeric paired table
 * reports one figure per moment and the prose is simply the change. A binary one prints a row per
 * level, and the rows are COMPLEMENTS: reporting both says one finding twice ("fell from 68% to
 * 58%" and "rose from 32% to 42%" are the same sentence), which is what a model did when the two
 * shared a single rule.
 */
const PAIRED_NUMERIC_KEYS = ['pairedT', 'wilcoxonSigned', 'friedman'];
const PAIRED_BINARY_KEYS = ['mcnemar', 'cochranQ'];
/**
 * @param {DescribeFactEntry[]} facts
 * @param {string[]} keys
 */
const hasTestKey = (facts, keys) => facts.some((f) => !!f.test_key && keys.includes(f.test_key));

/**
 * @typedef {Object} DescribeFactEntry
 * @property {string} label  Predictor (or response) label, as printed.
 * @property {string|null=} test_key  Stable, language-independent test id. Absent — not `null` —
 *   on a purely descriptive element, where no test exists to name.
 * @property {string|null=} p  The p-value as the table prints it (`"0,020"`, `"<0,001"`).
 * @property {boolean|null=} significant  Computed from the RAW p against alpha; `null` when this
 *   entry alone ran no test, absent when the whole element is descriptive.
 * @property {string=} percent_by  Denominator direction for percentage cells.
 * @property {number=} moments  How many times each subject was measured (paired analyses only).
 * @property {number=} n
 * @property {number=} total
 * @property {boolean=} total_is_full  Whether the missing category sits inside the denominator.
 * @property {number=} posthoc_significant  How many pairwise comparisons survived.
 */

/**
 * @typedef {Object} DescribeStructure
 * @property {string=} predictor  Absent when the analysis has none — a paired one has no predictor.
 * @property {string=} response  Absent, not `null`, when the analysis has none.
 * @property {string=} predictor_type
 * @property {string=} response_type
 * @property {boolean=} pair  Only on `n x n`: the two variables are symmetric, and `predictor`
 *   already names both. Absent everywhere else.
 */

/**
 * @typedef {DescribeStructure & {kind: string}} DescribeChartEntry
 *   `kind` is `entry.chart.type` — the semantic figure kind, not a Plotly trace type.
 */

/**
 * @typedef {Object} TitlePayload
 * @property {number} version
 * @property {string} lang
 * @property {DescribeStructure[]} variables
 * @property {boolean=} paired  Only when true.
 * @property {boolean=} list_expanded  Only when true.
 * @property {{kept: number, total: number}|null} truncated
 * @property {string} hash
 */

/**
 * @typedef {Object} DescribePayload
 * @property {number} version
 * @property {string} lang
 * @property {string} title
 * @property {string} footer  Legend + the Element's free footer, already composed and tag-free.
 * @property {'descriptive'|'paired_n'|'paired_q'|'single'|'multi_predictor'|'list_expanded'
 *   |'all_non_significant'|'chart'} shape
 * @property {string=} table_tsv  Table mode only.
 * @property {{entries: DescribeFactEntry[], all_non_significant?: boolean,
 *   truncated: {kept: number, total: number}|null}=} facts  Table mode only.
 * @property {DescribeChartEntry[]=} charts  Chart mode only.
 * @property {string=} percent_by  Chart mode, cross-tab figures only.
 * @property {boolean=} list_expanded  Chart mode only, and only when true.
 * @property {{kept: number, total: number}|null=} truncated  Chart mode only.
 * @property {string} hash
 */

/**
 * The hash a stored text is compared against.
 *
 * Taken over the payload MINUS `title` and `footer`. Both are sent — the model needs the context —
 * but neither can falsify the text: renaming an Element, or editing the free footer beneath it,
 * changes nothing a paragraph or a title asserts. Hashed, they would raise the stale mark on a
 * rename, and a warning that cries wolf is a warning people learn to dismiss without reading. That
 * is the whole cost of getting this wrong: not a bad hash, an ignored one.
 *
 * What remains is what the text is answerable to — the language, the shape, the rendered table and
 * the facts — so the mark appears when, and only when, something the reader could check has moved.
 *
 * @param {any} payload  Without its own `hash` key yet.
 * @returns {string}
 */
function describeHash(payload) {
  const { title, footer, ...answerable } = payload;
  return fnv1a(canonicalStringify(answerable));
}

/** Entries that actually carry a table. A warning entry has `table.warning` and nothing else. */
const describableEntries = (result) => {
  const analysis = Array.isArray(result?.analysis) ? result.analysis : [];
  return analysis.filter((entry) => Array.isArray(entry?.table?.columns) && entry.table.columns.length > 0);
};

/**
 * Entries that actually carry a figure. A rejected analysis has `table.warning` and no chart, in
 * chart mode exactly as in table mode — which is why this is not simply "the result is in chart
 * mode": an element can be in chart mode and have nothing plotted.
 * @param {any} result
 */
const chartableEntries = (result) => {
  const analysis = Array.isArray(result?.analysis) ? result.analysis : [];
  return analysis.filter((entry) => typeof entry?.chart?.type === 'string' && entry.chart.type !== '');
};

/**
 * What an entry is ABOUT: which variables, and how they relate. No data, in either mode.
 *
 * Shared by the figure payload and the title payload, because they need the same thing and reading
 * `Result_json` twice is how two readers drift. It is also the one place that knows the response
 * label is worth carrying at all — the paragraph's FACTS block does not have it. There, an entry's
 * `label` is the predictor (or, for a paired analysis, the response), and the response VARIABLE
 * appears nowhere: only its levels, as column headings inside the rendered table. Fine for a
 * paragraph that reads those columns; useless for a title, which has to name the variable.
 *
 * @param {any} entry
 * @returns {DescribeStructure}
 */
function entryStructure(entry) {
  /** @type {DescribeStructure} */
  const structure = {};
  // Omitted, never `null` and never a placeholder. On the table side a `null` inferential field was
  // read as a subject and written about ("no test was performed"); an absent `response` cannot
  // become "no response variable was analysed", which is a remark about the design rather than a
  // description. A paired analysis has no predictor at all — it used to travel as an em dash, which
  // is a magic string the model can and eventually would reproduce in someone's title.
  if (entry.predictor != null && entry.predictor !== '') structure.predictor = String(entry.predictor);
  if (entry.response != null && entry.response !== '') structure.response = String(entry.response);
  if (entry.predictor_type) structure.predictor_type = String(entry.predictor_type);
  if (entry.response_type) structure.response_type = String(entry.response_type);

  // `n x n` is the one cell whose two variables are SYMMETRIC — a scatter of one against the other,
  // with no grouping — and the one whose entry names a variable twice: the driver composes the
  // predictor as "Escore × Biomarcador" and leaves the response as "Biomarcador". Sent as it comes,
  // that payload says the element describes "Escore × Biomarcador" BY "Biomarcador", and a model
  // applying the rules faithfully titles it "Escore e biomarcador por biomarcador" — which is not
  // the model failing, it is the payload contradicting itself.
  //
  // So the pair collapses to one side plus a marker. The marker is what keeps it distinguishable
  // from a univariate numeric, which after dropping the response would otherwise differ only by a
  // "×" buried in a label — and a distinction carried by a character inside a user-facing string is
  // the same magic-string trap as the em dash this file already removed once.
  if (structure.predictor_type === 'n' && structure.response_type === 'n') {
    delete structure.response;
    delete structure.response_type;
    structure.pair = true;
  }
  return structure;
}

/**
 * The payload for an Element rendered as figures.
 *
 * A chart paragraph is INTRODUCTORY, and the payload is shaped to make it impossible for it to be
 * anything else: it carries no numbers at all. Not because the numbers are hard to obtain — an
 * earlier design re-ran the analysis in table mode to get them — but because a figure and a table
 * answer to different controls. A chart can plot medians where the table prints means, boxes where
 * it prints points, counts where it prints percentages; the `q x q` table carries a residual
 * analysis the figure does not; and a p-value in the prose would cite a test named nowhere on the
 * page, since a figure has no legend and no footnote symbols. Every one of those mismatches is a
 * sentence that contradicts what the reader is looking at. Naming the variables cannot.
 *
 * So what travels is what the figure indisputably is: its kind, and the labels of the variables it
 * plots. Level names are deliberately excluded. They are in the spec, but in a different place per
 * kind and per orientation — categorical axis for a vertical bar, the other axis when it is
 * horizontal, trace names for a grouped one, and for `individual_values_grouped` only as trace
 * names interleaved with synthetic `" (mean)"` entries — so reading them back means reverse-
 * engineering the renderer. They would also be the one unbounded thing here: a level is free text,
 * and `Result_json` is stored as text in Bubble.
 *
 * `percent_by` is the exception that earns its place. In chart mode it does not pick a denominator,
 * it decides which variable groups the bars, so without it "the distribution of outcome across
 * sexes" and "the distribution of sexes within each outcome" are indistinguishable — two different
 * sentences about the same figure. It costs one key per element because it rides on the result's
 * `chart_options` bag rather than on each entry.
 *
 * @param {any} result
 * @param {{title?: string, footer?: string, flags?: string[]}} meta
 * @param {any[]} entries
 * @param {string} lang
 * @param {number} maxEntries
 * @returns {DescribePayload}
 */
function chartPayload(result, meta, entries, lang, maxEntries) {
  // No significance to rank by, so the cap is a plain slice — unlike table mode, where it keeps the
  // findings and drops the non-findings.
  const kept = entries.slice(0, maxEntries);
  const charts = kept.map((entry) => ({ kind: entry.chart.type, ...entryStructure(entry) }));

  /** @type {any} */
  const payload = {
    version: ns.DESCRIBE_PAYLOAD_VERSION,
    lang,
    title: String(meta.title ?? '').trim(),
    // Only the Element's free text: `exportCombinedAsChartHTML` composes no legend, a figure having
    // no test to cite. Sent for the same reason as the table's footer — so the paragraph does not
    // repeat a sentence already printed beneath the figure.
    footer: String(meta.footer ?? '').trim(),
    shape: 'chart',
    charts,
    truncated: kept.length < entries.length ? { kept: kept.length, total: entries.length } : null
  };

  // Only for the cross-tab family. Elsewhere the option is inert, and an inert field is not
  // neutral: it is one more thing in the payload for the prose to reach for.
  if (charts.some((chart) => chart.kind === 'grouped_bar')) {
    const configured = result?.chart_options?.percent_by;
    // An absent bag means a payload from before chart_options carried this, analysed under the
    // default — the same backward-compatibility reading `exportCombinedAsChartHTML` applies.
    payload.percent_by = ['col', 'row', 'total'].includes(configured) ? configured : 'col';
  }

  // One predictor expanded into one figure per list item. Taken from the flags rather than the
  // entry count for the same reason as in table mode: three predictors and one three-item list
  // produce the same count and want opposite sentences — "for each clinic reported" against an
  // enumeration of three variables.
  const flags = Array.isArray(meta.flags) ? meta.flags : [];
  if (flags.some((flag) => LIST_EXPANDED_FLAGS.includes(flag)) && kept.length > 1) {
    payload.list_expanded = true;
  }

  payload.hash = describeHash(payload);
  return /** @type {DescribePayload} */ (payload);
}

/**
 * The facts for one analysis entry.
 *
 * Only what is ABSENT or AMBIGUOUS in the table earns a place here. `percent_by` is the clearest
 * case: a cell reading `12 (60%)` means three different things depending on whether the
 * denominator is the column, the row or the whole table, and the legend that says which is a
 * footnote the model has to remember to apply to every cell.
 *
 * Effect sizes are deliberately out: `with_effect_sizes` is off by default and 2x2 only, so the
 * field would be absent in most payloads and its absence is not information.
 *
 * On a purely descriptive element the inferential keys are omitted ENTIRELY rather than sent as
 * `null`. A `null` is not silence: given `test_key: null, significant: null` the models wrote
 * sentences about the analysis that was not run ("no significance test was performed for this
 * variable"), which is a remark about the method, not a description of the data. A key that is
 * absent cannot be commented on.
 *
 * @param {any} entry
 * @param {number} alpha
 * @param {string} lang
 * @param {boolean} descriptive Whether the WHOLE element ran no test.
 * @returns {DescribeFactEntry}
 */
function entryFacts(entry, alpha, lang, descriptive) {
  const table = entry.table;
  const p = typeof table.p_value === 'number' ? table.p_value : null;
  /** @type {DescribeFactEntry} */
  const facts = { label: String(entry.predictor ?? entry.response ?? '—') };
  if (!descriptive) {
    facts.test_key = table.test_key ?? null;
    facts.p = p === null ? null : formatPValue(p, PVALUE_DECIMALS, PVALUE_THRESHOLD, lang);
    // The raw p is compared here and then dropped. Passing it on would invite the model to print
    // more precision than the table shows, and the table is what the reader sees.
    facts.significant = p === null ? null : p < alpha;
  }
  if (table.percent_by) facts.percent_by = table.percent_by;
  // How many times each subject was measured. Both paired summarizers report it as `k`, and it is
  // what separates "the two moments" from "the three moments" in the prose.
  if (typeof table.k === 'number') facts.moments = table.k;
  const summary = table.summary;
  if (summary && typeof summary === 'object') {
    if (typeof summary.n === 'number') facts.n = summary.n;
    if (typeof summary.total === 'number') facts.total = summary.total;
    if (typeof summary.total_is_full === 'boolean') facts.total_is_full = summary.total_is_full;
  }
  // The pairs themselves stay in the footer, where `combineAnalysisAsSingleTable` has already
  // composed them into a localized sentence with exact p-values. Repeating them here would put the
  // same numbers in two places, which is the one thing a "facts win on conflict" rule cannot fix.
  const posthoc = Array.isArray(table.posthoc) ? table.posthoc.filter((pair) => pair?.significant) : [];
  if (posthoc.length) facts.posthoc_significant = posthoc.length;
  return facts;
}

/**
 * Which entries survive the cap, significant ones first.
 *
 * A list expansion can produce thirty entries, and thirty crosstabs do not fit in a paragraph — the
 * model either enumerates them (unusable) or abstracts so hard it says nothing. Dropping the
 * findings would be worse than dropping the non-findings, so the cap keeps the significant entries
 * and reports how many were left out, which is what lets the text say "and N further comparisons"
 * instead of the model inventing a total.
 *
 * Order within each group is preserved, so the paragraph follows the table.
 */
function selectEntries(entries, alpha, maxEntries) {
  if (entries.length <= maxEntries) return { kept: entries, truncated: null };
  const isSignificant = (entry) => typeof entry.table?.p_value === 'number' && entry.table.p_value < alpha;
  const ranked = [...entries.filter(isSignificant), ...entries.filter((e) => !isSignificant(e))];
  const kept = ranked.slice(0, maxEntries);
  const keptSet = new Set(kept);
  return {
    kept: entries.filter((entry) => keptSet.has(entry)),
    truncated: { kept: kept.length, total: entries.length }
  };
}

/**
 * The table as tab-separated plain text.
 *
 * Built from `buildCombinedTableModel`, whose `cells[].text` and `footer.text` are already tag-free
 * — not from `exportCombinedAsMarkdown`, which reads the raw rows and therefore emits `<b>Sexo</b>`
 * and renders warning rows as blank lines.
 *
 * Two shapes do not survive a naive join. A predictor header row carries the item name and its
 * p-value with empty columns between them; joined field by field that is a line of stray tabs, so
 * only the cells that exist are joined and it collapses to the heading it is. A warning row carries
 * its text outside the columns entirely.
 */
function tableToTSV(model, symbols, pValueColumn) {
  const lines = [model.columns.join('\t')];
  for (const row of model.rows) {
    if (row.kind === 'warning') { lines.push(String(row.text ?? '')); continue; }
    const cells = row.cells ?? [];
    const fields = [];
    let column = 0;
    for (const cell of cells) {
      // The p-value cell prints as `0,020¹`: the superscript ties it to the legend. Left in, the
      // model transcribes it into the prose as if it were part of the number. The symbols come from
      // the legend this result actually built, so nothing is guessed about which characters to cut.
      const isPValue = model.columns[column] === pValueColumn;
      let text = cell.text;
      if (isPValue) {
        for (const symbol of symbols) {
          if (symbol && text.endsWith(symbol)) { text = text.slice(0, -symbol.length); break; }
        }
      }
      fields.push(text);
      column += cell.colspan;
    }
    lines.push(fields.join('\t'));
  }
  return lines.join('\n');
}

/**
 * The payload for one Element, or `null` when there is nothing to describe.
 *
 * `null` is a first-class outcome, not an error: an Element with no analysis yet, or one whose every
 * entry is a rejection warning, has no findings. The R pipeline returned `""` and pushed the
 * decision onto every caller; here the caller disables the button.
 *
 * A chart-mode result takes the other branch and yields `shape: 'chart'` — a payload with no
 * numbers in it, described in `chartPayload`. It does NOT return `null`, and the analysis is not
 * re-run in table mode to manufacture figures the reader cannot see.
 *
 * @param {any} result Parsed `Result_json`, in either mode.
 * @param {{title?: string, footer?: string, lang?: string, flags?: string[], maxEntries?: unknown}=} meta
 * @returns {DescribePayload|null}
 */
ns.buildDescribePayload = function (result, meta = {}) {
  const lang = normalizeLanguage(meta.lang ?? result?.lang);
  const maxEntries = exporters.parseMaxOption(meta.maxEntries, ns.DESCRIBE_MAX_ENTRIES);

  // The two modes are mutually exclusive per entry — `mode: 'chart'` leaves `table` undefined and
  // vice versa — so finding a figure is enough to settle which payload this is.
  const figures = chartableEntries(result);
  if (figures.length > 0) return chartPayload(result, meta, figures, lang, maxEntries);

  const entries = describableEntries(result);
  if (entries.length === 0) return null;

  // Same fallback, and the same reason, as `combineAnalysisAsSingleTable`: a payload from before
  // `alpha` rode on the result was analysed at 0.05, so reproducing it beats guessing.
  const alpha = Number(result?.alpha) || 0.05;

  const { kept, truncated } = selectEntries(entries, alpha, maxEntries);
  // The TSV is rendered from the SAME entries the facts describe, by rebuilding the combined table
  // over them. Filtering the two independently is how they would drift.
  const combined = exporters.combineAnalysisAsSingleTable({ ...result, analysis: kept, lang });
  const model = exporters.buildCombinedTableModel(combined, meta.footer ?? '');
  if (!model) return null;

  const symbols = (combined.test_legend ?? []).map((/** @type {any} */ t) => t.symbol).filter(Boolean);
  // A Profile A element — frequencies, a numeric summary — ran no test anywhere. Everything
  // inferential is then dropped from the payload rather than sent empty, because the models treated
  // an empty inferential field as a subject: they wrote about the test that did not happen.
  const descriptive = kept.every((/** @type {any} */ entry) => typeof entry.table?.p_value !== 'number');
  const facts = kept.map((entry) => entryFacts(entry, alpha, lang, descriptive));
  const tested = facts.filter((f) => f.significant !== null && f.significant !== undefined);
  const allNonSignificant = tested.length > 0 && tested.every((f) => f.significant === false);

  const flags = Array.isArray(meta.flags) ? meta.flags : [];
  const listExpanded = flags.some((flag) => LIST_EXPANDED_FLAGS.includes(flag)) && kept.length > 1;
  // `descriptive` first — with no test there is no significance to rank by. Then the two paired
  // shapes, ahead of `all_non_significant`: describing a within-subject design as a comparison of
  // two variables is a worse failure than describing it at length, so the framing outranks the
  // concision. Then `all_non_significant` — "nothing reached significance" is the strongest of the
  // remaining instructions, condense rather than enumerate, and is what the R pipeline's three
  // shortcut descriptors existed to produce.
  const shape = descriptive ? 'descriptive'
    : hasTestKey(facts, PAIRED_NUMERIC_KEYS) ? 'paired_n'
      : hasTestKey(facts, PAIRED_BINARY_KEYS) ? 'paired_q'
        : allNonSignificant ? 'all_non_significant'
          : listExpanded ? 'list_expanded'
            : kept.length > 1 ? 'multi_predictor'
              : 'single';

  /** @type {any} */
  const facts_block = { entries: facts, truncated };
  // `alpha` is NOT sent. The model has no use for it — `significant` already carries the verdict,
  // computed here from the raw p — and its presence is what put "at the 5% significance level" into
  // paragraphs where the printed p-value and its weight already said everything a reader needs.
  // Leaving it out also sharpens the hash: a threshold moved without flipping any verdict leaves
  // the paragraph true, and now leaves it unmarked.
  if (!descriptive) facts_block.all_non_significant = allNonSignificant;

  /** @type {any} */
  const payload = {
    version: ns.DESCRIBE_PAYLOAD_VERSION,
    lang,
    title: String(meta.title ?? '').trim(),
    footer: model.footer ? model.footer.text : '',
    shape,
    table_tsv: tableToTSV(model, symbols, translate('table.columns.pValue', lang)),
    facts: facts_block
  };
  // Hashed without itself, over a canonical key order, so the same analysis hashes the same whatever
  // order the fields were built in. This is what tells a stored paragraph it no longer matches its
  // table — `Data_snapshots` cannot, because it hashes the analysis INPUTS and a paragraph depends
  // on the outputs.
  payload.hash = describeHash(payload);
  return /** @type {DescribePayload} */ (payload);
};

/**
 * The payload for suggesting an Element's TITLE, or `null` when there is nothing to name.
 *
 * A title is not a short paragraph, and this is not a trimmed describe payload. It carries only what
 * an Element is ABOUT: the variables, how they relate, and two structural facts. No table, no
 * figures, no numbers — a title that cites a p-value is a title that goes stale the moment the data
 * changes, and the aggregating title this exists to produce ("Sociodemographic characteristics" out
 * of sex, age band and schooling) needs none of it.
 *
 * **Both render modes feed it.** A Graph and a Table of the same analysis are the same Element with
 * the same subject, so they get the same title — which is also why the structure is read through the
 * shared `entryStructure` rather than from either mode's own payload.
 *
 * `paired` is derived from the entries rather than from the flags: Profile B is the only analysis
 * built from responses with no predictor, so an entry with no predictor IS a paired one, flags
 * passed or not. It earns an explicit key because the label it leaves behind — "Escore (T1) ×
 * Escore (T2)" — reads exactly like two separate variables, and a model that believes that writes a
 * title about a relationship that was never tested. The same confusion, on the paragraph side, is
 * what `shape: 'paired_q'` exists to prevent.
 *
 * @param {any} result Parsed `Result_json`, in either mode.
 * @param {{lang?: string, flags?: string[], maxEntries?: unknown}=} meta
 * @returns {TitlePayload|null}
 */
ns.buildTitlePayload = function (result, meta = {}) {
  // A figure and a table are both nameable; a rejection warning is not. Taking whichever the result
  // holds keeps the title independent of how the Element happens to be rendered today.
  const figures = chartableEntries(result);
  const entries = figures.length > 0 ? figures : describableEntries(result);
  if (entries.length === 0) return null;

  const lang = normalizeLanguage(meta.lang ?? result?.lang);
  const maxEntries = exporters.parseMaxOption(meta.maxEntries, ns.DESCRIBE_MAX_ENTRIES);
  const kept = entries.slice(0, maxEntries);

  /** @type {any} */
  const payload = {
    version: ns.DESCRIBE_PAYLOAD_VERSION,
    lang,
    variables: kept.map(entryStructure),
    truncated: kept.length < entries.length ? { kept: kept.length, total: entries.length } : null
  };

  if (kept.every((entry) => entry.predictor == null || entry.predictor === '')) payload.paired = true;

  // As in the other two payloads: three predictors and one three-item list produce the same entry
  // count and want opposite titles — "Clinics by sex" against a list of three variable names.
  const flags = Array.isArray(meta.flags) ? meta.flags : [];
  if (flags.some((flag) => LIST_EXPANDED_FLAGS.includes(flag)) && kept.length > 1) {
    payload.list_expanded = true;
  }

  // The Element's CURRENT title is deliberately not sent. Asked for a suggestion the user can ask
  // for again, a model given the existing title tends to defend it — returning it with a word moved
  // — and the button exists to offer an alternative, not a paraphrase.
  payload.hash = describeHash(payload);
  return /** @type {TitlePayload} */ (payload);
};

export default ns;

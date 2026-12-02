// @ts-check
// Payloads for the AI that organises a database's variables into analysis BLOCKS.
//
// Two payloads, because the feature asks the model two questions with a human review in between:
// `buildTriagePayload` asks which columns belong to the study at all, and `buildBlocksPayload` — over
// only the survivors — asks how the kept ones group into descriptive and inferential elements.
//
// A third, `buildElementPayload`, asks for ONE block from a sentence the researcher typed, with no
// review in between: the Element is created at once and edited afterwards like any other.
//
// Sibling of `standardize.js` and NOT a reuse of it. The standardisation payloads describe columns so
// the model can correct them; these describe columns so the model can REASON about them, which needs
// different facts: how many records, how many are missing, how many distinct values, and — for the
// blocks call — the actual level counts, because a categorical with a single level cannot support a
// relationship and the model has no way to know that except by counting.

import { fnv1a, canonicalStringify } from './hashing.js';
import factors from './factors.js';
import variants from './variants.js';
import { normalize } from '../string_utils.js';

/** @type {any} */
const ns = {};

/**
 * Counted separately from the other payload versions, as they are from each other: the five contexts
 * change for unrelated reasons, and one shared number would force a deployment on every context that
 * did not move.
 */
ns.PLAN_PAYLOAD_VERSION = 1;

/**
 * Columns sent before either payload is truncated.
 *
 * Matches `STANDARDIZE_MAX_COLUMNS`, and for the same reason: a database past this size is not one
 * the model can hold in mind at once, and the honest answer is to say so rather than to send more.
 */
ns.PLAN_MAX_COLUMNS = 120;

/**
 * Levels sent per qualitative or list column in the BLOCKS payload.
 *
 * Small on purpose. What the model needs from the levels is the shape of the variable — is it binary,
 * is it a handful of categories, is it a free-text field wearing a factor's clothes — and the first
 * few most frequent levels answer that. The rest is payload weight: 120 columns at 20 levels each
 * would swamp the objectives, which are the part that actually decides anything.
 */
ns.PLAN_MAX_LEVELS = 8;

/**
 * Characters kept from each free-text field of the study context.
 *
 * The objectives are the most valuable part of this payload and the least controlled: they are typed
 * by the researcher, and somebody will paste a whole dissertation. The cap protects the cost and the
 * model's attention, and it is the reason a cap exists at all — the endpoint's own guard against a
 * hostile paste is the output schema, not the length.
 */
ns.PLAN_MAX_CONTEXT_CHARS = 4000;

/**
 * The study context, trimmed and capped, or `null` when there is none to send.
 *
 * It travels INSIDE the payload rather than beside it in the message, because the hash has to follow
 * it: the same database with different objectives is a different question, and a hash that could not
 * tell them apart would report two runs as one.
 *
 * @param {any} context
 * @returns {any}
 */
function readContext(context) {
  if (!context || typeof context !== 'object') return null;
  const cap = (value) => String(value ?? '').trim().slice(0, ns.PLAN_MAX_CONTEXT_CHARS);
  /** @type {any} */
  const out = {};
  for (const key of ['title', 'objectives', 'expected']) {
    const value = cap(context[key]);
    // Omitted rather than empty: an empty field in the payload is a field the model will try to
    // honour, and "" is not an objective.
    if (value) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * @typedef {Object} TriageEntry
 * @property {string} col_hash
 * @property {string} label
 * @property {string} type  `q` | `n` | `l`
 * @property {number} n  Records in the column.
 * @property {number} n_missing
 * @property {number} n_unique  Distinct non-missing values; for a list, distinct ITEMS.
 */

/**
 * Per-column facts shared by both payloads.
 *
 * Read from the RESOLVED column — replacements and processing applied — because that is what the
 * report will print, and a model reasoning about levels the user has already merged away would
 * propose blocks about a database that no longer exists.
 *
 * @param {any} column
 * @returns {{entry: TriageEntry, items: {Value: string, Count: number}[], type: string, sep: string}|null}
 */
function readColumn(column) {
  if (!column || !column.col_hash) return null;
  return readResolved(factors.resolveColumn(column), String(column.col_hash),
    String(column.col_label ?? column.col_name ?? ''));
}

/**
 * The facts of a column ALREADY resolved — by `readColumn` for a column, by `readVariants` for a
 * variant, whose values `resolveVariable` resolves by its own rule (see there).
 *
 * @param {any} resolved  `{col_type, col_sep, col_values}`, replacements and processing applied.
 * @param {string} id  What the entry's `col_hash` says.
 * @param {string} label
 * @returns {{entry: TriageEntry, items: {Value: string, Count: number}[], type: string, sep: string}|null}
 */
function readResolved(resolved, id, label) {
  const type = String(resolved?.col_type ?? 'q');
  const sep = String(resolved?.col_sep ?? (type === 'l' ? ';' : ''));

  const values = factors.decodeColumn(resolved);
  if (!Array.isArray(values)) return null;

  let missing = 0;
  for (const value of values) if (factors.isMissingValue(value, /** @type {any} */ (type), sep)) missing += 1;

  // `includeEmpty: false` already drops missing values and, on a list, the empty pieces of a split
  // cell — see the note in `buildValuesPayload`, where an outer re-check proved unreachable.
  const items = factors.getIndividualItemsWithCount(resolved, {
    splitList: type === 'l',
    includeEmpty: false,
    sortByCount: 'desc'
  });

  return {
    type,
    sep,
    items,
    entry: {
      col_hash: id,
      label,
      type,
      n: values.length,
      n_missing: missing,
      n_unique: items.length
    }
  };
}

/**
 * Columns that are eligible to be sent at all: imported, identifiable, and readable.
 *
 * `col_del` is honoured but never WRITTEN by this feature. A column the user excluded from the
 * database is excluded from the study; a column the triage step leaves unchecked is merely absent
 * from ONE file, and writing `col_del` from here would turn a per-file decision into a per-database
 * one behind the user's back.
 *
 * @param {any} dbData
 * @returns {any[]}
 */
function usableColumns(dbData) {
  const all = Array.isArray(dbData?.columns) ? dbData.columns : [];
  return all.filter((column) => column && column.col_del !== true && column.col_hash);
}

/**
 * Which columns belong to this study at all.
 *
 * Deliberately the cheaper of the two payloads: no levels, no statistics. What this call decides is
 * whether a column is an identifier, a free-text note, or an administrative field nobody will
 * analyse, and `n_unique` against `n` answers that — a column with as many distinct values as records
 * is a key, not a variable. Sending the levels here would double the cost to add nothing.
 *
 * **`lang` is sent**, as it is for the blocks call. Triage returns a REASON for each column it
 * drops, and that reason is read by the researcher — it is prose, and prose has a language. An
 * earlier version left it out on the theory that triage only decides yes or no; measured over eight
 * runs, fifteen of twenty-nine reasons came back in English against Portuguese objectives.
 *
 * @param {any} dbData  Parsed `Db_data` — the `parseColumns` shape.
 * @param {{context?: any, lang?: string, maxColumns?: number}=} meta
 * @returns {any}
 */
ns.buildTriagePayload = function (dbData, meta = {}) {
  const usable = usableColumns(dbData);
  if (usable.length === 0) return null;

  const maxColumns = Number.isFinite(meta.maxColumns) && Number(meta.maxColumns) > 0
    ? Number(meta.maxColumns)
    : ns.PLAN_MAX_COLUMNS;
  const kept = usable.slice(0, maxColumns);

  const columns = [];
  for (const column of kept) {
    const read = readColumn(column);
    if (read) columns.push(read.entry);
  }
  if (columns.length === 0) return null;

  /** @type {any} */
  const payload = { version: ns.PLAN_PAYLOAD_VERSION };
  if (meta.lang) payload.lang = String(meta.lang);
  const context = readContext(meta.context);
  if (context) payload.context = context;
  payload.columns = columns;
  payload.truncated = kept.length < usable.length ? { kept: kept.length, total: usable.length } : null;
  payload.hash = fnv1a(canonicalStringify(payload));
  return payload;
};

/**
 * How the kept columns group into blocks.
 *
 * **`lang` IS sent here**, unlike the labels and values payloads. Those correct DATA, and data is
 * never translated; this one writes element TITLES, which are prose the researcher reads. The
 * contrast is worth stating in both places, because a reader who has just internalised "standardise
 * never sends lang" will read its presence here as an oversight.
 *
 * **Numbers, not formatted strings.** `describeDataset` already summarises a database for a model —
 * `summarizeElementDatabases` is the precedent — but it returns localised text ("12,3 ± 4,5"). The
 * judgement asked for here is statistical: whether a variable varies enough to sit on either side of
 * a relationship. That judgement should rest on numbers, not on a string whose shape depends on a
 * locale.
 *
 * **No variant is sent.** The researcher's variants reach the plan through `grouped_versions`, which
 * the client reads and the model never does: a column with exactly one version that groups its
 * categories is analysed in that version in every inferential block. Telling the model about
 * versions was measured on the element call, and moved its choice of variables where no version was
 * involved; leaving it out keeps every blocks measurement valid as it stands.
 *
 * @param {any} dbData  Parsed `Db_data`.
 * @param {string[]} keptHashes  The `col_hash`es that survived triage and the user's review.
 * @param {{context?: any, lang?: string, maxColumns?: number, maxLevels?: number}=} meta
 * @returns {any}
 */
ns.buildBlocksPayload = function (dbData, keptHashes, meta = {}) {
  const wanted = new Set((Array.isArray(keptHashes) ? keptHashes : []).map((h) => String(h)));
  if (wanted.size === 0) return null;

  // Filtered from the database rather than built from `keptHashes`, so column ORDER is the
  // database's own. A payload ordered by whatever the UI happened to hand over would put neighbouring
  // questionnaire items apart, and neighbouring items are the ones that belong in the same block.
  const usable = usableColumns(dbData).filter((column) => wanted.has(String(column.col_hash)));
  if (usable.length === 0) return null;

  const maxColumns = Number.isFinite(meta.maxColumns) && Number(meta.maxColumns) > 0
    ? Number(meta.maxColumns)
    : ns.PLAN_MAX_COLUMNS;
  const maxLevels = Number.isFinite(meta.maxLevels) && Number(meta.maxLevels) > 0
    ? Number(meta.maxLevels)
    : ns.PLAN_MAX_LEVELS;
  const kept = usable.slice(0, maxColumns);

  const columns = [];
  /** @type {Record<string, {index: number, label: string}>} */
  const grouped = {};
  for (const column of kept) {
    const read = readColumn(column);
    if (!read) continue;
    columns.push(describeRead(read, maxLevels));
    // Whatever its name: here the model chooses the variables, not the researcher, so no request
    // ever named the column over its version. Exactly one, as in the element payload.
    const groupings = readVariants(dbData, column)
      .filter(({ read: variantRead }) => groupsCategories(read, variantRead));
    if (groupings.length === 1) {
      grouped[String(column.col_hash)] = { index: groupings[0].index, label: groupings[0].read.entry.label };
    }
  }
  if (columns.length === 0) return null;

  /** @type {any} */
  const payload = { version: ns.PLAN_PAYLOAD_VERSION };
  if (meta.lang) payload.lang = String(meta.lang);
  const context = readContext(meta.context);
  if (context) payload.context = context;
  payload.columns = columns;
  payload.truncated = kept.length < usable.length ? { kept: kept.length, total: usable.length } : null;
  // For the client, never for the model (`buildBlocksMessage` leaves it out): the column's one
  // grouped version, which the client puts in its place in every INFERENTIAL block.
  if (Object.keys(grouped).length) payload.grouped_versions = grouped;
  payload.hash = fnv1a(canonicalStringify(payload));
  return payload;
};

/**
 * The separator between a column's hash and a variant's index in a variant's id: `"k3.2"` is
 * `col_vars[2]` of column `k3`. The client reads the index back from the part after `variant_of`
 * (`normalizeElement` in bubblescripts), so the id never has to be parsed on its own.
 */
const VARIANT_ID_SEP = '.';

/**
 * The variants of one column, each read as a column of its own.
 *
 * A POINTER variant is skipped: `col_vars[0]` is conventionally one, a label and nothing else, and
 * it decodes to the column's own values — sent, it would be the column twice under two ids.
 *
 * Read through `resolveVariable`, and so exactly as `runAnalysis` will read the variant once it is
 * in a signature: a derived variant carries values already resolved from its source, and only its
 * own meta applies to them.
 *
 * @param {any} dbData
 * @param {any} column
 * @returns {{read: NonNullable<ReturnType<typeof readResolved>>, variantOf: string, index: number}[]}
 */
function readVariants(dbData, column) {
  const vars = Array.isArray(column?.col_vars) ? column.col_vars : [];
  const out = [];
  for (let index = 0; index < vars.length; index += 1) {
    if (!vars[index] || factors.isPointerVariant(vars[index])) continue;
    const resolved = factors.resolveVariable(dbData, column.col_hash, index);
    if (!resolved || resolved.varIndex !== index) continue;
    const read = readResolved(
      { col_type: resolved.colType, col_sep: resolved.colSep, col_values: resolved.colValues },
      String(column.col_hash) + VARIANT_ID_SEP + index,
      String(resolved.label ?? '')
    );
    if (read) out.push({ read, variantOf: String(column.col_hash), index });
  }
  return out;
}

/**
 * The blocks entry: the triage counts, plus the levels of a qualitative or list column, or the
 * stats of a numeric one. Shared by the blocks payload and the element payload, which ask the same
 * question about a column — what it is, and whether it can sit on either side of a relationship.
 *
 * @param {NonNullable<ReturnType<typeof readResolved>>} read
 * @param {number} maxLevels
 * @returns {any}
 */
function describeRead(read, maxLevels) {
  /** @type {any} */
  const entry = { ...read.entry };

  if (read.type === 'n') {
    const numbers = [];
    for (const item of read.items) {
      const parsed = variants.parseNumericSafe(item.Value);
      if (Number.isFinite(parsed)) for (let i = 0; i < item.Count; i += 1) numbers.push(parsed);
    }
    if (numbers.length > 0) entry.stats = describeNumbers(numbers);
  } else {
    entry.levels = read.items.slice(0, maxLevels)
      .map((item) => ({ value: String(item.Value), count: Number(item.Count) }));
    // Said out loud rather than left to be inferred from a short list, because the count is what
    // tells the model a variable is a category and not a key, and a silently cut list looks like a
    // small one.
    if (read.items.length > maxLevels) entry.levels_truncated = read.items.length;
  }
  return entry;
}

/**
 * Levels sent per qualitative or list column in the ELEMENT payload.
 *
 * Half of the blocks payload's, because the question is narrower. The blocks call groups a whole
 * database and needs to see what each variable is; this one finds the variables a sentence NAMES,
 * and the label does most of that. The levels stay for the two judgements the label cannot carry:
 * whether a variable varies enough to be a response, and what "the outcome" refers to when no label
 * says so. A first guess, to be settled by the bench.
 */
ns.PLAN_ELEMENT_MAX_LEVELS = 4;

/**
 * Characters kept from the researcher's request. A request names one table; a paragraph is already
 * more than one, and the cap is for cost, not for safety — the output schema is the guard.
 */
ns.PLAN_ELEMENT_MAX_REQUEST_CHARS = 1000;

/**
 * Variants sent in the element payload, at most, in database order.
 *
 * Each costs what a column costs — about 90 tokens on the model that answers — and the price is
 * flat, so the cap is what keeps a database with a variant on every column inside it. A variant past
 * the cap is not offered: a request naming it gets "not found", and the truncated flag says why.
 */
ns.PLAN_ELEMENT_MAX_VARIANTS = 40;

/**
 * One Element from a sentence: "describe the laboratory variables", "relate the outcome to sex and
 * age".
 *
 * Every usable column of ONE database, in the blocks shape, plus the request. No triage and no
 * study context: the request is the whole brief, and a column it does not name is simply not
 * chosen.
 *
 * **The request travels inside the payload**, as the study context does in the blocks one, so the
 * hash follows it: the same database asked two different things is two different questions.
 *
 * **`lang` is sent**: the answer carries a title, and the terms it could not find are quoted back
 * to the researcher.
 *
 * **The variants the researcher made are sent too**, each as one more entry right after its column:
 * the blocks shape, its own label, an id of the column's hash and the variant's index
 * (`"k3.2"`), and `variant_of` naming the column. A variant is a variable
 * the researcher built to be analysed — rare categories grouped, ages cut into bands — and a request
 * naming it by its label found nothing before. A database with no variants sends exactly the
 * payload, and so the hash, it always did.
 *
 * @param {any} dbData  Parsed `Db_data`.
 * @param {{request?: string, lang?: string, maxColumns?: number, maxLevels?: number}=} meta
 * @returns {any}
 */
ns.buildElementPayload = function (dbData, meta = {}) {
  const request = String(meta.request ?? '').trim().slice(0, ns.PLAN_ELEMENT_MAX_REQUEST_CHARS);
  // No request, no question. Sent anyway, the model would pick variables for a table nobody asked
  // for, and the researcher would pay for it.
  if (!request) return null;

  const usable = usableColumns(dbData);
  if (usable.length === 0) return null;

  const maxColumns = Number.isFinite(meta.maxColumns) && Number(meta.maxColumns) > 0
    ? Number(meta.maxColumns)
    : ns.PLAN_MAX_COLUMNS;
  const maxLevels = Number.isFinite(meta.maxLevels) && Number(meta.maxLevels) > 0
    ? Number(meta.maxLevels)
    : ns.PLAN_ELEMENT_MAX_LEVELS;
  const kept = usable.slice(0, maxColumns);

  // Each column, then its variants: a variant beside its column is read as a version of it, and
  // the database's order of the columns themselves is kept.
  const columns = [];
  /** @type {Record<string, {index: number, label: string}>} */
  const grouped = {};
  let variantsSent = 0;
  let variantsTotal = 0;
  for (const column of kept) {
    const read = readColumn(column);
    if (!read) continue;
    columns.push(describeRead(read, maxLevels));
    const sameName = [];
    for (const { read: variantRead, variantOf, index } of readVariants(dbData, column)) {
      // A version under its column's own name — the variant popup's default name — is not sent.
      // The request cannot tell the two apart, and the model would take either, or both: the client
      // decides instead (`grouped_versions`, below).
      if (labelKey(variantRead.entry.label) === labelKey(read.entry.label)) {
        if (groupsCategories(read, variantRead)) sameName.push({ index, label: variantRead.entry.label });
        continue;
      }
      variantsTotal += 1;
      if (variantsSent >= ns.PLAN_ELEMENT_MAX_VARIANTS) continue;
      variantsSent += 1;
      columns.push({ ...describeRead(variantRead, maxLevels), variant_of: variantOf });
    }
    // Exactly one: with two grouped versions under one name, which grouping was meant is not
    // something to guess, and the column is used as it is.
    if (sameName.length === 1) grouped[String(column.col_hash)] = sameName[0];
  }
  if (columns.length === 0) return null;

  /** @type {any} */
  const payload = { version: ns.PLAN_PAYLOAD_VERSION };
  if (meta.lang) payload.lang = String(meta.lang);
  payload.request = request;
  payload.columns = columns;
  // Counted in VARIABLES here, columns and variants together: what the flag tells the model is that
  // a variable the request names may exist and not have been sent, whichever of the two caps cut it.
  const notSent = usable.slice(kept.length)
    .reduce((sum, column) => sum + 1 + (Array.isArray(column.col_vars)
      ? column.col_vars.filter((v) => v && !factors.isPointerVariant(v)).length
      : 0), 0) + (variantsTotal - variantsSent);
  payload.truncated = notSent > 0 ? { kept: columns.length, total: columns.length + notSent } : null;
  // For the client, never for the model: `buildElementMessage` leaves it out. Inside the payload so
  // the hash covers it, as it covers everything the answer is read against.
  if (Object.keys(grouped).length) payload.grouped_versions = grouped;
  payload.hash = fnv1a(canonicalStringify(payload));
  return payload;
};

/**
 * A label as the researcher reads it: case, accents and spacing aside. "Estágio da nefrite" and
 * "estagio  da nefrite" are one name.
 *
 * @param {string} label
 */
function labelKey(label) {
  return normalize(String(label ?? ''), true).replace(/\s+/g, ' ').trim();
}

/**
 * Does `version` group the categories of `original`: the same records, in fewer categories?
 *
 * Read from the data rather than from the recipe, because several recipes do it — levels merged, or
 * replaced into one another — and one that looks like it does not: a subset drops categories by
 * making their records MISSING, which is a different table, and the equal `n_missing` catches it.
 * Qualitative only: a numeric column cut into bands loses power where a grouping gains it.
 *
 * @param {NonNullable<ReturnType<typeof readResolved>>} original
 * @param {NonNullable<ReturnType<typeof readResolved>>} version
 */
function groupsCategories(original, version) {
  return original.type === 'q' && version.type === 'q'
    && version.entry.n === original.entry.n
    && version.entry.n_missing === original.entry.n_missing
    && version.entry.n_unique < original.entry.n_unique;
}

/**
 * min / max / mean / sd, rounded to something a model can read.
 *
 * Four numbers and not the ten that `getNumericalSummaryByGroup` computes, because the question here
 * is only "does this vary, and over what range". Median and IQR would be more faithful to a skewed
 * distribution and are exactly the kind of fidelity that matters when REPORTING a variable — which is
 * the job of the analysis options, not of this payload.
 *
 * @param {number[]} numbers
 * @returns {{min: number, max: number, mean: number, sd: number}}
 */
function describeNumbers(numbers) {
  const n = numbers.length;
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const mean = numbers.reduce((sum, value) => sum + value, 0) / n;
  // Sample standard deviation, undefined for a single record rather than zero: one value has no
  // spread, and reporting 0 would read as "this variable is constant".
  const sd = n > 1
    ? Math.sqrt(numbers.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1))
    : null;

  const round = (value) => (value === null ? null : Math.round(value * 1000) / 1000);
  return /** @type {any} */ ({ min: round(min), max: round(max), mean: round(mean), sd: round(sd) });
}

export default ns;

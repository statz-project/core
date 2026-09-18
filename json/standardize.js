// @ts-check
// Builds the payload an LLM is given when it proposes standardised column LABELS for a database.
//
// The sibling of `describe.js`, and the same division of labour: this module reads `Db_data` — the
// core's own contract, the output of `parseColumns` — and knows nothing about prompts, wording or
// the network. Everything from the payload onwards belongs to `bubblescripts`.
//
// WHAT THE SURVEY OF THE R ARCHIVE SETTLED. Across 160 projects, 86% of the `search -> replace`
// pairs in `body.json` are identities: the file is an inventory, and editing is the exception. The
// same is NOT true of `header.csv`, which needs review in nearly every project. That asymmetry is
// why labels come first, and why the response contract is a DIFF — only the columns the model
// proposes to change — rather than the whole map echoed back.

import { fnv1a, canonicalStringify } from './hashing.js';

const ns = {};

/**
 * Payload schema version, checked by the endpoint.
 *
 * Shares the purpose of `DESCRIBE_PAYLOAD_VERSION` but is counted separately: the two payloads
 * evolve for different reasons, and one number for both would force a release of the endpoint's
 * describe branch to ship a change to the labels one.
 */
ns.STANDARDIZE_PAYLOAD_VERSION = 2;

/**
 * Columns sent before the payload is truncated.
 *
 * Generous, because a label review is ONE call per database rather than one per column, and because
 * the rule that makes conditional labels self-contained ("Se sim, quanto tempo depois…") only works
 * while the neighbouring question is still in the payload. Truncating is therefore a real loss of
 * quality, not merely of coverage — which is the argument for a high cap rather than a tight one.
 */
ns.STANDARDIZE_MAX_COLUMNS = 120;

/**
 * @typedef {Object} LabelEntry
 * @property {string} col_hash  Structural id; the key the response is matched back on.
 * @property {string} label  What the report prints today.
 * @property {string=} type  `q` | `n` | `l`, when known.
 * @property {true=} raw  Present only while the label is still the spreadsheet's own header.
 */

/**
 * @typedef {Object} LabelsPayload
 * @property {number} version
 * @property {LabelEntry[]} columns
 * @property {{kept: number, total: number}|null} truncated
 * @property {string} hash
 */

/**
 * The payload for proposing standardised labels, or `null` when there is nothing to propose for.
 *
 * **Column ORDER is preserved and is load-bearing.** A questionnaire export is full of labels that
 * only make sense beside their neighbour — "Se sim, quanto tempo após o procedimento?" is a question
 * about whatever was asked immediately above it. Reordering, or sending columns one at a time, would
 * make those labels impossible to complete, which is exactly the case a human most wants help with.
 *
 * **No `lang` is sent, and that is deliberate.** The database's language belongs to the DATA, not to
 * the interface: a Brazilian researcher using the app in English still has Portuguese labels, and
 * the model must correct within whatever language it finds rather than translate into the UI's. A
 * `lang` field here would be read as a target and would silently translate a whole database. This is
 * the opposite of `buildDescribePayload`, where `lang` governs the output — which is precisely why
 * the omission needs saying out loud rather than being left to be noticed.
 *
 * @param {any} dbData  Parsed `Db_data` — the `parseColumns` shape.
 * @param {{maxColumns?: number}=} meta
 * @returns {LabelsPayload|null}
 */
ns.buildLabelsPayload = function (dbData, meta = {}) {
  const all = Array.isArray(dbData?.columns) ? dbData.columns : [];
  // A deleted column is not imported, so it has no label anyone will read.
  const usable = all.filter((column) => column && column.col_del !== true && column.col_hash);
  if (usable.length === 0) return null;

  const maxColumns = Number.isFinite(meta.maxColumns) && Number(meta.maxColumns) > 0
    ? Number(meta.maxColumns)
    : ns.STANDARDIZE_MAX_COLUMNS;
  const kept = usable.slice(0, maxColumns);

  /** @type {any} */
  const payload = {
    version: ns.STANDARDIZE_PAYLOAD_VERSION,
    columns: kept.map((column) => {
      /** @type {any} */
      const label = String(column.col_label ?? '');
      /** @type {any} */
      const entry = { col_hash: String(column.col_hash), label };
      if (column.col_type) entry.type = String(column.col_type);
      // One bit, where the whole header used to go.
      //
      // Version 1 sent `col_name` beside the label, on the reasoning that the model should be able
      // to tell an edited label from an untouched one. Measured over four bench variants, that was
      // half right: the model never once built a label out of a header's CONTENT — not from "P17_A",
      // not from "VAR00023" — but it read the RELATION between the two strings and changed
      // behaviour on it. Equal, and it corrected freely. Different, and it invented a change on a
      // label a researcher had already got right: eight spurious proposals in eight runs over a
      // database whose correct answer was none, mostly rephrasings that made the label worse.
      //
      // So the signal is one bit, and sending it as a bit rather than a string both removes the
      // competing candidate the model was drifting towards and, on a questionnaire export whose
      // header row IS the item text, cuts the payload by 41%.
      //
      // Present-when-raw rather than present-when-edited, because absence has to mean the safe
      // thing: an unmarked label is one somebody chose, and a flag lost to a bug then costs a missed
      // suggestion instead of an unwanted rewrite.
      if (String(column.col_name ?? '') === label) entry.raw = true;
      return entry;
    }),
    truncated: kept.length < usable.length ? { kept: kept.length, total: usable.length } : null
  };

  payload.hash = fnv1a(canonicalStringify(payload));
  return /** @type {LabelsPayload} */ (payload);
};

export default ns;

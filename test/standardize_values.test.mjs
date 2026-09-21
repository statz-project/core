import test from "node:test";
import assert from "node:assert/strict";
import standardize from "../json/standardize.js";

const { buildValuesPayload } = standardize;

/** A `parseColumns`-shaped column, written out because that is the contract being read. */
const col = (over = {}) => ({
  col_hash: "a1", col_name: "comorb", col_label: "Comorbidades",
  col_type: "q", col_sep: "",
  col_values: { col_compact: false, labels: null, codes: null, raw_values: [] },
  meta: { replacements: [], processing: {} },
  ...over
});
const q = (values, over = {}) => col({
  col_values: { col_compact: false, labels: null, codes: null, raw_values: values }, ...over
});
const list = (values, sep = ";", over = {}) => q(values, { col_type: "l", col_sep: sep, ...over });
const vals = (payload) => payload.values.map((e) => e.value);

// ---------------------------------------------------------------------------
// Which columns are offered help at all
// ---------------------------------------------------------------------------

test("a numeric column gets no payload, and therefore no suggestion", () => {
  // A number is not misspelled. What numeric columns need in the archive is a figure pulled out of
  // surrounding text, which is `meta.processing` work and not a replacement pair — offering the
  // sparkle here would promise a kind of help this mechanism cannot give.
  assert.equal(buildValuesPayload(q(["1", "2", "3"], { col_type: "n" })), null);
});

test("a column with nothing to show returns null rather than an empty payload", () => {
  assert.equal(buildValuesPayload(q([])), null);
  assert.equal(buildValuesPayload(q(["", "   "])), null, "only missing values is nothing to show");
  assert.equal(buildValuesPayload(null), null);
  assert.equal(buildValuesPayload({}), null);
});

// ---------------------------------------------------------------------------
// What reaches the model
// ---------------------------------------------------------------------------

test("the CURRENT value travels and the original does not", () => {
  // The editor holds both, and sending the pair would be easy. The labels context measured what it
  // costs: shown a stale string beside a good one, the model resolves the disagreement by inventing
  // a change. The client keeps the mapping; the model sees one string per row.
  const payload = buildValuesPayload(q(["raevaliacao", "alta"], {
    meta: { replacements: [{ from: "raevaliacao", to: "reavaliacao" }], processing: {} }
  }));
  assert.deepEqual(vals(payload).sort(), ["alta", "reavaliacao"]);
  assert.ok(!JSON.stringify(payload).includes("raevaliacao"), "the superseded value must not be sent");
});

test("values arrive most frequent first, which is what truncation is chosen around", () => {
  const payload = buildValuesPayload(q(["a", "b", "b", "c", "c", "c"]));
  assert.deepEqual(vals(payload), ["c", "b", "a"]);
  assert.deepEqual(payload.values.map((e) => e.count), [3, 2, 1]);
});

test("past the cap, the frequent values are the ones kept, and `truncated` says so", () => {
  // Cutting the rare tail is the lesser loss. Correcting a misspelling means mapping it ONTO the
  // canonical form; a payload that dropped the common values would have removed every target to map
  // onto, and every action would suffer rather than one.
  const values = [];
  for (let i = 0; i < 10; i++) for (let n = 0; n <= i; n++) values.push("v" + i);
  const payload = buildValuesPayload(q(values), { maxValues: 3 });
  assert.deepEqual(vals(payload), ["v9", "v8", "v7"]);
  assert.deepEqual(payload.truncated, { kept: 3, total: 10 });
  assert.equal(buildValuesPayload(q(values)).truncated, null, "under the cap it stays null");
});

test("missing values are filtered, because neither direction is the model's to decide", () => {
  // And because `to` empty is how applyReplacements DELETES: on a list column the item vanishes from
  // the cell. A helpful proposal here would destroy data without saying so.
  assert.deepEqual(vals(buildValuesPayload(q(["alta", "", "  ", "obito"]))).sort(), ["alta", "obito"]);
  assert.deepEqual(vals(buildValuesPayload(list(["has", ";;", " ; "]))), ["has"]);
});

// ---------------------------------------------------------------------------
// List columns
// ---------------------------------------------------------------------------

test("a list column carries its separator, and splits on that separator only", () => {
  // The whole point of the separator action: a cell written "dm, has; drge" splits into two items,
  // one of which still has a comma in it. Splitting on the comma too would hide the defect the user
  // came to fix.
  const payload = buildValuesPayload(list(["dm, has; drge", "drge", "has"]));
  assert.equal(payload.sep, ";");
  assert.ok(vals(payload).includes("dm, has"), "the comma stays inside one item");
  assert.deepEqual(vals(payload).sort(), ["dm, has", "drge", "has"]);
});

test("a non-default separator is the one used and the one reported", () => {
  const payload = buildValuesPayload(list(["has|dm", "has"], "|"));
  assert.equal(payload.sep, "|");
  assert.deepEqual(vals(payload).sort(), ["dm", "has"]);
});

test("`sep` is present for a list and absent for a qualitative column", () => {
  // Absent rather than empty: a rule about the separator cannot apply to a column that has none, and
  // an empty string in the payload is an invitation to write one anyway.
  assert.ok(!("sep" in buildValuesPayload(q(["alta"]))));
  assert.ok("sep" in buildValuesPayload(list(["has"])));
});

// ---------------------------------------------------------------------------
// The hash
// ---------------------------------------------------------------------------

test("the hash follows the values, and nothing else about the column", () => {
  const hash = (over) => buildValuesPayload(q(["alta", "obito"], over)).hash;

  assert.equal(hash({}), hash({}));
  assert.notEqual(hash({}), buildValuesPayload(q(["alta", "obitos"])).hash, "a different value");
  assert.notEqual(
    hash({}),
    buildValuesPayload(q(["alta", "alta", "obito"])).hash,
    "a different count is a different question, because rarity is what two of the actions read"
  );
  assert.equal(hash({}), hash({ col_label: "Desfecho" }), "the label is not this payload's subject");
  assert.equal(hash({}), hash({ col_index: 7 }));
});

test("the payload declares its schema version, separately from the labels one", () => {
  assert.equal(buildValuesPayload(q(["alta"])).version, standardize.VALUES_PAYLOAD_VERSION);
  // Separate numbers because the two payloads change for unrelated reasons; a shared one would force
  // a deployment on the context that did not move.
  assert.equal(typeof standardize.VALUES_PAYLOAD_VERSION, "number");
  assert.notEqual(standardize.VALUES_PAYLOAD_VERSION, standardize.STANDARDIZE_PAYLOAD_VERSION);
});

import test from "node:test";
import assert from "node:assert/strict";
import standardize from "../json/standardize.js";

const { buildLabelsPayload } = standardize;

/** A `parseColumns`-shaped database, written out because that is the contract being read. */
const db = (columns) => ({ columns, history: [], meta: {} });
const col = (over = {}) => ({
  col_hash: "h1", col_name: "sexo", col_label: "Sexo", col_type: "q",
  col_del: false, col_index: 1, meta: { replacements: [], processing: {} },
  ...over
});

// ---------------------------------------------------------------------------
// What reaches the model
// ---------------------------------------------------------------------------

test("the label travels, the header does not, and `raw` carries what the header was for", () => {
  // The header itself is deliberately NOT sent. Four bench variants showed the model never built a
  // label out of a header's content, but did read whether the two strings matched — and on a
  // mismatch it invented changes to labels that were already right. What it was reading is one bit.
  const payload = buildLabelsPayload(db([
    col({ col_hash: "a1", col_name: "voce_sente_dor", col_label: "Você sente dor?", col_type: "q" })
  ]));
  assert.deepEqual(Object.keys(payload).sort(), ["columns", "hash", "truncated", "version"]);
  assert.deepEqual(payload.columns, [
    { col_hash: "a1", label: "Você sente dor?", type: "q" }
  ]);
  assert.ok(!JSON.stringify(payload).includes("voce_sente_dor"), "the header must not reach the model");
});

test("`raw` marks an untouched label, and marks nothing else", () => {
  const cols = (payload) => payload.columns;
  // Still the spreadsheet's own header: the model's help is worth most here.
  assert.deepEqual(
    cols(buildLabelsPayload(db([col({ col_name: "IDADE", col_label: "IDADE", col_type: "n" })]))),
    [{ col_hash: "h1", label: "IDADE", type: "n", raw: true }]
  );
  // Someone has already chosen this label. No mark, and the prompt reads the absence as deliberate.
  assert.deepEqual(
    cols(buildLabelsPayload(db([col({ col_name: "P17_A", col_label: "Tempo até a alta", col_type: "n" })]))),
    [{ col_hash: "h1", label: "Tempo até a alta", type: "n" }]
  );
  // Absent, never false: an omitted key is what makes the questionnaire case cheap, and `false`
  // would put the flag back on every column of the payload it was introduced to shrink.
  const edited = cols(buildLabelsPayload(db([col({ col_name: "x", col_label: "y" })])))[0];
  assert.ok(!("raw" in edited), "the mark is omitted, not set to false");
});

test("no `lang` is sent, which is what stops a database being translated", () => {
  // The database's language belongs to the DATA, not the interface: a Brazilian researcher using the
  // app in English still has Portuguese labels. A `lang` field would be read as a target language.
  // This is the opposite of buildDescribePayload, and the reason it is asserted rather than assumed.
  const payload = buildLabelsPayload(db([col()]), { lang: "en_us" });
  assert.ok(!("lang" in payload), "lang must not reach the model");
  assert.ok(!JSON.stringify(payload).includes("en_us"));
});

test("column ORDER is preserved, because a conditional label needs its neighbour", () => {
  // "Se sim, quanto tempo após?" is a question about whatever was asked immediately above it.
  // Reordering — or sending columns one at a time — makes those labels impossible to complete,
  // which is exactly the case a human most wants help with.
  const payload = buildLabelsPayload(db([
    col({ col_hash: "a", col_label: "Apresentou melhora?" }),
    col({ col_hash: "b", col_label: "Se sim, quanto tempo após?" }),
    col({ col_hash: "c", col_label: "Idade" })
  ]));
  assert.deepEqual(payload.columns.map((c) => c.col_hash), ["a", "b", "c"]);
});

test("a deleted column is not sent — it has no label anyone will read", () => {
  const payload = buildLabelsPayload(db([
    col({ col_hash: "a" }),
    col({ col_hash: "b", col_del: true }),
    col({ col_hash: "c" })
  ]));
  assert.deepEqual(payload.columns.map((c) => c.col_hash), ["a", "c"]);
});

test("duplicate labels do not collide, because the key is the hash", () => {
  // Labels are free text and nothing stops two columns sharing one. Keyed by name or by position,
  // the response could be applied to the wrong column — silently, and to a label that looked right.
  const payload = buildLabelsPayload(db([
    col({ col_hash: "a", col_name: "obs_1", col_label: "Observações" }),
    col({ col_hash: "b", col_name: "obs_2", col_label: "Observações" })
  ]));
  assert.deepEqual(payload.columns.map((c) => c.col_hash), ["a", "b"]);
  assert.equal(new Set(payload.columns.map((c) => c.col_hash)).size, 2);
});

test("a column with no type simply omits it", () => {
  // Omitted rather than sent null: the same lesson as the descriptive payload, where a null field
  // was read as a subject and written about.
  const payload = buildLabelsPayload(db([col({ col_type: null })]));
  assert.ok(!("type" in payload.columns[0]));
});

// ---------------------------------------------------------------------------
// Nothing to do
// ---------------------------------------------------------------------------

test("a database with nothing usable returns null, not an empty payload", () => {
  assert.equal(buildLabelsPayload(null), null);
  assert.equal(buildLabelsPayload({}), null);
  assert.equal(buildLabelsPayload(db([])), null);
  assert.equal(buildLabelsPayload(db([col({ col_del: true })])), null);
  // A column with no hash cannot be written back to, so it cannot be proposed for.
  assert.equal(buildLabelsPayload(db([col({ col_hash: undefined })])), null);
});

test("the cap reports what it dropped", () => {
  const many = Array.from({ length: 10 }, (_, i) => col({ col_hash: "h" + i }));
  const full = buildLabelsPayload(db(many));
  assert.equal(full.truncated, null);
  assert.equal(full.columns.length, 10);

  const capped = buildLabelsPayload(db(many), { maxColumns: 4 });
  assert.equal(capped.columns.length, 4);
  assert.deepEqual(capped.truncated, { kept: 4, total: 10 });
  // The cap keeps the FIRST columns, not an arbitrary subset: the ones that survive must stay
  // adjacent, or the conditional-label rule loses the neighbours it depends on.
  assert.deepEqual(capped.columns.map((c) => c.col_hash), ["h0", "h1", "h2", "h3"]);
});

test("a nonsense cap falls back to the published default", () => {
  const many = Array.from({ length: 3 }, (_, i) => col({ col_hash: "h" + i }));
  for (const bad of [0, -1, NaN, "many", null]) {
    assert.equal(buildLabelsPayload(db(many), { maxColumns: bad }).columns.length, 3, String(bad));
  }
  assert.equal(standardize.STANDARDIZE_MAX_COLUMNS, 120);
});

// ---------------------------------------------------------------------------
// The hash
// ---------------------------------------------------------------------------

test("the hash follows the labels, and nothing else about the column", () => {
  const base = () => col({ col_hash: "a", col_label: "Sexo" });
  const hash = (over) => buildLabelsPayload(db([{ ...base(), ...over }])).hash;

  assert.equal(hash({}), hash({}));
  assert.notEqual(hash({}), hash({ col_label: "Sexo do participante" }), "a new label is new work");
  // The header moves the hash only through the one bit that is actually sent. Crossing the boundary
  // is new work; moving between two headers that are both unequal to the label is not, because the
  // payload cannot tell them apart and neither can the model.
  assert.notEqual(hash({}), hash({ col_name: "Sexo" }), "raw ⇄ not raw is a different payload");
  assert.equal(hash({ col_name: "sex" }), hash({ col_name: "genero" }), "both merely unequal");

  // What the labels do not depend on must not move it — otherwise a proposal looks stale for a
  // reason that has nothing to do with labels.
  assert.equal(hash({}), hash({ col_index: 7 }));
  assert.equal(hash({}), hash({ meta: { replacements: [{ from: "m", to: "Masculino" }] } }));
  assert.equal(hash({}), hash({ col_values: { col_compact: true, labels: ["m"], codes: [1] } }));
});

test("the payload declares its schema version", () => {
  assert.equal(buildLabelsPayload(db([col()])).version, standardize.STANDARDIZE_PAYLOAD_VERSION);
  assert.equal(typeof standardize.STANDARDIZE_PAYLOAD_VERSION, "number");

  // Pinned to the literal, which is normally just restating the source. It earns its place because
  // this constant has a consumer that cannot derive it: the Bubble workflow rejects any version it
  // was not hand-configured to accept. Changing this number without editing that condition takes the
  // live feature down, so the number is a deployment step wearing a constant's clothes.
  assert.equal(standardize.STANDARDIZE_PAYLOAD_VERSION, 2, "bumping this requires editing the ai_describe workflow");
});

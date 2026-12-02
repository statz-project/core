import test from "node:test";
import assert from "node:assert/strict";
import plan from "../json/plan.js";

const { buildTriagePayload, buildBlocksPayload } = plan;

/** A `parseColumns`-shaped column, written out because that is the contract being read. */
const col = (over = {}) => ({
  col_hash: "h1", col_name: "sexo", col_label: "Sexo", col_type: "q", col_sep: "",
  col_values: { col_compact: false, labels: null, codes: null, raw_values: [] },
  meta: { replacements: [], processing: {} }, col_del: false,
  ...over
});
const withValues = (values, over = {}) => col({
  col_values: { col_compact: false, labels: null, codes: null, raw_values: values }, ...over
});
const db = (columns) => ({ columns, history: [], meta: {} });
const hashes = (payload) => payload.columns.map((c) => c.col_hash);

// ---------------------------------------------------------------------------
// Triage — which columns belong to the study at all
// ---------------------------------------------------------------------------

test("the triage entry carries counts and nothing heavier", () => {
  // No levels and no statistics: this call decides whether a column is a variable or an identifier,
  // and the counts answer that. Sending the levels here would double the cost to add nothing.
  const payload = buildTriagePayload(db([withValues(["F", "M", "F", ""])]));
  assert.deepEqual(Object.keys(payload).sort(), ["columns", "hash", "truncated", "version"]);
  assert.deepEqual(payload.columns, [
    { col_hash: "h1", label: "Sexo", type: "q", n: 4, n_missing: 1, n_unique: 2 }
  ]);
});

test("an identifier is recognisable from the counts alone", () => {
  // This is the whole point of the cheap payload: n_unique === n is a key and not a variable, and the
  // model can see that without being told a single one of the values.
  const payload = buildTriagePayload(db([
    withValues(["A1", "A2", "A3", "A4"], { col_hash: "id", col_label: "Prontuario" }),
    withValues(["F", "M", "F", "M"], { col_hash: "sx" })
  ]));
  const [id, sex] = payload.columns;
  assert.equal(id.n_unique, id.n);
  assert.ok(sex.n_unique < sex.n);
});

test("a list counts distinct ITEMS, not distinct cells", () => {
  // Counting cells would make every multi-response column look like an identifier.
  //
  // The three cells here are all DIFFERENT and hold only TWO distinct items, which is what makes the
  // fixture able to fail: an earlier version used cells that happened to give the same count either
  // way, so it could not tell splitting from not splitting.
  const payload = buildTriagePayload(db([
    withValues(["has;dm", "dm;has", "has", ""], { col_type: "l", col_sep: ";" })
  ]));
  assert.equal(payload.columns[0].n_unique, 2);
  assert.equal(payload.columns[0].n_missing, 1);
});

test("a column with no hash does not inflate the truncation total either", () => {
  // Two guards look at the hash: this one decides what COUNTS, and `readColumn` decides what can be
  // read. Without this assertion the first is untestable, and an unreadable column would be reported
  // as one the cap left out.
  const source = db([
    withValues(["a"], { col_hash: "ok" }),
    withValues(["b"], { col_hash: "" })
  ]);
  assert.equal(buildTriagePayload(source).columns.length, 1);
  // Measured at the cap, because that is the only place the count is used. One usable column against
  // a cap of one is not a cut list; counting the unreadable one would report a truncation that never
  // happened, and the client would tell the user columns were left out.
  assert.equal(buildTriagePayload(source, { maxColumns: 1 }).truncated, null);
});

// ---------------------------------------------------------------------------
// What never reaches the model
// ---------------------------------------------------------------------------

test("a deleted column is not sent, and the triage never writes col_del", () => {
  // Excluding a column from the DATABASE is a different decision from leaving it out of ONE file.
  // Writing col_del from here would turn the second into the first behind the user's back.
  const source = db([
    withValues(["a", "b"], { col_hash: "keep" }),
    withValues(["c", "d"], { col_hash: "gone", col_del: true })
  ]);
  assert.deepEqual(hashes(buildTriagePayload(source)), ["keep"]);
  assert.equal(source.columns[1].col_del, true, "untouched");
  assert.equal(source.columns[0].col_del, false, "and so is the other one");
});

test("a column with no hash is not sent, because nothing could be applied back to it", () => {
  assert.deepEqual(
    hashes(buildTriagePayload(db([
      withValues(["a"], { col_hash: "ok" }),
      withValues(["b"], { col_hash: "" })
    ]))),
    ["ok"]
  );
});

test("nothing to send is null, not an empty payload", () => {
  assert.equal(buildTriagePayload(db([])), null);
  assert.equal(buildTriagePayload(null), null);
  assert.equal(buildTriagePayload({}), null);
  assert.equal(buildBlocksPayload(db([withValues(["a"])]), []), null);
  assert.equal(buildBlocksPayload(db([withValues(["a"])]), ["nao-existe"]), null);
});

test("values are RESOLVED: the model sees what the table will print", () => {
  // A model reasoning about levels the user has already merged away would propose blocks about a
  // database that no longer exists.
  const source = db([withValues(["m", "M", "f"], {
    meta: {
      replacements: [{ from: "m", to: "Masculino" }, { from: "M", to: "Masculino" }],
      processing: {}
    }
  })]);
  const payload = buildBlocksPayload(source, ["h1"]);
  assert.deepEqual(payload.columns[0].levels, [
    { value: "Masculino", count: 2 }, { value: "f", count: 1 }
  ]);
  assert.equal(payload.columns[0].n_unique, 2);
});

// ---------------------------------------------------------------------------
// Blocks — the richer payload
// ---------------------------------------------------------------------------

test("only the kept columns travel, in the DATABASE's order", () => {
  // Ordered by the database and not by whatever the UI handed over: neighbouring questionnaire items
  // are the ones that belong in the same block, and a reordered payload puts them apart.
  const source = db(["a", "b", "c", "d"].map((h) => withValues(["x", "y"], { col_hash: h })));
  assert.deepEqual(hashes(buildBlocksPayload(source, ["d", "b"])), ["b", "d"]);
});

test("a qualitative column brings levels, a numeric one brings statistics", () => {
  const payload = buildBlocksPayload(db([
    withValues(["F", "M", "F"], { col_hash: "q1" }),
    withValues(["10", "20", "30"], { col_hash: "n1", col_type: "n" })
  ]), ["q1", "n1"]);
  const [q, n] = payload.columns;

  assert.deepEqual(q.levels, [{ value: "F", count: 2 }, { value: "M", count: 1 }]);
  assert.ok(!("stats" in q), "a factor has no mean");

  assert.deepEqual(n.stats, { min: 10, max: 30, mean: 20, sd: 10 });
  assert.ok(!("levels" in n), "a numeric column's levels are its values, and no block is made of them");
});

test("levels are capped, and a cut list says how long it really was", () => {
  // A silently cut list looks like a short one, and the length is exactly what tells the model this
  // is a category and not a key.
  const values = [];
  for (let i = 0; i < 12; i++) for (let n = 0; n <= i; n++) values.push("v" + i);
  const payload = buildBlocksPayload(db([withValues(values)]), ["h1"], { maxLevels: 3 });
  const entry = payload.columns[0];

  assert.deepEqual(entry.levels.map((l) => l.value), ["v11", "v10", "v9"], "most frequent first");
  assert.equal(entry.levels_truncated, 12);
  assert.equal(entry.n_unique, 12, "the count is the true one either way");

  // Genuinely under the default cap, which 12 is not.
  const short = buildBlocksPayload(db([withValues(["a", "b", "b", "c"])]), ["h1"]);
  assert.equal(short.columns[0].levels.length, 3);
  assert.ok(!("levels_truncated" in short.columns[0]), "under the cap it is absent, not zero");
});

test("past the column cap, `truncated` says so", () => {
  const source = db(Array.from({ length: 5 }, (_, i) => withValues(["x"], { col_hash: "c" + i })));
  const payload = buildTriagePayload(source, { maxColumns: 2 });
  assert.deepEqual(payload.truncated, { kept: 2, total: 5 });
  assert.equal(buildTriagePayload(source).truncated, null);
});

test("the standard deviation of one record is null, never zero", () => {
  // Zero would read as "this variable is constant", which is a claim about the data; one record
  // simply has no spread.
  const one = buildBlocksPayload(db([withValues(["7"], { col_type: "n" })]), ["h1"]);
  assert.equal(one.columns[0].stats.sd, null);
  const two = buildBlocksPayload(db([withValues(["7", "9"], { col_type: "n" })]), ["h1"]);
  assert.equal(two.columns[0].stats.sd, 1.414);
});

test("a numeric column whose values are all unparseable gets no statistics rather than NaN", () => {
  const entry = buildBlocksPayload(db([withValues(["-", "-"], { col_type: "n" })]), ["h1"]).columns[0];
  assert.ok(!("stats" in entry));
});

// ---------------------------------------------------------------------------
// `lang`, which is the opposite of the standardisation payloads
// ---------------------------------------------------------------------------

test("`lang` IS sent here, and it moves the hash", () => {
  // The standardise payloads deliberately send none: they correct DATA, and data is not translated.
  // This one writes element TITLES, which are prose the researcher reads.
  const source = db([withValues(["a", "b"])]);
  assert.equal(buildBlocksPayload(source, ["h1"], { lang: "pt_br" }).lang, "pt_br");
  assert.ok(!("lang" in buildBlocksPayload(source, ["h1"])), "absent rather than defaulted");
  assert.notEqual(
    buildBlocksPayload(source, ["h1"], { lang: "pt_br" }).hash,
    buildBlocksPayload(source, ["h1"], { lang: "en_us" }).hash
  );
});

test("the triage payload sends `lang` too, because it writes a reason", () => {
  // It did not, at first, on the theory that triage only decides yes or no. It also returns the
  // REASON a column was dropped, and that is read by the researcher: measured over eight runs,
  // fifteen of twenty-nine reasons came back in English against Portuguese objectives.
  const source = db([withValues(["a"])]);
  assert.equal(buildTriagePayload(source, { lang: "pt_br" }).lang, "pt_br");
  assert.ok(!("lang" in buildTriagePayload(source)), "absent rather than defaulted");
  assert.notEqual(
    buildTriagePayload(source, { lang: "pt_br" }).hash,
    buildTriagePayload(source, { lang: "en_us" }).hash
  );
});

// ---------------------------------------------------------------------------
// The study context
// ---------------------------------------------------------------------------

test("the study context travels inside the payload, and the hash follows it", () => {
  // Inside rather than beside it in the message, because the same database with different objectives
  // is a different question and a hash that could not tell them apart would report two runs as one.
  const source = db([withValues(["a", "b"])]);
  const context = { title: "  Nefrite  ", objectives: "Comparar escores entre estagios.", expected: "" };
  const payload = buildTriagePayload(source, { context });

  assert.deepEqual(payload.context, { title: "Nefrite", objectives: "Comparar escores entre estagios." });
  assert.ok(!("expected" in payload.context), "an empty field is omitted, not sent blank");

  assert.notEqual(
    payload.hash,
    buildTriagePayload(source, { context: { ...context, objectives: "Outro objetivo." } }).hash
  );
});

test("free text is capped, because the objectives are the least controlled field in the payload", () => {
  const payload = buildTriagePayload(db([withValues(["a"])]), {
    context: { objectives: "x".repeat(plan.PLAN_MAX_CONTEXT_CHARS + 500) }
  });
  assert.equal(payload.context.objectives.length, plan.PLAN_MAX_CONTEXT_CHARS);
});

test("no context is no `context` key, in either payload", () => {
  const source = db([withValues(["a"])]);
  for (const payload of [
    buildTriagePayload(source),
    buildTriagePayload(source, { context: {} }),
    buildTriagePayload(source, { context: { title: "   " } }),
    buildBlocksPayload(source, ["h1"])
  ]) assert.ok(!("context" in payload));
});

// ---------------------------------------------------------------------------
// The hash
// ---------------------------------------------------------------------------

test("the hash follows what was sent, and nothing else about the column", () => {
  const hash = (over) => buildBlocksPayload(db([withValues(["a", "b"], over)]), ["h1"]).hash;

  assert.equal(hash({}), hash({}));
  assert.notEqual(hash({}), hash({ col_label: "Outro" }), "a new label is a new question");
  assert.notEqual(
    hash({}),
    buildBlocksPayload(db([withValues(["a", "a"])]), ["h1"]).hash,
    "different counts are a different question"
  );
  assert.equal(hash({}), hash({ col_index: 7 }), "import position is not this payload's subject");
  assert.equal(hash({}), hash({ col_name: "outro_header" }), "nor is the spreadsheet's header");
});

test("the two payloads declare the same schema version, separately from the other contexts", () => {
  const source = db([withValues(["a"])]);
  assert.equal(buildTriagePayload(source).version, plan.PLAN_PAYLOAD_VERSION);
  assert.equal(buildBlocksPayload(source, ["h1"]).version, plan.PLAN_PAYLOAD_VERSION);
  assert.equal(typeof plan.PLAN_PAYLOAD_VERSION, "number");
});

// ---------------------------------------------------------------------------
// One Element from a sentence
// ---------------------------------------------------------------------------

const { buildElementPayload } = plan;

test("the element payload is the request plus every usable column, in the blocks shape", () => {
  const source = db([
    withValues(["F", "M", "F"], { col_hash: "sx", col_label: "Sexo" }),
    withValues(["30", "41", "52"], { col_hash: "id", col_label: "Idade", col_type: "n" }),
    withValues(["x"], { col_hash: "gone", col_del: true })
  ]);
  const payload = buildElementPayload(source, { request: "  Relacione sexo e idade  ", lang: "pt_br" });
  assert.deepEqual(Object.keys(payload).sort(), ["columns", "hash", "lang", "request", "truncated", "version"]);
  assert.equal(payload.request, "Relacione sexo e idade");
  assert.equal(payload.version, plan.PLAN_PAYLOAD_VERSION);
  // No triage here: every column the database offers, minus the ones it excluded itself.
  assert.deepEqual(hashes(payload), ["sx", "id"]);
  assert.deepEqual(payload.columns[0].levels, [{ value: "F", count: 2 }, { value: "M", count: 1 }]);
  assert.deepEqual(Object.keys(payload.columns[1].stats).sort(), ["max", "mean", "min", "sd"]);
  // And no study context: the request is the whole brief.
  assert.ok(!("context" in payload));
});

test("the element payload sends fewer levels than the blocks one", () => {
  const values = ["a", "b", "c", "d", "e", "f"].flatMap((v, i) => Array(6 - i).fill(v));
  const payload = buildElementPayload(db([withValues(values)]), { request: "descreva" });
  assert.equal(payload.columns[0].levels.length, plan.PLAN_ELEMENT_MAX_LEVELS);
  assert.equal(payload.columns[0].levels_truncated, 6);
  assert.ok(plan.PLAN_ELEMENT_MAX_LEVELS < plan.PLAN_MAX_LEVELS);
});

test("no request, or nothing to choose from, is no payload", () => {
  assert.equal(buildElementPayload(db([withValues(["a"])]), { request: "   " }), null);
  assert.equal(buildElementPayload(db([withValues(["a"])]), {}), null);
  assert.equal(buildElementPayload(db([]), { request: "descreva" }), null);
});

test("the request is capped, and the hash follows it", () => {
  const source = db([withValues(["a", "b"])]);
  const long = buildElementPayload(source, { request: "x".repeat(5000) });
  assert.equal(long.request.length, plan.PLAN_ELEMENT_MAX_REQUEST_CHARS);
  assert.notEqual(
    buildElementPayload(source, { request: "descreva" }).hash,
    buildElementPayload(source, { request: "relacione" }).hash,
    "the same database asked two things is two questions"
  );
});

/** Age with a pointer at col_vars[0], as `addVariant` seeds it, and one real variant: age bands. */
const ageWithBands = (over = {}) => withValues(["30", "41", "52", "67"], {
  col_hash: "id", col_label: "Idade", col_type: "n",
  col_vars: [
    { var_label: "Idade", meta: { kind: "original" } },
    {
      var_label: "Faixa etaria", col_type: "q", col_sep: "",
      col_values: { col_compact: false, labels: null, codes: null, raw_values: ["<50", "<50", ">=50", ">=50"] },
      meta: { kind: "custom", recipe: {} }
    }
  ],
  ...over
});

test("a variant is sent right after its column, as a variable of its own", () => {
  const source = db([ageWithBands(), withValues(["F", "M", "F", "M"], { col_hash: "sx", col_label: "Sexo" })]);
  const payload = buildElementPayload(source, { request: "relacione" });
  // The pointer at col_vars[0] is the column itself, and is not sent twice.
  assert.deepEqual(hashes(payload), ["id", "id.1", "sx"]);
  const bands = payload.columns[1];
  assert.equal(bands.variant_of, "id");
  assert.equal(bands.label, "Faixa etaria");
  // Read as the variant, not as its column: its own type, its own levels.
  assert.equal(bands.type, "q");
  assert.deepEqual(bands.levels, [{ value: "<50", count: 2 }, { value: ">=50", count: 2 }]);
  assert.ok(!("variant_of" in payload.columns[0]));
  assert.equal(payload.truncated, null);
});

test("a database with no variants sends the payload, and the hash, it always did", () => {
  const plain = withValues(["30", "41"], { col_hash: "id", col_label: "Idade", col_type: "n" });
  const pointerOnly = { ...plain, col_vars: [{ var_label: "Idade", meta: { kind: "original" } }] };
  assert.equal(
    buildElementPayload(db([pointerOnly]), { request: "descreva" }).hash,
    buildElementPayload(db([plain]), { request: "descreva" }).hash
  );
});

test("a column the database excluded takes its variants with it", () => {
  const payload = buildElementPayload(
    db([ageWithBands({ col_del: true }), withValues(["F"], { col_hash: "sx" })]), { request: "descreva" }
  );
  assert.deepEqual(hashes(payload), ["sx"]);
});

test("variants past the cap are not sent, and the payload says it was cut", () => {
  const many = Array.from({ length: plan.PLAN_ELEMENT_MAX_VARIANTS + 2 }, (_, i) =>
    ageWithBands({ col_hash: "c" + i }));
  const payload = buildElementPayload(db(many), { request: "descreva" });
  assert.equal(payload.columns.filter((c) => c.variant_of).length, plan.PLAN_ELEMENT_MAX_VARIANTS);
  assert.deepEqual(payload.truncated, { kept: payload.columns.length, total: payload.columns.length + 2 });
});

/** Stage with its rare classes grouped (III and IV, 1 record each), under the column's own name. */
const stageWith = (...versions) => withValues(["I", "I", "II", "II", "III", "IV"], {
  col_hash: "st", col_label: "Estágio da nefrite",
  col_vars: [{ var_label: "Estágio da nefrite", meta: { kind: "original" } }, ...versions]
});
const version = (var_label, raw_values) => ({
  var_label, col_type: "q", col_sep: "",
  col_values: { col_compact: false, labels: null, codes: null, raw_values },
  meta: { kind: "custom", recipe: {} }
});
const GROUPED = ["I", "I", "II", "II", "III-IV", "III-IV"];

test("a grouped version under the column's own name is the client's, not the model's", () => {
  // Case, accents and spacing aside, it is the same name: the variant popup's default.
  const payload = buildElementPayload(db([stageWith(version("estagio  da Nefrite", GROUPED))]), { request: "relacione" });
  assert.deepEqual(hashes(payload), ["st"]);
  assert.deepEqual(payload.grouped_versions, { st: { index: 1, label: "estagio  da Nefrite" } });
});

test("a same-name version that groups nothing is neither sent nor swapped in", () => {
  // A subset drops categories by making their records missing: a different table, not a grouping.
  const subset = version("Estágio da nefrite", ["I", "I", "II", "II", "", ""]);
  const payload = buildElementPayload(db([stageWith(subset)]), { request: "relacione" });
  assert.deepEqual(hashes(payload), ["st"]);
  assert.ok(!("grouped_versions" in payload));
});

test("two grouped versions under one name: which grouping was meant is not guessed", () => {
  const other = version("Estágio da nefrite", ["I-II", "I-II", "I-II", "I-II", "III", "IV"]);
  const payload = buildElementPayload(db([stageWith(version("Estágio da nefrite", GROUPED), other)]), { request: "relacione" });
  assert.ok(!("grouped_versions" in payload));
});

test("a grouped version with a name of its own is sent like any variant", () => {
  const payload = buildElementPayload(db([stageWith(version("Estágio agrupado", GROUPED))]), { request: "relacione" });
  assert.deepEqual(hashes(payload), ["st", "st.1"]);
  assert.ok(!("grouped_versions" in payload));
});

test("the blocks and triage payloads send no variant to the model", () => {
  assert.deepEqual(hashes(buildBlocksPayload(db([ageWithBands()]), ["id"])), ["id"]);
  assert.deepEqual(hashes(buildTriagePayload(db([ageWithBands()]))), ["id"]);
});

test("the blocks payload names a column's one grouped version, whatever its name", () => {
  const payload = buildBlocksPayload(db([stageWith(version("Estágio agrupado", GROUPED))]), ["st"]);
  assert.deepEqual(hashes(payload), ["st"]);
  assert.deepEqual(payload.grouped_versions, { st: { index: 1, label: "Estágio agrupado" } });
});

test("the blocks payload swaps nothing that is not one grouping of the same records", () => {
  const subset = version("Estágio sem III e IV", ["I", "I", "II", "II", "", ""]);
  const other = version("Estágio I-II", ["I-II", "I-II", "I-II", "I-II", "III", "IV"]);
  assert.ok(!("grouped_versions" in buildBlocksPayload(db([stageWith(subset)]), ["st"])));
  assert.ok(!("grouped_versions" in buildBlocksPayload(db([stageWith(version("A", GROUPED), other)]), ["st"])));
  // Age cut into bands: the numeric column keeps the power.
  assert.ok(!("grouped_versions" in buildBlocksPayload(db([ageWithBands()]), ["id"])));
});

test("a column without variants leaves the blocks payload, and its hash, as before", () => {
  const plain = withValues(["I", "II"], { col_hash: "st" });
  const pointerOnly = { ...plain, col_vars: [{ var_label: "x", meta: { kind: "original" } }] };
  assert.equal(buildBlocksPayload(db([pointerOnly]), ["st"]).hash, buildBlocksPayload(db([plain]), ["st"]).hash);
});

test("the blocks payload is unchanged by the shared column builder", () => {
  // `describeRead` is shared with the element payload, which sends fewer levels; the blocks
  // entry must still carry its full level count.
  const values = Array.from({ length: 12 }, (_, i) => "v" + i);
  const payload = buildBlocksPayload(db([withValues(values)]), ["h1"]);
  assert.equal(payload.columns[0].levels.length, plan.PLAN_MAX_LEVELS);
});

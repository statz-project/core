import test from "node:test";
import assert from "node:assert/strict";
import variants from "../json/variants.js";
import factors from "../json/factors.js";
import driver from "../json/driver.js";
import snapshots from "../json/snapshots.js";
import { parseFixture } from '../scripts/dev/load-fixture.mjs';

const { parsed } = parseFixture();

test("createVariant coerces numeric values", () => {
  const baseValues = ["1", "2", "3", "bad"];
  const baseCol = factors.makeColumn(baseValues, { encode: false });

  const numericVariant = variants.createVariant(baseCol, {
    sourceVarIndex: 0,
    kind: "numeric",
    var_label: "As numeric",
    forceNumeric: {}
  });

  assert.equal(numericVariant.col_type, "n");
  assert.equal(numericVariant.col_sep, "");

  const decoded = factors.decodeColumn(numericVariant);
  
  assert.deepEqual(decoded, ["1", "2", "3", ""]);

  const actionTypes = numericVariant.meta.actions.map((action) => action.type);
  assert(actionTypes.includes("coerce_numeric"));
  assert.ok(numericVariant.meta.warnings.length > 0);
});

test("variant templates expose factor presets", () => {
  assert.ok(Array.isArray(variants.VARIANT_TEMPLATES.q));
  assert.ok(Array.isArray(variants.VARIANT_TEMPLATES.n));
  assert.ok(Array.isArray(variants.VARIANT_TEMPLATES.l));
});

test("addVariant seeds original snapshot when missing", () => {
  const rows = JSON.stringify([
    { age: "10" },
    { age: "20" },
    { age: "30" }
  ]);
  const hashes = ["col-age"];
  const database = factors.parseColumns(rows, hashes, "sample.csv", "2024-01-01T00:00:00.000Z");
  const column = database.columns[0];

  assert.ok(Array.isArray(column.col_vars));
  assert.equal(column.col_vars.length, 0);

  const numericVariant = variants.createVariant(column, {
    kind: "numeric",
    var_label: "Numeric age",
    forceNumeric: {}
  });

  driver.addVariant(database, column.col_hash, numericVariant);

  const updatedColumn = database.columns[0];
  assert.equal(updatedColumn.col_vars.length, 2);
  assert.equal(updatedColumn.col_vars[0].meta.kind, "original");
  // Pointer-style base variant: no col_values/col_type/col_sep duplication
  assert.equal(updatedColumn.col_vars[0].col_values, undefined);
  assert.equal(updatedColumn.col_vars[0].col_type, undefined);
  assert.equal(updatedColumn.col_vars[0].col_sep, undefined);
  assert.strictEqual(updatedColumn.col_vars[1], numericVariant);
});

test("cut numeric with equally spaced width", () => {
  const baseColumn = factors.makeColumn(['1','2','3','4','5','6','7','8','9','10'], {col_type: "n"});

  const options = {
    cut: {
      width: 5,
      includeLowest: true,
      right: true,
      origin: 0
    }
  };

  const variant = variants.createVariant(baseColumn, options);

  baseColumn.col_vars.push(variant);

  const variantRaw = factors.decodeColumn(variant);

  assert.deepEqual(variantRaw, ["[0, 5]","[0, 5]","[0, 5]","[0, 5]","[0, 5]","(5, 10]","(5, 10]","(5, 10]","(5, 10]","(5, 10]"]);
  
});

test("cut numeric with explicit breaks", () => {
  const baseColumn = factors.makeColumn(['1','2','3','4','5','6','7','8','','10'], {col_type: "n"});

  const options = {
    cut: {
      includeLowest: true,
      right: true,
      breaks: [1,3,10],
      col_type: "q"
    }
  };

  const variant = variants.createVariant(baseColumn, options);
  
  baseColumn.col_vars.push(variant);
  
  const summary = driver.describeColumn(baseColumn, baseColumn.col_vars.length - 1);
  
  assert.deepEqual(summary, [
    "[1, 3]: 3 (30.0%)",
    "(3, 10]: 6 (60.0%)",
    "Not informed: 1 (10.0%)"
  ]);
});

test("subsetLevels from list column type", () => {
  
  const baseColumn = driver.getColumn(parsed, "col_clinics_hash");
  
  const summary = driver.describeColumn(baseColumn);

  assert.deepEqual(summary, [
    "headache: 68 (68.0%)",
    "overweight: 58 (58.0%)",
    "fever: 15 (15.0%)",
    "dm: 8 (8.0%)",
    "sneeze: 8 (8.0%)",
    "cough: 6 (6.0%)",
    "anemia: 5 (5.0%)",
    "cancer: 5 (5.0%)",
    "fatigue: 5 (5.0%)",
    "underweight: 5 (5.0%)",
    "Not informed: 22 (22.0%)"
  ]);
  
  const options = {
    subsetLevels: ['fever','headache']
  };
  
  const variant = variants.createVariant(baseColumn, options);
  
  const VariantSummary = driver.describeColumn(variant);
  
  assert.deepEqual(VariantSummary, [
    "headache: 68 (68.0%)",
    "fever: 15 (15.0%)",
    "Not informed: 22 (22.0%)"
  ]);

});

test("search and replace", () => {

  const baseColumn = driver.getColumn(parsed, "col_clinics_hash");

  const options = {
    replacements: [
      {from: "headache", to: "migraine"},
      {from: "fever", to: "pyrexia"}
    ]
  };

  const variant = variants.createVariant(baseColumn, options);

  assert.deepEqual(
    driver.describeColumn(variant),
    [
      "migraine: 68 (68.0%)",
      "overweight: 58 (58.0%)",
      "pyrexia: 15 (15.0%)",
      "dm: 8 (8.0%)",
      "sneeze: 8 (8.0%)",
      "cough: 6 (6.0%)",
      "anemia: 5 (5.0%)",
      "cancer: 5 (5.0%)",
      "fatigue: 5 (5.0%)",
      "underweight: 5 (5.0%)",
      "Not informed: 22 (22.0%)"
    ]
  );

  assert.deepEqual(
    variant.meta.warnings,
    ["Search & replace: headache->migraine; fever->pyrexia"]
  );

});

test("describeColumn structured output modes", () => {
  const baseColumn = driver.getColumn(parsed, "col_clinics_hash");

  const structured = driver.describeColumn(baseColumn, null, {
    structured: true,
    maxRows: 2
  });

  assert.deepEqual(structured, [
    { label: "headache", summary: "68 (68.0%)" },
    { label: "overweight", summary: "58 (58.0%)" }
  ]);

  const pairs = driver.describeColumn(baseColumn, null, {
    maxRows: 2
  });

  assert.deepEqual(pairs, [
    "headache: 68 (68.0%)",
    "overweight: 58 (58.0%)"
  ]);
});

// ---------------------------------------------------------------------------
// Source resolution: createVariant honors source's meta.replacements + meta.processing
// ---------------------------------------------------------------------------

test("createVariant: applies source's meta.replacements before the pipeline", () => {
  const baseColumn = factors.makeColumn(['m', 'f', 'm', 'f', 'm'], {
    col_type: 'q',
    includeBaseVariant: false
  });
  baseColumn.meta = { replacements: [{ from: 'm', to: 'male' }, { from: 'f', to: 'female' }] };

  // Variant's replacements target the RESOLVED values ('male'/'female'), not raw ('m'/'f').
  const variant = variants.createVariant(baseColumn, {
    replacements: [{ from: 'male', to: 'Male' }, { from: 'female', to: 'Female' }]
  });

  const decoded = factors.decodeColumn(variant);
  assert.deepEqual(decoded, ['Male', 'Female', 'Male', 'Female', 'Male']);
});

test("createVariant: applies source's meta.processing.excluded_values before the pipeline", () => {
  // Source contains a sentinel '9' the user has marked as excluded.
  const baseColumn = factors.makeColumn(['1', '2', '3', '4', '5', '9', '9'], {
    col_type: 'n',
    includeBaseVariant: false
  });
  baseColumn.meta = { processing: { excluded_values: ['9'] } };

  // Cut a 0-10 range. With source resolution, '9' rows arrive at the pipeline as empty,
  // so the (5, 10] bin should be empty even though raw values would fall there.
  const variant = variants.createVariant(baseColumn, {
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  });

  const counts = factors.getIndividualItemsWithCount(variant, { includeEmpty: true });
  const fiveTenBin = counts.find(c => c.Value === '(5, 10]');
  // Without source resolution, count would be 2 (the two '9' rows). With resolution, 0.
  assert.equal(fiveTenBin?.Count ?? 0, 0);

  // Sanity: the [0, 5] bin still receives the 5 valid rows.
  const lowBin = counts.find(c => c.Value === '[0, 5]');
  assert.equal(lowBin?.Count, 5);
});

test("createVariant: pointer-style base variant resolves through parent column's meta", () => {
  // Build a column with meta.replacements and a pointer-style base variant
  const baseColumn = factors.makeColumn(['a', 'b', 'a'], { col_type: 'q' });
  baseColumn.meta = { replacements: [{ from: 'a', to: 'Alpha' }, { from: 'b', to: 'Beta' }] };

  // sourceVarIndex: 0 → pointer-style base; createVariant must fall back to baseColumn for both values AND meta.
  const variant = variants.createVariant(baseColumn, {
    sourceVarIndex: 0,
    replacements: [{ from: 'Alpha', to: 'A' }, { from: 'Beta', to: 'B' }]
  });

  const decoded = factors.decodeColumn(variant);
  assert.deepEqual(decoded, ['A', 'B', 'A']);
});

// ---------------------------------------------------------------------------
// replaceVariantAt: cascading re-replay when an existing variant is edited
// ---------------------------------------------------------------------------

function buildScenarioDb() {
  // Column with values 1..10 (str) of type 'n'
  const col = factors.makeColumn(
    ['1','2','3','4','5','6','7','8','9','10'],
    { col_type: 'n', var_label: 'Score', includeBaseVariant: true }
  );
  col.col_hash = 'h_score';
  col.col_label = 'Score';
  col.col_name = 'score';

  // v1 = cut into [0, 5, 10]
  const v1 = variants.createVariant(col, {
    var_label: 'Score (binned)',
    kind: 'cut_intervals',
    sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  });
  col.col_vars.push(v1);

  // v2 = search_replace on top of v1 ([0, 5] → Low, (5, 10] → High)
  const v2 = variants.createVariant(col, {
    var_label: 'Score (label)',
    kind: 'search_replace',
    sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'Low' }, { from: '(5, 10]', to: 'High' }]
  });
  col.col_vars.push(v2);

  return { database: { columns: [col] }, col };
}

test("replaceVariantAt: downstream variants are re-replayed against the new chain", () => {
  const { database, col } = buildScenarioDb();
  const lowCountBefore = factors.getIndividualItemsWithCount(col.col_vars[2])
    .find(c => c.Value === 'Low')?.Count;
  assert.equal(lowCountBefore, 5);

  // Edit v1 (index 1): tighter bins
  const newV1 = variants.createVariant(col, {
    var_label: 'Score (binned tight)',
    kind: 'cut_intervals',
    sourceVarIndex: 0,
    cut: { breaks: [0, 3, 10], includeLowest: true, right: true }
  });

  const { warnings } = driver.replaceVariantAt(database, 'h_score', 1, newV1);
  assert.equal(warnings.length, 0);

  // v1 updated
  assert.equal(col.col_vars[1].var_label, 'Score (binned tight)');
  const v1Labels = col.col_vars[1].col_values.labels;
  assert.deepEqual(v1Labels, ['[0, 3]', '(3, 10]']);

  // v2 was rebuilt against new v1: original replacement keys no longer match.
  // The v2 recipe ('[0, 5]'→'Low', '(5, 10]'→'High') will not find those labels in the new v1,
  // so values pass through unchanged — v2 should now hold the new bin labels.
  const v2Decoded = factors.decodeColumn(col.col_vars[2]);
  // First three rows are in [0,3] → '[0, 3]' (no replacement); rows 4-10 are in (3,10] → '(3, 10]'.
  assert.equal(v2Decoded[0], '[0, 3]');
  assert.equal(v2Decoded[5], '(3, 10]');
  // v2 label preserved
  assert.equal(col.col_vars[2].var_label, 'Score (label)');
});

test("replaceVariantAt: downstream depending on an earlier (untouched) variant still works", () => {
  const { database, col } = buildScenarioDb();
  // Append v3 that depends on v1 (not v2)
  const v3 = variants.createVariant(col, {
    var_label: 'V3 from v1',
    kind: 'search_replace',
    sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'X' }]
  });
  col.col_vars.push(v3);

  // Edit v2 (index 2) — v3 depends on v1, not v2; replay should be equivalent
  const newV2 = variants.createVariant(col, {
    var_label: 'Score (label v2)',
    kind: 'search_replace',
    sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'L' }, { from: '(5, 10]', to: 'H' }]
  });
  const { warnings } = driver.replaceVariantAt(database, 'h_score', 2, newV2);
  assert.equal(warnings.length, 0);

  // v3 still has expected data (one X on rows in [0,5], pass-through on (5,10])
  const v3Decoded = factors.decodeColumn(col.col_vars[3]);
  assert.equal(v3Decoded[0], 'X');
  assert.equal(v3Decoded[5], '(5, 10]');
});

test("replaceVariantAt: variant without recipe is kept with a stale warning", () => {
  const { database, col } = buildScenarioDb();
  // Strip recipe from v2
  delete col.col_vars[2].meta.recipe;
  const oldV2Snapshot = JSON.parse(JSON.stringify(col.col_vars[2]));

  const newV1 = variants.createVariant(col, {
    var_label: 'V1 again',
    kind: 'cut_intervals',
    sourceVarIndex: 0,
    cut: { breaks: [0, 3, 10], includeLowest: true, right: true }
  });
  const { warnings } = driver.replaceVariantAt(database, 'h_score', 1, newV1);

  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /no stored recipe/);
  // Auto-injected var_content_hash is expected post-refactor; compare everything else.
  const { var_content_hash: _hash, ...rest } = col.col_vars[2];
  assert.deepEqual(rest, oldV2Snapshot);
  assert.equal(typeof _hash, 'string', 'var_content_hash was populated by the auto-refresh');
});

test("replaceVariantAt: chain v1 -> v2 -> v3 all rebuilt in order", () => {
  const { database, col } = buildScenarioDb();
  // Append v3 derived from v2
  const v3 = variants.createVariant(col, {
    var_label: 'V3 from v2',
    kind: 'search_replace',
    sourceVarIndex: 2,
    replacements: [{ from: 'Low', to: 'L' }, { from: 'High', to: 'H' }]
  });
  col.col_vars.push(v3);

  const newV1 = variants.createVariant(col, {
    var_label: 'V1 retuned',
    kind: 'cut_intervals',
    sourceVarIndex: 0,
    cut: { breaks: [0, 7, 10], includeLowest: true, right: true }
  });
  const { warnings } = driver.replaceVariantAt(database, 'h_score', 1, newV1);
  assert.equal(warnings.length, 0);

  // v1 has new labels
  assert.deepEqual(col.col_vars[1].col_values.labels, ['[0, 7]', '(7, 10]']);
  // v2 (search_replace [0,5]→Low, (5,10]→High) ran against new v1 — labels don't match → pass-through
  const v2Decoded = factors.decodeColumn(col.col_vars[2]);
  assert.equal(v2Decoded[0], '[0, 7]');
  // v3 (search_replace Low→L, High→H) ran against new v2 — labels don't match → pass-through
  const v3Decoded = factors.decodeColumn(col.col_vars[3]);
  assert.equal(v3Decoded[0], '[0, 7]');
});

test("replaceVariantAt: editIndex must be >= 1", () => {
  const { database } = buildScenarioDb();
  const newVar = variants.createVariant(database.columns[0], { sourceVarIndex: 0 });
  assert.throws(
    () => driver.replaceVariantAt(database, 'h_score', 0, newVar),
    /base variant is not editable/
  );
});

test("replaceVariantAt: editIndex out of bounds throws", () => {
  const { database } = buildScenarioDb();
  const newVar = variants.createVariant(database.columns[0], { sourceVarIndex: 0 });
  assert.throws(
    () => driver.replaceVariantAt(database, 'h_score', 99, newVar),
    /out of bounds/
  );
});

test("replaceVariantAt: unknown colHash throws", () => {
  const { database } = buildScenarioDb();
  const newVar = variants.createVariant(database.columns[0], { sourceVarIndex: 0 });
  assert.throws(
    () => driver.replaceVariantAt(database, 'NO_SUCH_HASH', 1, newVar),
    /not found/
  );
});

test("replaceVariantAt: does not mutate the provided newVariant (aside from auto-injected content hash)", () => {
  const { database, col } = buildScenarioDb();
  const newV1 = variants.createVariant(col, {
    var_label: 'V1 retuned',
    sourceVarIndex: 0,
    cut: { breaks: [0, 3, 10], includeLowest: true, right: true }
  });
  const snapshot = JSON.parse(JSON.stringify(newV1));

  driver.replaceVariantAt(database, 'h_score', 1, newV1);
  // The variant is transferred to the database and receives var_content_hash as a
  // side-effect of the auto-refresh (documented contract). Everything else stays intact.
  const { var_content_hash: _h, ...rest } = newV1;
  assert.deepEqual(rest, snapshot);
  assert.equal(typeof _h, 'string');
});

// ---------------------------------------------------------------------------
// createVariant: sort_mode + custom_order (parity with column-level meta.processing)
// ---------------------------------------------------------------------------

function buildSortFixtureCol() {
  // 4 a's, 2 b's, 3 c's — counts distinct enough for ordering tests
  const col = factors.makeColumn(
    ['a','a','a','a','b','b','c','c','c'],
    { col_type: 'q', var_label: 'Letter', includeBaseVariant: true }
  );
  col.col_hash = 'h_sort';
  col.col_label = 'Letter';
  col.col_name = 'letter';
  return col;
}

test('createVariant: sort_mode "freq_desc" orders labels by descending count', () => {
  const col = buildSortFixtureCol();
  const variant = variants.createVariant(col, { sourceVarIndex: 0, sort_mode: 'freq_desc' });
  // a:4, c:3, b:2 → ['a','c','b']
  assert.deepEqual(variant.col_values.labels, ['a', 'c', 'b']);
});

test('createVariant: sort_mode "freq_asc" orders labels by ascending count', () => {
  const col = buildSortFixtureCol();
  const variant = variants.createVariant(col, { sourceVarIndex: 0, sort_mode: 'freq_asc' });
  // b:2, c:3, a:4 → ['b','c','a']
  assert.deepEqual(variant.col_values.labels, ['b', 'c', 'a']);
});

test('createVariant: sort_mode "alpha" sorts alphabetically regardless of source order', () => {
  const col = buildSortFixtureCol();
  // Force a non-alphabetical source order via custom_order on the column meta
  col.meta = { processing: { sort_mode: 'custom', custom_order: ['c', 'a', 'b'] } };
  const variant = variants.createVariant(col, { sourceVarIndex: 0, sort_mode: 'alpha' });
  assert.deepEqual(variant.col_values.labels, ['a', 'b', 'c']);
});

test('createVariant: sort_mode "custom" with complete custom_order', () => {
  const col = buildSortFixtureCol();
  const variant = variants.createVariant(col, {
    sourceVarIndex: 0,
    sort_mode: 'custom',
    custom_order: ['b', 'a', 'c']
  });
  assert.deepEqual(variant.col_values.labels, ['b', 'a', 'c']);
});

test('createVariant: sort_mode "custom" with partial custom_order keeps remaining in original order', () => {
  const col = buildSortFixtureCol();
  // custom_order only lists 'c' — 'a' and 'b' go to the tail in original (alphabetical) order
  const variant = variants.createVariant(col, {
    sourceVarIndex: 0,
    sort_mode: 'custom',
    custom_order: ['c']
  });
  assert.deepEqual(variant.col_values.labels, ['c', 'a', 'b']);
});

test('createVariant: sort_mode "default" / omitted preserves natural workingLabels order', () => {
  const col = buildSortFixtureCol();
  col.meta = { processing: { sort_mode: 'custom', custom_order: ['c', 'a', 'b'] } };
  // No sort_mode in variant config → workingLabels (source custom_order) wins
  const variant = variants.createVariant(col, { sourceVarIndex: 0 });
  assert.deepEqual(variant.col_values.labels, ['c', 'a', 'b']);

  // Explicit 'default' also preserves
  const variantDef = variants.createVariant(col, { sourceVarIndex: 0, sort_mode: 'default' });
  assert.deepEqual(variantDef.col_values.labels, ['c', 'a', 'b']);
});

test('createVariant: backward-compat — sortByFrequency:true equals sort_mode:freq_desc', () => {
  const col = buildSortFixtureCol();
  const viaLegacy = variants.createVariant(col, { sourceVarIndex: 0, sortByFrequency: true });
  const viaModern = variants.createVariant(col, { sourceVarIndex: 0, sort_mode: 'freq_desc' });
  assert.deepEqual(viaLegacy.col_values.labels, viaModern.col_values.labels);
});

test('normalizeRecipe: canonicalizes sortByFrequency:true into sort_mode:freq_desc', () => {
  const recipe = variants.normalizeRecipe({ sortByFrequency: true });
  assert.equal(recipe.sort_mode, 'freq_desc');
  assert.equal(recipe.sortByFrequency, undefined);
});

test('normalizeRecipe: drops sort_mode "default" and sortByFrequency:false', () => {
  const r1 = variants.normalizeRecipe({ sort_mode: 'default' });
  assert.equal(r1.sort_mode, undefined);
  const r2 = variants.normalizeRecipe({ sortByFrequency: false });
  assert.equal(r2.sort_mode, undefined);
  assert.equal(r2.sortByFrequency, undefined);
});

test('normalizeRecipe: keeps custom_order only when sort_mode is "custom"', () => {
  const r1 = variants.normalizeRecipe({ sort_mode: 'custom', custom_order: ['a', 'b'] });
  assert.deepEqual(r1.custom_order, ['a', 'b']);
  // freq_desc with custom_order — custom_order is irrelevant, drop it
  const r2 = variants.normalizeRecipe({ sort_mode: 'freq_desc', custom_order: ['a', 'b'] });
  assert.equal(r2.custom_order, undefined);
});

test('createVariant: variant sort overrides source column sort_mode', () => {
  // Source has custom_order via meta.processing; variant requests alpha.
  const col = buildSortFixtureCol();
  col.meta = { processing: { sort_mode: 'custom', custom_order: ['c', 'a', 'b'] } };
  const variant = variants.createVariant(col, {
    sourceVarIndex: 0,
    sort_mode: 'custom',
    custom_order: ['b', 'c', 'a']
  });
  // Variant's custom_order wins over source's
  assert.deepEqual(variant.col_values.labels, ['b', 'c', 'a']);
});

test('createVariant: sort_mode combined with merges respects merge labels', () => {
  // income-style scenario: merge then sort the merged labels by custom_order.
  const col = factors.makeColumn(
    ['high','low','middle','high','low','middle','high','low','middle','low'],
    { col_type: 'q', includeBaseVariant: true }
  );
  col.col_hash = 'h_income';
  col.meta = {
    replacements: [{ from: 'high', to: 'High' }, { from: 'low', to: 'Low' }, { from: 'middle', to: 'Middle' }],
    processing: { sort_mode: 'custom', custom_order: ['Low', 'Middle', 'High'] }
  };
  const variant = variants.createVariant(col, {
    sourceVarIndex: 0,
    merges: [{ label: 'Low/Middle', levels: ['Low', 'Middle'] }],
    sort_mode: 'custom',
    custom_order: ['High', 'Low/Middle']
  });
  // Custom variant order overrides the natural ['Low/Middle', 'High'] from merge tracking.
  assert.deepEqual(variant.col_values.labels, ['High', 'Low/Middle']);
});

test('VARIANT_TEMPLATES.q exposes sort_levels (not sort_frequency)', () => {
  const q = variants.VARIANT_TEMPLATES.q;
  const ids = q.map((t) => t.id);
  assert.ok(ids.includes('sort_levels'));
  assert.equal(ids.includes('sort_frequency'), false);
  const sortTpl = q.find((t) => t.id === 'sort_levels');
  assert.deepEqual(sortTpl.options, ['sort_mode', 'custom_order']);
});

test('TRANSFORM_ORDER: sort_frequency replaced by sort_levels', () => {
  assert.ok(variants.TRANSFORM_ORDER.includes('sort_levels'));
  assert.equal(variants.TRANSFORM_ORDER.includes('sort_frequency'), false);
});

test('OPERATION_DEFAULTS exposes sort_mode and custom_order', () => {
  assert.equal(variants.OPERATION_DEFAULTS.sort_mode, 'freq_desc');
  assert.deepEqual(variants.OPERATION_DEFAULTS.custom_order, []);
  // sortByFrequency kept for legacy
  assert.equal(variants.OPERATION_DEFAULTS.sortByFrequency, true);
});

// ---------------------------------------------------------------------------
// removeVariantAt — cascade-delete with re-indexing of preserved downstream
// ---------------------------------------------------------------------------

function buildRemovalScenarioDb() {
  // base column: 'n' with values 1..10
  const col = factors.makeColumn(
    ['1','2','3','4','5','6','7','8','9','10'],
    { col_type: 'n', var_label: 'Score', includeBaseVariant: true }
  );
  col.col_hash = 'h_score';
  col.col_label = 'Score';
  col.col_name = 'score';
  return { database: { columns: [col] }, col };
}

test('removeVariantAt: leaf variant with no dependents is removed cleanly', () => {
  const { database, col } = buildRemovalScenarioDb();
  // v1 = cut into [0, 5, 10] (depends on base)
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));

  const { warnings } = driver.removeVariantAt(database, 'h_score', 1);
  assert.equal(warnings.length, 0);
  // The lone pointer left behind is dropped too: it only ever resolved to the base column, and
  // an empty col_vars is the state a freshly imported column is in. addVariant re-seeds it.
  assert.equal(col.col_vars.length, 0);
});

test('removeVariantAt: cascade removes direct dependent + warning per cascade', () => {
  const { database, col } = buildRemovalScenarioDb();
  // v1: cut, v2: search_replace based on v1
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1 (cut)', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v2 (relabel)', kind: 'search_replace', sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'Low' }, { from: '(5, 10]', to: 'High' }]
  }));

  const { warnings } = driver.removeVariantAt(database, 'h_score', 1);
  assert.equal(col.col_vars.length, 0); // both removed, and the leftover pointer with them
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /v2 \(relabel\)/);
  assert.match(warnings[0], /cascade/i);
});

test('removeVariantAt: deep chain v1 -> v2 -> v3 all cascade when v1 removed', () => {
  const { database, col } = buildRemovalScenarioDb();
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v2', kind: 'search_replace', sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'Low' }]
  }));
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v3', kind: 'search_replace', sourceVarIndex: 2,
    replacements: [{ from: 'Low', to: 'L' }]
  }));

  const { warnings } = driver.removeVariantAt(database, 'h_score', 1);
  // A cascade can land on the single-pointer state too — the cleanup is gated on the RESULT.
  assert.equal(col.col_vars.length, 0);
  assert.equal(warnings.length, 2); // v2 + v3
  const joined = warnings.join('\n');
  assert.match(joined, /v2/);
  assert.match(joined, /v3/);
});

test('removeVariantAt: non-dependent sibling is preserved with shifted index', () => {
  const { database, col } = buildRemovalScenarioDb();
  // v1: cut (depends on base)
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  // v2: search_replace depends on v1
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v2', kind: 'search_replace', sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'Low' }]
  }));
  // v3: cut depending on base directly (sibling of v1)
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v3', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 3, 10], includeLowest: true, right: true }
  }));

  const { warnings } = driver.removeVariantAt(database, 'h_score', 1);
  // base + v3 remain (v1 + v2 removed)
  assert.equal(col.col_vars.length, 2);
  assert.equal(col.col_vars[1].var_label, 'v3');
  // v3's recipe now has sourceVarIndex remapped from 0 → 0 (base unchanged) — verify it's still 0
  assert.equal(col.col_vars[1].meta.recipe.sourceVarIndex, 0);
  // Only one cascade warning (v2)
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /v2/);
});

test('removeVariantAt: branching dependents — A→B, A→C — both cascade when A removed', () => {
  const { database, col } = buildRemovalScenarioDb();
  // A: cut
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'A', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  // B: derived from A
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'B', kind: 'search_replace', sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'Low' }]
  }));
  // C: also derived from A
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'C', kind: 'search_replace', sourceVarIndex: 1,
    replacements: [{ from: '(5, 10]', to: 'High' }]
  }));

  const { warnings } = driver.removeVariantAt(database, 'h_score', 1);
  assert.equal(col.col_vars.length, 0);
  assert.equal(warnings.length, 2);
});

test('removeVariantAt: variant without recipe downstream is silently kept (no warning)', () => {
  const { database, col } = buildRemovalScenarioDb();
  // v1: cut (depends on base)
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  // v2: another cut, then we strip its recipe so it can't be replayed
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v2', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 3, 10], includeLowest: true, right: true }
  }));
  delete col.col_vars[2].meta.recipe;

  // Remove v1 (index 1). v2 has no recipe → can't be checked as dependent → preserved.
  const { warnings } = driver.removeVariantAt(database, 'h_score', 1);
  assert.equal(col.col_vars.length, 2);          // base + v2 (kept as-is)
  assert.equal(col.col_vars[1].var_label, 'v2');
  assert.equal(warnings.length, 0);              // silent — no warning for recipe-less preservation
});

test('removeVariantAt: warnings translate via core/i18n (pt_br)', () => {
  const { database, col } = buildRemovalScenarioDb();
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v2', kind: 'search_replace', sourceVarIndex: 1,
    replacements: [{ from: '[0, 5]', to: 'Low' }]
  }));

  const { warnings } = driver.removeVariantAt(database, 'h_score', 1, { lang: 'pt_br' });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /removida \(cascade\)/);
  assert.match(warnings[0], /v2/);
});

test('removeVariantAt: rejects removeIndex 0 (base not removable)', () => {
  const { database } = buildRemovalScenarioDb();
  assert.throws(
    () => driver.removeVariantAt(database, 'h_score', 0),
    /base variant is not removable/
  );
});

test('removeVariantAt: rejects removeIndex out of bounds', () => {
  const { database } = buildRemovalScenarioDb();
  assert.throws(
    () => driver.removeVariantAt(database, 'h_score', 99),
    /out of bounds/
  );
});

test('removeVariantAt: rejects unknown colHash', () => {
  const { database } = buildRemovalScenarioDb();
  assert.throws(
    () => driver.removeVariantAt(database, 'NO_SUCH', 1),
    /not found/
  );
});

// ---------------------------------------------------------------------------
// Source resolution — delegated to factors.resolveVariable
// ---------------------------------------------------------------------------

// Column 'sexo' with a pointer-style col_vars[0] and one derived variant m/f → M/F.
const makeSourceCol = () => {
  const col = factors.makeColumn(["m", "f", "m"], { col_type: "q", col_sep: "", includeBaseVariant: true });
  col.col_hash = "h_sexo";
  col.col_label = "sexo";
  col.meta = { replacements: [], processing: {} };
  col.col_vars.push(variants.createVariant(col, {
    kind: "search_replace", var_label: "V1",
    replacements: [{ search: "m", replace: "M" }, { search: "f", replace: "F" }]
  }));
  return col;
};

test("createVariant: sourceVarIndex works as a string, as the UI sends it", () => {
  const col = makeSourceCol();
  const cfg = { kind: "search_replace", var_label: "X", replacements: [{ search: "M", replace: "1" }] };
  const fromNumber = variants.createVariant(col, { ...cfg, sourceVarIndex: 1 });
  const fromString = variants.createVariant(col, { ...cfg, sourceVarIndex: "1" });
  assert.deepEqual(factors.decodeColumn(fromString), factors.decodeColumn(fromNumber));
  assert.deepEqual(factors.decodeColumn(fromString), ["1", "F", "1"]);
  assert.equal(fromString.meta.source_var_index, 1, "the coerced index is what gets stored");
});

test("createVariant: an unusable sourceVarIndex falls back to the base column and records it", () => {
  // meta.source_var_index feeds snapshots' upstream chain, so it must name the source actually
  // used rather than echo back an index that points at nothing.
  const col = makeSourceCol();
  const cfg = { kind: "search_replace", var_label: "Y", replacements: [] };
  [99, -1, "", null, "abc"].forEach(sourceVarIndex => {
    const v = variants.createVariant(col, { ...cfg, sourceVarIndex });
    assert.equal(v.meta.source_var_index, null, `${JSON.stringify(sourceVarIndex)} → base column`);
    assert.deepEqual(factors.decodeColumn(v), ["m", "f", "m"], "base column values");
  });
});

test("createVariant: a pointer-style source applies its own processing on top of the column's", () => {
  const col = makeSourceCol();
  col.meta = { replacements: [{ from: "m", to: "MASC" }], processing: {} };
  col.col_vars[0].meta = { kind: "original", processing: { excluded_values: ["f"] } };
  const v = variants.createVariant(col, { kind: "search_replace", var_label: "Z", sourceVarIndex: 0, replacements: [] });
  const seen = factors.decodeColumn(v).map(x => x ?? "");
  assert.deepEqual(seen, ["MASC", "", "MASC"], "column's replacement ran, then the variant's exclusion");
});

test("createVariant: a derived source is read as stored, never re-resolved through the column", () => {
  // The derived variant was built from the resolved source, so re-applying the column's
  // replacements would apply them twice.
  const col = factors.makeColumn(["a", "b", "c"], { col_type: "q", col_sep: "", includeBaseVariant: true });
  col.col_hash = "h_y";
  col.col_label = "Y";
  col.meta = { replacements: [{ from: "a", to: "b" }, { from: "b", to: "c" }], processing: {} };
  col.col_vars.push(variants.createVariant(col, {
    kind: "search_replace", var_label: "V1", replacements: [{ search: "c", replace: "Z" }]
  }));
  assert.deepEqual(factors.decodeColumn(col.col_vars[1]), ["b", "Z", "Z"], "built from the resolved source");
  const downstream = variants.createVariant(col, {
    kind: "search_replace", var_label: "V2", sourceVarIndex: 1, replacements: [{ search: "Z", replace: "!" }]
  });
  assert.deepEqual(factors.decodeColumn(downstream), ["b", "!", "!"], "'b' is not re-mapped to 'c'");
});

test('removeVariantAt: a non-pointer variant at index 0 is never dropped', () => {
  // The cleanup is gated on isPointerVariant, not on position. A variant sitting at index 0 that
  // carries its own col_values (or its own replacements/processing) holds data the base column
  // does not, so removing it would destroy work the user cannot recover.
  const { database, col } = buildRemovalScenarioDb();
  col.col_vars[0] = {
    var_label: 'Score (rounded)', col_type: 'n', col_sep: '',
    col_values: { col_compact: false, labels: null, codes: null, raw_values: ['1','2','3','4','5','6','7','8','9','10'] },
    meta: {}
  };
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));

  driver.removeVariantAt(database, 'h_score', 1);
  assert.equal(col.col_vars.length, 1);
  assert.equal(col.col_vars[0].var_label, 'Score (rounded)');

  // Same protection for a pointer that grew its own processing: it inherits the column's
  // replacements but adds rules on top, so its values genuinely differ from the base.
  const second = buildRemovalScenarioDb();
  second.col.col_vars[0] = { var_label: 'Score', meta: { kind: 'original', processing: { trim: true } } };
  second.col.col_vars.push(driver.createVariant(second.col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  driver.removeVariantAt(second.database, 'h_score', 1);
  assert.equal(second.col.col_vars.length, 1);
});

test('removeVariantAt: emptying col_vars leaves the column fully usable', () => {
  const { database, col } = buildRemovalScenarioDb();
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  driver.removeVariantAt(database, 'h_score', 1);
  assert.equal(col.col_vars.length, 0);

  // The base column still resolves, including through a now-dangling index 0 signature.
  assert.deepEqual(factors.resolveVariable(database, 'h_score', null).values,
    ['1','2','3','4','5','6','7','8','9','10']);
  const dangling = factors.resolveVariable(database, 'h_score', 0);
  assert.equal(dangling.varIndex, null);
  assert.deepEqual(dangling.values, ['1','2','3','4','5','6','7','8','9','10']);

  // addVariant re-seeds the pointer, so the next variant lands at index 1 as before.
  driver.addVariant(database, 'h_score', driver.createVariant(col, {
    var_label: 'v2', kind: 'cut_intervals', sourceVarIndex: 0,
    cut: { breaks: [0, 5, 10], includeLowest: true, right: true }
  }));
  assert.equal(col.col_vars.length, 2);
  assert.equal(col.col_vars[1].var_label, 'v2');
});

// ---------------------------------------------------------------------------
// Recipe sanitisation — level references that no longer resolve are pruned silently.
// Recipes live in meta.recipe and are REPLAYED by removeVariantAt, so an orphan left
// behind by an upstream edit would re-run on every downstream edit forever.
// ---------------------------------------------------------------------------

const sanitizeCol = (values = ['a', 'b', 'a', 'c', 'b']) => {
  const col = factors.makeColumn(values, { col_type: 'q', var_label: 'X', includeBaseVariant: true });
  col.col_hash = 'h_san';
  col.col_label = 'X';
  return col;
};
const decodeVariant = (v) => factors.decodeColValues(v.col_values, v.col_type, v.col_sep);

test('createVariant: orphaned level references are pruned out of meta.recipe', () => {
  const intact = ['a', 'b', 'a', 'c', 'b'];
  // custom_order is deliberately absent here — see the self-healing test below.
  const cases = [
    ['merges', { merges: [{ label: 'A_B', levels: ['A', 'B'] }] }, undefined],
    ['replacements', { replacements: [{ from: 'zzz', to: 'Q' }] }, undefined]
  ];
  for (const [key, recipe] of cases) {
    const v = variants.createVariant(sanitizeCol(), { var_label: 'V', sourceVarIndex: 0, ...recipe });
    assert.equal(v.meta.recipe[key], undefined, key);
    // Pruning a reference that matched nothing cannot change the output.
    assert.deepEqual(decodeVariant(v), intact, key);
  }
});

test('createVariant: a partially orphaned merge keeps its surviving levels', () => {
  const v = variants.createVariant(sanitizeCol(),
    { var_label: 'V', sourceVarIndex: 0, merges: [{ label: 'aZ', levels: ['a', 'Z'] }] });
  assert.deepEqual(v.meta.recipe.merges, [{ label: 'aZ', levels: ['a'] }]);
  // The group survives because it still renames 'a' — dropping it would change the result.
  assert.deepEqual(decodeVariant(v), ['aZ', 'b', 'aZ', 'c', 'b']);
});

test('createVariant: a fully orphaned subset stops nulling the column', () => {
  // The one place sanitising changes the OUTPUT, deliberately: keeping levels that no longer
  // exist nulls every row, while an empty subset is the no-op the template is born in.
  const v = variants.createVariant(sanitizeCol(),
    { var_label: 'V', sourceVarIndex: 0, subsetLevels: ['A', 'B'] });
  assert.deepEqual(v.meta.recipe.subsetLevels, []);
  assert.deepEqual(decodeVariant(v), ['a', 'b', 'a', 'c', 'b']);

  // Partially orphaned: the surviving level still filters, exactly as before.
  const partial = variants.createVariant(sanitizeCol(),
    { var_label: 'V', sourceVarIndex: 0, subsetLevels: ['a', 'Z'] });
  assert.deepEqual(partial.meta.recipe.subsetLevels, ['a']);
  assert.deepEqual(decodeVariant(partial), ['a', null, 'a', null, null]);
});

test('createVariant: pruning is measured against the pipeline, not the source column', () => {
  // 'A' does not exist in the source — it is CREATED by the upstream replacement. Pruning against
  // the source column would wrongly delete the merge that depends on it.
  const v = variants.createVariant(sanitizeCol(), {
    var_label: 'V', sourceVarIndex: 0,
    replacements: [{ from: 'a', to: 'A' }],
    merges: [{ label: 'Ab', levels: ['A', 'b'] }]
  });
  assert.deepEqual(v.meta.recipe.merges, [{ label: 'Ab', levels: ['A', 'b'] }]);
  assert.deepEqual(decodeVariant(v), ['Ab', 'Ab', 'Ab', 'c', 'Ab']);
});

test('createVariant: a healthy recipe is left untouched and the caller config is not mutated', () => {
  const config = {
    var_label: 'V', sourceVarIndex: 0,
    replacements: [{ from: 'a', to: 'A' }],
    merges: [{ label: 'Ab', levels: ['A', 'b'] }]
  };
  const before = JSON.stringify(config);
  const v = variants.createVariant(sanitizeCol(), config);
  assert.equal(JSON.stringify(config), before, 'caller config must not be mutated');
  assert.deepEqual(v.meta.recipe.replacements, [{ from: 'a', to: 'A' }]);
});

test('replaceVariantAt: editing an upstream variant prunes the dependents it orphans', () => {
  // The real staleness path. v2 merges 'A', a level v1 creates. Editing v1 so it produces 'Z'
  // instead leaves v2 pointing at a level nobody makes any more; replaceVariantAt replays v2 from
  // its stored recipe, and that recipe must come back pruned rather than carrying the orphan
  // forward into every later edit.
  const col = sanitizeCol();
  const database = { columns: [col] };
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v1', kind: 'search_replace', sourceVarIndex: 0, replacements: [{ from: 'a', to: 'A' }]
  }));
  col.col_vars.push(driver.createVariant(col, {
    var_label: 'v2', kind: 'merge_levels', sourceVarIndex: 1, merges: [{ label: 'Ab', levels: ['A', 'b'] }]
  }));
  assert.deepEqual(col.col_vars[2].meta.recipe.merges, [{ label: 'Ab', levels: ['A', 'b'] }]);

  const editedV1 = driver.createVariant(col, {
    var_label: 'v1', kind: 'search_replace', sourceVarIndex: 0, replacements: [{ from: 'a', to: 'Z' }]
  });
  driver.replaceVariantAt(database, 'h_san', 1, editedV1);

  // 'A' is gone from the chain, so only 'b' survives in the merge — and the STORED recipe says so.
  assert.deepEqual(col.col_vars[2].meta.recipe.merges, [{ label: 'Ab', levels: ['b'] }]);
  assert.deepEqual(decodeVariant(col.col_vars[2]), ['Z', 'Ab', 'Z', 'c', 'Ab']);
});

test('createVariant: blank cut labels fall through to the generated interval names', () => {
  // The "toggle custom labels" UI seeds one input per interval, so every untouched slot arrives
  // as "". Treating that as a real label made the interval's assigned value empty too — blanking
  // the whole column and tripping the outside-the-breaks counter, which reads label truthiness.
  const col = factors.makeColumn(['10', '30', '50', '70', '90'],
    { col_type: 'n', var_label: 'X', includeBaseVariant: true });
  col.col_hash = 'h_labels';
  const cut = { breaks: [0, 50, 100], includeLowest: true, right: true };
  const build = (labels) => variants.createVariant(col,
    { var_label: 'V', sourceVarIndex: 0, cut: { ...cut, labels } });
  const decode = (v) => factors.decodeColValues(v.col_values, v.col_type, v.col_sep);

  const auto = decode(build(undefined));
  assert.deepEqual(decode(build(['', ''])), auto, 'all-blank must match having no labels at all');
  assert.deepEqual(decode(build(['  ', '  '])), auto, 'whitespace counts as blank');
  assert.deepEqual(build(['', '']).meta.warnings, [], 'and must not claim values fell outside');

  // Half-filled: the named interval wins, the blank one keeps its generated name.
  assert.deepEqual(decode(build(['baixo', ''])),
    ['baixo', 'baixo', 'baixo', '(50, 100]', '(50, 100]']);
  // Fully named still overrides both.
  assert.deepEqual(decode(build(['baixo', 'alto'])),
    ['baixo', 'baixo', 'baixo', 'alto', 'alto']);
});

test('createVariant: custom_order is preserved, not pruned, so the ordering self-heals', () => {
  // custom_order is an ordering PREFERENCE, not a data reference. sortLabels already filters it
  // against the levels that exist, so a stale entry is inert — and keeping it means a level that
  // comes back upstream reclaims its place instead of being appended at the end.
  const col = () => {
    const c = factors.makeColumn(['a', 'b', 'c', 'a', 'b'],
      { col_type: 'q', var_label: 'X', includeBaseVariant: true });
    c.col_hash = 'h_order';
    return c;
  };
  const order = ['c', 'b', 'a'];
  const run = (subsetLevels) => variants.createVariant(col(),
    { var_label: 'V', sourceVarIndex: 0, sort_mode: 'custom', custom_order: order, subsetLevels });

  // Narrowing the data must not rewrite the stored preference.
  const narrowed = run(['a']);
  assert.deepEqual(narrowed.col_values.labels, ['a']);
  assert.deepEqual(narrowed.meta.recipe.custom_order, order, 'the preference survives intact');

  // Re-adding a level restores its position instead of appending it.
  assert.deepEqual(run(['a', 'b']).col_values.labels, ['b', 'a']);
  assert.deepEqual(run(['a', 'b', 'c']).col_values.labels, ['c', 'b', 'a']);

  // A level nobody ordered (created by a merge) lands after the ones that were ordered.
  const merged = variants.createVariant(col(), {
    var_label: 'V', sourceVarIndex: 0, sort_mode: 'custom', custom_order: order,
    merges: [{ label: 'A_B', levels: ['a', 'b'] }]
  });
  assert.deepEqual(merged.col_values.labels, ['c', 'A_B']);
  assert.deepEqual(merged.meta.recipe.custom_order, order);
});

// ---------------------------------------------------------------------------
// ordinal_scores — an ordinal q column analysed as numbers
// ---------------------------------------------------------------------------

const likertCol = () => {
  const col = factors.makeColumn(
    ['discordo', 'discordo totalmente', 'neutro', 'concordo', 'concordo totalmente', 'neutro', 'concordo', 'discordo'],
    { col_type: 'q', var_label: 'Satisfação', includeBaseVariant: true }
  );
  col.col_hash = 'h_likert';
  col.col_label = 'Satisfação';
  return col;
};
const LIKERT_SCORES = [
  { level: 'discordo totalmente', score: 1 }, { level: 'discordo', score: 2 },
  { level: 'neutro', score: 3 }, { level: 'concordo', score: 4 },
  { level: 'concordo totalmente', score: 5 }
];
const decodeVar = (v) => factors.decodeColValues(v.col_values, v.col_type, v.col_sep);
const buildScored = (config) => variants.createVariant(likertCol(), { var_label: 'V', sourceVarIndex: 0, ...config });

test('createVariant: ordinal scores turn a q column into a numeric one', () => {
  const v = buildScored({ scores: LIKERT_SCORES });
  assert.equal(v.col_type, 'n');
  assert.equal(v.col_sep, '');
  assert.deepEqual(decodeVar(v), ['2', '1', '3', '4', '5', '3', '4', '2']);
  assert.deepEqual(v.meta.recipe.scores, LIKERT_SCORES);
});

test('createVariant: ordinal scores are interchangeable with replacements + forceNumeric', () => {
  // The operation is composed from those two rather than reimplementing the mapping; this is the
  // assertion that keeps the composition honest if either half is ever changed.
  const viaScores = buildScored({ scores: LIKERT_SCORES });
  const viaManual = buildScored({
    replacements: LIKERT_SCORES.map((s) => ({ from: s.level, to: String(s.score) })),
    forceNumeric: true
  });
  assert.deepEqual(decodeVar(viaScores), decodeVar(viaManual));
  assert.equal(viaScores.col_type, viaManual.col_type);
});

test('createVariant: a level left unscored becomes missing and is reported', () => {
  const v = buildScored({ scores: LIKERT_SCORES.filter((s) => s.level !== 'neutro') });
  assert.deepEqual(decodeVar(v), ['2', '1', null, '4', '5', null, '4', '2']);
  assert.ok(v.meta.warnings.some((w) => /removed rows|linhas removidas/i.test(w)),
    'the unscored rows must be named, not dropped in silence');
});

test('createVariant: ordinal scores run after the level-shaping steps and before coercion', () => {
  // After subset only the kept levels remain, so those are the ones the scores name.
  const subset = buildScored({ subsetLevels: ['neutro', 'concordo'], scores: LIKERT_SCORES });
  assert.deepEqual(decodeVar(subset), [null, null, '3', '4', null, '3', '4', null]);

  // Enabling forceNumeric on top must not null the column: the values are already numeric by then.
  assert.deepEqual(
    decodeVar(buildScored({ scores: LIKERT_SCORES, forceNumeric: true })),
    decodeVar(buildScored({ scores: LIKERT_SCORES }))
  );
});

test('createVariant: a score for a level an upstream merge removed stays put and reapplies', () => {
  // Same treatment as custom_order: the entry matches nothing while the level is gone, so it is
  // inert — and keeping it means undoing the merge restores the scale instead of losing it.
  const merged = buildScored({
    merges: [{ label: 'discorda', levels: ['discordo', 'discordo totalmente'] }],
    scores: LIKERT_SCORES
  });
  assert.deepEqual(merged.meta.recipe.scores, LIKERT_SCORES, 'nothing is pruned');
  // 'discorda' has no score, so those rows drop; the untouched levels keep theirs.
  assert.deepEqual(decodeVar(merged), [null, null, '3', '4', '5', '3', '4', null]);

  // Undo the merge and the full scale is back, no re-entry needed.
  assert.deepEqual(decodeVar(buildScored({ scores: merged.meta.recipe.scores })),
    ['2', '1', '3', '4', '5', '3', '4', '2']);
});

test('normalizeRecipe: score entries are canonicalised and invalid ones dropped', () => {
  const recipe = variants.normalizeRecipe({
    scores: [
      { level: '  neutro  ', score: '3' },      // trimmed, numeric string coerced
      { level: 'concordo', score: 4 },
      { level: '', score: 9 },                   // no level
      { level: 'discordo', score: 'abc' },       // unparseable score
      null
    ]
  });
  assert.deepEqual(recipe.scores, [{ level: 'neutro', score: 3 }, { level: 'concordo', score: 4 }]);
  // An entirely invalid list leaves no key behind.
  assert.equal(variants.normalizeRecipe({ scores: [{ level: '', score: 1 }] }).scores, undefined);
});

test('createVariant: an unscored ordinal_scores operation leaves the column alone', () => {
  // The state a freshly enabled panel is in. Converting a column of words to numbers with nothing
  // mapped blanks every row, so the empty list has to be a no-op like every other operation's
  // default — otherwise enabling the panel destroys the data before the user types anything.
  const base = decodeVar(variants.createVariant(likertCol(), { var_label: 'V', sourceVarIndex: 0 }));

  for (const scores of [[], [{ level: '', score: 1 }], [{ level: 'neutro', score: 'abc' }], [null]]) {
    const v = buildScored({ scores });
    assert.equal(v.col_type, 'q', JSON.stringify(scores));
    assert.deepEqual(decodeVar(v), base, JSON.stringify(scores));
    assert.deepEqual(v.meta.warnings, [], 'and nothing to warn about yet');
  }

  // One usable entry is enough to convert; the rest of the levels then go missing as documented.
  const partial = buildScored({ scores: [{ level: 'neutro', score: 3 }] });
  assert.equal(partial.col_type, 'n');
});

test("transform output is trimmed to significant digits, never at the cost of a value", () => {
  // Variants are stored as text in Db_data, and a transform emits the full double expansion:
  // Math.log10(41.24) is 17 characters whose last ten are noise. Trimmed by SIGNIFICANT digits,
  // not decimal places — these are data, and the transform sets their scale.
  const N = 300;
  const build = (values, fn) => {
    const col = factors.makeColumn(values, { col_type: 'n', includeBaseVariant: true });
    col.col_hash = 'h';
    const variant = variants.createVariant(col, { transform: { fn } });
    const decoded = factors.decodeColumn({ col_type: 'n', col_sep: '', col_values: variant.col_values });
    return { variant, decoded, present: decoded.filter((v) => v !== '' && v != null) };
  };
  const sigDigits = (s) => String(s).replace('-', '').replace('.', '').replace(/e[-+]?\d+$/i, '')
    .replace(/^0+/, '').replace(/0+$/, '').length;

  // Well-scaled data: trimmed, and every value still distinct.
  const weights = build(Array.from({ length: N }, (_, i) => String(40 + i * 0.31)), 'log10');
  assert.equal(new Set(weights.present).size, N, 'no value merged');
  for (const v of weights.present) assert.ok(sigDigits(v) <= 9, `${v} kept full precision`);
  const rawSize = JSON.stringify(Array.from({ length: N }, (_, i) => String(Math.log10(40 + i * 0.31)))).length;
  assert.ok(JSON.stringify(weights.variant.col_values).length < rawSize * 0.8, 'and it is meaningfully smaller');

  // The cases a fixed-decimal round would have destroyed: log10 of ratios near 1 lands around
  // 1e-4, sqrt of concentrations around 1e-3, and rounding those to 3 decimals collapsed 300
  // values into 14 and into 2. Significant digits are scale-free, so these survive AND shrink —
  // the second half matters, because a decimal-place rule would trip the guard below and fall
  // back to full precision, keeping the values at the cost of the saving.
  for (const [name, values, fn, exact] of [
    ['ratios near 1', Array.from({ length: N }, (_, i) => String(1 + i * 0.0001)), 'log10',
      (i) => Math.log10(1 + i * 0.0001)],
    ['concentrations', Array.from({ length: N }, (_, i) => String(0.00001 + i * 1e-8)), 'sqrt',
      (i) => Math.sqrt(0.00001 + i * 1e-8)]
  ]) {
    const out = build(values, fn);
    assert.equal(new Set(out.present).size, N, `${name}: every value survived`);
    const full = JSON.stringify(Array.from({ length: N }, (_, i) => String(exact(i)))).length;
    assert.ok(JSON.stringify(out.variant.col_values).length < full * 0.85, `${name}: and it shrank`);
  }

  // Relative fidelity is the actual contract, and it is what fixes the digit count: every stored
  // value must sit within 1e-8 of the exact result in relative terms, far below the 4 decimals any
  // reported statistic carries. Asserted rather than assuming a constant, so trimming further
  // cannot pass unnoticed.
  for (const v of weights.present) {
    const i = weights.present.indexOf(v);
    const exact = Math.log10(40 + i * 0.31);
    assert.ok(Math.abs((Number(v) - exact) / exact) < 1e-8, `${v} drifted from ${exact}`);
  }

  // Significant digits are scale-free but not SPREAD-free: squaring values around 1e10 that differ
  // by 1 leaves neighbours far closer than nine digits can separate — 300 values become 7. The
  // collapse is detected and the full-precision column kept rather than silently merged.
  const degenerate = build(Array.from({ length: N }, (_, i) => String(1e10 + i)), 'square');
  assert.equal(new Set(degenerate.present).size, N, 'the guard kept every value');
  assert.ok(degenerate.present.some((v) => sigDigits(v) > 9), 'by falling back to full precision');

  // Rows the transform skips stay empty and still raise their warning.
  const withSkips = build(Array.from({ length: N }, (_, i) => (i % 10 === 0 ? '-5' : String(40 + i * 0.31))), 'log10');
  assert.equal(withSkips.decoded.filter((v) => v === '' || v == null).length, N / 10);
  assert.equal(new Set(withSkips.present).size, N - N / 10);
  assert.match(withSkips.variant.meta.warnings[0], /log10/);

  // Replaying the stored recipe reproduces the same values, so content hashes stay stable.
  const col = factors.makeColumn(Array.from({ length: 20 }, (_, i) => String(40 + i * 0.31)),
    { col_type: 'n', includeBaseVariant: true });
  col.col_hash = 'h';
  const first = variants.createVariant(col, { transform: { fn: 'log10' } });
  const replay = variants.createVariant(col, first.meta.recipe);
  assert.deepEqual(replay.col_values, first.col_values, 'a replay is byte-identical');
});

// ---------------------------------------------------------------------------
// replayAllVariants: variants follow edits made to their column's meta
// ---------------------------------------------------------------------------

function buildAgeDb() {
  const ages = ['19', '50', '51', '45', '75', '71', '65', '24', '71', '22', '49', '74', '20', '31', '37', '34', '38', '66', '55'];
  const col = factors.makeColumn(ages, { col_type: 'n', var_label: 'Idade', includeBaseVariant: true });
  col.col_hash = 'h_age';
  col.col_label = 'Idade';
  col.col_name = 'idade';
  col.col_vars.push(variants.createVariant(col, {
    var_label: 'Faixa etária',
    kind: 'cut_intervals',
    sourceVarIndex: 0,
    cut: { breaks: [19, 40, 50, 70, 100], includeLowest: true, right: true }
  }));
  col.col_vars.push(variants.createVariant(col, {
    var_label: 'Faixa etária resumida',
    kind: 'merge',
    sourceVarIndex: 1,
    merges: [
      { label: 'Até 50', levels: ['[19, 40]', '(40, 50]'] },
      { label: '> 50 anos', levels: ['(50, 70]', '(70, 100]'] }
    ]
  }));
  const database = { columns: [col] };
  snapshots.refreshDatabaseHashes(database);
  return { database };
}

const countOf = (variant, value) =>
  // NA decodes to null; count it under ''.
  factors.decodeColumn(variant).filter((v) => (v ?? '') === value).length;

test("replayAllVariants: a replacement on the column reaches its variant chain", () => {
  const { database } = buildAgeDb();
  const before = database.columns[0];
  assert.equal(countOf(before.col_vars[1], '[19, 40]'), 8);
  assert.equal(countOf(before.col_vars[2], 'Até 50'), 11);
  const hashBefore = before.col_vars[2].var_content_hash;

  // Popup_manage_database's values editor: 19 → 10 (recorded, applied lazily at read time).
  database.columns[0] = factors.recordReplacements(before, ['19'], ['10']);
  const { warnings } = driver.replayAllVariants(database);
  assert.deepEqual(warnings, []);

  const col = database.columns[0];
  assert.equal(countOf(col.col_vars[1], '[19, 40]'), 7);
  assert.equal(countOf(col.col_vars[1], ''), 1);
  assert.equal(countOf(col.col_vars[2], 'Até 50'), 10);
  assert.equal(countOf(col.col_vars[2], ''), 1);
  // Labels survive the replay, and the hashes follow the new values.
  assert.equal(col.col_vars[1].var_label, 'Faixa etária');
  assert.equal(col.col_vars[2].var_label, 'Faixa etária resumida');
  assert.notEqual(col.col_vars[2].var_content_hash, hashBefore);
});

test("replayAllVariants: an up-to-date database comes back identical", () => {
  const { database } = buildAgeDb();
  const before = JSON.stringify(database);
  driver.replayAllVariants(database);
  assert.equal(JSON.stringify(database), before);
});

test("replayAllVariants: a variant without recipe is kept, with a warning", () => {
  const { database } = buildAgeDb();
  delete database.columns[0].col_vars[1].meta.recipe;
  const kept = database.columns[0].col_vars[1];
  const { warnings } = driver.replayAllVariants(database);
  assert.equal(database.columns[0].col_vars[1], kept);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Faixa etária/);
});

test("replayAllVariants: a variant's own replacements and processing carry over", () => {
  const { database } = buildAgeDb();
  const v2 = database.columns[0].col_vars[2];
  v2.meta.replacements = [{ from: 'Até 50', to: 'Jovem' }];
  v2.meta.processing = { sort_mode: 'alpha' };
  driver.replayAllVariants(database);
  const replayed = database.columns[0].col_vars[2];
  assert.deepEqual(replayed.meta.replacements, [{ from: 'Até 50', to: 'Jovem' }]);
  assert.deepEqual(replayed.meta.processing, { sort_mode: 'alpha' });
});

test("replayAllVariants: tolerates missing or variant-less columns", () => {
  assert.deepEqual(driver.replayAllVariants(null), { warnings: [] });
  const db = { columns: [factors.makeColumn(['a', 'b'], { col_type: 'q' })] };
  assert.deepEqual(driver.replayAllVariants(db), { warnings: [] });
});

test("replaceVariantAt: downstream variants keep their own replacements and processing", () => {
  const { database } = buildAgeDb();
  const v2 = database.columns[0].col_vars[2];
  v2.meta.replacements = [{ from: 'Até 50', to: 'Jovem' }];
  v2.meta.processing = { sort_mode: 'alpha' };
  const col = database.columns[0];
  const newV1 = variants.createVariant(col, {
    var_label: 'Faixa etária',
    kind: 'cut_intervals',
    sourceVarIndex: 0,
    cut: { breaks: [10, 40, 50, 70, 100], includeLowest: true, right: true }
  });
  driver.replaceVariantAt(database, 'h_age', 1, newV1);
  const replayed = database.columns[0].col_vars[2];
  assert.deepEqual(replayed.meta.replacements, [{ from: 'Até 50', to: 'Jovem' }]);
  assert.deepEqual(replayed.meta.processing, { sort_mode: 'alpha' });
});

test("removeVariantAt: surviving variants keep their own replacements and processing", () => {
  const { database } = buildAgeDb();
  const col = database.columns[0];
  const v3 = variants.createVariant(col, {
    var_label: 'Idade (texto)',
    kind: 'search_replace',
    sourceVarIndex: 0,
    replacements: [{ from: '19', to: 'dezenove' }]
  });
  v3.meta.processing = { sort_mode: 'alpha' };
  col.col_vars.push(v3);
  // Removing v1 cascades v2 (sourced from v1); v3 is sourced from the column and survives.
  driver.removeVariantAt(database, 'h_age', 1);
  const survivor = database.columns[0].col_vars[1];
  assert.equal(survivor.var_label, 'Idade (texto)');
  assert.deepEqual(survivor.meta.processing, { sort_mode: 'alpha' });
});

import test from "node:test";
import assert from "node:assert/strict";
import { trimPunctuation } from "../string_utils.js";
import factors from "../json/factors.js";

// ---------------------------------------------------------------------------
// What it is for
// ---------------------------------------------------------------------------

test("trailing punctuation a header picked up is removed", () => {
  assert.equal(trimPunctuation("Você sente dor?"), "Você sente dor");
  assert.equal(trimPunctuation("Data da alta:"), "Data da alta");
  assert.equal(trimPunctuation("Comorbidades..."), "Comorbidades");
  assert.equal(trimPunctuation("Sexo  "), "Sexo");
  assert.equal(trimPunctuation("Escore ; "), "Escore");
});

test("a label with nothing to trim is returned as it is", () => {
  assert.equal(trimPunctuation("Sexo"), "Sexo");
  assert.equal(trimPunctuation(""), "");
  assert.equal(trimPunctuation("   "), "");
});

test("a non-string is an empty label, not a crash", () => {
  for (const value of [null, undefined, 42, {}, []]) assert.equal(trimPunctuation(value), "");
});

// ---------------------------------------------------------------------------
// The bug: `\p{P}` includes Pe, "close punctuation"
// ---------------------------------------------------------------------------

test("a bracket that closes something is kept", () => {
  // The old implementation was `label.replace(/[\s\p{P}]+$/u, "")`, and every unit and instrument
  // code lost its bracket at import.
  assert.equal(trimPunctuation("Peso (kg)"), "Peso (kg)");
  assert.equal(trimPunctuation("Desfecho (Fix spelling)"), "Desfecho (Fix spelling)");
  assert.equal(trimPunctuation("Comorbidades [lista]"), "Comorbidades [lista]");
  assert.equal(trimPunctuation("Config {a}"), "Config {a}");
  assert.equal(trimPunctuation("(Desfecho)"), "(Desfecho)");
});

test("punctuation AFTER a matched bracket still goes", () => {
  // The two rules have to compose, or a questionnaire item keeps its question mark.
  assert.equal(trimPunctuation("Já notou inchaço (SHFS)?"), "Já notou inchaço (SHFS)");
  assert.equal(trimPunctuation("Escore (PHQ-9) ..."), "Escore (PHQ-9)");
  assert.equal(trimPunctuation("Peso (kg):"), "Peso (kg)");
});

test("an UNMATCHED closer is still stray punctuation, and still goes", () => {
  assert.equal(trimPunctuation("Desfecho)"), "Desfecho");
  assert.equal(trimPunctuation("Desfecho]"), "Desfecho");
  // One of two closers is matched; the other is not. Only the spare one is removed.
  assert.equal(trimPunctuation("Nota (1))"), "Nota (1)");
});

test("nesting is counted, not merely detected", () => {
  assert.equal(trimPunctuation("Desfecho (a) (b)"), "Desfecho (a) (b)");
  assert.equal(trimPunctuation("Escore ((x))"), "Escore ((x))");
  // An opener that was already closed does not vouch for a later spare closer.
  assert.equal(trimPunctuation("Escore (x))"), "Escore (x)");
});

test("a bracket kept here is not a bracket kept anywhere: quotes are not paired", () => {
  // Deliberate scope. A header's quotes are not reliably balanced, and a wrong guess there would
  // keep a stray quote in every label instead of dropping one bracket in a few.
  assert.equal(trimPunctuation('Peso em "kg"'), 'Peso em "kg');
});

// ---------------------------------------------------------------------------
// Through the one caller
// ---------------------------------------------------------------------------

test("parseColumns imports a bracketed header whole", () => {
  // This is where it was seen: the label the report prints comes from here, and by the time anything
  // downstream tried to preserve "(SHFS)" the bracket had been gone since import.
  const data = JSON.stringify([
    { "Peso (kg)": "70", "Já notou inchaço (SHFS)?": "sim", "Data da alta:": "2024-01-01" }
  ]);
  const db = factors.parseColumns(data, ["h1", "h2", "h3"], "f.csv", 0);
  assert.deepEqual(db.columns.map((c) => c.col_label), [
    "Peso (kg)", "Já notou inchaço (SHFS)", "Data da alta"
  ]);
  // The header itself is never touched — only the label is trimmed.
  assert.deepEqual(db.columns.map((c) => c.col_name), [
    "Peso (kg)", "Já notou inchaço (SHFS)?", "Data da alta:"
  ]);
});

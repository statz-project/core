import test from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import * as docxLib from "docx";
import { Statz } from "../index.js";
import docxWriter from "../json/docx.js";
import exporters from "../json/exporters.js";
import report from "../json/report.js";
import { translate } from "../i18n/index.js";
import { parseFixture } from "../scripts/dev/load-fixture.mjs";
import statistics from "./helpers/stdlib_stats.mjs";
import jStat from "jstat";
import * as simpleStatistics from "simple-statistics";

globalThis.Statz = Statz;
Statz.stdlibStats = statistics;
Statz.jStat = jStat;
Statz.simpleStatistics = simpleStatistics;

// ---------------------------------------------------------------------------
// Reading the produced file. A .docx is a zip; asserting on its bytes would say nothing, and
// asserting on the objects we built would only prove we built what we built. This reads back what
// Word will read: the entries of the archive and the XML inside them.
// ---------------------------------------------------------------------------

function readZip(buffer) {
  const buf = Buffer.from(buffer);
  // Locate the end-of-central-directory record, then walk the central directory: its sizes are
  // reliable, where a local header's may be deferred to a data descriptor.
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert.ok(eocd >= 0, "no end-of-central-directory record: not a zip");
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);

  const entries = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(offset), 0x02014b50, "central directory entry expected");
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLength = buf.readUInt16LE(offset + 28);
    const extraLength = buf.readUInt16LE(offset + 30);
    const commentLength = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString("utf8", offset + 46, offset + 46 + nameLength);

    const localNameLength = buf.readUInt16LE(localOffset + 26);
    const localExtraLength = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    entries[name] = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);

    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const documentXml = (entries) => entries["word/document.xml"].toString("utf8");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const { parsed } = parseFixture();
const column = (hash) => Statz.getColumnValues(parsed, hash);
const sex = column("col_sex_hash");
const score = column("col_score_hash");
const clinics = column("col_clinics_hash");
const biomarker = column("col_biomarker_hash");
const dbs = { db: { columns: [sex.column, score.column, clinics.column, biomarker.column] } };
const sig = (col, label, role) => JSON.stringify({
  database_id: "db", col_hash: col.column.col_hash, col_var_index: null, col_label: label, role
});
const analyse = (mode, lang = "pt_br", extraPredictor = false) => Statz.runAnalysis(
  extraPredictor
    ? [sig(sex, "Sexo", "predictor"), sig(clinics, "Clinicas", "predictor")]
    : [sig(sex, "Sexo", "predictor")],
  [sig(score, "Escore", "response")], dbs, { lang, mode }
).result;

const FILE = { name: "Resultados preliminares", suffix: "(2024)" };
const tableElement = (over = {}) => ({
  position: 1, title: "Escore por sexo", uses_suffix: false, type: "Table",
  result_json: analyse("table"), paragraph: "", footer: "", ...over
});

// A real 1x1 PNG: docx embeds the bytes, so they have to be an image.
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const fakeRender = async () => PNG_1PX;

const build = (elements, options = {}) => docxWriter.exportFileAsDocx(FILE, elements, {
  lang: "pt_br", docx: docxLib, renderChart: fakeRender, ...options
});

// ---------------------------------------------------------------------------
// The file itself
// ---------------------------------------------------------------------------

test("the writer produces an archive Word will recognise", async () => {
  const entries = readZip(await build([tableElement()]));
  for (const required of ["[Content_Types].xml", "word/document.xml", "_rels/.rels"]) {
    assert.ok(entries[required], "missing " + required);
  }
  assert.match(documentXml(entries), /^<\?xml/);
});

test("the writer refuses to guess when the library is absent", async () => {
  await assert.rejects(
    () => docxWriter.buildFileDocument(FILE, [tableElement()], { docx: null }),
    /docx library is not available/
  );
  await assert.rejects(() => docxWriter.loadDocx(), /requires a browser environment/);
});

// ---------------------------------------------------------------------------
// The block scaffolding, which comes from the shared file model
// ---------------------------------------------------------------------------

test("blocks are written in printed order, with the caption they were numbered", async () => {
  const entries = readZip(await build([
    tableElement({ position: 3, title: "Terceiro" }),
    tableElement({ position: 1, title: "Primeiro" }),
    tableElement({ position: 2, title: "Segundo" })
  ]));
  const xml = documentXml(entries);
  assert.ok(xml.indexOf("Primeiro") < xml.indexOf("Segundo"));
  assert.ok(xml.indexOf("Segundo") < xml.indexOf("Terceiro"));
  for (const n of [1, 2, 3]) {
    assert.ok(xml.includes(translate("report.elementCaption", "pt_br", { n })), "caption " + n);
  }
});

test("the paragraph precedes the title here too, because both read the same model", async () => {
  const xml = documentXml(readZip(await build([
    tableElement({ paragraph: "A Tabela 1 compara os grupos.", title: "Escore por sexo" })
  ])));
  assert.ok(xml.indexOf("A Tabela 1 compara") < xml.indexOf("Escore por sexo"));
});

test("the title carries the file suffix, by the one rule that composes it", async () => {
  const element = tableElement({ title: "Escore por sexo.", uses_suffix: true });
  const xml = documentXml(readZip(await build([element])));
  assert.ok(xml.includes(report.composeElementTitle(element, FILE)));
  assert.ok(xml.includes("Escore por sexo (2024)"));
});

test("an element whose analysis has not run says so", async () => {
  const xml = documentXml(readZip(await build([
    { position: 1, title: "Pendente", type: "Table", result_json: "" }
  ])));
  assert.ok(xml.includes(translate("report.pending", "pt_br")));
  assert.ok(!xml.includes("<w:tbl>"), "there is no table to write");
});

test("a file with no elements produces a document, not an error", async () => {
  const xml = documentXml(readZip(await build([])));
  assert.ok(xml.includes(translate("report.empty", "pt_br")));
  assert.ok(xml.includes("Resultados preliminares"), "the file is still named");
});

// ---------------------------------------------------------------------------
// Tables — the reason this format exists
// ---------------------------------------------------------------------------

test("the table is a real Word table, one grid column per model column", async () => {
  const element = tableElement();
  const model = exporters.buildCombinedTableModel(
    exporters.combineAnalysisAsSingleTable(element.result_json), "");
  const xml = documentXml(readZip(await build([element])));

  assert.ok(xml.includes("<w:tbl>"), "a table, not a picture of one");
  const rowCount = (xml.match(/<w:tr>/g) || []).length;
  assert.equal(rowCount, model.rows.length + 1, "every model row, plus the header row");
  for (const heading of model.columns) {
    assert.ok(xml.includes(heading), "missing column heading: " + heading);
  }
});

test("a spanning predictor header becomes one cell with a gridSpan", async () => {
  // The model says colspan 3; Word says gridSpan 3. This is the mapping the model exists for.
  const element = tableElement({ result_json: analyse("table", "pt_br", true) });
  const model = exporters.buildCombinedTableModel(
    exporters.combineAnalysisAsSingleTable(element.result_json), "");
  const spans = model.rows
    .filter((row) => row.kind === "data")
    .map((row) => row.cells[0].colspan)
    .filter((span) => span > 1);
  assert.ok(spans.length > 0, "the fixture must actually produce a spanning header");

  const xml = documentXml(readZip(await build([element])));
  for (const span of new Set(spans)) {
    assert.ok(xml.includes(`<w:gridSpan w:val="${span}"/>`), "no gridSpan of " + span);
  }
});

test("a significant p-value is bold in Word, and the rest of the row is not", async () => {
  // Driven from a real analysis: `combineAnalysisAsSingleTable` rebuilds its rows from the analysis
  // structure, so a hand-injected `_p_significant` never reaches the model at all.
  const element = tableElement();
  const model = exporters.buildCombinedTableModel(
    exporters.combineAnalysisAsSingleTable(element.result_json), "");
  const bold = model.rows.flatMap((row) => row.cells || []).filter((cell) => cell.bold && cell.raw === null);
  assert.equal(bold.length, 1, "the fixture must produce exactly one significant p-value");

  const xml = documentXml(readZip(await build([element])));
  // docx writes `<w:b/>` for a bold run and `<w:b w:val="false"/>` for a plain one, so the two are
  // distinguishable rather than merely present.
  const runOf = (text) => {
    const at = xml.indexOf(">" + text + "</w:t>");
    assert.notEqual(at, -1, "text not found in the document: " + text);
    return xml.slice(xml.lastIndexOf("<w:r>", at), at);
  };
  assert.ok(runOf(bold[0].text).includes("<w:b/>"), "the significant p-value must be bold");
  assert.ok(runOf("Média ± DP").includes('<w:b w:val="false"/>'), "an ordinary cell must not be");
});

test("a warning row spans the table instead of being dropped", async () => {
  // A warning reaches the combined table through `table.warning`; the combiner turns it into the
  // `_warning_text` row that the model reports as its own kind.
  const result = { lang: "pt_br", analysis: [{ predictor: "P", response: "R", table: { warning: "Pareamento recusado" } }] };
  const model = exporters.buildCombinedTableModel(exporters.combineAnalysisAsSingleTable(result), "");
  assert.ok(model.rows.some((row) => row.kind === "warning"), "the fixture must produce a warning row");

  const xml = documentXml(readZip(await build([tableElement({ result_json: result })])));
  assert.ok(xml.includes("Pareamento recusado"));
  assert.ok(xml.includes(`<w:gridSpan w:val="${model.columns.length}"/>`),
    "the warning spans every column");
});

test("cell text reaches Word as text, never as markup", async () => {
  const xml = documentXml(readZip(await build([tableElement({
    result_json: analyse("table", "pt_br", true)
  })])));
  assert.ok(!xml.includes("&lt;b&gt;"), "a <b> printed as characters means raw was used");
  assert.ok(!xml.includes("<b>"), "and the tag itself must not survive either");
});

test("the table footer is written as the plain sentence, without the italic tags", async () => {
  const element = tableElement({ footer: "Fonte: coleta piloto" });
  const model = exporters.buildCombinedTableModel(
    exporters.combineAnalysisAsSingleTable(element.result_json), element.footer);
  const xml = documentXml(readZip(await build([element])));
  assert.ok(model.footer.html.includes("<i>"), "the fixture must have an italicised legend");
  assert.ok(xml.includes("Fonte: coleta piloto"));
  // The tag would reach document.xml ESCAPED — `&lt;i&gt;` — which is precisely how Word would
  // print it to the reader. Looking for the raw "<i>" finds nothing either way.
  assert.ok(!xml.includes("&lt;i&gt;"), "Word would print the tag as three characters");
  assert.ok(xml.includes(model.footer.text), "the plain sentence is what gets written");
});

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

test("a chart element embeds an image, and the archive carries the bytes", async () => {
  const entries = readZip(await build([
    tableElement({ type: "Graph", result_json: analyse("chart") })
  ]));
  // A zip carries a directory entry for `word/media/` itself; only the files count.
  const media = Object.keys(entries).filter((name) => /^word\/media\/.+\.\w+$/.test(name));
  assert.equal(media.length, 1, "one figure, one image part");
  assert.ok(documentXml(entries).includes("<w:drawing>"), "and it is placed in the document");
});

test("the renderer is asked for a print-resolution image", async () => {
  const asked = [];
  await build([tableElement({ type: "Graph", result_json: analyse("chart") })], {
    renderChart: async (spec, options) => { asked.push({ spec, options }); return PNG_1PX; }
  });
  assert.equal(asked.length, 1);
  assert.ok(Array.isArray(asked[0].spec.data), "the real Plotly spec, decoded from the result");
  assert.equal(asked[0].options.scale, 2, "screen resolution serrates on paper");
  assert.equal(asked[0].options.format, "png");
});

test("a chart that cannot be drawn costs its figure, not the document", async () => {
  const entries = readZip(await build([
    tableElement({ type: "Graph", result_json: analyse("chart"), title: "Figura" }),
    tableElement({ position: 2, title: "Tabela" })
  ], { renderChart: async () => { throw new Error("no canvas"); } }));
  const xml = documentXml(entries);
  assert.ok(!xml.includes("<w:drawing>"), "no image was placed");
  assert.ok(xml.includes("Figura") && xml.includes("Tabela"), "everything else still printed");
  assert.ok(xml.includes("<w:tbl>"), "including the other element's table");
});

// ---------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------

test("the document is written in the language the report resolved", async () => {
  const pt = documentXml(readZip(await build([tableElement()], { lang: "pt_br" })));
  const en = documentXml(readZip(await build([tableElement({ result_json: analyse("table", "en_us") })], { lang: "en_us" })));
  assert.ok(pt.includes(translate("report.elementCaption", "pt_br", { n: 1 })));
  assert.ok(en.includes(translate("report.elementCaption", "en_us", { n: 1 })));
  assert.notEqual(pt, en);
});

// ---------------------------------------------------------------------------
// Saving the file. DOM plumbing again, so it gets a fake DOM: the parts that fail silently in a
// browser — the wrong MIME type, a revoked URL before the download starts — are invisible otherwise.
// ---------------------------------------------------------------------------

test("the filename comes from the File, made safe for a filesystem", () => {
  assert.equal(docxWriter.docxFileName({ name: "Resultados 2024" }, "pt_br"), "Resultados 2024.docx");
  assert.equal(docxWriter.docxFileName({ name: 'Ensaio: A/B "piloto"' }, "pt_br"), "Ensaio A B piloto.docx");
  assert.equal(docxWriter.docxFileName({ name: "   " }, "pt_br"), translate("table.title", "pt_br") + ".docx");
  assert.equal(docxWriter.docxFileName({}, "en_us"), translate("table.title", "en_us") + ".docx");
});

function fakeDownloadDom() {
  const calls = { clicked: 0, removed: 0, appended: 0, revoked: [], created: [], anchor: null };
  const anchor = {
    style: {},
    click: () => { calls.clicked += 1; },
    remove: () => { calls.removed += 1; }
  };
  calls.anchor = anchor;
  const document = { createElement: () => anchor, body: { appendChild: () => { calls.appended += 1; } } };
  const URLShim = {
    createObjectURL: (blob) => { calls.created.push(blob); return "blob:fake-" + calls.created.length; },
    revokeObjectURL: (url) => { calls.revoked.push(url); }
  };
  return { document, URL: URLShim, calls };
}

async function withDom(dom, fn) {
  const prevDoc = globalThis.document;
  const prevUrl = globalThis.URL;
  globalThis.document = dom.document;
  globalThis.URL = dom.URL;
  try { return await fn(); } finally {
    if (prevDoc) globalThis.document = prevDoc; else delete globalThis.document;
    globalThis.URL = prevUrl;
  }
}

test("downloading offers a Word file, by the name the File carries", async () => {
  const dom = fakeDownloadDom();
  const filename = await withDom(dom, () => docxWriter.downloadFileAsDocx(FILE, [tableElement()], {
    lang: "pt_br", docx: docxLib, renderChart: fakeRender
  }));

  assert.equal(filename, "Resultados preliminares.docx");
  assert.equal(dom.calls.anchor.download, filename, "the anchor must carry the name");
  assert.equal(dom.calls.clicked, 1, "and be clicked exactly once");
  assert.equal(dom.calls.appended, 1);
  assert.equal(dom.calls.removed, 1, "the anchor must not be left in the page");

  const [blob] = dom.calls.created;
  assert.equal(blob.type,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "the MIME type is what makes Word open it rather than a browser showing bytes");
  assert.ok(blob.size > 1000, "the blob carries the document, not an empty shell");
});

test("an explicit filename wins over the File's name", async () => {
  const dom = fakeDownloadDom();
  const filename = await withDom(dom, () => docxWriter.downloadFileAsDocx(FILE, [tableElement()], {
    lang: "pt_br", docx: docxLib, renderChart: fakeRender, filename: "tabela-1.docx"
  }));
  assert.equal(filename, "tabela-1.docx");
});

test("the object URL is not revoked before the download can start", async () => {
  const dom = fakeDownloadDom();
  await withDom(dom, () => docxWriter.downloadFileAsDocx(FILE, [tableElement()], {
    lang: "pt_br", docx: docxLib, renderChart: fakeRender
  }));
  // Revoking in the same tick cancels the save in some browsers; it happens on a timer instead.
  assert.deepEqual(dom.calls.revoked, [], "revoked too early");
});

test("downloading refuses outside a browser instead of half-working", async () => {
  await assert.rejects(
    () => docxWriter.downloadFileAsDocx(FILE, [tableElement()], { docx: docxLib, renderChart: fakeRender }),
    /requires a browser environment/
  );
});

test("the bytes are a Uint8Array in both environments, not a Node Buffer", async () => {
  // `Packer.toBuffer` asks JSZip for a Node Buffer, which does not exist in a browser: it would
  // have passed every test here and failed for every user.
  const bytes = await build([tableElement()]);
  // `instanceof Uint8Array` is not enough to catch this: Node's Buffer IS a Uint8Array
  // subclass, so `toBuffer` satisfies it here and still fails in a browser, which has no
  // Buffer at all. The contract is a PLAIN Uint8Array, and the constructor is what says so.
  assert.equal(bytes.constructor, Uint8Array,
    'expected a plain Uint8Array, got ' + bytes.constructor.name);
  assert.equal(bytes[0], 0x50, "PK");
  assert.equal(bytes[1], 0x4b);
});

test("the Word export counts its charts across every block, before drawing any", async () => {
  const chart = analyse("chart");
  const perElement = (chart.analysis || []).filter((entry) => entry?.chart?.spec).length;
  const elements = [1, 2, 3].map((position) => tableElement({ position, type: "Graph", result_json: chart }));

  const seen = [];
  await build(elements, { onProgress: (done, total) => seen.push([done, total]) });

  // Known up front: a denominator that grew as the export went would be worse than none.
  assert.deepEqual(seen[0], [0, perElement * 3]);
  assert.deepEqual(seen.at(-1), [perElement * 3, perElement * 3]);
});

test("both formats count the same work for the same report", async () => {
  const elements = [tableElement({ type: "Graph", result_json: analyse("chart") })];
  const fromDocx = [];
  const fromHtml = [];
  await build(elements, { onProgress: (d, t) => fromDocx.push([d, t]) });
  await report.exportFileAsStaticHTML(FILE, elements, {
    renderChart: fakeRender, onProgress: (d, t) => fromHtml.push([d, t])
  });
  assert.deepEqual(fromDocx, fromHtml, "the same report cannot be two different lengths of wait");
});

test("the filename drops every character a path would misread", () => {
  // A backslash is a path separator on Windows, so it has to go the way a slash does. It survived
  // sanitising for a while because the character class had been written as an escaped forward
  // slash instead of a literal backslash — the regex stayed valid and simply stopped matching it.
  const BACKSLASH = String.fromCharCode(92);
  assert.equal(docxWriter.docxFileName({ name: "pasta" + BACKSLASH + "arquivo" }, "pt_br"),
    "pasta arquivo.docx");
  assert.equal(docxWriter.docxFileName({ name: "pasta/arquivo" }, "pt_br"), "pasta arquivo.docx");
  // Control characters cannot appear in a filename either.
  assert.equal(docxWriter.docxFileName({ name: "a" + String.fromCharCode(0) + "b" }, "pt_br"), "a b.docx");
  assert.equal(docxWriter.docxFileName({ name: "a" + String.fromCharCode(31) + "b" }, "pt_br"), "a b.docx");
});

const chartAt = (widthMode) => Statz.runAnalysis(
  [sig(sex, "Sexo", "predictor")], [sig(score, "Escore", "response")], dbs,
  { lang: "pt_br", mode: "chart", chart_width_mode: widthMode }
).result;

test("the Word chart is drawn at the size it is placed at", async () => {
  // Placed at 600px and drawn at 900px, an 11px axis label printed at about 5.5pt beside 11pt
  // body text. Drawn at the placement width it stays 11px, a little over 8pt on the page.
  const asked = [];
  await build([tableElement({ type: "Graph", result_json: chartAt("full") })], {
    renderChart: async (spec, options) => { asked.push(options); return PNG_1PX; }
  });
  assert.equal(asked[0].width, 600, "drawn at the placement width");
  assert.equal(asked[0].height, report.chartHeightFor(600), "and the shared height rule");
  assert.equal(asked[0].scale, 2, "and the resolution comes from scale");
});

// Two numeric predictors give exactly two figures; one gives a single, trailing-odd figure.
const chartPairAt = (widthMode) => Statz.runAnalysis(
  [sig(sex, "Sexo", "predictor"), sig(biomarker, "Bio", "predictor")],
  [sig(score, "Escore", "response")], dbs,
  { lang: "pt_br", mode: "chart", chart_width_mode: widthMode }
).result;

test("an auto-width element keeps two figures per row in Word too", async () => {
  // Word has no CSS grid; without a table every figure stacked, contradicting both the Element on
  // screen and the PDF. The images are drawn at half width because that is where they land.
  const asked = [];
  const entries = readZip(await build([tableElement({ type: "Graph", result_json: chartPairAt("auto") })], {
    renderChart: async (spec, options) => { asked.push(options); return PNG_1PX; }
  }));
  assert.equal(asked.length, 2);
  for (const options of asked) {
    assert.equal(options.width, 292, "half of 600px, less the gap between the two");
    assert.equal(options.height, report.chartHeightFor(292));
  }

  const xml = documentXml(entries);
  assert.ok(xml.includes("<w:tbl>"), "the two-up layout is a table");
  assert.ok(xml.includes("<w:drawing>"));
  assert.ok(!xml.includes('<w:gridSpan w:val="2"/>'), "a complete pair needs no merged cell");
});

test("a lone figure spans both columns in Word, as the grid centres it", async () => {
  // Left in a half-width cell it sat off to the left, which is not what the Element shows.
  const asked = [];
  const xml = documentXml(readZip(await build([
    tableElement({ type: "Graph", result_json: chartAt("auto") })
  ], { renderChart: async (spec, options) => { asked.push(options); return PNG_1PX; } })));

  assert.equal(asked.length, 1);
  assert.equal(asked[0].width, 450, "75% of the text column, the same fraction the grid uses");
  assert.ok(xml.includes('<w:gridSpan w:val="2"/>'), "the two cells must be merged");
  assert.ok(xml.includes('<w:jc w:val="center"/>'), "and the figure centred in them");
});

test("the trailing figure of an odd count is the one that spans", async () => {
  const three = { lang: "pt_br", chart_options: { width_mode: "auto" }, analysis: [] };
  const source = chartPairAt("auto");
  const spec = source.analysis.find((entry) => entry?.chart?.spec).chart.spec;
  for (let i = 0; i < 3; i++) three.analysis.push({ predictor: "P" + i, chart: { spec } });

  const asked = [];
  const xml = documentXml(readZip(await build([tableElement({ type: "Graph", result_json: three })], {
    renderChart: async (s2, options) => { asked.push(options); return PNG_1PX; }
  })));
  assert.deepEqual(asked.map((o) => o.width), [292, 292, 450], "only the last one spans");
  assert.equal((xml.match(/<w:gridSpan w:val="2"\/>/g) || []).length, 1, "exactly one merged cell");
});

test("a full-width element stacks its figures, with no layout table", async () => {
  const entries = readZip(await build([
    tableElement({ type: "Graph", result_json: chartAt("full") })
  ]));
  const xml = documentXml(entries);
  assert.ok(xml.includes("<w:drawing>"));
  assert.ok(!xml.includes("<w:tbl>"), "one figure per row needs no table at all");
});

test("the layout table is invisible", async () => {
  const xml = documentXml(readZip(await build([
    tableElement({ type: "Graph", result_json: chartAt("auto") })
  ])));
  // A visible grid around the figures would read as a data table, which is what this document
  // uses tables FOR everywhere else.
  assert.ok(xml.includes('w:val="none"'), "the layout table must declare no borders");
  assert.ok(!xml.includes('w:val="single"'), "and the data-table rules must not reach it");
});

test("the filename drops every character a path would misread", () => {
  // A backslash is a path separator on Windows, so it has to go the way a slash does. It survived
  // sanitising for a while because the character class had been written as an escaped forward
  // slash instead of a literal backslash — the regex stayed valid and simply stopped matching it.
  const BACKSLASH = String.fromCharCode(92);
  assert.equal(docxWriter.docxFileName({ name: "pasta" + BACKSLASH + "arquivo" }, "pt_br"),
    "pasta arquivo.docx");
  assert.equal(docxWriter.docxFileName({ name: "pasta/arquivo" }, "pt_br"), "pasta arquivo.docx");
  // Control characters cannot appear in a filename either.
  assert.equal(docxWriter.docxFileName({ name: "a" + String.fromCharCode(0) + "b" }, "pt_br"), "a b.docx");
  assert.equal(docxWriter.docxFileName({ name: "a" + String.fromCharCode(31) + "b" }, "pt_br"), "a b.docx");
});

// ---------------------------------------------------------------------------
// Typography and table style: the same object seen again, in Word
// ---------------------------------------------------------------------------

const stylesXml = (entries) => entries["word/styles.xml"].toString("utf8");

test("the document declares one font for everything, and it is not Word's default", async () => {
  // A document that declares no font opens in Times New Roman, which made the TEXT of the export
  // the one serif thing in the chain: the Element is Arial, and so is every axis label inside the
  // figures this same document embeds.
  const entries = readZip(await build([tableElement({ paragraph: "Um parágrafo." })]));
  const styles = stylesXml(entries);
  const defaults = (styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/) || [])[0];
  assert.ok(defaults, "no docDefaults block at all");
  assert.ok(defaults.includes(`<w:rFonts w:ascii="${report.REPORT_FONT_NAME}"`),
    "the inherited font must be the one the report publishes: " + defaults);
  assert.ok(!/Times/.test(styles), "nothing may fall back to Times New Roman");
  // Declared ONCE and inherited, rather than stamped on each run — which would leave the next kind
  // of run added here silently serif.
  assert.equal((documentXml(entries).match(/w:rFonts/g) || []).length, 0,
    "no individual run may carry its own font");
});

test("table cells carry the padding the print stylesheet gives them", async () => {
  // Word leaves no vertical padding in a cell and a sliver horizontally, so the table that breathes
  // on paper arrived cramped in the export.
  const style = report.REPORT_TABLE_STYLE;
  const twips = (px) => px * 15; // 1440 twips per inch over 96 CSS px per inch
  assert.ok(style.cellPaddingYPx > 0 && style.cellPaddingXPx > 0, "the padding must be real");

  const xml = documentXml(readZip(await build([tableElement()])));
  const margins = xml.match(/<w:tcMar>[\s\S]*?<\/w:tcMar>/g) || [];
  assert.equal(margins.length, (xml.match(/<w:tc>/g) || []).length,
    "every cell, not only the ones a spot check would reach");
  for (const m of margins) {
    assert.ok(m.includes(`<w:top w:type="dxa" w:w="${twips(style.cellPaddingYPx)}"/>`), m);
    assert.ok(m.includes(`<w:left w:type="dxa" w:w="${twips(style.cellPaddingXPx)}"/>`), m);
  }
});

test("the Word table is ruled like the printed one", async () => {
  const style = report.REPORT_TABLE_STYLE;
  const xml = documentXml(readZip(await build([tableElement()])));
  const borders = (xml.match(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/) || [])[0];
  assert.ok(borders, "the table declares no borders, so Word draws its own");
  // Eighths of a point: a 1px CSS rule is 0.75pt is 6 of them.
  for (const edge of ["top", "left", "bottom", "right", "insideH", "insideV"]) {
    assert.ok(
      borders.includes(`<w:${edge} w:val="single" w:color="${style.borderColor}" w:sz="${style.borderWidthPx * 6}"/>`),
      "edge " + edge + " differs: " + borders
    );
  }
  assert.match(style.borderColor, /^[0-9A-F]{6}$/, "Word has no alpha; the colour must be flat hex");
});

test("the table metrics come from the stylesheet, not from a second opinion", async () => {
  // Two independent copies of these numbers is how the export drifted from the page in the first
  // place. Moving one must move the other, so mutate the source and watch the document follow.
  const style = report.REPORT_TABLE_STYLE;
  const css = await report.exportFileAsStaticHTML(FILE, [tableElement()], { wrap: true });
  assert.ok(css.includes(`padding: ${style.cellPaddingYPx}px ${style.cellPaddingXPx}px`),
    "the print stylesheet must be written from the published metrics");
  assert.ok(css.includes(`solid #${style.borderColor}`), "including the rule colour");
  assert.ok(css.includes(`font-size: ${style.fontSizePx}px`), "and the table's own size");

  // The run size Word receives is the CSS size converted, not a number chosen here. Scoped to the
  // table: 18 half-points is also the caption's size, so an unscoped search passes on any document.
  const xml = documentXml(readZip(await build([tableElement()])));
  const table = (xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/) || [])[0];
  assert.ok(table, "no table in the document");
  const sizes = new Set((table.match(/<w:sz w:val="(\d+)"\/>/g) || []));
  assert.deepEqual([...sizes], [`<w:sz w:val="${style.fontSizePx * 1.5}"/>`],
    "every run in the table is the CSS size in half-points, and nothing else");
});

// ---------------------------------------------------------------------------
// Running text: which blocks are prose and which are labels
// ---------------------------------------------------------------------------

// The properties Word attached to the paragraph carrying `text`. Scoped per paragraph, because
// every assertion below is about ONE block being different from its neighbours.
const paragraphProps = (xml, text) => {
  for (const p of xml.match(/<w:p>(?:(?!<w:p>)[\s\S])*?<\/w:p>/g) || []) {
    const content = (p.match(/<w:t[^>]*>[^<]*</g) || []).map((t) => t.replace(/<[^>]*>/g, "")).join("");
    if (content.includes(text)) return (p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [""])[0];
  }
  return null;
};

const proseElement = tableElement({
  paragraph: "Um parágrafo de corpo, que é a prosa do relatório.",
  title: "Escore por sexo",
  footer: "Nota de rodapé."
});

test("the element paragraph is set as body prose", async () => {
  const style = report.REPORT_TEXT_STYLE;
  const xml = documentXml(readZip(await build([proseElement])));
  const props = paragraphProps(xml, "Um parágrafo de corpo");
  assert.ok(props, "the paragraph is not in the document");
  assert.ok(props.includes(`<w:jc w:val="both"/>`), "justified: " + props);
  assert.ok(props.includes(`<w:ind w:firstLine="${style.firstLineIndentPx * 15}"/>`),
    "the first line is indented by the published amount: " + props);
  assert.ok(props.includes(`w:line="${240 * style.lineHeight}" w:lineRule="auto"`),
    "line spacing follows the stylesheet: " + props);
});

test("captions and titles are labels: spaced like the prose, but flush and unindented", async () => {
  const style = report.REPORT_TEXT_STYLE;
  const xml = documentXml(readZip(await build([proseElement])));
  for (const label of ["Elemento 1", "Escore por sexo"]) {
    const props = paragraphProps(xml, label);
    assert.ok(props, "missing " + label);
    assert.ok(props.includes(`w:line="${240 * style.lineHeight}"`), label + " loses the spacing");
    assert.ok(!props.includes("<w:jc"), label + " must not be justified: " + props);
    assert.ok(!props.includes("<w:ind"), label + " must not be indented: " + props);
  }
});

test("an indent in this document always means a paragraph starts", async () => {
  // The indent is the only mark separating one paragraph from the next, so anything else carrying
  // one would read as prose. Table cells and the footnote are neither justified nor indented.
  const xml = documentXml(readZip(await build([proseElement])));
  assert.equal((xml.match(/<w:ind /g) || []).length, 1, "exactly one indented paragraph");
  assert.equal((xml.match(/<w:jc w:val="both"\/>/g) || []).length, 1, "exactly one justified one");
  for (const label of ["Nota de rodapé", "Média ± DP"]) {
    const props = paragraphProps(xml, label) ?? "";
    assert.ok(!props.includes("<w:ind"), label + " must not be indented");
    assert.ok(!props.includes(`w:line=`), label + " keeps Word's own single spacing");
  }
});

test("a table's values are centred and its labels are not", async () => {
  // One rule for every analysis: only the first column holds text. A value that wraps in a narrow
  // column reads as broken when it is flush left.
  const xml = documentXml(readZip(await build([tableElement({ footer: "Nota de rodapé." })])));
  const rows = xml.match(/<w:tr>[\s\S]*?<\/w:tr>/g) || [];
  assert.ok(rows.length > 2, "a header, a predictor row and a data row");
  for (const row of rows) {
    const centred = (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || [])
      .map((cell) => cell.includes('<w:jc w:val="center"/>'));
    assert.deepEqual(centred, centred.map((_, i) => i > 0), row);
  }
});

test("only the element's number is italic: the table's number and the footers are upright", async () => {
  const xml = documentXml(readZip(await build([
    tableElement({ position: 1, footer: "Nota da tabela." }),
    tableElement({ position: 2, type: "Graph", result_json: analyse("chart"), footer: "Nota do gráfico." })
  ])));
  const runs = (xml.match(/<w:r>[\s\S]*?<\/w:r>/g) || []);
  const italic = (text) => {
    const run = runs.find((r) => r.replace(/<[^>]*>/g, "").includes(text));
    assert.ok(run, "missing " + text);
    return run.includes("<w:i/>");
  };
  assert.equal(italic("Elemento 1"), true);
  assert.equal(italic("Elemento 2"), true);
  for (const text of [" · Tabela 1", " · Gráfico 1", "Nota da tabela.", "Nota do gráfico."]) {
    assert.equal(italic(text), false, text);
  }
});

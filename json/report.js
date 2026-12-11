// @ts-check
// Assembles a whole File into one report document. Everything else in the core works one Element
// at a time; the only place a File was ever assembled is the `shared-file` Bubble page, in UI,
// where it cannot be tested and cannot be reused. Any export would have composed it a second time.
//
// What this module owns: element order, the caption/paragraph/title scaffolding, the title-plus-
// suffix rule, the empty and pending states, and the page CSS. What it deliberately does NOT own:
// the tables, the charts and the footers, which come verbatim from `exporters.js` — calling those
// with `wrap: false` yields a fragment WITHOUT a title but WITH the footer already composed from
// the automatic legend plus the user's free text. Re-deriving either here would be a second source
// of truth for the part readers actually read.

import exporters from './exporters.js';
import { normalizeLanguage, translate } from '../i18n/index.js';
import { chartSpecToImage } from '../loader.js';

const ns = {};

const escapeHtml = exporters.escapeHtml;

/**
 * Trailing punctuation and whitespace, stripped before a suffix is appended. A title typed as a
 * sentence ("Distribuição por sexo.") must not read "Distribuição por sexo. (2024)".
 */
const TRAILING_PUNCTUATION = /[\s.,;:!?\-–—]+$/;

/**
 * The Element title as it appears in the report: the user's title, plus the File's suffix when the
 * Element asks for it. Matches what the app already does, and lives here so the export and the page
 * cannot drift on it.
 * @param {{title?: string, uses_suffix?: boolean}} element
 * @param {{suffix?: string}=} file
 * @returns {string}
 */
ns.composeElementTitle = function (element, file) {
  const title = String(element?.title ?? '').trim();
  const suffix = String(file?.suffix ?? '').trim();
  // All three conditions, and the empty title is the one that matters: an Element the user left
  // untitled must stay untitled. Printing the File's suffix on its own would invent a heading the
  // user never wrote, and it would read as a title for the table beneath it.
  if (!title || !suffix || !element?.uses_suffix) return title;
  const stem = title.replace(TRAILING_PUNCTUATION, '');
  return stem ? `${stem} ${suffix}` : title;
};

/**
 * Elements in the order they are printed, with `result_json` resolved.
 * Sorting happens here rather than being demanded of the caller: a report whose elements come back
 * from a query in insertion order would print in a different order than the app shows, and nothing
 * would look broken.
 * @param {Array<any>} elements
 */
function normalizeElements(elements) {
  if (!Array.isArray(elements)) return [];
  return elements
    .map((element, index) => {
      let result = element?.result_json ?? null;
      if (typeof result === 'string') {
        const text = result.trim();
        try { result = text ? JSON.parse(text) : null; } catch { result = null; }
      }
      return { element: element ?? {}, result, index };
    })
    .sort((a, b) => {
      const pa = Number(a.element?.position);
      const pb = Number(b.element?.position);
      const va = Number.isFinite(pa) ? pa : Number.MAX_SAFE_INTEGER;
      const vb = Number.isFinite(pb) ? pb : Number.MAX_SAFE_INTEGER;
      return va - vb || a.index - b.index;
    });
}

/** The language of the report: explicit option, else whatever the first analysed element ran in. */
function resolveLang(entries, options) {
  const explicit = options?.lang;
  if (explicit) return normalizeLanguage(explicit);
  const fromResult = entries.find((entry) => entry.result?.lang)?.result?.lang;
  return normalizeLanguage(fromResult);
}

/**
 * Names a caller might use for chart mode. `Element.Type` in the app is an option set whose values
 * read `Table` and `Graph`, so demanding the exact string 'chart' made the vocabulary of one UI a
 * hard requirement of the core.
 */
const CHART_TYPE_WORDS = new Set(['chart', 'graph', 'grafico', 'gráfico']);

/**
 * Is this payload a chart, a table, or something we have to ask the caller about?
 *
 * The result describes itself: a chart-mode analysis carries `chart.spec` on its entries and no
 * `table`, and a table-mode one the reverse. Reading that is strictly better than trusting a string
 * passed in from the UI — a caller that sent "Graph" used to be routed to the table exporter and
 * got an empty table shell where the figure should have been, with nothing anywhere saying why.
 * The declared type only decides the case the payload cannot: an analysis that produced warnings
 * and no output at all.
 * @param {any} element
 * @param {any} result
 */
function isChartResult(element, result) {
  const entries = Array.isArray(result?.analysis) ? result.analysis : [];
  if (entries.some((entry) => entry?.chart?.spec)) return true;
  if (entries.some((entry) => entry?.table)) return false;
  return CHART_TYPE_WORDS.has(String(element?.type ?? '').trim().toLowerCase());
}

/**
 * Which of the two numberings an Element belongs to. An Element still pending is placed by its
 * declared type, so running its analysis does not renumber the ones after it.
 * @param {any} element
 * @param {'table'|'chart'|'pending'} kind
 * @returns {'table'|'chart'|null}
 */
function numberedKind(element, kind) {
  if (kind !== 'pending') return kind;
  if (!String(element?.type ?? '').trim()) return null;
  return isChartResult(element, null) ? 'chart' : 'table';
}

/**
 * The visual for one element: a table, a chart grid, or the pending placeholder. The footer is not
 * emitted here — `exportCombinedAsHTML` puts it in the table's `<tfoot>` and
 * `exportCombinedAsChartHTML` after the grid, both already merging the automatic test legend with
 * the Element's free-text footer.
 * @param {any} element
 * @param {any} result
 * @param {string} lang
 */
function elementVisual(block, lang) {
  if (block.kind === 'pending') {
    return `<p class="statz-report-pending">${escapeHtml(translate('report.pending', lang))}</p>`;
  }
  if (block.kind === 'chart') {
    return exporters.exportCombinedAsChartHTML(block.result, undefined, false, block.footer);
  }
  const combined = exporters.combineAnalysisAsSingleTable(block.result);
  return exporters.exportCombinedAsHTML(combined, undefined, false, block.footer);
}

/**
 * @typedef {Object} ReportBlockModel
 * @property {string} caption   "Elemento 3", numbered by printed position, in the Element's language.
 * @property {string} kindCaption "Tabela 2" or "Gráfico 1": tables and charts numbered apart, as an
 *   academic report numbers them. Empty when nothing says which of the two the Element is.
 * @property {string} paragraph Trimmed; empty when the Element has none.
 * @property {string} title     Composed with the File's suffix; empty when the Element is untitled.
 * @property {'table'|'chart'|'pending'} kind
 * @property {any} result       The parsed Result_json, or null when the analysis has not run.
 * @property {string} footer    The Element's free-text footer, to hand to whichever exporter runs.
 */

/**
 * The report as a structure: which blocks, in what order, saying what. Every decision this module
 * owns is resolved here — the sort, the caption number, the title-plus-suffix rule, whether a block
 * is a table, a chart or still pending — so a second output format reads them instead of repeating
 * them. `exportFileAsHTML` renders this; so does the DOCX writer.
 *
 * What it deliberately does not resolve: the table and chart bodies. Those come from `exporters.js`
 * at render time, because HTML wants markup and DOCX wants a cell model, and the two want it from
 * the same functions.
 *
 * @param {{name?: string, suffix?: string}} file
 * @param {Array<any>} elements
 * @param {{lang?: string}=} options
 * @returns {{lang: string, name: string, blocks: ReportBlockModel[]}}
 */
ns.buildFileReportModel = function (file, elements, options = {}) {
  const entries = normalizeElements(elements);
  const lang = resolveLang(entries, options);
  const counts = { table: 0, chart: 0 };
  const blocks = entries.map((entry, i) => {
    const element = entry.element;
    const kind = !entry.result
      ? /** @type {'pending'} */ ('pending')
      : (isChartResult(element, entry.result) ? /** @type {'chart'} */ ('chart') : /** @type {'table'} */ ('table'));
    // The captions speak the language of the table or chart they name, which a File may mix. The
    // report's own language covers an Element that has not run.
    const captionLang = entry.result?.lang ? normalizeLanguage(entry.result.lang) : lang;
    const numbered = numberedKind(element, kind);
    return {
      caption: translate('report.elementCaption', captionLang, { n: i + 1 }),
      kindCaption: numbered
        ? translate(`report.${numbered}Caption`, captionLang, { n: ++counts[numbered] })
        : '',
      paragraph: String(element?.paragraph ?? '').trim(),
      title: ns.composeElementTitle(element, file),
      kind,
      result: entry.result,
      footer: typeof element?.footer === 'string' ? element.footer : '',
      // The layout the Element was saved with, read from the payload the analysis wrote.
      widthMode: entry.result?.chart_options?.width_mode === 'full' ? 'full' : 'auto'
    };
  });
  return { lang, name: String(file?.name ?? '').trim(), blocks };
};

/** Between "Elemento 3" and "Tabela 2". Published for the DOCX writer. */
const CAPTION_SEPARATOR = ' · ';
ns.CAPTION_SEPARATOR = CAPTION_SEPARATOR;

/**
 * One printed block. The order — caption, paragraph, title, visual — follows the convention of an
 * academic results section: the prose introduces what the table then shows, so the paragraph sits
 * above the title rather than below the table.
 * @param {any} element
 * @param {any} result
 * @param {number} number 1-based position in the report.
 * @param {any} file
 * @param {string} lang
 */
function elementBlock(block, lang) {
  const parts = [];
  const kindCaption = block.kindCaption
    ? `<span class="statz-report-kind-caption">${CAPTION_SEPARATOR}${escapeHtml(block.kindCaption)}</span>`
    : '';
  parts.push(`<p class="statz-report-caption">${escapeHtml(block.caption)}${kindCaption}</p>`);
  if (block.paragraph) parts.push(`<p class="statz-report-paragraph">${escapeHtml(block.paragraph)}</p>`);
  if (block.title) parts.push(`<h2 class="statz-report-title">${escapeHtml(block.title)}</h2>`);
  parts.push(`<div class="statz-report-visual">${elementVisual(block, lang)}</div>`);
  return `<section class="statz-report-block">${parts.join('')}</section>`;
}

/**
 * How wide a chart is actually printed, in CSS pixels on A4.
 *
 * The page is 210mm wide with 15mm side margins, which is 180mm of content — about 680px at the
 * 96dpi CSS reference. The chart grid then gives each cell half of that minus its gap and padding
 * in `auto` mode, or nearly all of it in `full`. These are the numbers the image has to be drawn
 * at; drawing bigger and letting the page shrink it is what makes the labels unreadable.
 */
/**
 * How the running text of a report is set, published so Word and the print stylesheet apply the
 * same decisions rather than each inventing its own.
 *
 * Only the element's PARAGRAPH is justified and indented: that is the body of the report, and the
 * indent is what marks one paragraph off from the next without a blank line. The caption, the
 * title and the footer are labels, not prose — left aligned, no indent — so that an indent always
 * means "a paragraph starts here".
 *
 * `firstLineIndentPx` is half an inch (1.27 cm), which lands on a round 720 twips in Word and is
 * within a hair of the 1.25 cm most Brazilian report templates use.
 */
ns.REPORT_TEXT_STYLE = Object.freeze({
  lineHeight: 1.5,
  firstLineIndentPx: 48
});

/**
 * How a report table looks, in CSS pixels, published so the DOCX writer converts these numbers
 * rather than choosing its own. Word had no cell padding at all and its own default borders, so a
 * table that read as the same object on screen and on paper became a third thing in the export.
 *
 * The border is given as a flat hex because Word has no alpha: CBCCCE is rgba(48,50,61,.25)
 * composited on the white the report already paints, so the PDF is unchanged by stating it this
 * way and the two destinations can share one value.
 */
/**
 * The report typeface, published as one name so the CSS stack and the DOCX declaration cannot
 * drift. The Element and every axis label Plotly draws are Arial; the report was Georgia, which
 * made the running text the only serif thing a reader met. Arial is also the safe travelling
 * choice: present on Windows and macOS, substituted silently by Word Online, and metric-compatible
 * with Liberation Sans on Linux.
 */
ns.REPORT_FONT_NAME = 'Arial';
ns.REPORT_FONT_STACK = `${ns.REPORT_FONT_NAME}, Helvetica, sans-serif`;

ns.REPORT_TABLE_STYLE = Object.freeze({
  fontSizePx: 12,
  cellPaddingYPx: 5,
  cellPaddingXPx: 7,
  borderWidthPx: 1,
  borderColor: 'CBCCCE',
  headerFill: 'F5F5F5'
});

const PRINT_CONTENT_WIDTH_PX = 680;
const CHART_GRID_GAP_PX = 16;
const CHART_CELL_PADDING_PX = 12;
/**
 * How tall a chart is drawn, from how wide it is: it is NOT drawn from the width at all.
 *
 * The Element on screen is the reference, and there a chart is a fixed 400px tall at every width
 * (`.statz-chart` in the chart exporter). Two figures sharing a row are therefore narrower than a
 * full-width one but just as tall — visibly more upright, which is what the eye reads as the same
 * figure at half the width. Deriving the height from the width instead, by any ratio, flattens
 * exactly those two: a fixed 3:2 gave a 308px figure 205px, and even an axis allowance plus a
 * scaled plotting area gave it 279px against the 400px it has on screen.
 *
 * Plotly is why a constant works: its axis titles, tick labels and margins are ABSOLUTE sizes, so
 * they cost the same pixels on any canvas. Holding the height fixed hands the extra width to the
 * plotting area alone, which is the whole difference between the two width modes.
 */

/**
 * @param {number} _width - accepted so callers read as a rule, and so a width-dependent one could
 *   be reinstated here without touching either exporter.
 * @returns {number}
 */
ns.chartHeightFor = function (_width) {
  return exporters.CHART_CELL_HEIGHT_PX;
};

/**
 * The display width of every chart placeholder in `html`, in the order they appear.
 *
 * This mirrors the grid's own CSS, because the image has to be DRAWN at the size that CSS will
 * display it at. Three cases, and the third is the one that bites: a grid with an odd number of
 * cells centres its last one across both columns, capped at `min(75%, 760px)`. Drawn at the
 * two-column width and displayed at that cap, the last chart of three — or the only chart of one —
 * came out magnified by half, its labels larger than the report's own titles.
 *
 * @param {string} html
 * @param {any} options
 * @returns {number[]}
 */
function chartDisplayWidths(html, options) {
  const explicit = Number(options?.width);
  const inner = (box) => Math.round(box) - (2 * CHART_CELL_PADDING_PX);
  const twoColumn = inner((PRINT_CONTENT_WIDTH_PX - CHART_GRID_GAP_PX) / 2);
  const fullWidth = inner(PRINT_CONTENT_WIDTH_PX);
  const orphan = inner(Math.min(
    (exporters.CHART_GRID_ORPHAN_MAX_PERCENT / 100) * PRINT_CONTENT_WIDTH_PX,
    exporters.CHART_GRID_ORPHAN_MAX_PX
  ));

  // Where every grid and every cell starts, so a placeholder can be located in both.
  const gridStarts = [...html.matchAll(/class="statz-chart-grid[^"]*"/g)]
    .map((m) => ({ at: m.index ?? 0, full: m[0].includes('statz-chart-grid--full') }));
  const cellStarts = [...html.matchAll(/class="statz-chart-cell[^"]*"/g)].map((m) => m.index ?? 0);

  return [...html.matchAll(SPEC_ATTR)].map((match) => {
    if (Number.isFinite(explicit)) return explicit;
    const at = match.index ?? 0;
    let grid = null;
    for (const candidate of gridStarts) { if (candidate.at < at) grid = candidate; else break; }
    if (!grid) return twoColumn;
    if (grid.full) return fullWidth;

    const nextGrid = gridStarts.find((candidate) => candidate.at > grid.at);
    const limit = nextGrid ? nextGrid.at : html.length;
    // Every cell of this grid, warnings included: the `:nth-child` rule counts them too.
    const cells = cellStarts.filter((cell) => cell > grid.at && cell < limit);
    const mine = cells.filter((cell) => cell < at).length - 1;
    const isTrailingOdd = cells.length % 2 === 1 && mine === cells.length - 1;
    return isTrailingOdd ? orphan : twoColumn;
  });
}

/** Page geometry and the rules that keep a block from being split across sheets. */
const DOCUMENT_STYLES = `
  @page { size: A4; margin: 18mm 15mm; }
  body { font-family: ${ns.REPORT_FONT_STACK}; color: #30323D; margin: 0; }
  .statz-report { max-width: 210mm; margin: 0 auto; padding: 12mm; background: #fff; }
  .statz-report-header { border-bottom: 2px solid rgba(48,50,61,.15); padding-bottom: 12px; margin-bottom: 24px; }
  .statz-report-name { font-size: 20px; font-weight: bold; margin: 0; }
  /* The block itself MUST be breakable. An l x q element in chart mode emits one chart per list
     item, so a block that refuses to split would either overflow the sheet or push a nearly empty
     page ahead of it. What must not happen is an orphan: a caption, paragraph or title left alone
     at the foot of a page with its table overleaf. "break-after: avoid" keeps each of those glued
     to whatever follows, and only the atoms - one chart cell - refuse to split internally. */
  .statz-report-block { margin-bottom: 28px; }
  .statz-report-caption, .statz-report-paragraph, .statz-report-title {
    break-after: avoid; page-break-after: avoid;
  }
  .statz-report-visual .statz-chart { break-inside: avoid; page-break-inside: avoid; }
  /* A long table splits across sheets and repeats its header, rather than being kept whole. */
  .statz-report-visual thead { display: table-header-group; }
  .statz-report-visual tr { break-inside: avoid; page-break-inside: avoid; }
  .statz-report-caption { font-size: 11px; font-style: italic; color: rgba(48,50,61,.65); margin: 0 0 4px; line-height: ${ns.REPORT_TEXT_STYLE.lineHeight}; }
  /* Upright beside the italic "Elemento 3": two numberings, told apart at a glance. */
  .statz-report-kind-caption { font-style: normal; }
  .statz-report-paragraph { font-size: 13px; line-height: ${ns.REPORT_TEXT_STYLE.lineHeight}; margin: 0 0 10px; text-align: justify; text-indent: ${ns.REPORT_TEXT_STYLE.firstLineIndentPx}px; }
  .statz-report-title { font-size: 15px; font-weight: bold; margin: 0 0 8px; line-height: ${ns.REPORT_TEXT_STYLE.lineHeight}; }
  .statz-report-visual table { border-collapse: collapse; width: 100%; font-size: ${ns.REPORT_TABLE_STYLE.fontSizePx}px; }
  .statz-report-visual th, .statz-report-visual td { border: ${ns.REPORT_TABLE_STYLE.borderWidthPx}px solid #${ns.REPORT_TABLE_STYLE.borderColor}; padding: ${ns.REPORT_TABLE_STYLE.cellPaddingYPx}px ${ns.REPORT_TABLE_STYLE.cellPaddingXPx}px; text-align: left; }
  /* Labels left, values centred: every column but the first. Warning rows and the footer are a
     single spanning cell, hence a first child, and keep the left alignment. The DOCX writer and the
     app's own stylesheet (bubblescripts/styles/styles.html) state the same rule. */
  .statz-report-visual tr > :not(:first-child) { text-align: center; }
  .statz-report-visual th { background: #${ns.REPORT_TABLE_STYLE.headerFill}; }
  .statz-report-pending { font-size: 12px; font-style: italic; color: rgba(48,50,61,.55); }
  .statz-report-empty { font-size: 13px; font-style: italic; color: rgba(48,50,61,.55); }
  .statz-report-image { max-width: 100%; height: auto; }
  @media print {
    .statz-report { padding: 0; max-width: none; }
    /* The chart grid collapses to one column below 768px. On paper that query is evaluated against
       the PAGE box — A4 less its margins is about 680px — so it fires on every printed page and
       turned a two-column "auto" element into a stack of full-width figures. This document's width
       is known, so the breakpoint has nothing to decide here: restate the columns, scoped tightly
       enough (two classes) to outrank the fragment's own rule wherever it sits in the cascade.
       The values come from the exporter that owns them, so the two cannot drift apart. */
    .statz-report .statz-chart-grid { grid-template-columns: ${exporters.CHART_GRID_COLUMNS}; }
    .statz-report .statz-chart-grid--full { grid-template-columns: 1fr; }
    /* The live placeholder is a fixed box because Plotly needs one to draw into. A static image
       needs none: it is drawn at the cell height already, and once the page scales it down to fit
       a narrower column the box would leave it stranded in the top of an empty rectangle. */
    .statz-report .statz-chart--static { height: auto; }
    .statz-report .statz-chart-cell:last-child:nth-child(odd) {
      max-width: ${exporters.CHART_GRID_ORPHAN_MAX_WIDTH};
    }
  }
`;

/**
 * @param {string} title
 * @param {string} body
 * @param {string} lang
 */
function documentShell(title, body, lang) {
  return `<!DOCTYPE html>
<html lang="${lang.replace('_', '-')}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${DOCUMENT_STYLES}</style>
</head>
<body>
${body}
</body>
</html>`;
}

/**
 * Assemble the report body: header plus one block per element, or the empty-report notice.
 * @param {any} file
 * @param {Array<any>} elements
 * @param {{lang?: string}=} options
 */
function buildBody(file, elements, options) {
  const model = ns.buildFileReportModel(file, elements, options);
  const { lang, name } = model;

  const head = name
    ? `<header class="statz-report-header"><h1 class="statz-report-name">${escapeHtml(name)}</h1></header>`
    : '';

  const blocks = model.blocks.length > 0
    ? model.blocks.map((block) => elementBlock(block, lang)).join('')
    : `<p class="statz-report-empty">${escapeHtml(translate('report.empty', lang))}</p>`;

  return { lang, name, html: `<div class="statz-report">${head}${blocks}</div>` };
}

/**
 * The report as HTML, with charts left as `.statz-chart` placeholders for the MutationObserver
 * installed at bundle boot to render. This is the form to inject into a page — printing it is what
 * the browser's own "save as PDF" then acts on.
 *
 * @param {{name?: string, suffix?: string}} file
 * @param {Array<{title?: string, uses_suffix?: boolean, type?: string, result_json?: any, paragraph?: string, footer?: string, position?: number}>} elements
 * @param {{wrap?: boolean, lang?: string}=} options
 * @returns {string}
 */
ns.exportFileAsHTML = function (file, elements, options = {}) {
  const { lang, name, html } = buildBody(file, elements, options);
  if (!options?.wrap) return html;
  return documentShell(name || translate('table.title', lang), html, lang);
};

/**
 * Wrap a caller's progress callback so it cannot cost the export.
 *
 * Rasterising the charts is the slow part of every export, and it is serial, so without a count the
 * user watches a spinner that says nothing for what can be tens of seconds. The wrapper exists
 * because the callback belongs to the UI: one that throws — a stale Bubble binding, a disposed
 * element — must not lose a document that was otherwise finished.
 *
 * Called once with `(0, total)` before any work, so a caller can show the denominator immediately,
 * and once per chart ATTEMPTED afterwards. Attempted, not succeeded: a figure that fails to draw
 * still consumed the time, and a counter that stalled on it would look like a freeze.
 *
 * @param {((done: number, total: number) => void)|undefined} onProgress
 * @returns {(done: number, total: number) => void}
 */
ns.progressReporter = function (onProgress) {
  if (typeof onProgress !== 'function') return () => {};
  let broken = false;
  return (done, total) => {
    if (broken) return;
    try {
      onProgress(done, total);
    } catch (err) {
      broken = true; // Report once, then stop calling it; a callback that throws will throw again.
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[statz] the export progress callback threw; continuing without it.', err);
      }
    }
  };
};

const SPEC_ATTR = /<div class="statz-chart" data-spec="([^"]*)"[^>]*>\s*<\/div>/g;

/** Reverse of the attribute escaping done when the placeholder was written. */
function decodeSpec(attr) {
  const text = String(attr)
    .split('&quot;').join('"')
    .split('&lt;').join('<')
    .split('&gt;').join('>')
    .split('&amp;').join('&');
  return JSON.parse(text);
}

/**
 * The report with every chart already rasterised, so it needs no scripts and no Plotly to display.
 * This is the form to download as a file, and the input the DOCX layer will walk.
 *
 * Charts are swapped INTO the fragment the chart exporter produced rather than assembled here from
 * `result.analysis`: the grid, the warning banners and the footer legend then stay exactly as the
 * on-screen version, and only the placeholders change.
 *
 * `renderChart` is injectable so this path can be tested without a browser. The default,
 * `chartSpecToImage`, needs a real DOM and has never been exercised outside one — keeping it behind
 * a default argument confines that gap to a single line instead of the whole assembler.
 *
 * @param {{name?: string, suffix?: string}} file
 * @param {Array<any>} elements
 * @param {{wrap?: boolean, lang?: string, renderChart?: (spec: any, opts: any) => Promise<string>, width?: number, height?: number, scale?: number, format?: string}=} options
 * @returns {Promise<string>}
 */
ns.exportFileAsStaticHTML = async function (file, elements, options = {}) {
  const { lang, name, html } = buildBody(file, elements, options);
  const render = options?.renderChart || chartSpecToImage;

  // Each placeholder is rendered at the size it will be DISPLAYED at, and `scale` supplies the
  // resolution. Rendering large and displaying small is what shrank the text: Plotly's font sizes
  // are absolute (11px), so a chart drawn for a 900px canvas and printed into a 308px column has
  // its labels reduced to under 3pt beside 11pt body text. Drawn at 308px, the same 11px label
  // stays 11px — a little over 8pt on paper, which is the conventional size for a figure.
  const widths = chartDisplayWidths(html, options);
  const specs = [...html.matchAll(SPEC_ATTR)].map((match, i) => ({ attr: match[1], width: widths[i] }));

  const progress = ns.progressReporter(options?.onProgress);
  progress(0, specs.length);

  const images = [];
  let drawn = 0;
  for (const spec of specs) {
    let image = null;
    try {
      image = await render(decodeSpec(spec.attr), {
        width: spec.width,
        height: ns.chartHeightFor(spec.width),
        // Screen resolution looks serrated on paper; 2x is the smallest step that stops it.
        scale: options?.scale ?? 2,
        format: options?.format ?? 'png'
      });
    } catch (err) {
      // One chart that cannot be drawn must not cost the whole report — but it must not vanish in
      // silence either. A blank figure with no console line is undiagnosable from the outside.
      image = null;
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[statz] a chart could not be rendered for export; it will be blank.', err);
      }
    }
    images.push(image);
    progress(++drawn, specs.length);
  }

  let cursor = 0;
  const staticHtml = html.replace(SPEC_ATTR, () => {
    const image = images[cursor++];
    return image
      ? `<div class="statz-chart statz-chart--static"><img class="statz-report-image" src="${image}" alt=""></div>`
      : '<div class="statz-chart statz-chart--static"></div>';
  });

  if (!options?.wrap) return staticHtml;
  return documentShell(name || translate('table.title', lang), staticHtml, lang);
};

/**
 * Print the report, which is how the reader gets a PDF: the browser's own print dialog offers
 * "Save as PDF" on every platform, and what it saves is vector text, not a screenshot.
 *
 * The document is printed from a hidden IFRAME rather than from the page itself. Printing the page
 * would mean hiding the app's chrome - panels, navigation, the editor - with print CSS aimed at
 * Bubble's generated markup, which changes whenever the page is edited. The iframe carries only
 * what this module emitted, so its print output cannot be disturbed by the app around it. It also
 * avoids the popup blocker that a new window would face.
 *
 * The charts are already images: the document comes from `exportFileAsStaticHTML`, so the iframe
 * needs no Plotly, no bundle and no scripts at all.
 *
 * @param {{name?: string, suffix?: string}} file
 * @param {Array<any>} elements
 * @param {{lang?: string, renderChart?: Function, width?: number, height?: number, scale?: number}=} options
 * @returns {Promise<void>} resolves once the print dialog has been asked for.
 */
ns.printFileReport = async function (file, elements, options = {}) {
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('printFileReport requires a browser environment'));
  }
  const html = await ns.exportFileAsStaticHTML(file, elements, { ...options, wrap: true });

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:210mm;height:297mm;border:0;';
  document.body.appendChild(frame);

  const cleanup = () => { try { frame.remove(); } catch (_e) { /* already gone */ } };

  try {
    await new Promise((resolve) => {
      frame.addEventListener('load', () => resolve(undefined), { once: true });
      frame.srcdoc = html;
    });

    const frameDoc = frame.contentDocument;
    // Data URLs usually decode before load fires, but "usually" prints a blank chart when it does
    // not. Waiting on each image costs nothing and removes the race.
    const images = frameDoc ? Array.from(frameDoc.images) : [];
    await Promise.all(images.map((img) => (
      img.complete ? Promise.resolve() : new Promise((resolve) => {
        img.addEventListener('load', () => resolve(undefined), { once: true });
        img.addEventListener('error', () => resolve(undefined), { once: true });
      })
    )));

    const frameWindow = frame.contentWindow;
    if (!frameWindow) throw new Error('printFileReport: the print frame did not initialise');
    // Removing the frame the instant `print()` returns cancels the dialog in some browsers, so the
    // frame is kept until the print job is done and reaped on a timer if that event never comes.
    frameWindow.addEventListener('afterprint', cleanup, { once: true });
    // Unreferenced where the runtime allows it: in a browser this is a harmless fallback timer,
    // but a referenced 60s timer holds Node's event loop open, so every test run that printed
    // once took a minute to exit. Browsers return a number from setTimeout and skip this.
    const reaper = setTimeout(cleanup, 60000);
    if (reaper && typeof (/** @type {any} */ (reaper).unref) === 'function') (/** @type {any} */ (reaper)).unref();
    frameWindow.focus();
    frameWindow.print();
  } catch (err) {
    cleanup();
    throw err;
  }
};

export default ns;

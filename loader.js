// @ts-check
// Extracted and adapted from bubble/scripts_html/loader.html
import { loadScript } from './utils.js';

const CDN = {
  jstat: "https://cdn.jsdelivr.net/npm/jstat@1.9.6/dist/jstat.min.js",
  simplestats: "https://cdn.jsdelivr.net/npm/simple-statistics@7.8.3/dist/simple-statistics.min.js",
  plotly: "https://cdn.jsdelivr.net/npm/plotly.js-cartesian-dist-min@2.35.2/plotly-cartesian.min.js",
  jstat_alt: "https://unpkg.com/jstat@1.9.6/dist/jstat.min.js",
  simplestats_alt: "https://unpkg.com/simple-statistics@7.8.3/dist/simple-statistics.min.js",
  plotly_alt: "https://unpkg.com/plotly.js-cartesian-dist-min@2.35.2/plotly-cartesian.min.js",
};

/**
 * Promise-based loader for external scripts (compatible with Bubble free plan).
 * @param {string} src
 * @returns {Promise<string>}
 */
export function loadScriptP(src) {
  return new Promise((resolve, reject) => {
    try {
      if (typeof document !== 'undefined' && document.querySelector('script[src="' + src + '"]')) return resolve('cached');
      loadScript(src, () => resolve(src));
      const scriptEl = typeof document !== 'undefined' && document.querySelector('head script[src="' + src + '"]');
      if (scriptEl) scriptEl.onerror = () => reject(new Error('Loading fail: ' + src));
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Quick readiness/health snapshot for loaded adapters.
 * @returns {{jStat:boolean,simpleStatistics:boolean,stdlib:boolean,plotly:boolean}}
 */
export function health() {
  const ns = (typeof window !== 'undefined' ? (window.Statz || window.Utils) : undefined) || {};
  const plotlyRef = ns.plotly || (typeof window !== 'undefined' ? /** @type {any} */ (window).Plotly : null);
  return {
    jStat: !!ns.jStat,
    simpleStatistics: !!(ns.simpleStatistics || (typeof window !== 'undefined' && (window.ss || window.simpleStatistics))),
    stdlib: !!(ns.stdlibStats && typeof ns.stdlibStats.chi2test === 'function'),
    plotly: !!(plotlyRef && typeof plotlyRef.newPlot === 'function')
  };
}

const STDLIB_STATS_VERSION = '0.3.2';

// Subpath entry points the library actually calls, reached through `getStatsLib()`
// in json/_env.js. Keys are the property names the call sites expect; values are
// the jsDelivr subpaths.
//
// Importing the `@stdlib/stats` umbrella instead costs the WHOLE namespace: its
// `/+esm` root is a re-export barrel, so the browser walks out to 533 chunks and
// ~2.7 MB of JavaScript in a 6-level request waterfall. These seven entry points
// come to 391 chunks and ~1.2 MB — same functions.
//
// Add to this list when a call site in json/numeric.js or json/contingency.js
// adopts a new stdlib function. Exported so test/helpers/stdlib_stats.mjs can
// build the same namespace from local node_modules — one source of truth, so the
// Node and browser paths cannot drift apart.
/** @type {Record<string, string>} */
export const STDLIB_STATS_PARTS = {
  chi2test: 'chi2test',
  ttest2: 'ttest2',
  anova1: 'anova1',
  kruskalTest: 'kruskal-test',
  bartlettTest: 'bartlett-test',
  kstest: 'kstest',
  // Curated replacements for tests the core used to compute itself. `wilcoxon` is the one that
  // changes numbers: it is exact for small n where the hand-rolled version used a normal
  // approximation. `ttest` and `binomialTest` were adopted for their own sake — both agreed with
  // the code they replaced to floating-point noise.
  wilcoxon: 'wilcoxon',
  ttest: 'ttest',
  binomialTest: 'binomial-test'
};

// Nested access: json/contingency.js reads `stats.base.dists.chisquare.cdf`.
export const STDLIB_CHISQUARE_CDF = 'base/dists/chisquare/cdf';

/**
 * Dynamically import the stdlib-js stats entry points the library uses (ESM) if not
 * present, assembling them into the same shape the umbrella package exposes.
 * @param {any=} nsArg Optional namespace to attach to
 * @returns {Promise<'ok'|void>}
 */
export function loadStdlibStats(nsArg) {
  const ns = nsArg || (typeof window !== 'undefined' ? (window.Statz || window.Utils) : undefined) || {};
  if (ns.stdlibStats) return Promise.resolve('ok');
  // jsDelivr's +esm endpoint keeps nested imports pinned to npm versions.
  /** @param {string} subpath */
  const url = (subpath) => `https://cdn.jsdelivr.net/npm/@stdlib/stats@${STDLIB_STATS_VERSION}/${subpath}/+esm`;
  /** @param {any} mod */
  const unwrap = (mod) => (mod && mod.default) || mod;
  const names = Object.keys(STDLIB_STATS_PARTS);
  return Promise.all([
    ...names.map(name => import(url(STDLIB_STATS_PARTS[name]))),
    import(url(STDLIB_CHISQUARE_CDF))
  ])
    .then(mods => {
      /** @type {Record<string, any>} */
      const stats = {};
      names.forEach((name, i) => { stats[name] = unwrap(mods[i]); });
      stats.base = { dists: { chisquare: { cdf: unwrap(mods[names.length]) } } };
      ns.stdlibStats = stats;
      return /** @type {'ok'} */ ('ok');
    })
    .catch(e => { console.warn('Stdlib failed; going without it:', e); });
}

/**
 * Load external deps (jStat, simple-statistics) from CDN with fallbacks.
 * @param {any=} nsArg Optional namespace to attach adapters to
 */
export async function loadDeps(nsArg) {
  const ns = nsArg || (typeof window !== 'undefined' ? (window.Statz || window.Utils) : undefined) || {};
  try {
    await Promise.all([
      loadScriptP(CDN.jstat),
      loadScriptP(CDN.simplestats)
    ]);
  } catch (e) {
    console.warn('First CDN failed; using fallbacks.', e);
    await Promise.all([
      loadScriptP(CDN.jstat_alt),
      loadScriptP(CDN.simplestats_alt)
    ]);
  }
  if (typeof window !== 'undefined') {
    ns.jStat = window.jStat || null;
    // Keep simple-statistics separate to avoid overwriting stdlib
    ns.simpleStatistics = window.ss || window.simpleStatistics || ns.simpleStatistics || null;
  }
}

/**
 * Load Plotly (cartesian-dist-min) from CDN with fallback. Plotly attaches itself to
 * window.Plotly; we mirror it to `ns.plotly` for parity with other adapters and so that
 * health() can detect it without touching the global directly.
 * @param {any=} nsArg Optional namespace to attach to
 * @returns {Promise<string|void>}
 */
export function loadPlotly(nsArg) {
  const ns = nsArg || (typeof window !== 'undefined' ? (window.Statz || window.Utils) : undefined) || {};
  if (ns.plotly) return Promise.resolve('ok');
  return loadScriptP(CDN.plotly)
    .catch(() => loadScriptP(CDN.plotly_alt))
    .then(() => {
      if (typeof window !== 'undefined') {
        ns.plotly = /** @type {any} */ (window).Plotly || null;
      }
      return 'ok';
    })
    .catch(e => { console.warn('Plotly failed; chart rendering will be unavailable:', e); });
}

/**
 * Browser-side helper to render Plotly chart specs emitted by `runAnalysis(mode='chart')`
 * after the `exportCombinedAsChartHTML` output has been mounted to the DOM. Sweeps
 * `.statz-chart` placeholders inside `rootEl` (defaults to `document`), parses each
 * `data-spec` attribute as JSON, and invokes `Plotly.newPlot`. Idempotent — already
 * rendered cells (marked via `data-rendered="1"`) are skipped on subsequent calls.
 *
 * @param {ParentNode=} rootEl Optional container; defaults to `document`.
 * @returns {{ rendered:number, skipped:number, failed:number }}
 */
export function renderCharts(rootEl) {
  const summary = { rendered: 0, skipped: 0, failed: 0 };
  if (typeof document === 'undefined') return summary;
  const Plotly = /** @type {any} */ (typeof window !== 'undefined' ? /** @type {any} */ (window).Plotly : null);
  if (!Plotly || typeof Plotly.newPlot !== 'function') {
    console.warn('renderCharts: window.Plotly not available; ensure loadPlotly() resolved.');
    return summary;
  }
  const root = rootEl || document;
  const cells = root.querySelectorAll('.statz-chart');
  cells.forEach((/** @type {any} */ div) => {
    const outcome = drawChart(div, Plotly);
    summary[outcome] += 1;
  });
  return summary;
}

/**
 * Draw one `.statz-chart` placeholder. Shared by `renderCharts` (everything at once) and the
 * lazy queue of `startAutoRender` (only what is near the screen).
 * @private
 * @param {any} div
 * @param {any} Plotly
 * @returns {'rendered'|'skipped'|'failed'}
 */
function drawChart(div, Plotly) {
  if (div.dataset && div.dataset.rendered === '1') return 'skipped';
  try {
    const specRaw = div.getAttribute('data-spec');
    if (!specRaw) return 'failed';
    const spec = JSON.parse(specRaw);
    // Spec-carried config wins over defaults (per-chart `staticPlot`, etc, injected by
    // driver.runAnalysis from Analysis_options like `chart_interactive`).
    const plotConfig = { responsive: true, displayModeBar: false, ...(spec.config || {}) };
    Plotly.newPlot(div, spec.data, spec.layout, plotConfig);
    if (div.dataset) div.dataset.rendered = '1';
    // Container-resize observer: Plotly's `responsive:true` only reacts to WINDOW
    // resize, not container resize. On Bubble's initial page load the placeholder
    // often has clientWidth=0 at newPlot time (layout hasn't settled), and Plotly
    // falls back to its default 700×450 dimensions — overflowing the HTML element.
    // Installing a ResizeObserver snaps the chart to the container whenever the
    // container's size becomes valid (initial layout, reorder, window resize,
    // popup open/close, sidebar toggle, etc.). Idempotent per div, self-cleans
    // once the div is detached.
    installChartResizeObserver(div, Plotly);
    return 'rendered';
  } catch (e) {
    console.error('renderCharts: failed to render chart cell', e);
    return 'failed';
  }
}

// ---------------------------------------------------------------------------
// Lazy drawing. A File with 50 chart Elements held 326 charts, and Plotly took 23–39 ms each:
// drawing them all on mount froze the page for 7 s, and again for 10 s when a Database change
// re-ran 40 Elements (Firefox, 2026-12-12). Only the charts near the screen are drawn now; the
// rest wait until the user scrolls to them. Their space is already taken, since `.statz-chart`
// has a fixed height, so the page does not grow while drawing.
// ---------------------------------------------------------------------------

// How far beyond the visible area a chart starts drawing: one screen above and below. A margin
// widens only the observer's own root, so a chart inside a group that scrolls on its own is
// watched by an observer rooted at that group (one per group); the others by the window's.
// `scrollMargin` is passed too, for browsers that apply it to scrolling groups in between.
const LAZY_MARGIN = '100% 0px 100% 0px';
// Drawing time per turn before the page gets to answer again. One chart takes more than this,
// so in practice each turn draws one chart.
const LAZY_SLICE_MS = 24;

// `groups` is weak, so a scrolling group Bubble removes takes its observer with it.
/** @typedef {{ IO: any, windowObserver: any, groups: WeakMap<any, any>, queue: any[], scheduled: boolean }} LazyState */

/** @type {LazyState | null} */
let _lazy = null;

/**
 * The lazy queue, created on first use. Null without IntersectionObserver, and the caller then
 * draws at once, as before.
 * @private
 * @param {any} win
 * @returns {LazyState | null}
 */
function lazyQueue(win) {
  if (_lazy) return _lazy;
  const IO = win && win.IntersectionObserver;
  if (typeof IO !== 'function') return null;
  _lazy = { IO, windowObserver: null, groups: new WeakMap(), queue: [], scheduled: false };
  return _lazy;
}

/**
 * The observer for charts under `root` (null: the window), created on first use.
 * @private
 * @param {LazyState} state
 * @param {any} root
 * @param {any} win
 */
function observerFor(state, root, win) {
  let io = root ? state.groups.get(root) : state.windowObserver;
  if (io) return io;
  io = new state.IO((/** @type {any[]} */ entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.unobserve(entry.target);
      state.queue.push(entry.target);
    }
    scheduleDrain(state, win);
  }, { root, rootMargin: LAZY_MARGIN, scrollMargin: LAZY_MARGIN });
  if (root) state.groups.set(root, io); else state.windowObserver = io;
  return io;
}

/**
 * The nearest ancestor that scrolls vertically on its own, or null for the window. A group with
 * `overflow: auto` whose content fits does not count: Bubble sets overflow on groups that never
 * scroll, such as an Element's result.
 * @private
 * @param {any} div
 * @param {any} win
 */
function scrollRoot(div, win) {
  if (typeof win.getComputedStyle !== 'function') return null;
  const doc = div.ownerDocument;
  let el = div.parentElement;
  while (el && doc && el !== doc.body && el !== doc.documentElement) {
    const overflowY = win.getComputedStyle(el).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el;
    el = el.parentElement;
  }
  return null;
}

/**
 * @private
 * @param {LazyState} state
 * @param {any} win
 */
function scheduleDrain(state, win) {
  if (state.scheduled || state.queue.length === 0) return;
  state.scheduled = true;
  const run = () => drainQueue(state, win);
  // After a frame, so what was drawn is painted before the next chart starts.
  if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(() => setTimeout(run, 0));
  else setTimeout(run, 0);
}

/**
 * Draw queued charts for one turn, those on screen first, then hand the page back.
 * @private
 * @param {LazyState} state
 * @param {any} win
 */
function drainQueue(state, win) {
  state.scheduled = false;
  const Plotly = win && win.Plotly;
  if (!Plotly || typeof Plotly.newPlot !== 'function') return;
  state.queue = state.queue.filter((div) => div.isConnected && !(div.dataset && div.dataset.rendered === '1'));
  const height = Number(win.innerHeight) || 0;
  /** @param {any} div */
  const distance = (div) => {
    const r = typeof div.getBoundingClientRect === 'function' ? div.getBoundingClientRect() : null;
    if (!r) return 0;
    if (r.bottom > 0 && r.top < height) return 0;
    return r.top >= height ? r.top - height : -r.bottom;
  };
  state.queue.sort((a, b) => distance(a) - distance(b));
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const t0 = now();
  while (state.queue.length > 0) {
    drawChart(state.queue.shift(), Plotly);
    if (now() - t0 >= LAZY_SLICE_MS) break;
  }
  scheduleDrain(state, win);
}

/**
 * Hand every undrawn placeholder under `root` to the lazy queue, or draw them at once when the
 * browser has no IntersectionObserver.
 * @private
 * @param {any} root
 */
function queueCharts(root) {
  const win = /** @type {any} */ (typeof window !== 'undefined' ? window : null);
  const state = lazyQueue(win);
  if (!state) { renderCharts(root); return; }
  root.querySelectorAll('.statz-chart').forEach((/** @type {any} */ div) => {
    if (div._statzObserver || (div.dataset && div.dataset.rendered === '1')) return;
    const io = observerFor(state, scrollRoot(div, win), win);
    div._statzObserver = io;
    io.observe(div);
  });
}

/**
 * Attach a ResizeObserver to a rendered chart placeholder that keeps the Plotly
 * figure sized to its container. Guarded to install exactly once per div; the
 * observer disconnects itself when the div leaves the DOM. Debounced to one
 * resize per animation frame to avoid layout thrash if multiple size events fire
 * in the same tick.
 * @private
 * @param {any} div The `.statz-chart` element already rendered by Plotly.newPlot.
 * @param {any} Plotly The global Plotly reference (already validated by caller).
 */
function installChartResizeObserver(div, Plotly) {
  if (!div || div._statzResizeObserver) return;
  const RO = /** @type {any} */ (typeof window !== 'undefined' ? /** @type {any} */ (window).ResizeObserver : null);
  if (typeof RO !== 'function') return; // Environment without ResizeObserver — skip silently.
  let pending = false;
  const ro = new RO(() => {
    if (!div.isConnected) {
      ro.disconnect();
      delete div._statzResizeObserver;
      return;
    }
    if (pending) return;
    pending = true;
    const raf = /** @type {any} */ (typeof window !== 'undefined' ? /** @type {any} */ (window).requestAnimationFrame : null);
    /** @param {() => void} cb */
    const schedule = (cb) => (typeof raf === 'function' ? raf(cb) : setTimeout(cb, 16));
    schedule(() => {
      pending = false;
      if (!div.isConnected) { ro.disconnect(); delete div._statzResizeObserver; return; }
      try { Plotly.Plots.resize(div); } catch (_e) { /* ignore */ }
    });
  });
  ro.observe(div);
  div._statzResizeObserver = ro;
}

// Module-scoped guard so multiple invocations of startAutoRender install only one
// observer. Exported implicitly via a getter on the returned object below for tests.
let _autoRenderInstalled = false;

/**
 * Install a `MutationObserver` that hands every `.statz-chart` placeholder reaching the DOM to
 * the lazy queue, which draws it once it comes within a screen of the visible area. Idempotent — subsequent calls after the first are
 * no-ops. Safe to invoke in Node (early-returns without `document`).
 *
 * **Why this exists.** The self-rendering inline `<script>` embedded by
 * `exportCombinedAsChartHTML` does not execute when the host page injects HTML via
 * `Element.innerHTML` — a browser security rule that Bubble's HTML element hits by
 * design. Installing a MutationObserver at bundle boot lifts that constraint: any
 * `.statz-chart` reaching the DOM (regardless of how it got there) gets rendered.
 *
 * Called at the end of `initDeps()` so every Bubble page picks it up for free. Direct
 * invocation is also supported for pages/tests that manage `initDeps` themselves.
 *
 * @returns {{ installed: boolean }} Whether *this call* installed the observer.
 */
export function startAutoRender() {
  if (typeof document === 'undefined') return { installed: false };
  if (_autoRenderInstalled) return { installed: false };
  _autoRenderInstalled = true;
  // Initial sweep for anything already mounted.
  try { queueCharts(document); } catch (_e) { /* ignore */ }
  const win = /** @type {any} */ (typeof window !== 'undefined' ? window : null);
  const MO = win && win.MutationObserver;
  if (typeof MO !== 'function') return { installed: true };
  const observer = new MO((mutations) => {
    let needsSweep = false;
    for (const m of mutations) {
      // Cleanup: disconnect ResizeObservers on charts being removed. Bubble reorders
      // Elements by detach+reattach; without this, each detached div leaks its
      // observer (ResizeObserver holds a strong ref to its target).
      const removedNodes = m.removedNodes || [];
      for (const node of removedNodes) {
        if (!node || node.nodeType !== 1) continue;
        const el = /** @type {any} */ (node);
        const removed = (el.classList && el.classList.contains('statz-chart'))
          ? [el]
          : (typeof el.querySelectorAll === 'function' ? Array.from(el.querySelectorAll('.statz-chart')) : []);
        removed.forEach((/** @type {any} */ d) => {
          if (d._statzObserver) {
            try { d._statzObserver.unobserve(d); } catch (_e) { /* ignore */ }
          }
          if (d._statzResizeObserver) {
            try { d._statzResizeObserver.disconnect(); } catch (_e) { /* ignore */ }
            delete d._statzResizeObserver;
          }
        });
      }
      // Added: schedule a sweep if any new chart placeholder appeared.
      if (!needsSweep) {
        const addedNodes = m.addedNodes || [];
        for (const node of addedNodes) {
          if (!node || node.nodeType !== 1) continue;
          const el = /** @type {any} */ (node);
          const isChart = (el.classList && el.classList.contains('statz-chart'))
            || (typeof el.querySelector === 'function' && el.querySelector('.statz-chart'));
          if (isChart) { needsSweep = true; break; }
        }
      }
    }
    if (needsSweep) {
      // Sweep the whole document. Charts already drawn or already queued are skipped,
      // so re-fires are cheap.
      try { queueCharts(document); } catch (_e) { /* ignore */ }
    }
  });
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    // Body not yet available (loader running before DOM ready) — wait once.
    document.addEventListener('DOMContentLoaded', () => {
      if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    }, { once: true });
  }
  return { installed: true };
}

/** Test-only reset. Not part of the public API. */
export function _resetAutoRenderForTests() {
  _autoRenderInstalled = false;
  _lazy = null;
}

/**
 * Convert a single Plotly chart spec to a base64 image data URL via off-screen rendering.
 * Used by DOCX export pipelines (the natural client-side path: render → `Plotly.toImage` →
 * embed in document). Each call is self-contained — host div is created, plotted, captured,
 * and removed before resolving.
 *
 * @param {{ data: any[], layout?: any }} spec Plotly figure spec ({data, layout}).
 * @param {{ width?: number, height?: number, format?: 'png'|'svg'|'jpeg'|'webp' }=} options Render dimensions and output format. Defaults: 800×500 px PNG.
 * @returns {Promise<string>} Data URL (e.g., `data:image/png;base64,…`).
 */
export function chartSpecToImage(spec, options = {}) {
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('chartSpecToImage requires a browser environment'));
  }
  const Plotly = /** @type {any} */ (typeof window !== 'undefined' ? /** @type {any} */ (window).Plotly : null);
  if (!Plotly || typeof Plotly.newPlot !== 'function' || typeof Plotly.toImage !== 'function') {
    return Promise.reject(new Error('window.Plotly not available; ensure loadPlotly() resolved before exporting.'));
  }
  if (!spec || !Array.isArray(spec.data)) {
    return Promise.reject(new Error('chartSpecToImage: invalid spec — expected {data: any[], layout?: any}.'));
  }
  const width = Number.isFinite(Number(options.width)) ? Number(options.width) : 800;
  const height = Number.isFinite(Number(options.height)) ? Number(options.height) : 500;
  const format = options.format || 'png';
  // Screen resolution serrates once the image lands on paper or in a Word document; the caller
  // asks for a multiplier and Plotly renders at that scale. Defaults to 1 so on-screen callers
  // see exactly what they saw before.
  const scale = Number.isFinite(Number(options.scale)) && Number(options.scale) > 0
    ? Number(options.scale)
    : 1;
  const host = document.createElement('div');
  host.style.cssText = `position:absolute;left:-9999px;top:-9999px;width:${width}px;height:${height}px;`;
  document.body.appendChild(host);
  return Plotly.newPlot(host, spec.data, spec.layout || {}, { displayModeBar: false, staticPlot: true })
    .then(() => Plotly.toImage(host, { format, width, height, scale }))
    .finally(() => {
      try { Plotly.purge(host); } catch (_e) { /* ignore */ }
      host.remove();
    });
}

/**
 * Batch variant of `chartSpecToImage`. Renders serially (DOM manipulation is single-threaded
 * and parallel `newPlot` calls on hidden hosts have shown flakiness in practice).
 *
 * @param {Array<{ data:any[], layout?:any }>} specs
 * @param {{ width?:number, height?:number, format?:'png'|'svg'|'jpeg'|'webp' }=} options
 * @returns {Promise<string[]>} Array of data URLs in input order.
 */
export async function chartSpecsToImages(specs, options) {
  /** @type {string[]} */
  const out = [];
  if (!Array.isArray(specs)) return out;
  for (const spec of specs) {
    // eslint-disable-next-line no-await-in-loop
    out.push(await chartSpecToImage(spec, options));
  }
  return out;
}

/**
 * Walk a `runAnalysis(mode='chart')` result and produce an image-ready entry per chart cell.
 * Warning entries pass through with `image: null` and the translated `warning` string —
 * UI/DOCX assembly should render them as flagged blocks (same UX as the HTML grid).
 *
 * @param {{ analysis: Array<any> }} resultObj
 * @param {{ width?:number, height?:number, format?:'png'|'svg'|'jpeg'|'webp' }=} options
 * @returns {Promise<Array<{ predictor:string|null, response:string|null, image:string|null, warning:string|null }>>}
 */
export async function analysisResultToImages(resultObj, options) {
  /** @type {Array<{ predictor:string|null, response:string|null, image:string|null, warning:string|null }>} */
  const out = [];
  if (!resultObj || !Array.isArray(resultObj.analysis)) return out;
  for (const entry of resultObj.analysis) {
    const predictor = entry?.predictor ?? null;
    const response = entry?.response ?? null;
    if (entry?.table?.warning) {
      out.push({ predictor, response, image: null, warning: entry.table.warning });
      continue;
    }
    if (entry?.chart?.spec) {
      // eslint-disable-next-line no-await-in-loop
      const image = await chartSpecToImage(entry.chart.spec, options);
      out.push({ predictor, response, image, warning: null });
    }
  }
  return out;
}

/**
 * Convenience initializer: load every adapter, then return health.
 *
 * The three loaders run concurrently because none of them reads what the others
 * write — `loadDeps` attaches jStat/simple-statistics, `loadStdlibStats` attaches
 * stdlibStats, `loadPlotly` attaches Plotly. Awaiting them in sequence used to
 * park the (large) Plotly download behind stdlib's whole request waterfall, which
 * dominated first paint on Bubble pages since build.mjs invokes this inline.
 *
 * `Promise.all` preserves the previous failure semantics: `loadStdlibStats` and
 * `loadPlotly` swallow their own errors, so only a `loadDeps` failure rejects.
 *
 * @param {any=} nsArg Optional namespace to attach adapters to
 */
export async function initDeps(nsArg) {
  const ns = nsArg || (typeof window !== 'undefined' ? (window.Statz || window.Utils) : undefined) || {};
  await Promise.all([
    loadDeps(ns),
    loadStdlibStats(ns),
    loadPlotly(ns)
  ]);
  // Install the DOM observer that auto-renders chart placeholders. Idempotent —
  // safe even when initDeps is invoked more than once. Bubble's HTML element
  // injects our fragment via innerHTML, which strips <script> execution; the
  // observer is what actually invokes renderCharts when a new placeholder mounts.
  startAutoRender();
  return health();
}

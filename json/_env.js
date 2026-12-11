import { formatNumberLocale, formatPValue, formatConfidenceLevel, resolveSeparators, PVALUE_DECIMALS, PVALUE_THRESHOLD } from '../format_utils.js';
import { trimPunctuation } from '../string_utils.js';

export function getNS() {
  return (typeof globalThis !== 'undefined' && (globalThis.Statz || globalThis.Utils)) || {};
}

export function getJStat() {
  return (typeof globalThis !== 'undefined' && globalThis.jStat) || getNS().jStat;
}

export function getSS() {
  const g = typeof globalThis !== 'undefined' ? globalThis : {};
  const ns = getNS();
  return ns.simpleStatistics || g.ss || g.simpleStatistics || ns.stdlibStats || null;
}

// stdlib or nothing. This used to fall back to simple-statistics, which has none of the functions
// its callers ask for (`chi2test`, `ttest2`, `kstest`…): the fallback only hid that stdlib was missing.
export function getStatsLib() {
  return getNS().stdlibStats || null;
}

/**
 * Throw when a library the analysis depends on has not loaded.
 *
 * Without stdlib the analysis does not fail by itself, it changes: `isNormal` cannot run its KS test
 * and answers false, so two normal groups are compared with Mann-Whitney instead of Student's t. The
 * p-value is different and nothing says so. An error is visible; a swapped test is not.
 */
export function assertStatsLibraries() {
  const g = /** @type {any} */ (typeof globalThis !== 'undefined' ? globalThis : {});
  const ns = getNS();
  const missing = [
    getJStat() ? null : 'jStat',
    (ns.simpleStatistics || g.ss || g.simpleStatistics) ? null : 'simple-statistics',
    typeof ns.stdlibStats?.chi2test === 'function' ? null : 'stdlib'
  ].filter(Boolean);
  if (missing.length) {
    throw new Error('Stat-z: statistics libraries not loaded (' + missing.join(', ') + '). Wait for Statz.initDeps().');
  }
}

export { formatNumberLocale, formatPValue, formatConfidenceLevel, resolveSeparators, trimPunctuation, PVALUE_DECIMALS, PVALUE_THRESHOLD };

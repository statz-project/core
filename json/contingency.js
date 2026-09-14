// @ts-check
import { getStatsLib, getJStat, formatNumberLocale, formatConfidenceLevel } from './_env.js';
import { getDefaultMissingLabel, getTestLabel, normalizeLanguage, translate } from '../i18n/index.js';
import factors from './factors.js';

const ns = {};

/**
 * Two-sided Fisher's exact test for 2x2 tables.
 * @returns {number} p-value
 */
ns.fisherExact2x2 = function (a, b, c, d) {
  function factorial(n) { if (n === 0 || n === 1) return 1; let res = 1; for (let i = 2; i <= n; i++) res *= i; return res; }
  function hypergeom(a, b, c, d) {
    return (factorial(a + b) * factorial(c + d) * factorial(a + c) * factorial(b + d)) /
      (factorial(a) * factorial(b) * factorial(c) * factorial(d) * factorial(a + b + c + d));
  }
  const observed = hypergeom(a, b, c, d);
  let p = 0;
  for (let i = 0; i <= a + b && i <= a + c; i++) {
    const j = a + b - i; const k = a + c - i; const l = d + b - j;
    if (i < 0 || j < 0 || k < 0 || l < 0) continue;
    const prob = hypergeom(i, j, k, l); if (prob <= observed) p += prob;
  }
  return p;
};

/**
 * Compute odds ratio and risk ratio with 95% confidence intervals for a 2x2 contingency table.
 *
 * Convention: table is [[a, b], [c, d]] where rows index the predictor levels and columns
 * index the response levels. OR/RR are computed treating row 0 as the "reference" exposure
 * group and column 0 as the "outcome present" — this matches the natural reading order of
 * the rendered table but is purely conventional.
 *
 * Haldane–Anscombe correction (+0.5 to every cell) is applied when any cell is 0, to avoid
 * divisions by zero in OR/RR or in their log-variance.
 *
 * @param {number} a observed[0][0]
 * @param {number} b observed[0][1]
 * @param {number} c observed[1][0]
 * @param {number} d observed[1][1]
 * @returns {{odds_ratio:{value:number,ci_lower:number,ci_upper:number}, risk_ratio:{value:number,ci_lower:number,ci_upper:number}}}
 */
ns.computeEffectSizes2x2 = function (a, b, c, d, alpha = 0.05) {
  // The interval follows `alpha`, like everything else that judges significance here. It was pinned
  // at 1.96 while the test beside it ran at whatever the reader chose, so a table decided at 0.20
  // still reported a 95% interval — and an OR whose interval excludes 1 at one level while the
  // p-value is read at another says two different things about the same 2×2.
  const jStat = getJStat();
  const Z = jStat?.normal?.inv ? Math.abs(jStat.normal.inv(1 - (alpha / 2), 0, 1)) : 1.96;
  // Haldane–Anscombe correction when any cell is zero
  if (a === 0 || b === 0 || c === 0 || d === 0) {
    a += 0.5; b += 0.5; c += 0.5; d += 0.5;
  }
  // Odds ratio
  const or = (a * d) / (b * c);
  const orSE = Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
  const lnOR = Math.log(or);
  const orLower = Math.exp(lnOR - Z * orSE);
  const orUpper = Math.exp(lnOR + Z * orSE);
  // Risk ratio: row 0 = "exposed", column 0 = "outcome"
  const p1 = a / (a + b);
  const p2 = c / (c + d);
  const rr = p1 / p2;
  const rrSE = Math.sqrt((1 - p1) / a + (1 - p2) / c);
  const lnRR = Math.log(rr);
  const rrLower = Math.exp(lnRR - Z * rrSE);
  const rrUpper = Math.exp(lnRR + Z * rrSE);
  return {
    odds_ratio: { value: +or.toFixed(4), ci_lower: +orLower.toFixed(4), ci_upper: +orUpper.toFixed(4) },
    risk_ratio: { value: +rr.toFixed(4), ci_lower: +rrLower.toFixed(4), ci_upper: +rrUpper.toFixed(4) }
  };
};

/**
 * Adjusted standardized residuals for contingency tables.
 */
ns.computeAdjustedResiduals = function (observed, expected, rowSums, colSums, total) {
  const residuals = [];
  for (let i = 0; i < observed.length; i++) {
    residuals[i] = [];
    for (let j = 0; j < observed[0].length; j++) {
      const o = observed[i][j]; const e = expected[i][j]; const ri = rowSums[i]; const cj = colSums[j];
      const denom = Math.sqrt(e * (1 - ri / total) * (1 - cj / total));
      const res = denom > 0 ? (o - e) / denom : 0; residuals[i][j] = +res.toFixed(4);
    }
  }
  return residuals;
};

/** Convert contingency object to matrix with row/col keys. */
ns.convertContingencyObjectToMatrix = function (contingency) {
  const rowKeys = Object.keys(contingency); const colSet = new Set();
  rowKeys.forEach(r => { Object.keys(contingency[r]).forEach(c => colSet.add(c)); });
  const colKeys = Array.from(colSet);
  const matrix = rowKeys.map(r => colKeys.map(c => contingency[r][c] ?? 0));
  return { matrix, rowKeys, colKeys };
};

/**
 * Cross-tabulation of qualitative predictor vs qualitative response.
 * @param {string[]} predictorVals
 * @param {string[]} responseVals
 * @param {(ctx:{count:number,percent:number,rowTotal:number,colTotal:number})=>string=} formatFn
 * @param {{with_residuals?:boolean,residual_symbols?:{greater:string,lower:string},alpha?:number,percent_by?:'row'|'col'|'total',lang?:string,effect_size_type?:'odds_ratio'|'risk_ratio'}=} options
 * @param {{rowLabels?:string[]|null,colLabels?:string[]|null}=} labels
 */
ns.summarize_q_q = function (predictorVals, responseVals, formatFn, options = {}, labels = {}) {
  const { rowLabels = null, colLabels = null } = labels;
  const lang = normalizeLanguage(options?.lang);
  const withResiduals = options?.with_residuals ?? true;
  const withEffectSizes = options?.with_effect_sizes === true;
  const residualSymbols = options?.residual_symbols ?? {
    greater: translate('table.legends.residualGreaterSymbol', lang),
    lower: translate('table.legends.residualLowerSymbol', lang)
  };
  const alpha = options?.alpha ?? 0.05;
  const percentBy = ['row', 'col', 'total'].includes(/** @type {any} */ (options?.percent_by)) ? options.percent_by : 'row';
  const groupLabel = translate('table.columns.group', lang);
  const pValueLabel = translate('table.columns.pValue', lang);
  const table = {}; const totalByRow = {}; const totalByCol = {};
  predictorVals.forEach((pred, i) => {
    if (factors.isMissingValue(pred) || factors.isMissingValue(responseVals[i])) return;
    const row = String(pred).trim(); const col = String(responseVals[i]).trim();
    if (!table[row]) table[row] = {};
    if (!table[row][col]) table[row][col] = 0;
    table[row][col]++;
    totalByRow[row] = (totalByRow[row] || 0) + 1;
    totalByCol[col] = (totalByCol[col] || 0) + 1;
  });
  // Denominator for percent_by: 'total' — the complete-case pairs, i.e. the same population the
  // row and column margins are built from.
  const grandTotal = Object.values(totalByRow).reduce((sum, n) => sum + /** @type {number} */ (n), 0);
  const levelsOf = (vals) => [...new Set(vals.filter(v => !factors.isMissingValue(v)).map(v => String(v).trim()))].sort();
  const rowLevels = rowLabels ?? levelsOf(predictorVals);
  const colLevels = colLabels ?? levelsOf(responseVals);
  const stats = getStatsLib();
  const observed = rowLevels.map(r => colLevels.map(c => table[r]?.[c] || 0));
  const test = (() => {
    const rows = observed.length; const cols = observed[0]?.length ?? 0;
    const rowSums = observed.map(r => r.reduce((a, b) => a + b, 0));
    const colSums = Array(cols).fill(0);
    for (let j = 0; j < cols; j++) {
      for (let i = 0; i < rows; i++) colSums[j] += observed[i][j];
    }
    const total = rowSums.reduce((a, b) => a + b, 0);
    const expected = observed.map((_, i) => colSums.map((_, j) => (rowSums[i] * colSums[j]) / total));
    const is2x2 = rows === 2 && cols === 2;
    const hasSmallExpected = expected.flat().some(v => v < 5);
    let method = null;
    let method_key = null;
    // Key and label set together — same setter as numeric.js. `test_used` is translated and so
    // cannot identify a test across languages; `test_key` is the stable id the i18n key implies.
    const setTest = (/** @type {string} */ key) => { method_key = key; method = getTestLabel(key, lang); };
    let p_value = null;
    let residuals = null;
    let residualsAnnotated = null;
    let used_resid_greater = false;
    let used_resid_lower = false;
    // Whether this table HAS residuals to show, as opposed to whether it is currently showing
    // them. The two must not be conflated: `has_residuals` is derived from this, and gating the
    // `with_residuals` option on "currently showing" would make the toggle one-way — switching it
    // off would remove the flag, which would remove the option, leaving no way to switch it back
    // on. Computed independently of the toggle so a table that merely has the display disabled
    // stays distinguishable from one whose test was not significant.
    let residuals_available = false;
    // A contingency test needs at least two rows AND two columns: df = (rows-1)(cols-1), so a
    // 1×1, 2×1 or 1×2 table has df = 0 and no test exists. stdlib does not reject these — it
    // returns {statistic: 0, df: 0, pValue: 0}, reporting the strongest possible significance for
    // the weakest possible evidence, with the chi-square name attached. Leave method and p_value
    // null so the exporter prints the missing-value marker; the counts and percentages below are
    // unaffected and still reach the reader.
    if (rows < 2 || cols < 2) {
      // No test: method and p_value stay null.
    } else if (is2x2 && hasSmallExpected) {
      const p = ns.fisherExact2x2(observed[0][0], observed[0][1], observed[1][0], observed[1][1]);
      setTest('fisherExact');
      p_value = +p.toFixed(4);
    } else {
      const result = stats?.chi2test(observed, { correct: false });
      setTest('chiSquare');
      p_value = +(result?.pValue?.toFixed?.(4) ?? NaN);
    }
    if (Number.isFinite(p_value) && p_value < alpha) {
      const matrix = ns.computeAdjustedResiduals(observed, expected, rowSums, colSums, total);
      // The cell cut-off follows `alpha`, like the omnibus gate just above it. It was pinned at
      // 1.96 — the two-sided z for 0.05 — which made the option half-connected: raising alpha to
      // 0.20 opened this branch for a table at p = 0.135 and then found nothing to mark, because
      // its residuals are ±1.494 and the cell test was still being run at 0.05. One table, two
      // significance levels, and an option that visibly did nothing. Falls back to 1.96 when jStat
      // is absent, which is both the conventional value and the previous behaviour.
      const jStat = getJStat();
      const residualCutoff = jStat?.normal?.inv
        ? Math.abs(jStat.normal.inv(1 - (alpha / 2), 0, 1))
        : 1.96;
      residuals_available = matrix.some(row => row.some(value => Math.abs(value) > residualCutoff));
      // `used_resid_*` keeps its narrower meaning — a symbol was actually printed — because the
      // exporter's footer legend keys off it, and a legend for symbols nobody can see is worse
      // than no legend. Same reason `posthoc_residuals` stays null when the display is off.
      if (withResiduals) {
        residuals = matrix;
        residualsAnnotated = matrix.map(row => row.map(value => {
          if (value > residualCutoff) { used_resid_greater = true; return residualSymbols.greater; }
          if (value < -residualCutoff) { used_resid_lower = true; return residualSymbols.lower; }
          return '';
        }));
      }
    }
    // Effect sizes for 2×2 tables: odds ratio + risk ratio with 95% CI. OPT-IN — the columns are an
    // extra analysis the reader asks for, not part of the baseline cross-tab. When off the
    // computation is skipped outright, the same contract `with_residuals` has with
    // `posthoc_residuals` (null rather than computed-and-hidden).
    const effect_sizes = (is2x2 && withEffectSizes)
      ? ns.computeEffectSizes2x2(observed[0][0], observed[0][1], observed[1][0], observed[1][1], alpha)
      : null;
    return { method, method_key, p_value, residuals, residualsAnnotated, used_resid_greater, used_resid_lower, residuals_available, effect_sizes };
  })();
  const annotated = test.residualsAnnotated || [];
  const showEffectSizes = !!test.effect_sizes && rowLevels.length === 2 && colLevels.length === 2;
  const effectSizeType = options?.effect_size_type === 'risk_ratio' ? 'risk_ratio' : 'odds_ratio';
  const effectSizeCol = showEffectSizes
    ? translate(effectSizeType === 'risk_ratio' ? 'table.columns.riskRatio' : 'table.columns.oddsRatio', lang)
    : null;
  const ciCol = showEffectSizes ? translate('table.columns.ciLevel', lang, { level: formatConfidenceLevel(alpha, lang) }) : null;
  const columns = showEffectSizes
    ? [groupLabel, ...colLevels, effectSizeCol, ciCol, pValueLabel]
    : [groupLabel, ...colLevels, pValueLabel];
  const rows = rowLevels.map((row, i) => {
    const result = { [groupLabel]: row };
    colLevels.forEach((col, j) => {
      const count = table[row]?.[col] || 0;
      const totalRef = percentBy === 'total' ? grandTotal
        : percentBy === 'col' ? totalByCol[col]
        : totalByRow[row];
      const percent = totalRef > 0 ? (count / totalRef) * 100 : 0;
      const percentFormatted = formatFn ? null : formatNumberLocale(percent, 1, lang);
      const formatted = formatFn ? formatFn({ count, percent, rowTotal: totalByRow[row] ?? 0, colTotal: totalByCol[col] ?? 0, tableTotal: grandTotal }) : `${count} (${percentFormatted}%)`;
      const symbol = annotated[i]?.[j] ?? '';
      result[col] = `${formatted}${symbol}`;
    });
    if (showEffectSizes && test.effect_sizes) {
      if (i === 0) {
        result[effectSizeCol] = translate('table.effectSizes.ref', lang);
        result[ciCol] = '';
      } else {
        const stat = test.effect_sizes[effectSizeType];
        result[effectSizeCol] = formatNumberLocale(stat.value, 2, lang);
        result[ciCol] = `${formatNumberLocale(stat.ci_lower, 2, lang)}–${formatNumberLocale(stat.ci_upper, 2, lang)}`;
      }
    }
    result[pValueLabel] = '';
    return result;
  });
  return {
    columns,
    rows,
    test_used: test.method,
    test_key: test.method_key,
    p_value: test.p_value,
    posthoc_residuals: test.residuals,
    used_resid_greater: test.used_resid_greater,
    used_resid_lower: test.used_resid_lower,
    residuals_available: test.residuals_available,
    effect_sizes: test.effect_sizes,
    percent_by: percentBy,
    lang
  };
};



/**
 * Compare K paired binary qualitative responses (Profile B, q-binary).
 *
 * Pipeline:
 *  - Aligns rows across `responses` (array of K binary string vectors). Drops rows where
 *    any of the K values is missing.
 *  - Maps to 0/1 using each response's level order (first level alphabetically = 0;
 *    overridden by `levels` if provided).
 *  - For K = 2: McNemar test (exact binomial for small discordant pairs; χ² with
 *    continuity correction otherwise).
 *  - For K ≥ 3: Cochran's Q test.
 *
 * @param {string[][]} responses K arrays of binary qualitative values.
 * @param {string[]} labels Display labels for each momento.
 * @param {Function|null} [formatFn]
 * @param {Record<string,any>} [options]
 * @param {{levels?:string[]|null}} [meta] Optional 2-element level order shared across all responses; otherwise inferred per-call from the first response's distinct values.
 * @returns {{columns:string[], rows:Array<Record<string,any>>, test_used:string|null, p_value:number, n:number, k:number, lang:string}|null}
 */
ns.summarize_q_binary_paired = function (responses, labels, formatFn = null, options = {}, meta = {}) {
  const lang = normalizeLanguage(options?.lang);
  const stats = getStatsLib();
  const K = responses.length;
  if (K < 2) return null;
  const len = Math.min(...responses.map((r) => r?.length ?? 0));
  if (len < 1) return null;

  // Determine the two binary levels: declared meta.levels wins; otherwise use the
  // UNION of distinct non-empty values across all responses (handles monovariate first
  // response — e.g., all 'no' at baseline before any switching occurs).
  /** @type {string[]} */
  const declared = Array.isArray(meta?.levels) ? meta.levels.filter(Boolean) : [];
  const inferred = declared.length === 2
    ? declared
    : [...new Set(responses.flatMap((r) => r.map((v) => v?.toString().trim())).filter(Boolean))].sort();
  if (inferred.length !== 2) return null;
  const [level0, level1] = inferred;

  // Complete-case row alignment + binary mapping.
  /** @type {number[][]} */
  const aligned = Array.from({ length: K }, () => []);
  for (let i = 0; i < len; i++) {
    const row = [];
    let ok = true;
    for (let k = 0; k < K; k++) {
      const raw = responses[k][i]?.toString().trim() ?? '';
      if (raw === level0) row.push(0);
      else if (raw === level1) row.push(1);
      else { ok = false; break; }
    }
    if (ok) for (let k = 0; k < K; k++) aligned[k].push(row[k]);
  }
  const n = aligned[0].length;
  if (n < 1) return null;

  let method = null;
  let method_key = null;
  // Key and label set together — see the setter in `summarize_q_q` above.
  const setTest = (/** @type {string} */ key) => { method_key = key; method = getTestLabel(key, lang); };
  let p_value = NaN;
  let test_stat = null;

  if (K === 2) {
    // McNemar: counts of discordant pairs.
    let b = 0, c = 0;  // b = (level1, level0), c = (level0, level1) — discordant
    for (let i = 0; i < n; i++) {
      const a0 = aligned[0][i]; const a1 = aligned[1][i];
      if (a0 === 1 && a1 === 0) b++;
      else if (a0 === 0 && a1 === 1) c++;
    }
    const discordant = b + c;
    if (discordant === 0) {
      setTest('mcnemar');
      p_value = 1;
      test_stat = 0;
    } else if (discordant < 25) {
      // Exact binomial at p = 0.5. stdlib's two-sided rule is the method of small p-values, which
      // coincides with the `min(1, 2 × P(X ≤ k))` this replaces because the null here is always
      // symmetric — verified identical across the range, the capped-at-1 cases included.
      const k = Math.min(b, c);
      p_value = stats ? stats.binomialTest(k, discordant, { p: 0.5 }).pValue : NaN;
      setTest('mcnemar');
      test_stat = Math.abs(b - c);
    } else {
      // McNemar χ² with continuity correction.
      const chi = Math.pow(Math.abs(b - c) - 1, 2) / discordant;
      test_stat = chi;
      setTest('mcnemar');
      p_value = stats ? 1 - stats.base.dists.chisquare.cdf(chi, 1) : NaN;
    }
  } else {
    // Cochran's Q: rows = subjects, cols = momentos, values ∈ {0,1}.
    // Q = k(k-1) Σ_j (C_j - T/k)² / (k·T - Σ_i R_i²), df = k - 1.
    const rowSums = new Array(n).fill(0);
    const colSums = new Array(K).fill(0);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < K; k++) {
        rowSums[i] += aligned[k][i];
        colSums[k] += aligned[k][i];
      }
    }
    const T = rowSums.reduce((a, b) => a + b, 0);
    const meanC = T / K;
    const num = K * (K - 1) * colSums.reduce((acc, Cj) => acc + (Cj - meanC) ** 2, 0);
    const denom = K * T - rowSums.reduce((acc, Ri) => acc + Ri * Ri, 0);
    let Q;
    if (denom === 0) { Q = 0; p_value = 1; }
    else {
      Q = num / denom;
      p_value = stats ? 1 - stats.base.dists.chisquare.cdf(Q, K - 1) : NaN;
    }
    test_stat = Q;
    setTest('cochranQ');
  }

  // Build display table — rows = level breakdown per momento, cols = momentos + p-value.
  const groupLabel = translate('table.columns.variable', lang) || 'Statistic';
  const pValueLabel = translate('table.columns.pValue', lang) || 'p-value';
  const fmt = (/** @type {number} */ v, decimals = 4) => Number.isFinite(v) ? v.toFixed(decimals) : '';
  const rowsByLevel = [{ [groupLabel]: level0 }, { [groupLabel]: level1 }, { [groupLabel]: 'n' }];
  for (let k = 0; k < K; k++) {
    const col = labels[k];
    const ones = aligned[k].reduce((a, b) => a + b, 0);
    const zeros = n - ones;
    const pctZero = n > 0 ? (zeros / n) * 100 : 0;
    const pctOne = n > 0 ? (ones / n) * 100 : 0;
    // `formatNumberLocale`, not `toFixed`: this was the one summarizer printing its percentages
    // unlocalized, so a pt_br paired table read "32 (32.0%)" one row above a "6,25 ± 2,06" written
    // by every other summarizer, and beside its own "p = 0,002".
    rowsByLevel[0][col] = `${zeros} (${formatNumberLocale(pctZero, 1, lang)}%)`;
    rowsByLevel[1][col] = `${ones} (${formatNumberLocale(pctOne, 1, lang)}%)`;
    rowsByLevel[2][col] = String(n);
  }
  rowsByLevel[0][pValueLabel] = '';
  rowsByLevel[1][pValueLabel] = '';
  // Left empty like every other summarizer: the p-value belongs to the TABLE, not to a row, and
  // `combineAnalysisAsSingleTable` renders it once on the predictor header row — localised through
  // formatPValue and carrying the test symbol that ties it to the footer legend. Writing it here
  // too printed the same number twice in one table, the second copy raw.
  rowsByLevel[2][pValueLabel] = '';

  return {
    columns: [groupLabel, ...labels, pValueLabel],
    rows: rowsByLevel,
    test_used: method,
    test_key: method_key,
    p_value: Number.isFinite(p_value) ? +p_value.toFixed(4) : NaN,
    test_statistic: Number.isFinite(test_stat) ? +test_stat.toFixed(4) : NaN,
    n,
    k: K,
    lang
  };
};


export default ns;

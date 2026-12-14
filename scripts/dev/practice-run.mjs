// Runs the practice spreadsheet's examples through the core, as the app would after an import.
// Shared by test/practice_data.test.mjs (does each example land on its test?) and, from stage 3 of
// dev-docs/HELP_SYSTEM.md, by the help repo's build (the table each topic shows).

import { Statz } from '../../index.js';
import statistics from '../../test/helpers/stdlib_stats.mjs';
import jStat from 'jstat';
import * as simpleStatistics from 'simple-statistics';
import {
  PRACTICE_COLUMNS, PRACTICE_EXAMPLES, buildPracticeRows, practiceTable
} from './practice-data.mjs';

globalThis.Statz = Statz;
Statz.stdlibStats = statistics;
Statz.jStat = jStat;
Statz.simpleStatistics = simpleStatistics;

const DB_ID = 'practice_db';
const hashOf = (key) => 'practice_' + key;

/**
 * The practice data as an imported Database: rows keyed by the header, every value a string or
 * null, as the import hands them to `parseColumns`.
 * @param {string} lang
 * @param {ReturnType<typeof buildPracticeRows>=} rows
 */
export function practiceDatabase(lang, rows = buildPracticeRows()) {
  const { header, cells } = practiceTable(/** @type {any} */ (lang), rows);
  const records = cells.map((line) => Object.fromEntries(
    header.map((h, k) => [h, line[k] === null ? null : String(line[k])])
  ));
  return Statz.parseColumns(JSON.stringify(records), PRACTICE_COLUMNS.map(hashOf),
    `practice-data-${lang}.xlsx`, '2026-12-13T00:00:00.000Z');
}

/**
 * Run one topic's example, with its Element options (`more.options` added on top).
 * @param {string} topicId a key of PRACTICE_EXAMPLES
 * @param {string} lang
 * @param {{ rows?: ReturnType<typeof buildPracticeRows>, database?: any, options?: any }=} more
 * @returns {{ result: any, flags: string[], testKeys: string[] }}
 */
export function runPracticeExample(topicId, lang, more = {}) {
  const example = PRACTICE_EXAMPLES[topicId];
  if (!example) throw new Error('No practice example for ' + topicId);
  const database = more.database || practiceDatabase(lang, more.rows);
  const byHash = new Map(database.columns.map((c) => [c.col_hash, c]));
  const sig = (key, role) => {
    const column = byHash.get(hashOf(key));
    return JSON.stringify({
      database_id: DB_ID, col_hash: column.col_hash, col_var_index: null,
      col_label: column.col_label, role
    });
  };
  const out = Statz.runAnalysis(
    example.predictors.map((k) => sig(k, 'predictor')),
    example.responses.map((k) => sig(k, 'response')),
    { [DB_ID]: database },
    { lang, mode: 'table', ...(example.options || {}), ...(more.options || {}) }
  );
  const flags = Array.isArray(out.flags) ? out.flags : [...(out.flags || [])];
  return { result: out.result, flags, testKeys: Statz.getTestKeysFromResult(out.result) };
}

/**
 * One topic's example as the help shows it: the columns in each role, by their labels in `lang`,
 * the table the Element would render, from the app's own exporter, and the method whose table a
 * concept reads (null when the table is the topic's own), for the page's link to it.
 * @param {string} topicId a key of PRACTICE_EXAMPLES
 * @param {string} lang
 * @returns {{ predictors: string[], responses: string[], table: string, sameAs: string | null }}
 */
export function practiceExampleView(topicId, lang) {
  const example = PRACTICE_EXAMPLES[topicId];
  if (!example) throw new Error('No practice example for ' + topicId);
  const labels = practiceTable(/** @type {any} */ (lang)).header;
  const labelOf = (key) => labels[PRACTICE_COLUMNS.indexOf(key)];
  const { result } = runPracticeExample(topicId, lang);
  return {
    predictors: example.predictors.map(labelOf),
    responses: example.responses.map(labelOf),
    table: Statz.exportCombinedAsHTML(Statz.combineAnalysisAsSingleTable(result)),
    sameAs: example.sameAs || null
  };
}

// The help's build reaches the examples through this one module.
export { PRACTICE_EXAMPLES };

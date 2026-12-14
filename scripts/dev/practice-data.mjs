// The practice spreadsheet of the help (dev-docs/HELP_SYSTEM.md, stage 2): the file a new user
// downloads, imports and analyses while reading the Quick start and the topics' examples.
// Dev-only: never bundled, never shipped. Its numbers reach the help through the help repo's build.
//
// One story, simple enough for any field: a walking programme for adults with high blood pressure,
// an intervention group and a control group, measured at three visits. The same seed gives the
// same rows in the three languages; only the labels change.
//
// As few rows as the coverage allows. A teacher's class of Free accounts, each importing the file,
// multiplies every row in Bubble's workload units, so the rows are the fewest with which every
// help topic still has an example that lands on ITS test (or, for a summary, shows its feature). PRACTICE_EXAMPLES below lists them, and
// test/practice_data.test.mjs runs each one through the core: changing a number here that moves an
// example to another test fails that test, not the help.
//
// The effects are planted, each for one example:
//   - Income band on the pressure at visit 1           → ANOVA + Tukey
//   - Area on the distance to a park (spread grows)    → Welch's ANOVA + Games-Howell
//   - Area on the minutes walked (skewed)              → Kruskal-Wallis + Dunn
//   - Group on the pressure at visit 3                 → t-test
//   - Group on the minutes walked (skewed)             → Mann-Whitney
//   - Group on walking 150 min at visit 3              → chi-square
//   - Group on an adverse event (rare)                 → Fisher's exact test
//   - Age and the pressure at visit 1                  → Pearson
//   - Minutes walked and the pressure at visit 3       → Spearman
//   - Pressure, visit 1 → 2 (a steady drop)            → paired t-test
//   - Pressure, visit 2 → 3 (a drop led by the walkers) → Wilcoxon signed-rank
//   - Pressure, visits 1, 2 and 3                      → Friedman
//   - Walking 150 min, visit 1 → 2                     → McNemar
//   - Walking 150 min, visits 1, 2 and 3               → Cochran's Q
//   - Health conditions                                → a list column
// One participant missed visit 3, so the missing-value handling has something to show.
//
//   node scripts/dev/practice-data.mjs     # writes the three .xlsx files to dev-docs/help/
//
// The files go to Bubble's storage by hand; the help page offers the one in the reader's language.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeXlsx } from './xlsx.mjs';

export const PRACTICE_ROWS = 36;
export const PRACTICE_SEED = 20261214;

/** Column keys, in the spreadsheet's order. */
export const PRACTICE_COLUMNS = [
  'id', 'group', 'sex', 'age', 'income', 'area', 'conditions',
  'sbp1', 'sbp2', 'sbp3', 'walk1', 'walk2', 'walk3', 'minutes', 'park', 'adverse'
];

export const PRACTICE_LANGS = {
  en_us: {
    file: 'statz-practice-data.xlsx',
    sheet: 'Data',
    columns: {
      id: 'ID', group: 'Group', sex: 'Sex', age: 'Age', income: 'Income', area: 'Area',
      conditions: 'Health conditions',
      sbp1: 'Systolic pressure (visit 1)', sbp2: 'Systolic pressure (visit 2)',
      sbp3: 'Systolic pressure (visit 3)',
      walk1: 'Walks 150 min a week (visit 1)', walk2: 'Walks 150 min a week (visit 2)',
      walk3: 'Walks 150 min a week (visit 3)',
      minutes: 'Minutes walked a week (visit 3)', park: 'Distance to a park (km)',
      adverse: 'Adverse event'
    },
    group: ['Intervention', 'Control'],
    sex: ['Female', 'Male'],
    income: ['Low', 'Middle', 'High'],
    area: ['Urban', 'Suburban', 'Rural'],
    yesNo: ['Yes', 'No'],
    conditions: ['Diabetes', 'High cholesterol', 'Obesity', 'Smoking']
  },
  pt_br: {
    file: 'statz-dados-de-pratica.xlsx',
    sheet: 'Dados',
    columns: {
      id: 'ID', group: 'Grupo', sex: 'Sexo', age: 'Idade', income: 'Renda', area: 'Área',
      conditions: 'Condições de saúde',
      sbp1: 'Pressão sistólica (visita 1)', sbp2: 'Pressão sistólica (visita 2)',
      sbp3: 'Pressão sistólica (visita 3)',
      walk1: 'Caminha 150 min por semana (visita 1)', walk2: 'Caminha 150 min por semana (visita 2)',
      walk3: 'Caminha 150 min por semana (visita 3)',
      minutes: 'Minutos de caminhada por semana (visita 3)', park: 'Distância até um parque (km)',
      adverse: 'Evento adverso'
    },
    group: ['Intervenção', 'Controle'],
    sex: ['Feminino', 'Masculino'],
    income: ['Baixa', 'Média', 'Alta'],
    area: ['Urbana', 'Periurbana', 'Rural'],
    yesNo: ['Sim', 'Não'],
    conditions: ['Diabetes', 'Colesterol alto', 'Obesidade', 'Tabagismo']
  },
  es_es: {
    file: 'statz-datos-de-practica.xlsx',
    sheet: 'Datos',
    columns: {
      id: 'ID', group: 'Grupo', sex: 'Sexo', age: 'Edad', income: 'Ingresos', area: 'Zona',
      conditions: 'Condiciones de salud',
      sbp1: 'Presión sistólica (visita 1)', sbp2: 'Presión sistólica (visita 2)',
      sbp3: 'Presión sistólica (visita 3)',
      walk1: 'Camina 150 min por semana (visita 1)', walk2: 'Camina 150 min por semana (visita 2)',
      walk3: 'Camina 150 min por semana (visita 3)',
      minutes: 'Minutos de caminata por semana (visita 3)', park: 'Distancia a un parque (km)',
      adverse: 'Evento adverso'
    },
    group: ['Intervención', 'Control'],
    sex: ['Femenino', 'Masculino'],
    income: ['Bajos', 'Medios', 'Altos'],
    area: ['Urbana', 'Periurbana', 'Rural'],
    yesNo: ['Sí', 'No'],
    conditions: ['Diabetes', 'Colesterol alto', 'Obesidad', 'Tabaquismo']
  }
};

/**
 * The example behind each help topic: the variables an Element takes, and what the core must run on
 * them. `predictors` and `responses` are column keys; no predictor is Profile B, the responses
 * being the moments. `options` are the Element's options for that table, `testKey` the test it
 * must land on (none for a descriptive table), and `sameAs` the method whose example a concept
 * reads (dev-docs/HELP_SYSTEM.md, stage 5): the page links to it.
 *
 * Roles as the app names them: the RESPONSE is the table's columns (Group, Income, Area) and the
 * PREDICTOR its rows (the measured variable), as in Panel_manage_variables and the Element. With
 * a numeric and a factor the core keeps the factor in the columns either way, so the swap changes
 * no result, only the name each role carries in the help.
 */
// The numeric summaries end with n: the app's default shows no group size, and the help shows it
// can. The rank tests show the median first and the mean after it, so the reader sees both apart.
const MEAN_N = Object.freeze({ stat_options_by_group: ['mean_sd', 'n'] });
const MEDIAN_MEAN_N = Object.freeze({ stat_options_by_group: ['median_iqr', 'mean_sd', 'n'] });

const METHOD_EXAMPLES = {
  tStudent: { predictors: ['sbp3'], responses: ['group'], testKey: 'tStudent', options: MEAN_N },
  mannWhitney: { predictors: ['minutes'], responses: ['group'], testKey: 'mannWhitney', options: MEDIAN_MEAN_N },
  anova: { predictors: ['sbp1'], responses: ['income'], testKey: 'anova', flag: 'has_tukey', options: MEAN_N },
  welchAnova: { predictors: ['park'], responses: ['area'], testKey: 'welchAnova', flag: 'has_games_howell', options: MEAN_N },
  kruskalWallis: { predictors: ['minutes'], responses: ['area'], testKey: 'kruskalWallis', flag: 'has_kruskal_sign', options: MEDIAN_MEAN_N },
  chiSquare: { predictors: ['walk3'], responses: ['group'], testKey: 'chiSquare' },
  fisherExact: { predictors: ['adverse'], responses: ['group'], testKey: 'fisherExact' },
  pearson: { predictors: ['age'], responses: ['sbp1'], testKey: 'pearson' },
  spearman: { predictors: ['minutes'], responses: ['sbp3'], testKey: 'spearman' },
  pairedT: { predictors: [], responses: ['sbp1', 'sbp2'], testKey: 'pairedT', options: MEAN_N },
  wilcoxonSigned: { predictors: [], responses: ['sbp2', 'sbp3'], testKey: 'wilcoxonSigned', options: MEDIAN_MEAN_N },
  friedman: { predictors: [], responses: ['sbp1', 'sbp2', 'sbp3'], testKey: 'friedman', options: MEDIAN_MEAN_N },
  mcnemar: { predictors: [], responses: ['walk1', 'walk2'], testKey: 'mcnemar' },
  cochranQ: { predictors: [], responses: ['walk1', 'walk2', 'walk3'], testKey: 'cochranQ' }
};

/** The post-hoc topics share their test's table (Tukey's is ANOVA's): the post-hoc is its footer. */
const POSTHOC_OF = { tukey: 'anova', gamesHowell: 'welchAnova', dunn: 'kruskalWallis' };

/** Concepts read in a method's table: the table is the method's, the prose points at the idea, and
 *  the page links to the method's topic. */
export const PRACTICE_SAME_AS = Object.freeze({
  pValue: 'tStudent', nullHypothesis: 'fisherExact', smallSample: 'fisherExact',
  normality: 'mannWhitney', homoscedasticity: 'welchAnova', multipleComparisons: 'anova',
  confidenceInterval: 'pearson', standardizedResiduals: 'chiSquare'
});

/** Concepts that are a feature of a table of their own. */
const OWN_EXAMPLES = {
  meanSd: {
    predictors: ['age', 'sbp1'], responses: [],
    options: { stat_options_numeric: ['min', 'max', 'mean_sd', 'n_missing', 'n'] }
  },
  // Median first, then the mean, to read them apart on a skewed variable.
  medianIqr: {
    predictors: ['minutes'], responses: [],
    options: { stat_options_numeric: ['min', 'max', 'median_iqr', 'mean_sd', 'n_missing', 'n'] }
  },
  frequencyPercent: { predictors: ['walk3'], responses: [] },
  effectSize: { predictors: ['walk3'], responses: ['group'], testKey: 'chiSquare', options: { with_effect_sizes: true } },
  listExpansion: { predictors: ['conditions'], responses: ['group'], testKey: 'chiSquare' }
};

export const PRACTICE_EXAMPLES = {
  ...METHOD_EXAMPLES,
  ...Object.fromEntries(Object.entries(POSTHOC_OF).map(([id, method]) => [id, { ...METHOD_EXAMPLES[method] }])),
  ...Object.fromEntries(Object.entries(PRACTICE_SAME_AS).map(([id, method]) => [id, { ...METHOD_EXAMPLES[method], sameAs: method }])),
  ...OWN_EXAMPLES
};

// mulberry32: small, seedable, and the same in every Node version.
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The rows, drawn once as numbers and indexes into the label lists. Language-free: `practiceTable`
 * writes them in a language.
 * @param {number=} seed
 */
export function buildPracticeRows(seed = PRACTICE_SEED) {
  const rand = prng(seed);
  const normal = (mean, sd) => {
    const u = 1 - rand(), v = rand();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const shuffled = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  // Balanced by design, as a study would be: 18 per group, 12 per income band and per area.
  const thirds = Array.from({ length: PRACTICE_ROWS }, (_, i) => i % 3);
  const income = shuffled(thirds);
  const area = shuffled(thirds);
  const adverse = new Set(shuffled([...Array(PRACTICE_ROWS / 2).keys()].map((k) => 2 * k)).slice(0, 4));
  const dropout = 2 * Math.floor(rand() * (PRACTICE_ROWS / 2)) + 1;

  const rows = [];
  for (let i = 0; i < PRACTICE_ROWS; i++) {
    const intervention = i % 2 === 0;
    const age = Math.round(clamp(normal(56, 9), 35, 79));
    const sex = rand() < 0.55 ? 0 : 1;
    const conditions = [0.35, 0.55, 0.45, 0.3]
      .map((p, k) => (rand() < p + (age - 56) * 0.01 * (k < 2 ? 1 : 0) ? k : -1))
      .filter((k) => k >= 0);
    const sbp1 = 146 + [8, 0, -8][income[i]] + (age - 56) * 0.7 + normal(0, 6);
    const sbp2 = sbp1 - (intervention ? normal(8, 4) : normal(1, 4));
    // Log-normal, so skewed: most walk little, a few a lot. The rural walk the most.
    // Capped at 600 (about an hour and a half a day), which a real participant might report.
    const minutes = Math.min(600,
      Math.exp(normal(Math.log(intervention ? 180 : 45), 0.75)) * [0.6, 1, 1.6][area[i]]);
    // From visit 2 to 3 the pressure falls with the walking, so the fall is as skewed as the minutes.
    const sbp3 = sbp2 - minutes * 0.03 + normal(0, 1.5);
    const walk1 = rand() < 0.25;
    const walk2 = walk1 ? rand() < 0.9 : rand() < (intervention ? 0.75 : 0.1);
    const walk3 = Math.round(minutes / 5) * 5 >= 150;   // agrees with the minutes, row by row
    const park = clamp(normal([1.5, 3.5, 8][area[i]], [0.5, 1.2, 3][area[i]]), 0.2, 20);
    const lost = i === dropout;
    rows.push({
      id: i + 1, group: intervention ? 0 : 1, sex, age, income: income[i], area: area[i], conditions,
      sbp1: Math.round(sbp1), sbp2: Math.round(sbp2), sbp3: lost ? null : Math.round(sbp3),
      walk1: walk1 ? 0 : 1, walk2: walk2 ? 0 : 1, walk3: lost ? null : (walk3 ? 0 : 1),
      minutes: lost ? null : Math.round(minutes / 5) * 5,
      park: Math.round(park * 10) / 10,
      adverse: adverse.has(i) ? 0 : 1
    });
  }
  return rows;
}

/**
 * The rows in one language: a header of labels and the cells, numbers as numbers, a list as its
 * items joined by ";", a missing value as null.
 * @param {keyof typeof PRACTICE_LANGS} lang
 * @param {ReturnType<typeof buildPracticeRows>=} rows
 */
export function practiceTable(lang, rows = buildPracticeRows()) {
  const L = PRACTICE_LANGS[lang];
  if (!L) throw new Error('Unknown language: ' + lang);
  const cellOf = (r, key) => {
    const v = r[key];
    if (v === null || v === undefined) return null;
    switch (key) {
      case 'group': return L.group[v];
      case 'sex': return L.sex[v];
      case 'income': return L.income[v];
      case 'area': return L.area[v];
      case 'conditions': return v.map((k) => L.conditions[k]).join(';') || null;
      case 'walk1': case 'walk2': case 'walk3': case 'adverse': return L.yesNo[v];
      default: return v;
    }
  };
  return {
    header: PRACTICE_COLUMNS.map((key) => L.columns[key]),
    cells: rows.map((r) => PRACTICE_COLUMNS.map((key) => cellOf(r, key)))
  };
}

/**
 * The practice spreadsheet in one language, as the bytes of an .xlsx file.
 * @param {keyof typeof PRACTICE_LANGS} lang
 * @param {ReturnType<typeof buildPracticeRows>=} rows
 */
export function practiceXlsx(lang, rows = buildPracticeRows()) {
  return writeXlsx({ sheetName: PRACTICE_LANGS[lang].sheet, ...practiceTable(lang, rows) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outDir = join(dirname(fileURLToPath(import.meta.url)), '../../../dev-docs/help');
  mkdirSync(outDir, { recursive: true });
  const rows = buildPracticeRows();
  for (const lang of /** @type {Array<keyof typeof PRACTICE_LANGS>} */ (Object.keys(PRACTICE_LANGS))) {
    const file = join(outDir, PRACTICE_LANGS[lang].file);
    writeFileSync(file, practiceXlsx(lang, rows));
    console.log(`${file}  ${rows.length} rows × ${PRACTICE_COLUMNS.length} columns`);
  }
}

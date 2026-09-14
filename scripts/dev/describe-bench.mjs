// Phase 0 of the AI paragraph feature: run the SAME payloads through several models and read the
// paragraphs side by side. Dev-only — never bundled, never shipped.
//
// This exists because the choice between models, and the wording of the editorial rules, is a
// judgement about prose. It is not a metric, and no test can make it for you. What the script does
// is remove every other variable: identical payload, identical system prompt, identical parameters,
// so the only thing differing between two columns is the model.
//
// EVERY RUN SPENDS MONEY. Nothing here is called by the test suite.
//
//   ANTHROPIC_API_KEY=... node scripts/dev/describe-bench.mjs
//   ANTHROPIC_API_KEY=... node scripts/dev/describe-bench.mjs --models claude-opus-5 --case n_by_q
//   node scripts/dev/describe-bench.mjs --dry-run        # payloads only, no API call, no cost

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { Statz } from '../../index.js';
import describe from '../../json/describe.js';
import { parseFixture } from './load-fixture.mjs';
import statistics from '../../test/helpers/stdlib_stats.mjs';
import jStat from 'jstat';
import * as simpleStatistics from 'simple-statistics';
// The conditional rules now live in `bubblescripts/src/describe-rules.js`, which is where they run
// in production: the client assembles them from the payload. Imported rather than copied so that
// what this bench measures and what ships are the same bytes — a measurement of a near-copy is a
// measurement of nothing, and the wording here is the artefact.
import {
  SHAPE_RULES, CHART_KIND_RULES, CHART_LAYOUT_RULES, PERCENT_BY_RULES,
  CONDITIONAL_RULES, TITLE_RULES, chartRules, buildUserMessage, buildTitleMessage
} from '../../../bubblescripts/src/describe-rules.js';


globalThis.Statz = Statz;
Statz.stdlibStats = statistics;
Statz.jStat = jStat;
Statz.simpleStatistics = simpleStatistics;

// ---------------------------------------------------------------------------
// The editorial contract
// ---------------------------------------------------------------------------

/**
 * One prompt per CONTEXT, every language. The reference R pipeline carried three translated prompts;
 * the rules it encodes are about register, not about Portuguese, so the output language is a
 * parameter and the rules are stated once.
 *
 * Each prompt is split by the NATURE of each rule, because of where each half ends up:
 *
 *  - The invariants become the system prompt, fixed inside the Bubble API Connector. They are the
 *    rules whose removal would be abuse rather than a worse paragraph — never name the test, never
 *    cite alpha, never comment on the analysis — so they live where the client cannot reach them.
 *  - The per-shape and post-hoc rules ride in the USER message, chosen from the payload. A system
 *    prompt cannot be conditional here: a connector entry holds one fixed body, so branching it
 *    would mean one entry per shape. Omitting a shape rule costs a worse paragraph, not safety,
 *    which is why this half is the half that may be assembled client-side.
 *
 * Only one shape rule applies to any element, and POST HOC applies to few. Sending all of them is
 * about 320 of the ~874 prompt tokens spent on rules that cannot fire — and, more importantly, an
 * irrelevant rule is a rule that can misfire, which is how "post hoc" reached a paragraph that had
 * no pairwise comparison in it.
 *
 * TWO SYSTEM PROMPTS, NOT ONE. A table and a figure turned out to share less than they look: half
 * the single prompt's body could not apply to a figure at all — the FACTS block, "never state a
 * number more precisely than the table prints it", the word budget — and one line ("never call a
 * table a figure") existed only to police a confusion the shared prompt itself created. Measured, it
 * created it anyway: an en_us TABLE came back as "The figure below shows...". A third context is
 * coming — the AI-suggested Element TITLE — which overlaps neither.
 *
 * The price is Bubble-side configuration, not runtime: one HTTP request per paragraph either way,
 * and prompt caching was never in play at this size (Haiku 4.5 caches no prefix under 4096 tokens;
 * these run ~300). The real risk is DIVERGENCE — three copies of the language rule, one of them
 * fixed and two forgotten. Hence composed from shared blocks below rather than written out twice:
 * there is one place to edit, and `--dry-run` prints each assembled prompt ready to paste.
 *
 * LANGUAGE leads, and says outright that the rules are not text to copy, because a measured run
 * produced a pt_br element described in English — and the English was the rules' own wording,
 * transliterated: "No comparison reached significance" and "Among females" are the
 * `all_non_significant` and `percent_by: col` rules almost verbatim. The numbers in that same
 * paragraph kept their decimal commas, so the payload had been read correctly and only the prose
 * defected. Two other elements with the same rules and the same English level names came out in
 * Portuguese, so it is stochastic rather than systematic — which is an argument for making the
 * language instruction dominant, not for rewriting every rule to avoid quotable phrasing.
 *
 * `lang` now governs the LABELS too, which is a relaxation and a simplification at once. It replaced
 * two rules that were both bespoke and, between them, incoherent: the table prompt let category
 * names be rendered naturally while the figure prompt froze labels verbatim, allowing only a
 * lower-cased initial. The same measured run showed the incoherence reaching the page — one element
 * wrote "nas mulheres" and "nos homens" for female/male, while another, three cases later, wrote
 * "no grupo high, ... no grupo low e ... no grupo middle". The literal half read worse. A user who
 * asks for pt_br has asked for pt_br, and a database column named `sex` is not a reason to print
 * "sex" in a Portuguese sentence; nor is "mg-dl" a reason not to write "mg-dL".
 *
 * The two limits kept are the ones that are not about taste. A label must stay RECOGNISABLE, since
 * the reader has to match the prose to the element printed beside it — translating a word preserves
 * that, renaming a variable does not. And numbers are transcribed, never rendered: the relaxation is
 * about words, and stating it that way is what stops it bleeding into the figures.
 *
 * Tune here; this moves to the Bubble API Connector (invariants) and `bubblescripts` (the rest).
 */
const LANGUAGE_RULES = `LANGUAGE — THIS OVERRIDES EVERY OTHER RULE
- Write *only* in the language named by "lang" (pt_br = Brazilian Portuguese, en_us = English, es_es = Spanish).
- Every instruction you are given is written in English. NONE of it is text to reproduce: the phrasings are descriptions of what to say, never sentences to copy. Say the same thing in your own words, in the payload's language.
- "lang" governs what you write, the payload's own labels included. Render them naturally in that language: translate ordinary words, and correct casing or typos where needed. Two limits: never rename a variable into a different concept, and never alter a number, which is transcribed exactly as the payload prints it.`;

/** Shared by every context: these are about the report, not about what kind of element this is. */
const SHARED_PROHIBITIONS = `- Never comment on the analysis itself: nothing about sample size, about limitations, about what the reader should bear in mind, or about what was not tested.
- Never identify a table or figure by number or by name ("Table 1", "Figure 2"): elements renumber whenever the user reorders them.
- Never mention the period, the location or the setting of the study.
- No headings, lists, markdown or line breaks. One paragraph.`;

const TABLE_INVARIANTS = `You write the paragraph that introduces a TABLE in an academic report's results section. The JSON payload carries the table rendered as text and a FACTS block computed from the raw data.

${LANGUAGE_RULES}

THE PAYLOAD IS THE ONLY SOURCE, AND THE FACTS WIN. Never state anything the payload does not contain, and never state a number more precisely than the table prints it. Where the table and the FACTS block disagree, or where the table is ambiguous, the facts decide.

WHAT TO WRITE
- Report what the table shows, and only that. Give the figures that carry the finding, then close.

WHAT NEVER TO WRITE
${SHARED_PROHIBITIONS}

REGISTER
- Formal academic prose.
- Past tense, except an opening clause presenting what is shown.
- Be brief: roughly 50 to 110 words. The shortest text that carries the findings is the best one; never pad to reach a length.`;

// A figure's payload carries the kind of figure and the variable labels, and NOTHING else: no
// counts, no percentages, no central values, no p-value, no level names. So the prohibition worth
// spending words on is not the numbers — there are none to copy, and inventing one outright is
// unlikely — but the TREND. "The score was higher among women" needs no number at all and follows
// naturally from a title; it is the sentence the payload cannot contradict and the reader can.
const CHART_INVARIANTS = `You write the single sentence that introduces a FIGURE in an academic report's results section. The JSON payload names the kind of figure and the variables plotted. It carries NO data: you are not told what the plot looks like, and the figure's own display settings are not yours to guess.

${LANGUAGE_RULES}

WHAT TO WRITE
- ONE sentence saying what the figure shows, opening with the equivalent of "The figure below". Name the variables. Then stop.
- The element is ONE figure, whatever "charts" holds: several panels side by side are panels, not figures. Always the singular — "the figure", never "the figures" — because one caption is printed above the whole element.

WHAT NEVER TO WRITE
- Never say whether anything differed, increased, decreased, was higher, was associated, was correlated or was significant. The figure carries no test, and interpreting the plot is the reader's work — your sentence only introduces it.
- Never give a number, and never name the levels of a variable. Neither is in the payload.
- Never describe how the figure is DRAWN — not the kind of plot ("a grouped bar chart", "a scatter plot"), not the axes, not which way the percentages were computed. Say what it shows. The reader can see how.
${SHARED_PROHIBITIONS}

REGISTER
- Formal academic prose.
- Present tense for what the figure shows.
- One sentence. Never a second one.`;

/** Which fixed system prompt this payload is answered with. */
const invariantsFor = (payload) => (payload?.shape === 'chart' ? CHART_INVARIANTS : TABLE_INVARIANTS);








const ParagraphSchema = z.object({
  paragraph: z.string().describe('The single descriptive paragraph, plain text.')
});

// ---------------------------------------------------------------------------
// The third context: the Element's TITLE
// ---------------------------------------------------------------------------

/**
 * The title is the shortest of the three and overlaps neither of the others, which is why it gets
 * its own fixed prompt rather than a shape rule inside one of theirs.
 *
 * What it must do that nothing else does is ABSTRACT. Given sex, age band and schooling a good
 * title is "Sociodemographic characteristics", not "Sex, age band and schooling" — the one job here
 * that a template could never have done, and the reason this is worth an LLM call at all. What it
 * must never do is carry a finding: a title holding a p-value or a direction is a title that goes
 * stale on the next re-run, silently, while the Element still displays it.
 *
 * The payload has no numbers in it to leak, so the prohibitions are about register rather than
 * about data, and the register is where a model asked for a title tends to drift — into a sentence,
 * into a caption ("Table showing..."), or into an English noun phrase in a pt_br report.
 *
 * WHICH FIELD IS WHICH has to be spelled out, and that is a correction. The first measured run
 * inverted every `q x q` title — payload predictor "Desfecho", response "Sexo", title "Sexo segundo
 * desfecho" — plus `many_groups`, five of twenty-eight. The fault is the field NAME: in statistics a
 * "response" is the outcome, the thing explained; in Stat-z it is the stratifying variable, the
 * column axis. The model applied the conventional meaning. Only `q x q` broke because elsewhere the
 * types disambiguate — nothing reads "sex by score" naturally — and the figure paragraph gets the
 * same cases right because ITS rules already say which is which. So the rule says it here too.
 *
 * NO WORD COUNT, and that is also a correction, though of something that had not yet gone wrong.
 * "Six words is plenty; twelve is too many" never bound on these fixtures, whose labels are all one
 * word. It would bind on a real one: naming two variables called "Escore de qualidade de vida
 * relacionada à saúde" and "Índice de massa corporal" costs nine words before the grouping. The
 * failure a count invites there is not a truncated title — it is a DROPPED variable, silently, to
 * fit the budget, which is worse than a long title and harder to notice. Hence a rule that cannot
 * be satisfied by leaving something out. The `long_labels` cases exist to keep measuring this.
 */
const TITLE_INVARIANTS = `You write the TITLE of one element in an academic report's results section. The JSON payload names the variables the element analyses. It carries no data at all.

${LANGUAGE_RULES}

WHAT TO WRITE
- A short noun phrase naming the element's subject. As short as the subject allows: a title is a name, not a description. Never pad it — and never drop a variable, or shorten its label past recognition, to make it shorter.
- ABSTRACT when abstraction is honest. Several variables of one kind take the name of that kind — sex, age band and schooling together are "sociodemographic characteristics", not a list of three. Two or three unrelated variables are simply named.
- Sentence case, no full stop at the end.

WHAT NEVER TO WRITE
- Never a finding, a direction or a number: no p-value, no sample size, no "higher", "associated", "significant". A title that carries a result is wrong the moment the data changes.
- Never name a statistical test, and never say "analysis of", "comparison of", "study of".
- No quotation marks, no markdown, no numbering.

Return the title only.`;

const TitleSchema = z.object({
  title: z.string().describe('The element title: a short noun phrase, no trailing period.')
});



// ---------------------------------------------------------------------------
// The payloads
// ---------------------------------------------------------------------------

const { parsed } = parseFixture();
const col = (hash) => Statz.getColumnValues(parsed, hash);
const cols = {
  sex: col('col_sex_hash'), outcome: col('col_outcome_hash'), income: col('col_income_hash'),
  score: col('col_score_hash'), biomarker: col('col_biomarker_hash'),
  weight: col('col_weight_hash'), clinics: col('col_clinics_hash')
};
/**
 * Profile B (paired) needs two responses of the same type, and for the qualitative case two columns
 * carrying THE SAME two levels — `getPairedBinaryLevels` rejects anything else. No pair in the
 * fixture qualifies: sex is female/male, outcome no/yes, origin foreign/local, so any two of them
 * union to four levels.
 *
 * So the two binary columns are derived from the `clinics` list with the core's own expander, which
 * gives real values and a real yes/no pair. They are two different symptoms rather than one measure
 * at two moments — paired in shape, not in meaning. That is enough to exercise how a McNemar result
 * is DESCRIBED, which is what this bench is for.
 */
const binaries = Statz.decomposeListAsBinaryCols(cols.clinics.rawValues, ';', { lang: 'pt_br' });
const asColumn = (label, hash, values) => ({
  column: Statz.makeColumn(values, {
    col_type: 'q', col_sep: '', col_name: hash, col_label: label, col_hash: hash,
    includeBaseVariant: false, meta: { replacements: [], processing: {} }
  })
});
cols.headache = asColumn('Cefaleia', 'col_bin_headache', binaries.columns.headache);
cols.overweight = asColumn('Sobrepeso', 'col_bin_overweight', binaries.columns.overweight);

/**
 * Three agreement items sharing one set of levels, for the Likert figure.
 *
 * Synthetic for the same reason the paired binaries are: the Likert short-circuit needs two or more
 * qualitative predictors whose levels INTERSECT in at least two values, and the fixture's columns
 * agree on nothing — sex is female/male, outcome no/yes, origin foreign/local. This is also the one
 * figure with no table counterpart, the dispatcher folding several predictors into a single stacked
 * chart, so it is the case that proves the payload follows the figures rather than the analysis.
 */
const LIKERT_LEVELS = ['Discordo', 'Neutro', 'Concordo'];
const likertItem = (label, hash, seed) => asColumn(label, hash,
  Array.from({ length: 60 }, (_, i) => LIKERT_LEVELS[(i * seed + seed) % LIKERT_LEVELS.length]));
cols.itemA = likertItem('O atendimento foi rápido', 'col_likert_a', 1);
cols.itemB = likertItem('A equipe foi atenciosa', 'col_likert_b', 2);
cols.itemC = likertItem('As instalações eram adequadas', 'col_likert_c', 5);

const dbs = { db: { columns: Object.values(cols).map((c) => c.column) } };
const sig = (c, label, role) => JSON.stringify({
  database_id: 'db', col_hash: c.column.col_hash, col_var_index: null, col_label: label, role
});
const run = (preds, resps, over = {}) => Statz.runAnalysis(
  preds.map(([c, l]) => sig(c, l, 'predictor')),
  resps.map(([c, l]) => sig(c, l, 'response')),
  dbs, { lang: 'pt_br', mode: 'table', ...over }
);

/** One case per analysis shape the paragraph has to survive. */
const CASES = {
  q_alone: { title: 'Distribuição por sexo', run: () => run([[cols.sex, 'Sexo']], []) },
  n_alone: { title: 'Escore', run: () => run([[cols.score, 'Escore']], []) },
  q_by_q: { title: 'Desfecho por sexo', run: () => run([[cols.outcome, 'Desfecho']], [[cols.sex, 'Sexo']]) },
  n_by_q: { title: 'Escore por sexo', run: () => run([[cols.score, 'Escore']], [[cols.sex, 'Sexo']]) },
  n_by_n: { title: 'Escore e biomarcador', run: () => run([[cols.score, 'Escore']], [[cols.biomarker, 'Biomarcador']]) },
  multi: {
    title: 'Características por sexo',
    run: () => run([[cols.score, 'Escore'], [cols.biomarker, 'Biomarcador'], [cols.outcome, 'Desfecho']],
      [[cols.sex, 'Sexo']])
  },
  many_groups: { title: 'Escore por renda', run: () => run([[cols.score, 'Escore']], [[cols.income, 'Renda']]) },
  list_expanded: { title: 'Clínicas por sexo', run: () => run([[cols.clinics, 'Clínica']], [[cols.sex, 'Sexo']]) },
  // Profile B: responses only, no predictors. Numeric -> paired t or Wilcoxon; binary q -> McNemar.
  paired_n: {
    title: 'Escore e biomarcador pareados',
    run: () => run([], [[cols.score, 'Escore'], [cols.biomarker, 'Biomarcador']])
  },
  // Same numbers, labels that name moments — the numeric twin of `paired_q_moments`. Run beside
  // `paired_n` it says whether "compared to the biomarker" is the rule's doing or the labels'.
  paired_n_moments: {
    title: 'Escore em dois momentos',
    run: () => run([], [[cols.score, 'Escore (T1)'], [cols.biomarker, 'Escore (T2)']])
  },
  paired_q: {
    title: 'Cefaleia e sobrepeso pareados',
    run: () => run([], [[cols.headache, 'Cefaleia'], [cols.overweight, 'Sobrepeso']])
  },
  // The same numbers under labels that name moments instead of two different symptoms — which is
  // what a real Profile B element looks like. Run beside `paired_q` it separates the two causes of
  // a bad paragraph: what the rule fails to say, and what misleading labels talk the model into.
  paired_q_moments: {
    title: 'Sintoma em dois momentos',
    run: () => run([], [[cols.headache, 'Sintoma (T1)'], [cols.overweight, 'Sintoma (T2)']])
  },
  // Not describable — the payload builder returns null. Here to prove the bench agrees.
  warning_only: { title: 'Pareado inválido', run: () => run([], [[cols.score, 'Escore']]) },
  // ----- the same element as a FIGURE -----
  // One case per chart kind the introductory sentence has to survive, plus the three percent_by
  // directions and the two multi-figure layouts. A figure payload carries no numbers, so what is
  // being measured here is different from the table cases: not whether the model transcribes the
  // right figures, but whether it stays inside a sentence that only names variables.
  chart_q: { title: 'Distribuição por sexo', run: () => run([[cols.sex, 'Sexo']], [], { mode: 'chart' }) },
  chart_l: { title: 'Clínicas relatadas', run: () => run([[cols.clinics, 'Clínica']], [], { mode: 'chart' }) },
  chart_n: { title: 'Escore', run: () => run([[cols.score, 'Escore']], [], { mode: 'chart' }) },
  chart_q_q_col: {
    title: 'Desfecho por sexo',
    run: () => run([[cols.outcome, 'Desfecho']], [[cols.sex, 'Sexo']], { mode: 'chart', percent_by: 'col' })
  },
  chart_q_q_row: {
    title: 'Desfecho por sexo',
    run: () => run([[cols.outcome, 'Desfecho']], [[cols.sex, 'Sexo']], { mode: 'chart', percent_by: 'row' })
  },
  chart_q_q_total: {
    title: 'Desfecho por sexo',
    run: () => run([[cols.outcome, 'Desfecho']], [[cols.sex, 'Sexo']], { mode: 'chart', percent_by: 'total' })
  },
  chart_n_q: { title: 'Escore por sexo', run: () => run([[cols.score, 'Escore']], [[cols.sex, 'Sexo']], { mode: 'chart' }) },
  chart_n_n: {
    title: 'Escore e biomarcador',
    run: () => run([[cols.score, 'Escore']], [[cols.biomarker, 'Biomarcador']], { mode: 'chart' })
  },
  chart_paired_n: {
    title: 'Escore em dois momentos',
    run: () => run([], [[cols.score, 'Escore (T1)'], [cols.biomarker, 'Escore (T2)']], { mode: 'chart' })
  },
  chart_paired_q: {
    title: 'Sintoma em dois momentos',
    run: () => run([], [[cols.headache, 'Sintoma (T1)'], [cols.overweight, 'Sintoma (T2)']], { mode: 'chart' })
  },
  chart_list_expanded: {
    title: 'Clínicas por sexo',
    run: () => run([[cols.clinics, 'Clínica']], [[cols.sex, 'Sexo']], { mode: 'chart' })
  },
  // Profile A multi: no response, and the kinds are MIXED (two bars and a numeric), which is the
  // common case and the one where a per-kind rule would describe only one of the three.
  chart_multi_a: {
    title: 'Características da amostra',
    run: () => run([[cols.sex, 'Sexo'], [cols.outcome, 'Desfecho'], [cols.score, 'Escore']], [], { mode: 'chart' })
  },
  chart_multi_c: {
    title: 'Características por sexo',
    run: () => run([[cols.score, 'Escore'], [cols.biomarker, 'Biomarcador'], [cols.outcome, 'Desfecho']],
      [[cols.sex, 'Sexo']], { mode: 'chart' })
  },
  chart_likert: {
    title: 'Concordância com os itens',
    run: () => run([[cols.itemA, 'O atendimento foi rápido'], [cols.itemB, 'A equipe foi atenciosa'],
      [cols.itemC, 'As instalações eram adequadas']], [], { mode: 'chart', chart_likert_enabled: true })
  },
  // Chart mode with nothing plotted — the gate is "is there a figure", not "is the mode chart".
  chart_warning_only: { title: 'Pareado inválido (gráfico)', run: () => run([], [[cols.score, 'Escore']], { mode: 'chart' }) },

  // ----- long labels -----
  // Every other fixture names its columns in one word, which is not what a user's database looks
  // like and which quietly made a whole class of instruction untestable: any rule with a length in
  // it passes trivially when the labels are "Escore" and "Sexo". These two exist so that a rule
  // trading brevity against completeness is measured where the trade actually bites — a title that
  // names both variables here cannot also be short, so the run says which the prompt gave up.
  long_labels: {
    title: 'Desfechos por perfil',
    run: () => run(
      [[cols.score, 'Escore de qualidade de vida relacionada à saúde'],
        [cols.biomarker, 'Índice de massa corporal pré-intervenção']],
      [[cols.sex, 'Sexo do participante no momento da inclusão']])
  },
  // Profile A with long labels: nothing to group by, so the honest title is either an abstraction
  // over the three or all three named. The failure to watch for is a fourth option — inventing a
  // grouping with "by", which the short-label version of this case did.
  long_labels_multi: {
    title: 'Caracterização da amostra',
    run: () => run([
      [cols.sex, 'Sexo do participante no momento da inclusão'],
      [cols.income, 'Faixa de renda familiar mensal declarada'],
      [cols.outcome, 'Desfecho clínico ao final do seguimento']
    ], [])
  }
};

/** Same analysis, other languages — the one prompt has to serve all three. */
const LANG_CASES = ['en_us', 'es_es'];

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

/**
 * `effort` is rejected by Haiku 4.5, so it is per-model rather than global. Prices are US$ per
 * million tokens, input/output, and are only here to put a number on the comparison.
 */
const MODELS = {
  'claude-opus-5': { effort: 'low', priceIn: 5, priceOut: 25 },
  'claude-sonnet-5': { effort: 'low', priceIn: 2, priceOut: 10 },
  'claude-haiku-4-5': { effort: null, priceIn: 1, priceOut: 5 }
};

const MAX_TOKENS = 4096; // room for adaptive thinking, which draws on the same ceiling

// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf('--' + name);
  return i === -1 ? null : (argv[i + 1] ?? '').split(',').filter(Boolean);
};
const dryRun = argv.includes('--dry-run');
const models = flag('models') ?? Object.keys(MODELS);
const only = flag('case');
// `--prompt full` sends every rule, as the first draft did, so the conditional assembly can be
// compared against it on identical payloads rather than assumed to be better.
const promptMode = (flag('prompt') ?? ['conditional'])[0];
// `--repeat N` asks the same model for the same payload N times.
//
// Some defects are stochastic, and a single sample cannot tell a fixed one from a lucky one. The
// case that forced this: one pt_br element came back written in English, while two others carrying
// the same rules and the same English level names came back in Portuguese. Re-running that case
// once says nothing either way; running it five times says whether the rate moved. Reach for it
// only on the cases under suspicion — it multiplies the bill by N.
const repeat = Math.max(1, Number((flag('repeat') ?? ['1'])[0]) || 1);
// ` --what title` measures the third context against the SAME fixtures. A title and a paragraph
// are answers about the same elements, so reusing the cases is not a convenience: it is what lets
// a bad title be traced to the element that produced it rather than to a fixture written for it.
const what = (flag('what') ?? ['paragraph'])[0];
const titleMode = what === 'title';

async function describeOnce(client, model, payload) {
  const cfg = MODELS[model];
  const started = Date.now();
  const response = await client.messages.parse({
    model,
    max_tokens: MAX_TOKENS,
    system: titleMode ? TITLE_INVARIANTS : invariantsFor(payload),
    output_config: {
      ...(cfg.effort ? { effort: cfg.effort } : {}),
      format: zodOutputFormat(titleMode ? TitleSchema : ParagraphSchema)
    },
    messages: [{ role: 'user', content: titleMode ? buildTitleMessage(payload) : buildUserMessage(payload, promptMode) }]
  });
  const ms = Date.now() - started;
  // A refusal arrives as HTTP 200 with stop_reason "refusal" — never write one into a Paragraph.
  if (response.stop_reason === 'refusal') {
    return { ms, refused: true, text: '', usage: response.usage };
  }
  const parsed = response.parsed_output ?? {};
  return { ms, refused: false, text: (titleMode ? parsed.title : parsed.paragraph) ?? '', usage: response.usage };
}

const cost = (usage, cfg) =>
  ((usage?.input_tokens ?? 0) / 1e6) * cfg.priceIn + ((usage?.output_tokens ?? 0) / 1e6) * cfg.priceOut;

async function main() {
  // Named in the output so a saved run says which assembly produced it — the two are meant to be
  // compared, and two files that do not identify themselves are not a comparison.
  console.log('contexto: ' + what + '  |  prompt: ' + promptMode + '  |  modelos: ' + (dryRun ? '(dry-run)' : models.join(', ')));
  // Both printed once, in full: each is identical for every case of its kind, a run whose saved
  // output does not contain the prompts cannot be compared against a later one whose wording moved,
  // and these are the exact bodies to paste into the two Bubble connector entries.
  const prompts = titleMode ? [['TITULO', TITLE_INVARIANTS]] : [['TABELA', TABLE_INVARIANTS], ['FIGURA', CHART_INVARIANTS]];
  for (const [name, body] of prompts) {
    console.log('\n' + '#'.repeat(78));
    console.log('# SYSTEM PROMPT — ' + name + ' (fixo — vai para o API Connector)');
    console.log('#'.repeat(78));
    console.log(body);
  }
  const keys = (only ?? Object.keys(CASES)).filter((k) => CASES[k]);
  const jobs = [];
  for (const key of keys) {
    const out = CASES[key].run();
    const payload = titleMode
      ? describe.buildTitlePayload(out.result, { lang: 'pt_br', flags: out.flags })
      : describe.buildDescribePayload(out.result, {
        title: CASES[key].title, footer: '', lang: 'pt_br', flags: out.flags
      });
    jobs.push({ key, lang: 'pt_br', payload });
  }
  // The same analysis in the other two languages, once each — enough to see whether one neutral
  // prompt holds, without tripling the bill.
  //
  // Selectable by `--case n_by_q@en_us` like any other. They used to be skipped whenever `--case`
  // was given, which meant the only way to re-measure a language defect was to pay for the whole
  // suite — and a language defect is exactly the kind you want to re-measure on its own, several
  // times over.
  for (const lang of LANG_CASES) {
    const key = 'n_by_q@' + lang;
    if (only && !only.includes(key)) continue;
    const out = run([[cols.score, 'Escore']], [[cols.sex, 'Sexo']], { lang });
    jobs.push({
      key, lang,
      payload: titleMode
        ? describe.buildTitlePayload(out.result, { lang, flags: out.flags })
        : describe.buildDescribePayload(out.result, { title: 'Escore por sexo', lang, flags: out.flags })
    });
  }

  for (const job of jobs) {
    console.log('\n' + '='.repeat(78));
    console.log(job.key + '  (' + job.lang + ')');
    console.log('='.repeat(78));
    if (!job.payload) { console.log('  payload: null — nada a descrever (esperado)'); continue; }
    // The user message verbatim — rules, then the payload — rather than a prettied summary of it.
    // The table reads as escaped \t and \n inside the JSON because that is how it is sent; a
    // readable rendering here would be a different thing from the one being measured.
    console.log('--- USER PROMPT ---');
    console.log(titleMode ? buildTitleMessage(job.payload) : buildUserMessage(job.payload, promptMode));
    if (titleMode) {
      // A title payload has neither; what stands in for both is the variable list itself.
      console.log('--- variaveis ---');
      for (const v of job.payload.variables ?? []) {
        console.log('  ' + (v.predictor ?? '(sem preditora)') + (v.response ? '  x  ' + v.response : ''));
      }
    } else if (job.payload.table_tsv) {
      console.log('--- tabela, legivel ---');
      console.log(job.payload.table_tsv);
    } else {
      // A figure has no table to render. What stands in its place is the list of figures the
      // element holds, which is the whole of what the sentence may draw on.
      console.log('--- figuras ---');
      for (const c of job.payload.charts ?? []) {
        console.log('  ' + c.kind + ': ' + c.predictor + (c.response ? '  x  ' + c.response : ''));
      }
    }
    if (dryRun) {
      // What each assembly would cost before any of it is sent. ~4 chars per token is rough, but
      // the DIFFERENCE between the two is what this is for, and that ratio is not rough.
      const est = (s) => Math.round(s.length / 4);
      if (titleMode) {
        console.log('--- entrada estimada: ~' + (est(TITLE_INVARIANTS) + est(buildTitleMessage(job.payload))) + ' tok ---');
        continue;
      }
      const cond = est(invariantsFor(job.payload)) + est(buildUserMessage(job.payload, 'conditional'));
      const full = est(invariantsFor(job.payload)) + est(buildUserMessage(job.payload, 'full'));
      console.log('--- entrada estimada: condicional ~' + cond + ' tok | completo ~' + full
        + ' tok | economia ' + Math.round((1 - cond / full) * 100) + '% ---');
      continue;
    }

    for (const model of models) {
      const cfg = MODELS[model];
      if (!cfg) { console.log('  modelo desconhecido: ' + model); continue; }
      for (let attempt = 1; attempt <= repeat; attempt++) {
        // The run number is printed only when there is more than one, so a single-sample run reads
        // exactly as it always did and two saved files stay comparable line for line.
        const tag = repeat > 1 ? model + ' #' + attempt : model;
        try {
          const r = await describeOnce(client, model, job.payload);
          const words = r.text.trim().split(/\s+/).filter(Boolean).length;
          console.log('\n--- ' + tag + '  ' + r.ms + 'ms  ' + words + ' palavras  '
            + (r.usage?.input_tokens ?? '?') + ' in / ' + (r.usage?.output_tokens ?? '?') + ' out  US$ '
            + cost(r.usage, cfg).toFixed(5) + ' ---');
          console.log(r.refused ? '  [RECUSA — stop_reason: refusal]' : r.text);
        } catch (err) {
          console.log('\n--- ' + tag + ' FALHOU: ' + (err?.message ?? err));
        }
      }
    }
  }
}

const client = dryRun ? null : new Anthropic();
main().catch((err) => { console.error(err); process.exitCode = 1; });

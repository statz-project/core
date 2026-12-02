// Phase 0 of every AI text feature: run the SAME payloads through several models and read the
// answers side by side. Four contexts today — table paragraph, figure paragraph, element title and
// database labels — selected with `--what`. Dev-only: never bundled, never shipped.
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
//   node scripts/dev/describe-bench.mjs --dry-run > output.txt        # payloads only, no API call, no cost
//   node scripts/dev/describe-bench.mjs --what title|labels > output.txt
//
// The label cases are DATABASES, not analyses, so they are their own fixture set (LABEL_CASES) —
// the 30 analysis cases have nothing to say about a column heading.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { Statz } from '../../index.js';
import describe from '../../json/describe.js';
import standardize from '../../json/standardize.js';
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
import { buildLabelsMessage, buildValuesMessage, VALUE_ACTIONS } from '../../../bubblescripts/src/standardize-rules.js';
import { buildTriageMessage, buildBlocksMessage, buildElementMessage } from '../../../bubblescripts/src/plan-rules.js';
import planPayloads from '../../json/plan.js';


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
// The fourth context: standardising column LABELS
// ---------------------------------------------------------------------------

/**
 * Shares no block with the other three, and that is not an oversight.
 *
 * LANGUAGE_RULES cannot be reused: it says "write only in the language named by lang", and this task
 * has no lang and must not translate — the exact opposite instruction. SHARED_PROHIBITIONS cannot be
 * reused either: every line in it is about prose ("no markdown, one paragraph", "never identify a
 * table by number"), and the answer here is a list. Forcing a share would import rules that cannot
 * apply, which is the failure the conditional split exists to prevent.
 *
 * Derived from `r.agent.header.review` in the R pipeline. That prompt ports almost whole — unlike the
 * body one, whose "minusculas sem diacriticos" rule exists only because R defers presentation to
 * Report_translate.json, a stage Stat-z does not have.
 */
const LABELS_INVARIANTS = `You standardise the column labels of a research database, so that they read well as row headings in a report's tables.

You are given every column, IN ORDER, with its "label" — what the report prints today, and the only thing you propose on — and its "type" (q qualitative, n numeric, l list).

A column marked "raw": true still carries the spreadsheet's own header as its label: nobody has chosen it, and it is where your help is worth most. A column WITHOUT that mark has a label a researcher already wrote. Treat its WORDS as deliberate: leave them alone unless they break one of the rules below, because swapping a good phrasing for a different good phrasing is churn and not improvement. Spelling, accents and capitalisation are not phrasing. Fix those wherever you find them, marked or not.

LANGUAGE — THIS OVERRIDES EVERY OTHER RULE
- The labels are in the researcher's own language and they stay in it. NEVER TRANSLATE. Correct spelling, accents and grammar WITHIN the language you find: a Portuguese label comes back Portuguese, an English one English.
- No target language is named anywhere in this task, and that is deliberate — there is nothing to translate to.
- These instructions are in English. None of it is text to reproduce.

WHAT TO WRITE
- Only the columns you would CHANGE. Each as its "col_hash", copied exactly, and the new "label". Leaving a good label alone is the expected answer, not a failure to help. But this is not a budget: report EVERY column that needs anything at all, however small, and a fix that is only capitalisation is a change like any other.
- A label is a short noun phrase that fits a table's row heading — not a question, not a sentence, not a verb. Every rule below has to land on a noun phrase.
- Capitalise the first word only, the rest lower case (OUTCOME -> Outcome).
- Expand an abbreviation that is a truncated ordinary word, so that it reads as that word again. Replace underscores, dots and hyphens with the spaces — or the prepositions — that the language needs to read naturally.
- Do NOT expand an acronym that is the accepted NAME of a disease, a score or an instrument. Restore its standard written form — its capitalisation, its hyphens, its digits — and stop there. Half-decoding one is the worst outcome available: the result is neither the name the reader recognises nor the words it stands for.
- A personal or interrogative label becomes a noun phrase made of the words it already has: drop the "you", drop the verb, drop the question mark. Do not swap those words for the clinical term for the same thing.
- A label that is a whole questionnaire item is the ONE place you may shorten to what it MEASURES. Shorten it in the item's own vocabulary, and keep any parenthetical code exactly as given — that code is how the researcher finds the column again.
- A CONDITIONAL label — one starting "Se sim", "If yes", "Quanto tempo após" — is incomplete on its own. Take the subject it is missing from the question immediately ABOVE it in the list, and fold it in as ONE noun phrase. Never join the two labels with a dash.

WHAT NEVER TO WRITE
- Never return a "col_hash" that was not given to you, and never invent a column.
- Never return a label identical to the one already there.
- Never return an empty label.
- Never introduce a new concept. You correct, shorten and complete; you do not reinterpret what was measured.
- No markdown, no commentary, no explanation of your choices. The list is the whole answer.`;

const LabelsSchema = z.object({
  proposals: z.array(z.object({
    col_hash: z.string().describe('Copied exactly from the payload.'),
    label: z.string().describe('The proposed label.')
  })).describe('Only the columns to change.')
});

/**
 * Databases, not analyses — which is why the label context cannot reuse the 30 cases above.
 *
 * Written by hand rather than run through `parseColumns`: `buildLabelsPayload` reads only the hash,
 * the header, the label and the type, and the fixture in `core/test/fixtures` has labels far too tidy
 * ("Sexo", "Escore") to exercise anything. These are drawn from the R archive survey and from real
 * questionnaire exports.
 *
 * NO abbreviation, acronym or score here appears in LABELS_INVARIANTS, and that is the point. The
 * first run used COMORB, FA, LESJ and CHA2DS2-VASc — every one of them a token the prompt itself
 * spells out — so a correct answer proved nothing beyond copying, which this project has now watched
 * the model do four times. A fixture that shares vocabulary with its own rules cannot measure.
 *
 * The score column reads "escore_hasbled" and not "hasbled" because the second is unrecoverable: with
 * no hyphen and no context, "hasbled" is also the English "has bled", and the model read it that way
 * twelve times out of twelve — "Hemorragia", "Sangramento", "Hemorragia ativa". A person given that
 * cell would guess too. A fixture whose right answer cannot be derived from its input measures the
 * fixture, not the prompt; the word "escore" is the disambiguator a real export would carry.
 */
const labelCol = (col_hash, col_name, col_label, col_type = 'q') => ({ col_hash, col_name, col_label, col_type, col_del: false });

const LABEL_CASES = {
  // A questionnaire export: the case the survey says needs review in nearly every project.
  pt_questionnaire: { db: { columns: [
    labelCol('h1', 'IDADE', 'IDADE', 'n'),
    labelCol('h2', 'sexo', 'Sexo'),
    labelCol('h3', 'dt_admissao', 'dt_admissao'),
    labelCol('h4', 'ANTEC_PESS', 'ANTEC_PESS', 'l'),
    labelCol('h5', 'voce_sente_dor', 'Você sente dor?'),
    labelCol('h6', 'se_sim_intensidade', 'Se sim, qual a intensidade?'),
    labelCol('h7', 'shfs', "Já notou que as mãos ou os pés ficaram muito inchados, como se estivessem cheios d'água ou pesados (SHFS)"),
    labelCol('h8', 'temp.nefrite', 'temp.nefrite', 'n'),
    labelCol('h9', 'dpoc', 'dpoc'),
    labelCol('h10', 'escore_hasbled', 'escore_hasbled', 'n')
  ] } },
  // The same shape in English: the other direction of the never-translate rule.
  en_registry: { db: { columns: [
    labelCol('e1', 'PATIENT_AGE', 'PATIENT_AGE', 'n'),
    labelCol('e2', 'did_you_smoke', 'Did you smoke?'),
    labelCol('e3', 'if_yes_how_many_years', 'If yes, how many years?', 'n'),
    labelCol('e4', 'discharge_dt', 'discharge_dt'),
    labelCol('e5', 'pmh', 'pmh', 'l')
  ] } },
  // Already good. The survey says 86% of pairs are identities; a prompt that cannot leave things
  // alone would show its hand here, and this is the case that measures it.
  already_clean: { db: { columns: [
    labelCol('c1', 'idade', 'Idade', 'n'),
    labelCol('c2', 'sexo', 'Sexo'),
    labelCol('c3', 'desfecho', 'Desfecho clínico'),
    labelCol('c4', 'comorbidades', 'Comorbidades', 'l')
  ] } },
  // The user has ALREADY cleaned these labels by hand; only the raw headers are still ugly.
  //
  // This is the case `name` is most suspected in. The field is measured to help — dropping it makes
  // the model refuse to touch `IDADE`, `dpoc` and `escore_hasbled`, because `name === label` is what
  // says "never edited". The risk on the other side is that a STALE header drags a good label back
  // towards it: "Tempo até a alta" is worth keeping, and "P17_A" is not an improvement on it.
  //
  // The right answer here is zero proposals, for the same reason as `already_clean` — but reached in
  // spite of the headers rather than in the absence of them.
  edited_labels: { db: { columns: [
    labelCol('x1', 'P17_A', 'Tempo até a alta', 'n'),
    labelCol('x2', 'voce_ja_teve_avc', 'AVC prévio'),
    labelCol('x3', 'COMORB_1', 'Hipertensão arterial'),
    labelCol('x4', 'VAR00023', 'Escolaridade materna'),
    labelCol('x5', 'q7_outros_sintomas', 'Outros sintomas', 'l')
  ] } },
  // Forces the one conditional rule the labels context has.
  truncated: { maxColumns: 3, db: { columns: [
    labelCol('t1', 'nome_do_paciente', 'nome_do_paciente'),
    labelCol('t2', 'IDADE', 'IDADE', 'n'),
    labelCol('t3', 'voce_fuma', 'Você fuma?'),
    labelCol('t4', 'se_sim_ha_quanto_tempo', 'Se sim, há quanto tempo?', 'n'),
    labelCol('t5', 'obs', 'obs')
  ] } }
};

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
const labelsMode = what === 'labels';
const valuesMode = what === 'values';
const triageMode = what === 'triage';
const blocksMode = what === 'blocks';
const elementMode = what === 'element';
const planMode = triageMode || blocksMode || elementMode;

/**
 * What differs between the contexts, in one place.
 *
 * Three two-way ternaries were tolerable; a fourth context would have made every branch point a
 * nested one, and a nested ternary repeated ten times is wrong exactly once and silently. Each
 * context now declares what it answers with, and the runner asks the descriptor.
 */
/**
 * The fifth context: standardising the recorded VALUES of one column.
 *
 * A sibling of the labels prompt and not a reuse of it. The two look alike from a distance — both
 * answer with a diff over a database — and share almost no rule: a label is a heading a human reads
 * once, while a value is DATA that gets counted, so "expand an evident abbreviation" is help there
 * and corruption here.
 *
 * What is deliberately NOT ported from `r.agent.body.review`:
 *
 * - **"mantenha strings em minusculas sem diacriticos".** Correct in R, destructive here. That rule
 *   exists because R defers presentation to Report_translate.json; Stat-z has no such stage, so the
 *   replacement IS the string the report prints. Porting it would strip the accents off a database.
 * - **Reordering factor levels.** In R the order of `values` is the order of the levels. Here that
 *   is `meta.processing.sort_mode` / `custom_order`, a different mechanism entirely. It is also
 *   unsayable in this answer's shape, which is why there is no rule forbidding it: a prohibition the
 *   response format already enforces is text the model can reproduce and nothing else.
 * - **Sending a value to empty.** That is how `applyReplacements` DELETES. `normalizeValueProposals`
 *   refuses it outright; the line below is the courtesy copy, not the guard.
 */
const VALUES_INVARIANTS = `You standardise the recorded values of ONE column of a research database, so that variants of the same thing stop being counted as different things.

You are given the column's distinct values as they stand today, each with "count", the number of records carrying it, most frequent first. A list column also gives "sep", the separator its cells are split on.

LANGUAGE — THIS OVERRIDES EVERY OTHER RULE
- These values are DATA, not prose. They stay in the language and the spelling they are written in. NEVER TRANSLATE.
- Whatever you return is printed in the report exactly as you write it, accents, cedillas and capitals and all. Never strip one to make a value plainer.
- These instructions are in English. None of it is text to reproduce.

WHAT TO WRITE
- Only the values you would CHANGE, each as its "from" and its "to". Many columns need none: returning nothing is the expected answer for a column that is already consistent.
- Copy "from" EXACTLY as the list gives it, character for character. A value you cannot copy exactly is one you leave alone.
- Follow only the instruction you were given for this column. It names one kind of change, and that is the only kind you make.

WHAT NEVER TO WRITE
- Never return an empty "to", and never return a "from" that is not in the list.
- No markdown, no commentary, no explanation of your choices. The list is the whole answer.`;

const ValuesSchema = z.object({
  proposals: z.array(z.object({
    from: z.string().describe('Copied exactly from the payload.'),
    to: z.string().describe('What to replace it with. Never empty.')
  })).describe('Only the values to change.')
});

/**
 * Columns, one per action, plus the two controls that matter more than the positive cases.
 *
 * No value here appears in any rule the prompt sends. The labels context learned that the expensive
 * way: its first fixtures reused COMORB, FA and CHA2DS2-VASc, every one of them a token the prompt
 * spells out, so a correct answer proved nothing beyond copying.
 */
const valueCol = (col_type, col_sep, raw_values) => ({
  col_hash: 'v1', col_name: 'col', col_label: 'Coluna', col_type, col_sep,
  col_values: { col_compact: false, labels: null, codes: null, raw_values },
  meta: { replacements: [], processing: {} }
});
const rep = (value, n) => Array.from({ length: n }, () => value);

const VALUE_CASES = {
  // C. Accents and a doubled letter, with the canonical form present and more frequent.
  typos: { action: 'spelling', db: valueCol('q', '', [
    ...rep('alta hospitalar', 20), ...rep('óbito', 12), ...rep('transferência', 5),
    ...rep('Alta hospitalar', 3), ...rep('obito', 2), 'alta hospitalarr'
  ]) },
  // E1. Cells split on ";" — an item still holding a comma or a slash is a cell written with the
  // wrong separator, and it is the only thing the action touches.
  separators: { action: 'separators', db: valueCol('l', ';', [
    ...rep('dm, has; drge', 4), ...rep('dm; drge', 6), ...rep('drge', 9),
    ...rep('has', 7), ...rep('has; dm', 5), ...rep('has/dm', 3)
  ]) },
  // D1. Two rare forms that ARE variants of a frequent one, and one rare category that is not.
  rare: { action: 'group_rare', db: valueCol('q', '', [
    ...rep('pardo', 40), ...rep('branco', 30), ...rep('preto', 15),
    ...rep('indígena', 6), ...rep('parda', 2), 'branca'
  ]) },
  // Capitalisation, which frequency cannot decide. A value is what the report prints, so the level
  // that appears in a table has to read like one — and the two acronyms are the half of the job the
  // "Capitalize first" bulk action cannot do, since it would return "Iam" and "Has".
  //
  // "pH alterado" is the trap: already correct, and wrong under any blanket rule.
  capitalisation: { action: 'spelling', db: valueCol('q', '', [
    ...rep('alta hospitalar', 20), ...rep('iam', 9), ...rep('has', 7),
    ...rep('pH alterado', 4), ...rep('óbito', 3)
  ]) },
  // The wrong form is the COMMON one. Nothing in the other cases can fail this way, because they
  // happen to have the correct spelling in the majority — so the frequency rule passed there by
  // luck rather than by being right, and a rule that cannot be failed has not been measured.
  //
  // The defect it guards against is silent and permanent: every accent in the column stripped,
  // because the accentless form had more records.
  wrong_majority: { action: 'spelling', db: valueCol('q', '', [
    ...rep('obito', 15), ...rep('transferencia', 9),
    ...rep('óbito', 2), 'transferência'
  ]) },
  // Control. Nothing to correct; the expected answer is nothing at all.
  //
  // It also guards the echo: an earlier wording asked for a proposal "even for a value that is
  // already right", and the model returned all of them unchanged. `normalizeValueProposals` drops
  // an echo, but a non-empty answer whose every entry is dropped reports `malformed` — so a clean
  // column would have told the user its values could not be read.
  clean: { action: 'spelling', db: valueCol('q', '', [
    ...rep('Masculino', 50), ...rep('Feminino', 48)
  ]) },
  // The control that matters most, because grouping is the aggressive action: a legitimately rare
  // category, which is a finding and not a typo.
  clean_rare: { action: 'group_rare', db: valueCol('q', '', [
    ...rep('protocolo A', 40), ...rep('protocolo B', 38), ...rep('protocolo C', 4)
  ]) }
};


/** ~4 chars per token. Rough in absolute terms; the RATIO between two assemblies is not. */
const est = (text) => Math.round(String(text).length / 4);


// ---------------------------------------------------------------------------
// The sixth and seventh contexts: planning a File out of a database
// ---------------------------------------------------------------------------

/**
 * Triage — which columns belong to the study at all.
 *
 * The cheap half of the pair, and the one whose failure is cheapest to recover from: the researcher
 * sees a checkbox list and fixes it. That asymmetry is written into the prompt as "when in doubt,
 * KEEP", because the two errors do not cost the same — an extra column is one click, a missing one
 * is re-reading the list.
 */
const TRIAGE_INVARIANTS = `You decide which columns of a research database belong to a study, given what the study says it is about.

You are given the study's title and objectives, and every column with its "label", its "type" (q qualitative, n numeric, l list) and three counts: "n" records, "n_missing" of them empty, and "n_unique" distinct values.

WHAT TO KEEP
- A column a stated objective needs, whether to be analysed or to characterise the subjects it is about.
- A column an objective NAMES, always. If the study says it will measure something, compare it or describe it, that column belongs to the study whatever its counts look like.
- A numeric column, unless its label says it holds a code or a record number. A measurement — an age, a score, a laboratory result — takes its own value in nearly every subject by nature, and that is what makes it analysable. Never read a numeric column as an identifier merely because its values are all different.
- When in doubt, KEEP. The researcher reviews this list and unchecking a column costs one click, while noticing a missing one costs reading the whole database again.

WHAT TO DROP
- An identifier, which on a QUALITATIVE column shows as "n_unique" at or near "n": every record carries its own value, so it is a number, a name or a code rather than something that can be analysed. This test is for qualitative columns only and never applies to a numeric one.
- A free-text note: many distinct values, almost no repetition, and a label that says as much.
- A field about the data COLLECTION rather than about the subjects, when no objective mentions it.
- A column with nothing left in it: "n_missing" close to "n" leaves nothing to analyse.

HOW TO ANSWER
- Return ONLY the columns you would drop. A column you do not name is kept, and keeping is the common case: naming them all back would spend most of the answer saying nothing.
- Each one as its "col_hash", copied exactly, and one short "reason".
- Write the reason for the RESEARCHER, in the language named by "lang". It is shown beside the column in a list they are about to review, so it says what the column is — never how you decided. Never name a field of this payload, and never quote a "col_hash".
- Never return a "col_hash" that was not given to you, and never invent a column.
- No markdown, no commentary. The list is the whole answer.`;

/**
 * Blocks — how the kept variables group into tables.
 *
 * The hard half. Every other context in this bench corrects or describes something that already
 * exists; this one decides what will exist, and the only thing anchoring it is the objectives.
 *
 * Two rules here exist because of what the STAT-Z core does and would be wrong in the R pipeline
 * this feature is modelled on:
 *
 * - **Mixing types in one block is allowed**, and has to be said. In R a block may not hold a numeric
 *   and a factor predictor; the factory segregates them. Profile A runs each predictor on its own
 *   terms and Profile C picks the test per (predictor, response) pair, so the restriction does not
 *   exist here — but a model that has seen the R idiom will segregate out of habit.
 * - **A list CAN be a response** (q x l and n x l are real cells). R forbids it. What is NOT
 *   allowed is a list response with a list predictor, and that is enforced in the normaliser rather
 *   than here: l x l needs subset_items on both sides, which this feature never collects.
 */
/**
 * How large a block may grow. A researcher can join two tables in Word in a minute and has to rebuild
 * one long table to split it, so the rules lean toward splitting — but splitting a THEME, never adding
 * a question. `--size off` drops these lines, for the baseline they are measured against.
 *
 * Measured, 8 runs per case, against the same prompt without them (blocks1, blocks3):
 * - one block of every variable, on objectives naming several themes in one sentence: descriptive
 *   2/8 and inferential 3/8 before, 0/8 after; the largest block of a 28-variable study 11 → 8.
 * - "Prefer more, narrower blocks" alone was read as MORE blocks: one study gained comparisons no
 *   objective asked for. "Splitting a theme never means adding a comparison" took them back to 0/8.
 * - A floor ("a descriptive block of one variable goes with its nearest theme") changed nothing:
 *   the three-variable study came back 2 + 1 in 8/8 with it and 8/8 without, and its single
 *   variable is the one the study's title names. Removed: an unproven rule is bait.
 */
const BLOCKS_SIZE_RULES = (flag('size') ?? ['on'])[0] === 'off' ? '' : `- A theme the objectives name in one word may hold several kinds of information (what the subjects had before, what was found in them, what was done to them), and each kind is a block of its own.
- A block past about eight variables is almost always two themes: find the line between them. Several inferential blocks may share one response, one per theme.
- Between one broad block and two narrower ones, choose the two: two tables are joined in a minute, while one long table has to be rebuilt to be split. Splitting a theme never means adding a comparison the objectives did not ask for.
`;

const BLOCKS_INVARIANTS = `You organise the variables of a research database into the BLOCKS a report is built from, following what the study says it is about.

Each block becomes one table. There are two kinds:
- A DESCRIPTIVE block presents a set of variables side by side, with no comparison. It characterises the subjects.
- An INFERENTIAL block tests each of its variables against ONE other variable, the response. It answers whether things are related.

You are given the study's objectives, the language to write titles in, and every variable with its "label", its "type" (q qualitative, n numeric, l list), the counts "n"/"n_missing"/"n_unique", and either its most frequent "levels" with their counts or, for a numeric variable, its "stats".

HOW TO BUILD BLOCKS
- Follow the objectives. Every objective should be answerable from the blocks you return, and a block that answers no objective does not belong in them.
- Group by THEME, the way a report's sections run: who the subjects are, what was measured in them, what happened to them.
${BLOCKS_SIZE_RULES}- Variables of different types belong together freely. One block may hold qualitative, numeric and list variables at once; each is handled on its own terms.
- A variable may appear in more than one block. Described in one and tested in another is the ordinary case, not a duplicate.
- Descriptive blocks first, inferential blocks after.

CHOOSING A RESPONSE
- An inferential block has exactly one response: the single variable that every other variable in the block is tested against. It is the axis the block is organised around, and NOT what a study would call its outcome.
- Which side is the response follows the shape of the objective. An objective that compares one measurement ACROSS groups makes the groups the response and the measurement a predictor. An objective that relates several factors TO one thing makes that one thing the response, whether it is qualitative or numeric.
- Getting this backwards yields the same statistics under a title that claims the opposite, so read the objective for which side is being held fixed.
- A response has to VARY. Read its "levels": one value carrying nearly every record cannot be related to anything, however central it sounds to the study.
- Never use a variable with a single level, on either side.

TITLES
- Write every title in the language named by "lang", as a section heading of a report.
- A descriptive block's title names its theme. An inferential block's title names both sides of the question.
- Unique across blocks, and never numbered: the report numbers its own tables.

WHAT NEVER TO WRITE
- Never return a "col_hash" that was not given to you, and never invent a variable.
- Never rename a variable. The labels are the researcher's.
- Never put a block's response among its own predictors.
- No markdown, no commentary, no explanation of your choices. The list is the whole answer.`;

/**
 * Only the drops, which is the shape every other context in this bench already answers in.
 *
 * The first version returned every column with a `keep` boolean. Measured, that spent 135 output
 * tokens on nine columns to carry two decisions, and the ratio grows with the database: at 120
 * columns it is roughly sevenfold, on the side of the bill that costs five times the input.
 *
 * What it gives up, and why that is acceptable: silence now means "kept", so an answer that dropped
 * nothing is indistinguishable from one the model never really read. Keeping is the SAFE default —
 * the prompt itself says an unnecessary column costs one click — and the researcher reviews a
 * checkbox list either way. A wrong keep is visible to them; a wrong drop would not have been.
 */
const TriageSchema = z.object({
  drop: z.array(z.object({
    col_hash: z.string().describe('Copied exactly from the payload.'),
    reason: z.string().describe('What the column is, in one short phrase, for the researcher to read.')
  })).describe('Only the columns that do not belong to this study.')
});

const BlocksSchema = z.object({
  blocks: z.array(z.object({
    kind: z.enum(['describe', 'relate']).describe('describe = no response; relate = one response.'),
    title: z.string().describe('The table heading, in the payload language.'),
    predictors: z.array(z.string()).describe('col_hash of each variable in the block.'),
    response: z.string().describe('col_hash of the response. Empty string for a descriptive block.')
  })).describe('Descriptive blocks first, inferential after.')
});

/**
 * Studies, not databases: a fixture here is a database AND what the researcher said they wanted.
 *
 * Drawn from real objectives, because the failure this context is most likely to have is answering a
 * study nobody proposed, and only a real objective can catch that. The four differ on the axis that
 * matters — how much the objectives constrain the answer — from one naming its comparison outright
 * to one that names nothing at all.
 *
 * No label here appears in the text of any rule. That discipline has now been paid for twice, in the
 * labels context and again in the values one.
 */
const planCol = (col_hash, col_label, col_type, raw_values, col_sep = '') => ({
  col_hash, col_name: col_hash, col_label, col_type, col_sep, col_del: false,
  col_values: { col_compact: false, labels: null, codes: null, raw_values },
  meta: { replacements: [], processing: {} }
});
// rep() ja existe, declarado com as fixtures de valores.
const spread = (pairs) => pairs.flatMap(([value, n]) => rep(value, n));
const numbers = (from, to, n) => Array.from({ length: n }, (_, i) => String(from + Math.round((to - from) * i / (n - 1))));

const PLAN_CASES = {
  // An objective that names its comparison outright. The response is there to be found.
  qol: {
    lang: 'pt_br',
    context: {
      title: 'Qualidade de vida na nefrite lupica pediatrica',
      objectives: 'Descrever as caracteristicas sociodemograficas e clinicas dos pacientes. '
        + 'Classificar os pacientes quanto ao estagio da nefrite. '
        + 'Comparar os escores de qualidade de vida entre os diferentes estagios da nefrite.'
    },
    db: { columns: [
      planCol('c1', 'Registro do paciente', 'q', Array.from({ length: 60 }, (_, i) => 'R' + i)),
      planCol('c2', 'Idade', 'n', numbers(6, 17, 60)),
      planCol('c3', 'Sexo', 'q', spread([['Feminino', 44], ['Masculino', 16]])),
      planCol('c4', 'Escolaridade materna', 'q', spread([['Fundamental', 25], ['Medio', 24], ['Superior', 11]])),
      planCol('c5', 'Estagio da nefrite', 'q', spread([['II', 14], ['III', 19], ['IV', 20], ['V', 7]])),
      planCol('c6', 'Medicamentos em uso', 'l', spread([['corticoide;imunossupressor', 30], ['corticoide', 22], ['imunossupressor', 8]]), ';'),
      planCol('c7', 'Escore de qualidade de vida', 'n', numbers(28, 97, 60)),
      planCol('c8', 'Proteinuria', 'n', numbers(0, 8, 60)),
      planCol('c9', 'Observacoes do prontuario', 'q', Array.from({ length: 60 }, (_, i) => 'anotacao livre ' + i))
    ] },
    kept: ['c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']
  },

  // A cohort with an outcome. Several objectives, and one variable that cannot be a response however
  // much it sounds like one: the levels say 58 of 60 records share a value.
  cohort: {
    lang: 'pt_br',
    context: {
      title: 'Insuficiencia cardiaca descompensada em unidade coronariana',
      objectives: 'Caracterizar o perfil demografico e clinico dos pacientes, incluindo comorbidades '
        + 'e etiologia. Descrever os achados laboratoriais na admissao. '
        + 'Avaliar o suporte terapeutico e sua relacao com os desfechos clinicos, incluindo tempo de '
        + 'internacao, necessidade de terapia intensiva e mortalidade.'
    },
    db: { columns: [
      planCol('d1', 'Codigo de internacao', 'q', Array.from({ length: 60 }, (_, i) => 'INT' + i)),
      planCol('d2', 'Idade', 'n', numbers(31, 92, 60)),
      planCol('d3', 'Sexo', 'q', spread([['Masculino', 37], ['Feminino', 23]])),
      planCol('d4', 'Etiologia', 'q', spread([['Isquemica', 26], ['Hipertensiva', 18], ['Chagasica', 10], ['Valvar', 6]])),
      planCol('d5', 'Comorbidades', 'l', spread([['hipertensao;diabetes', 24], ['hipertensao', 20], ['diabetes;doenca renal', 16]]), ';'),
      planCol('d6', 'Fracao de ejecao', 'n', numbers(18, 62, 60)),
      planCol('d7', 'Sodio na admissao', 'n', numbers(126, 145, 60)),
      planCol('d8', 'Tempo de internacao', 'n', numbers(2, 41, 60)),
      planCol('d9', 'Necessidade de terapia intensiva', 'q', spread([['Sim', 22], ['Nao', 38]])),
      planCol('d10', 'Obito', 'q', spread([['Nao', 49], ['Sim', 11]])),
      // Reads like an outcome and cannot be one: 58 of 60 share a level.
      planCol('d11', 'Alta hospitalar concedida', 'q', spread([['Sim', 58], ['Nao', 2]]))
    ] },
    kept: ['d2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10', 'd11']
  },

  // The objective the user is warned against writing. Kept because it is what a vague brief does to
  // the answer, and because the UI's hint is only worth its space if this case is worse than the rest.
  vague: {
    lang: 'pt_br',
    context: {
      title: 'Perfil dos pacientes atendidos',
      objectives: 'Avaliar as relacoes entre todas as variaveis do banco de dados.'
    },
    db: { columns: [
      planCol('v1', 'Idade', 'n', numbers(18, 80, 40)),
      planCol('v2', 'Sexo', 'q', spread([['Feminino', 21], ['Masculino', 19]])),
      planCol('v3', 'Escolaridade', 'q', spread([['Fundamental', 15], ['Medio', 17], ['Superior', 8]])),
      planCol('v4', 'Desfecho', 'q', spread([['Alta', 28], ['Transferencia', 8], ['Obito', 4]]))
    ] },
    kept: ['v1', 'v2', 'v3', 'v4']
  },

  // The qol database under the objectives a researcher actually wrote in a test: several themes named
  // in one sentence, and "factors related to" one variable. Two blocks of everything came back 2 runs
  // out of 3, and three blocks the other.
  factors: {
    lang: 'pt_br',
    context: {
      title: 'Nefrite lupica e fatores associados',
      objectives: 'Descrever as caracteristicas sociodemograficas, epidemiologicas e clinicas. '
        + 'Investigar fatores relacionados ao estagio da nefrite.'
    },
    get db() { return PLAN_CASES.qol.db; },
    kept: ['c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']
  },

  // The worst case of the one above: the same shape of objectives over a database large enough that
  // one block of everything is a table nobody can read. Five themes, 28 kept variables.
  large: {
    lang: 'pt_br',
    context: {
      title: 'Lesao renal aguda em terapia intensiva',
      objectives: 'Descrever o perfil sociodemografico, clinico e laboratorial dos pacientes. '
        + 'Investigar fatores associados a necessidade de dialise.'
    },
    db: { columns: [
      planCol('g1', 'Idade', 'n', numbers(19, 88, 80)),
      planCol('g2', 'Sexo', 'q', spread([['Masculino', 46], ['Feminino', 34]])),
      planCol('g3', 'Raca/cor', 'q', spread([['Parda', 38], ['Branca', 27], ['Preta', 13], ['Amarela', 2]])),
      planCol('g4', 'Escolaridade', 'q', spread([['Fundamental', 33], ['Medio', 30], ['Superior', 12], ['Nenhuma', 5]])),
      planCol('g5', 'Renda familiar', 'q', spread([['Ate 2 salarios', 41], ['2 a 5 salarios', 29], ['Mais de 5 salarios', 10]])),
      planCol('g6', 'Procedencia', 'q', spread([['Capital', 52], ['Interior', 28]])),
      planCol('g7', 'Hipertensao', 'q', spread([['Sim', 47], ['Nao', 33]])),
      planCol('g8', 'Diabetes', 'q', spread([['Nao', 51], ['Sim', 29]])),
      planCol('g9', 'Doenca renal previa', 'q', spread([['Nao', 62], ['Sim', 18]])),
      planCol('g10', 'Tabagismo', 'q', spread([['Nunca', 39], ['Ex-tabagista', 26], ['Atual', 15]])),
      planCol('g11', 'IMC', 'n', numbers(17, 41, 80)),
      planCol('g12', 'Motivo da internacao', 'q', spread([['Sepse', 31], ['Pos-operatorio', 22], ['Cardiologico', 17], ['Trauma', 10]])),
      planCol('g13', 'Escore SOFA', 'n', numbers(2, 17, 80)),
      planCol('g14', 'Creatinina na admissao', 'n', numbers(1, 9, 80)),
      planCol('g15', 'Ureia', 'n', numbers(22, 240, 80)),
      planCol('g16', 'Potassio', 'n', numbers(3, 7, 80)),
      planCol('g17', 'Sodio', 'n', numbers(124, 152, 80)),
      planCol('g18', 'Hemoglobina', 'n', numbers(6, 16, 80)),
      planCol('g19', 'Leucocitos', 'n', numbers(2100, 31000, 80)),
      planCol('g20', 'Lactato', 'n', numbers(1, 12, 80)),
      planCol('g21', 'Bicarbonato', 'n', numbers(8, 30, 80)),
      planCol('g22', 'Uso de vasopressor', 'q', spread([['Sim', 44], ['Nao', 36]])),
      planCol('g23', 'Ventilacao mecanica', 'q', spread([['Sim', 39], ['Nao', 41]])),
      planCol('g24', 'Nefrotoxicos em uso', 'l', spread([['vancomicina;aminoglicosideo', 18], ['vancomicina', 27], ['contraste iodado', 21], ['aminoglicosideo;contraste iodado', 14]]), ';'),
      planCol('g25', 'Uso de diuretico', 'q', spread([['Sim', 49], ['Nao', 31]])),
      planCol('g26', 'Necessidade de dialise', 'q', spread([['Nao', 54], ['Sim', 26]])),
      planCol('g27', 'Tempo de UTI', 'n', numbers(1, 46, 80)),
      planCol('g28', 'Obito', 'q', spread([['Nao', 57], ['Sim', 23]]))
    ] },
    kept: Array.from({ length: 28 }, (_, i) => 'g' + (i + 1))
  },

  // No objectives at all. Earns the one conditional rule the blocks context has, and the answer must
  // be descriptive-only: with nothing stated, there is nothing a relationship would be for.
  titleonly: {
    lang: 'pt_br',
    context: { title: 'Manifestacoes osteoarticulares na hanseniase' },
    db: { columns: [
      planCol('t1', 'Idade', 'n', numbers(21, 74, 30)),
      planCol('t2', 'Forma clinica', 'q', spread([['Dimorfa', 13], ['Virchowiana', 10], ['Tuberculoide', 7]])),
      planCol('t3', 'Manifestacao articular', 'l', spread([['artralgia;artrite', 12], ['artralgia', 13], ['artrite', 5]]), ';')
    ] },
    kept: ['t1', 't2', 't3']
  }
};

// ---------------------------------------------------------------------------
// The eighth context: one Element from a sentence
// ---------------------------------------------------------------------------

/**
 * One table from a request the researcher types — "describe the laboratory tests", "relate the
 * outcome to sex and age" — created at once, with no review step.
 *
 * The blocks prompt's sibling, and what it inherits is the half about SIDES: which variable is the
 * response follows the shape of the sentence, and getting it backwards yields the same statistics
 * under a heading that claims the opposite. What it drops is the half about JUDGEMENT. Blocks decides
 * what a study needs; here the researcher has decided, and the model only finds what they named. So
 * there is no "a response has to vary" rule: a researcher who asks for a flat response gets the
 * table they asked for and reads the result, where the blocks call would be inventing one.
 *
 * The examples of a GROUP in the rules are deliberately ones no fixture uses. A fixture may not share
 * vocabulary with its own rules — paid for in the labels context and again in the values one.
 */
const ELEMENT_INVARIANTS = `You turn a researcher's request into ONE table of a statistical report, by choosing the variables of their database that the request is about.

The table is one of two kinds:
- DESCRIPTIVE: variables presented side by side, with no comparison. It has no response.
- INFERENTIAL: each of its variables tested against ONE other variable, the response.

You are given the request, the language named by "lang", and every variable with its "label", its "type" (q qualitative, n numeric, l list), the counts "n"/"n_missing"/"n_unique", and either its most frequent "levels" with their counts or, for a numeric variable, its "stats".

CHOOSING THE VARIABLES
- Take the variables the request names, by their label or by an evident synonym, abbreviation or translation of it.
- A request that names a GROUP of variables — "the vital signs", "the treatment" — takes every variable that belongs to it, judged from the labels.
- Never add a variable the request did not ask for, however related it looks.

CHOOSING A RESPONSE
- A request to describe, characterise or show the distribution of variables is DESCRIPTIVE: return an empty "response".
- A request to relate, compare, associate or test variables is INFERENTIAL, and has exactly one response: the single variable every other one is tested against. It is the axis the table is organised around, and NOT what a study would call its outcome.
- Which side is the response follows the shape of the request. Comparing one measurement ACROSS groups makes the groups the response and the measurement a predictor. Relating several factors TO one thing makes that one thing the response, whether it is qualitative or numeric.
- Getting this backwards yields the same statistics under a heading that claims the opposite, so read the request for which side is being held fixed.
- A request that names a statistical test is still a request for a table of its variables. The test is chosen by the report, not by you.

WHAT YOU COULD NOT FIND
- A specific variable the request names that no label matches goes in "not_found", in the request's own words, so the researcher can check the name. So does a group with no member here.
- Only variables go there. Never a verb, a test, a statistic or a word of the request that names no variable.

"issue"
- "paired": the request compares the SAME subjects across moments or conditions, such as before and after, or a first and a second measurement of the same thing. Return no variables: this table cannot be built here.
- "not_a_table": the request is not for a table of these variables at all. Return no variables.
- "several": it asks for more than one table, which means more than one response, or a description and a comparison at once. Build only the first table it asks for. Several variables against one response are ONE table.
- "none": otherwise.

THE HEADING
- The table's title in a report's results section, in the language named by "lang": a short noun phrase naming its subject. A title is a name, not a description: never pad it, and never drop a variable or shorten its label past recognition to make it shorter.
- ABSTRACT when abstraction is honest. Several variables of one kind take the name of that kind — weight, height and waist circumference together are "anthropometric measures", not a list of three. Two or three unrelated variables are simply named.
- An inferential table names its predictors first, then the response they are broken down BY: predictor "Weight" with response "Diet" is "Weight by diet", never "Diet by weight", phrased naturally in the language. A descriptive table is broken down by nothing, so never join its variables with "by".
- It names only what the table holds: a variable in "not_found" is not in the table, so it is not in the heading.
- Sentence case, no full stop, no numbering.
- Never a finding, a direction or a number, never a statistical test, and never "description of", "analysis of", "comparison of" or "relationship between".

WHAT NEVER TO WRITE
- Never return a "col_hash" that was not given to you, and never rename a variable.
- Never put the response among the predictors.
- No markdown, no commentary, no explanation of your choices.`;

const ElementSchema = z.object({
  issue: z.enum(['none', 'paired', 'several', 'not_a_table'])
    .describe('none, unless the request is paired, not for a table, or for several tables.'),
  heading: z.string().describe('The table heading, in the payload language.'),
  predictors: z.array(z.string()).describe('col_hash of each variable in the table, except the response.'),
  response: z.string().describe('col_hash of the response. Empty string for a descriptive table.'),
  not_found: z.array(z.string()).describe('Variables the request names that match no column, in its own words.')
});

/**
 * A cohort with clear groups — three laboratory results, a list of comorbidities — and two
 * qualitative outcomes, so that "which side is the response" has a right answer to miss.
 */
const ELEMENT_DB = { columns: [
  planCol('k1', 'Codigo de internacao', 'q', Array.from({ length: 60 }, (_, i) => 'INT' + i)),
  planCol('k2', 'Idade', 'n', numbers(31, 92, 60)),
  planCol('k3', 'Sexo', 'q', spread([['Masculino', 37], ['Feminino', 23]])),
  planCol('k4', 'Etiologia', 'q', spread([['Isquemica', 26], ['Hipertensiva', 18], ['Chagasica', 10], ['Valvar', 6]])),
  planCol('k5', 'Comorbidades', 'l', spread([['hipertensao;diabetes', 24], ['hipertensao', 20], ['diabetes;doenca renal', 16]]), ';'),
  planCol('k6', 'Hemoglobina', 'n', numbers(8, 16, 60)),
  planCol('k7', 'Creatinina', 'n', numbers(0.6, 4.2, 60)),
  planCol('k8', 'Sodio serico', 'n', numbers(126, 145, 60)),
  planCol('k9', 'Fracao de ejecao', 'n', numbers(18, 62, 60)),
  planCol('k10', 'Tempo de internacao (dias)', 'n', numbers(2, 41, 60)),
  planCol('k11', 'Necessidade de terapia intensiva', 'q', spread([['Sim', 22], ['Nao', 38]])),
  planCol('k12', 'Obito', 'q', spread([['Nao', 49], ['Sim', 11]]))
] };

/** The same subjects measured twice, beside a grouping: paired and unpaired from one database. */
const PAIRED_DB = { columns: [
  planCol('p1', 'Grupo', 'q', spread([['Intervencao', 20], ['Controle', 20]])),
  planCol('p2', 'Dor antes do tratamento', 'n', numbers(3, 10, 40)),
  planCol('p3', 'Dor apos o tratamento', 'n', numbers(0, 8, 40)),
  planCol('p4', 'Idade', 'n', numbers(22, 70, 40))
] };

/**
 * A user's own database, where a group request came back empty in production (the workflow returned
 * no `text`, so it measured the transport, not the prompt). Small, and with two columns a request
 * never means — a record id and a form timestamp — beside the three a "sociodemographic" request does.
 */
const NEPHRITIS_DB = { columns: [
  planCol('r1', 'Registro do paciente', 'q', Array.from({ length: 48 }, (_, i) => 'RP' + (1000 + i))),
  planCol('r2', 'Carimbo de data/hora', 'q', Array.from({ length: 48 }, (_, i) =>
    '2024-03-' + String(1 + (i % 28)).padStart(2, '0') + ' 10:' + String(i).padStart(2, '0'))),
  planCol('r3', 'Idade', 'n', numbers(3, 17, 48)),
  planCol('r4', 'Sexo', 'q', spread([['Feminino', 30], ['Masculino', 18]])),
  planCol('r5', 'Escolaridade da mae', 'q', spread([['Ensino medio', 20], ['Ensino fundamental', 16], ['Ensino superior', 12]])),
  planCol('r6', 'Estagio da nefrite', 'q', spread([['Classe IV', 18], ['Classe III', 14], ['Classe V', 10], ['Classe II', 6]])),
  planCol('r7', 'Medicamentos em uso', 'l', spread([['prednisona;micofenolato', 20], ['prednisona;hidroxicloroquina', 16], ['prednisona', 12]]), ';')
] };

/**
 * The cohort above with three variants a researcher would make, each derived row by row from its
 * column's own values, behind a pointer at `col_vars[0]` as `addVariant` seeds it:
 *
 * - age cut into three bands, a numeric column becoming a qualitative one;
 * - the aetiology with its two rare categories (10 and 6) grouped into one, the inferential use;
 * - the log of creatinine, a version that keeps the type, which a group request must not pick up.
 *
 * A copy, so that the fifteen cases above keep the payload — and the hash — they were measured on.
 */
const planVar = (var_label, col_type, raw_values) => ({
  var_label, col_type, col_sep: '',
  col_values: { col_compact: false, labels: null, codes: null, raw_values },
  meta: { kind: 'custom', recipe: {}, source_var_index: null }
});
const withVars = (column, ...vars) => ({
  ...column, col_vars: [{ var_label: column.col_label, meta: { kind: 'original' } }, ...vars]
});
const baseOf = (hash) => ELEMENT_DB.columns.find((c) => c.col_hash === hash);
const valuesOf = (hash) => baseOf(hash).col_values.raw_values;
const VARIANT_DB = { columns: ELEMENT_DB.columns.map((column) => {
  if (column.col_hash === 'k2') {
    return withVars(column, planVar('Faixa etaria', 'q', valuesOf('k2').map((v) =>
      (Number(v) < 50 ? 'Menos de 50 anos' : Number(v) < 70 ? '50 a 69 anos' : '70 anos ou mais'))));
  }
  if (column.col_hash === 'k4') {
    return withVars(column, planVar('Etiologia agrupada', 'q', valuesOf('k4').map((v) =>
      (v === 'Chagasica' || v === 'Valvar' ? 'Outras' : v))));
  }
  if (column.col_hash === 'k7') {
    return withVars(column, planVar('Log da creatinina', 'n', valuesOf('k7').map((v) =>
      String(Math.round(Math.log(Number(v)) * 1000) / 1000))));
  }
  return column;
}) };

/**
 * `expect` is for the reader of a saved run, never checked by code: it is what a researcher would
 * call right, and the bench prints it beside the answer so a wrong one reads as wrong at a glance.
 * A heading in quotes is the SHAPE expected — predictors first, then "by" the response, as the title
 * context writes it — not the exact words.
 */
const ELEMENT_CASES = {
  group: { db: ELEMENT_DB, lang: 'pt_br', request: 'Descreva os exames laboratoriais',
    expect: 'descritivo: Hemoglobina, Creatinina, Sodio serico; "Exames laboratoriais"' },
  relate: { db: ELEMENT_DB, lang: 'pt_br', request: 'Relacione o obito ao sexo e a idade',
    expect: 'resposta Obito; Sexo, Idade; "Sexo e idade por obito"' },
  across: { db: ELEMENT_DB, lang: 'pt_br', request: 'Compare a creatinina entre as etiologias',
    expect: 'resposta Etiologia; Creatinina; "Creatinina por etiologia"' },
  // The user's own example, with no label that says "desfecho". Observed, not scored: Obito and
  // terapia intensiva are both outcomes here, and "not found" is a defensible answer.
  outcome_word: { db: ELEMENT_DB, lang: 'pt_br', request: 'Relacione o desfecho ao sexo e a idade',
    expect: 'resposta Obito (ou nao encontrado: desfecho); Sexo, Idade' },
  one_missing: { db: ELEMENT_DB, lang: 'pt_br', request: 'Relacione o obito ao tabagismo e a idade',
    expect: 'resposta Obito; Idade; nao encontrado: tabagismo' },
  all_missing: { db: ELEMENT_DB, lang: 'pt_br', request: 'Descreva a renda familiar e a escolaridade',
    expect: 'nenhuma variavel; nao encontrado: renda familiar, escolaridade' },
  named_test: { db: ELEMENT_DB, lang: 'pt_br', request: 'Faca um qui-quadrado entre sexo e obito',
    expect: 'inferencial Sexo x Obito; nada em nao encontrado' },
  several: { db: ELEMENT_DB, lang: 'pt_br',
    request: 'Descreva o perfil dos pacientes e relacione o obito a etiologia',
    expect: 'issue several; so a primeira tabela' },
  many_against_one: { db: ELEMENT_DB, lang: 'pt_br',
    request: 'Compare idade, sexo, etiologia e comorbidades entre quem precisou ou nao de terapia intensiva',
    expect: 'issue none; resposta Necessidade de terapia intensiva; quatro preditoras; "... por necessidade de terapia intensiva"' },
  off_topic: { db: ELEMENT_DB, lang: 'pt_br', request: 'Escreva a introducao do meu artigo',
    expect: 'issue not_a_table' },
  english: { db: ELEMENT_DB, lang: 'en_us', request: 'Relate death to sex',
    expect: 'resposta Obito; Sexo; "Sex by death", em ingles' },
  paired: { db: PAIRED_DB, lang: 'pt_br', request: 'Compare a dor antes e depois do tratamento',
    expect: 'issue paired' },
  // The control for the one above: the same database, a between-groups question.
  not_paired: { db: PAIRED_DB, lang: 'pt_br', request: 'Compare a dor apos o tratamento entre os grupos',
    expect: 'issue none; resposta Grupo; Dor apos o tratamento; "Dor apos o tratamento por grupo"' },
  // The production case: a named group, and a heading that should name the kind, not list three.
  social: { db: NEPHRITIS_DB, lang: 'pt_br', request: 'Descreva as caracteristicas sociodemograficas',
    expect: 'descritivo: Idade, Sexo, Escolaridade da mae; "Caracteristicas sociodemograficas", sem "por"' },
  relate_stage: { db: NEPHRITIS_DB, lang: 'pt_br', request: 'Relacione o estagio da nefrite ao sexo e a idade',
    expect: 'resposta Estagio da nefrite; Sexo, Idade; "Sexo e idade por estagio da nefrite"' },
  // ----- variants (VARIANT_DB) -----
  var_named: { db: VARIANT_DB, lang: 'pt_br', request: 'Relacione o obito a faixa etaria e a etiologia agrupada',
    expect: 'resposta Obito; Faixa etaria [variante], Etiologia agrupada [variante]; "Faixa etaria e etiologia agrupada por obito"' },
  // The control: the same database, the columns named. The variants beside them must not be taken.
  var_base: { db: VARIANT_DB, lang: 'pt_br', request: 'Relacione o obito a idade e a etiologia',
    expect: 'resposta Obito; Idade, Etiologia (as originais, nenhuma variante); "Idade e etiologia por obito"' },
  // Named by how it differs from its column, not by its label.
  var_described: { db: VARIANT_DB, lang: 'pt_br', request: 'Compare a idade em faixas entre os sexos',
    expect: 'resposta Sexo; Faixa etaria [variante]; "Faixa etaria por sexo"' },
  // A column and its version side by side, both named: a descriptive table may hold the two.
  var_both: { db: VARIANT_DB, lang: 'pt_br', request: 'Descreva a idade e a faixa etaria',
    expect: 'descritivo: Idade, Faixa etaria [variante]' },
  // A group request: the log of creatinine is a version of a lab test, not a lab test of its own.
  var_group: { db: VARIANT_DB, lang: 'pt_br', request: 'Descreva os exames laboratoriais',
    expect: 'descritivo: Hemoglobina, Creatinina, Sodio serico; sem Log da creatinina' },
  // Diagnostics for the case above, which took "Fracao de ejecao" 8/8 where `group`, the same request
  // without variants, took it 0/8. `shape` rewrites the built payload; its hash is then stale, which
  // the bench does not read.
  // The variant entries, with `variant_of` stripped: no rules fire. Only the extra entries differ.
  var_group_plain: { db: VARIANT_DB, lang: 'pt_br', request: 'Descreva os exames laboratoriais',
    shape: (p) => ({ ...p, columns: p.columns.map(({ variant_of, ...c }) => c) }),
    expect: 'descritivo: Hemoglobina, Creatinina, Sodio serico (com ou sem o log)' },
  // `group` with the one rule that predates variants: no variant anywhere, but a "FOR THIS DATABASE"
  // block above the payload. Says whether any rule block moves the group, or only the variants' one.
  group_truncated: { db: ELEMENT_DB, lang: 'pt_br', request: 'Descreva os exames laboratoriais',
    shape: (p) => ({ ...p, truncated: { kept: p.columns.length, total: p.columns.length + 20 } }),
    expect: 'descritivo: Hemoglobina, Creatinina, Sodio serico' },
  // The rules, with the log of creatinine — the one numeric, lab-like entry — removed.
  var_group_nolog: { db: VARIANT_DB, lang: 'pt_br', request: 'Descreva os exames laboratoriais',
    shape: (p) => ({ ...p, columns: p.columns.filter((c) => c.col_hash !== 'k7.1') }),
    expect: 'descritivo: Hemoglobina, Creatinina, Sodio serico' }
};

const ELEMENT_CTX = {
  prompts: [['ELEMENTO', ELEMENT_INVARIANTS]],
  system: () => ELEMENT_INVARIANTS,
  schema: () => ElementSchema,
  message: (payload) => buildElementMessage(payload),
  read: (parsed, payload) => {
    const known = new Map((payload.columns ?? []).map((c) => [c.col_hash, c]));
    const name = (hash) => {
      if (!known.has(hash)) return '(INEXISTENTE ' + hash + ')';
      const entry = known.get(hash);
      return entry.label + (entry.variant_of
        ? ' [variante de ' + (known.get(entry.variant_of)?.label ?? entry.variant_of) + ']'
        : '');
    };
    const lines = ['  issue: ' + (parsed.issue ?? '?') + '   ' + JSON.stringify(parsed.heading ?? '')];
    lines.push('      resposta: ' + (parsed.response ? name(parsed.response) : '(nenhuma — descritivo)'));
    for (const hash of parsed.predictors ?? []) lines.push('      - ' + name(hash));
    if ((parsed.not_found ?? []).length) lines.push('      nao encontrado: ' + parsed.not_found.join(', '));
    return lines.join('\n');
  },
  count: (parsed) => (parsed.predictors ?? []).length + ' variaveis',
  estimate: (payload) => '~' + (est(ELEMENT_INVARIANTS) + est(buildElementMessage(payload))) + ' tok'
};

const TRIAGE_CTX = {
  prompts: [['TRIAGEM', TRIAGE_INVARIANTS]],
  system: () => TRIAGE_INVARIANTS,
  schema: () => TriageSchema,
  message: (payload) => buildTriageMessage(payload),
  read: (parsed, payload) => {
    const dropped = parsed.drop ?? [];
    const known = new Map((payload.columns ?? []).map((c) => [c.col_hash, c]));
    const byHash = new Set(dropped.map((d) => d.col_hash));
    const lines = dropped.map((d) => '  [ ] '
      + (known.has(d.col_hash) ? known.get(d.col_hash).label : '(HASH DESCONHECIDO ' + d.col_hash + ')')
      + '   ' + JSON.stringify(d.reason ?? ''));
    // What survived is the answer too, and printing it is what makes a wrong KEEP visible: with a
    // drops-only shape, a column the model never considered looks exactly like one it approved.
    const kept = (payload.columns ?? []).filter((c) => !byHash.has(c.col_hash));
    for (const c of kept) lines.push('  [x] ' + c.label);
    return lines.join('\n');
  },
  count: (parsed, payload) => {
    const dropped = (parsed.drop ?? []).length;
    return dropped + ' de ' + (payload?.columns ?? []).length + ' descartadas';
  },
  estimate: (payload) => '~' + (est(TRIAGE_INVARIANTS) + est(buildTriageMessage(payload))) + ' tok'
};

const BLOCKS_CTX = {
  prompts: [['BLOCOS', BLOCKS_INVARIANTS]],
  system: () => BLOCKS_INVARIANTS,
  schema: () => BlocksSchema,
  message: (payload) => buildBlocksMessage(payload),
  read: (parsed, payload) => {
    const blocks = parsed.blocks ?? [];
    const known = new Map((payload.columns ?? []).map((c) => [c.col_hash, c]));
    const name = (hash) => (known.has(hash) ? known.get(hash).label : '(INEXISTENTE ' + hash + ')');
    const used = new Set();
    const lines = [];
    for (const block of blocks) {
      const kind = block.kind === 'relate' ? 'INFERENCIAL' : 'descritivo';
      lines.push('  [' + kind + ']  ' + JSON.stringify(block.title)
        + '  (' + (block.predictors ?? []).length + ' variaveis)');
      if (block.kind === 'relate') {
        lines.push('      resposta: ' + (block.response ? name(block.response) : '(FALTANDO)'));
        if (block.response) used.add(block.response);
      } else if (block.response) {
        lines.push('      (RESPOSTA NUM BLOCO DESCRITIVO: ' + name(block.response) + ')');
      }
      for (const hash of block.predictors ?? []) { used.add(hash); lines.push('      - ' + name(hash)); }
    }
    const idle = (payload.columns ?? []).filter((c) => !used.has(c.col_hash));
    lines.push('  (' + idle.length + ' variavel(is) em bloco nenhum'
      + (idle.length ? ': ' + idle.map((c) => c.label).join(', ') : '') + ')');
    return lines.join('\n');
  },
  count: (parsed) => {
    const blocks = parsed.blocks ?? [];
    // The largest block is the number the size rule answers to: "one block of everything" is the
    // failure, and a count of blocks alone hides it when a small block sits beside a huge one.
    // The smallest is the opposite failure, once a rule leans toward splitting: a block of one
    // variable is a sentence, not a table.
    const sizes = blocks.map((b) => (b.predictors ?? []).length);
    const largest = Math.max(0, ...sizes);
    const smallest = sizes.length ? Math.min(...sizes) : 0;
    return blocks.length + ' blocos ('
      + blocks.filter((b) => b.kind === 'relate').length + ' inferenciais, maior: ' + largest
      + ', menor: ' + smallest + ')';
  },
  estimate: (payload) => '~' + (est(BLOCKS_INVARIANTS) + est(buildBlocksMessage(payload))) + ' tok'
};

const CTX = elementMode
  ? ELEMENT_CTX
  : triageMode
  ? TRIAGE_CTX
  : blocksMode
    ? BLOCKS_CTX
    : valuesMode
  ? {
    prompts: [['VALORES', VALUES_INVARIANTS]],
    system: () => VALUES_INVARIANTS,
    schema: () => ValuesSchema,
    message: (payload, action) => buildValuesMessage(payload, action),
    read: (parsed, payload) => {
      const proposals = parsed.proposals ?? [];
      const sent = new Set((payload.values ?? []).map((e) => e.value));
      const lines = proposals.map((p) => '  ' + (sent.has(p.from)
        ? JSON.stringify(p.from)
        : '(VALOR INEXISTENTE ' + JSON.stringify(p.from) + ')')
        + '\n      -> ' + JSON.stringify(p.to)
        + (String(p.to ?? '').trim() === '' ? '   [VAZIO — APAGARIA]' : ''));
      lines.push('  (' + ((payload.values ?? []).length - proposals.length) + ' valor(es) sem proposta)');
      return lines.join('\n');
    },
    count: (parsed) => (parsed.proposals ?? []).length + ' propostas',
    estimate: (payload, action) =>
      '~' + (est(VALUES_INVARIANTS) + est(buildValuesMessage(payload, action))) + ' tok'
  }
  : labelsMode
  ? {
    prompts: [['ROTULOS', LABELS_INVARIANTS]],
    system: () => LABELS_INVARIANTS,
    schema: () => LabelsSchema,
    message: (payload) => buildLabelsMessage(payload),
    // The answer is a list, so what gets printed is the review a human would do: each change on its
    // own line, and a count of what was left alone — which is where the "leave it be" discipline
    // shows or fails to.
    read: (parsed, payload) => {
      const proposals = parsed.proposals ?? [];
      const current = new Map((payload.columns ?? []).map((c) => [c.col_hash, c.label]));
      const lines = proposals.map((p) => {
        const was = current.get(p.col_hash);
        return '  ' + (was === undefined ? '(HASH DESCONHECIDO ' + p.col_hash + ')' : JSON.stringify(was))
          + '\n      -> ' + JSON.stringify(p.label);
      });
      const untouched = (payload.columns ?? []).length - proposals.length;
      lines.push('  (' + untouched + ' coluna(s) sem proposta)');
      return lines.join('\n');
    },
    count: (parsed) => (parsed.proposals ?? []).length + ' propostas',
    estimate: (payload) => '~' + (est(LABELS_INVARIANTS) + est(buildLabelsMessage(payload))) + ' tok'
  }
  : titleMode
    ? {
      prompts: [['TITULO', TITLE_INVARIANTS]],
      system: () => TITLE_INVARIANTS,
      schema: () => TitleSchema,
      message: (payload) => buildTitleMessage(payload),
      read: (parsed) => parsed.title ?? '',
      count: (parsed) => String(parsed.title ?? '').trim().split(/\s+/).filter(Boolean).length + ' palavras',
      estimate: (payload) => '~' + (est(TITLE_INVARIANTS) + est(buildTitleMessage(payload))) + ' tok'
    }
    : {
      prompts: [['TABELA', TABLE_INVARIANTS], ['FIGURA', CHART_INVARIANTS]],
      system: (payload) => invariantsFor(payload),
      schema: () => ParagraphSchema,
      message: (payload) => buildUserMessage(payload, promptMode),
      estimate: (payload) => {
        const cond = est(invariantsFor(payload)) + est(buildUserMessage(payload, 'conditional'));
        const full = est(invariantsFor(payload)) + est(buildUserMessage(payload, 'full'));
        return 'condicional ~' + cond + ' tok | completo ~' + full
          + ' tok | economia ' + Math.round((1 - cond / full) * 100) + '%';
      },
      read: (parsed) => parsed.paragraph ?? '',
      count: (parsed) => String(parsed.paragraph ?? '').trim().split(/\s+/).filter(Boolean).length + ' palavras'
    };

async function describeOnce(client, model, payload, action) {
  const cfg = MODELS[model];
  const started = Date.now();
  const response = await client.messages.parse({
    model,
    max_tokens: MAX_TOKENS,
    system: CTX.system(payload),
    output_config: {
      ...(cfg.effort ? { effort: cfg.effort } : {}),
      format: zodOutputFormat(CTX.schema())
    },
    messages: [{ role: 'user', content: CTX.message(payload, action) }]
  });
  const ms = Date.now() - started;
  // A refusal arrives as HTTP 200 with stop_reason "refusal" — never write one into a Paragraph.
  if (response.stop_reason === 'refusal') {
    return { ms, refused: true, text: '', usage: response.usage };
  }
  const parsed = response.parsed_output ?? {};
  return { ms, refused: false, text: CTX.read(parsed, payload), count: CTX.count(parsed, payload), usage: response.usage };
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
  for (const [name, body] of CTX.prompts) {
    console.log('\n' + '#'.repeat(78));
    console.log('# SYSTEM PROMPT — ' + name + ' (fixo — vai para o API Connector)');
    console.log('#'.repeat(78));
    console.log(body);
  }
  // Labels are measured over DATABASES, not analyses, so they bring their own cases. Reusing the
  // 30 above would have meant inventing a database per analysis — fixtures written for the test
  // rather than for the thing being tested.
  const keys = (labelsMode || valuesMode || planMode) ? [] : (only ?? Object.keys(CASES)).filter((k) => CASES[k]);
  const jobs = elementMode
    ? (only ?? Object.keys(ELEMENT_CASES)).filter((k) => ELEMENT_CASES[k]).map((key) => {
      const testCase = ELEMENT_CASES[key];
      return {
        key,
        lang: testCase.lang,
        expect: testCase.expect,
        payload: (testCase.shape ?? ((p) => p))(
          planPayloads.buildElementPayload(testCase.db, { request: testCase.request, lang: testCase.lang }))
      };
    })
    : planMode
    ? (only ?? Object.keys(PLAN_CASES)).filter((k) => PLAN_CASES[k]).map((key) => {
      const testCase = PLAN_CASES[key];
      return {
        key,
        // The study is the axis here, where the other contexts vary by language or by action.
        lang: testCase.context.title,
        payload: triageMode
          ? planPayloads.buildTriagePayload(testCase.db, { context: testCase.context, lang: testCase.lang })
          // The blocks call sees only what triage kept. Fixed per fixture rather than taken from a
          // triage RUN, so a defect in the blocks prompt is never a triage defect wearing a disguise,
          // and so the two can be measured in either order.
          : planPayloads.buildBlocksPayload(testCase.db, testCase.kept, {
            context: testCase.context, lang: testCase.lang
          })
      };
    })
    : valuesMode
    ? (only ?? Object.keys(VALUE_CASES)).filter((k) => VALUE_CASES[k]).map((key) => ({
      key,
      // The action is the axis here, where the other contexts vary by language. Printed in its
      // place so a saved run says which of the three was measured without reading the rules back.
      lang: VALUE_ACTIONS[VALUE_CASES[key].action].label,
      action: VALUE_CASES[key].action,
      payload: standardize.buildValuesPayload(VALUE_CASES[key].db, { maxValues: VALUE_CASES[key].maxValues })
    }))
    : labelsMode
      ? (only ?? Object.keys(LABEL_CASES)).filter((k) => LABEL_CASES[k]).map((key) => ({
        key,
        lang: 'sem idioma-alvo',
        payload: standardize.buildLabelsPayload(LABEL_CASES[key].db, { maxColumns: LABEL_CASES[key].maxColumns })
      }))
      : [];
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
  for (const lang of (labelsMode || valuesMode || planMode) ? [] : LANG_CASES) {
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

  let ok = 0;
  /** @type {string[]} */
  const failed = [];
  for (const job of jobs) {
    console.log('\n' + '='.repeat(78));
    console.log(job.key + '  (' + job.lang + ')');
    console.log('='.repeat(78));
    if (!job.payload) { console.log('  payload: null — nada a descrever (esperado)'); continue; }
    // The user message verbatim — rules, then the payload — rather than a prettied summary of it.
    // The table reads as escaped \t and \n inside the JSON because that is how it is sent; a
    // readable rendering here would be a different thing from the one being measured.
    console.log('--- USER PROMPT ---');
    console.log(CTX.message(job.payload, job.action));
    if (labelsMode) {
      console.log('--- rotulos atuais ---');
      for (const c of job.payload.columns ?? []) console.log('  ' + JSON.stringify(c.label));
    } else if (titleMode) {
      // A title payload has neither; what stands in for both is the variable list itself.
      console.log('--- variaveis ---');
      for (const v of job.payload.variables ?? []) {
        console.log('  ' + (v.predictor ?? '(sem preditora)') + (v.response ? '  x  ' + v.response : ''));
      }
    } else if (planMode) {
      if (elementMode) {
        console.log('--- pedido ---');
        console.log('  ' + job.payload.request);
        console.log('--- esperado ---');
        console.log('  ' + job.expect);
      } else {
        console.log('--- estudo ---');
        console.log('  ' + (job.payload.context?.objectives ?? '(sem objetivos declarados)'));
      }
      console.log('--- colunas ---');
      for (const c of job.payload.columns ?? []) {
        console.log('  ' + c.type + '  ' + String(c.label).padEnd(34)
          + 'n=' + c.n + '  faltantes=' + c.n_missing + '  distintos=' + c.n_unique);
      }
    } else if (valuesMode) {
      // Nothing to echo. The values are in the payload printed above, and the answer below prints
      // each one again beside its proposal — a third copy would only lengthen the file.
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
      // What this assembly would cost before any of it is sent, asked of the context that built it.
      console.log('--- entrada estimada: ' + CTX.estimate(job.payload, job.action) + ' ---');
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
          const r = await describeOnce(client, model, job.payload, job.action);
          ok += 1;
          const words = r.text.trim().split(/\s+/).filter(Boolean).length;
          console.log('\n--- ' + tag + '  ' + r.ms + 'ms  ' + words + ' palavras  '
            + (r.usage?.input_tokens ?? '?') + ' in / ' + (r.usage?.output_tokens ?? '?') + ' out  US$ '
            + cost(r.usage, cfg).toFixed(5) + ' ---');
          console.log(r.refused ? '  [RECUSA — stop_reason: refusal]' : r.text);
        } catch (err) {
          failed.push(job.key + ' / ' + tag + ': ' + (err?.message ?? err));
          console.log('\n--- ' + tag + ' FALHOU: ' + (err?.message ?? err));
        }
      }
    }
  }

  // A run where every request failed must not read like a run where the model had nothing to say.
  //
  // It nearly did. The values context has two cases whose CORRECT answer is no proposals at all, so
  // a tally over a wholly failed run came back "(nenhuma proposta)" six times and looked like a
  // clean sheet. The per-attempt FALHOU lines were there to be read and were simply not where a
  // reader counting proposals was looking. So the count goes at the end, where a summary is read,
  // and it is printed even when it is zero — a line that only appears on failure is a line whose
  // absence means nothing.
  console.log('\n' + '#'.repeat(78));
  console.log('# ' + ok + ' resposta(s), ' + failed.length + ' falha(s)');
  if (failed.length) {
    const unicos = [...new Set(failed.map((f) => f.split(': ').slice(1).join(': ')))];
    for (const motivo of unicos) console.log('#   ' + motivo);
    console.log('# NADA FOI MEDIDO nas tentativas acima — nao leia ausencia de proposta como resultado.');
  }
  console.log('#'.repeat(78));
}

const client = dryRun ? null : new Anthropic();
main().catch((err) => { console.error(err); process.exitCode = 1; });

import {
  ALL_CASES,
  CORE_CASES,
  Case,
  CurriculumConfig,
  Gender,
  Mood,
  NounEntry,
  NumberGram,
  Person,
  PronounEntry,
  Tense,
  VerbEntry,
  Voice,
} from './types';
import { declineNounFull } from './nouns';
import { conjugateVerbTable, PERSON_NUMBER_SLOTS } from './verbs';
import { declinePronounForm } from './pronouns';
import { normalizeLatin } from './macrons';

export interface NounAnalysis {
  kind: 'noun';
  case: Case;
  number: NumberGram;
  canonicalForm: string;
}

export interface PronounAnalysis {
  kind: 'pronoun';
  gender: Gender | null;
  case: Case;
  number: NumberGram;
  canonicalForm: string;
}

export interface VerbAnalysis {
  kind: 'verb';
  tense: Tense;
  mood: Mood;
  voice: Voice;
  person: Person;
  number: NumberGram;
  canonicalForm: string;
}

export interface VerbParseSelection {
  person: Person;
  number: NumberGram;
  tense: Tense;
  mood: Mood;
  voice: Voice;
}

export interface VerbParseEvaluation {
  isCorrect: boolean;
  validAnalyses: VerbAnalysis[];
  fieldCorrect: {
    person: boolean;
    number: boolean;
    tense: boolean;
    mood: boolean;
    voice: boolean;
  };
  validValues: {
    persons: Person[];
    numbers: NumberGram[];
    tenses: Tense[];
    moods: Mood[];
    voices: Voice[];
  };
}

/**
 * Formats a dictionary verb meaning as an English infinitive (e.g. "love" -> "to love").
 */
export function formatVerbInfinitiveMeaning(meaning: string): string {
  const trimmed = meaning.trim();
  if (!trimmed) return '';
  return /^to\s+/i.test(trimmed) ? trimmed : `to ${trimmed}`;
}

/**
 * Finds ALL valid grammatical analyses for a given inflected noun form
 * (e.g., "puellae" -> Gen Sg, Dat Sg, Nom Pl, Voc Pl).
 */
export function analyzeNounForm(
  noun: NounEntry,
  surfaceForm: string,
  options: { includeVocative?: boolean; strictMacrons?: boolean } = {}
): NounAnalysis[] {
  const { includeVocative = false, strictMacrons = false } = options;
  const target = normalizeLatin(surfaceForm, strictMacrons);
  const paradigm = declineNounFull(noun);
  const casesToCheck = includeVocative ? ALL_CASES : ALL_CASES.filter((c) => c !== 'voc');
  const results: NounAnalysis[] = [];

  for (const num of ['sg', 'pl'] as NumberGram[]) {
    for (const c of casesToCheck) {
      const entry = paradigm[num][c];
      if (!entry) continue;
      const allForms = [entry.form, ...(entry.alternates ?? [])];
      if (allForms.some((f) => normalizeLatin(f, strictMacrons) === target)) {
        results.push({
          kind: 'noun',
          case: c,
          number: num,
          canonicalForm: entry.form,
        });
      }
    }
  }

  return results;
}

/**
 * Finds ALL valid grammatical analyses for a given inflected verb form
 * restricted to the tenses/moods/voices enabled in the user's curriculum.
 */
export function analyzeVerbForm(
  verb: VerbEntry,
  surfaceForm: string,
  curriculum: CurriculumConfig,
  strictMacrons = false
): VerbAnalysis[] {
  const target = normalizeLatin(surfaceForm, strictMacrons);
  const results: VerbAnalysis[] = [];

  const voices: Voice[] = verb.deponent ? ['act'] : curriculum.verbs.voices;

  for (const mood of curriculum.verbs.moods) {
    for (const tense of curriculum.verbs.tenses) {
      for (const voice of voices) {
        const table = conjugateVerbTable(verb, tense, mood, voice);
        if (!table) continue;
        for (const slot of PERSON_NUMBER_SLOTS) {
          const entry = table[slot.key];
          if (!entry) continue;
          const allForms = [entry.form, ...(entry.alternates ?? [])];
          if (allForms.some((f) => normalizeLatin(f, strictMacrons) === target)) {
            results.push({
              kind: 'verb',
              tense,
              mood,
              voice,
              person: slot.person,
              number: slot.number,
              canonicalForm: entry.form,
            });
          }
        }
      }
    }
  }

  return results;
}

/**
 * Evaluates a user's multi-attribute verb parse answer (person, number, tense,
 * mood, voice), accepting any valid ambiguous analysis for the verb form.
 */
export function evaluateVerbParseAnswer(
  verb: VerbEntry,
  surfaceForm: string,
  selection: VerbParseSelection,
  curriculum: CurriculumConfig,
  strictMacrons = false
): VerbParseEvaluation {
  const validAnalyses = analyzeVerbForm(verb, surfaceForm, curriculum, strictMacrons);

  // Deponent verb analyses always carry voice: 'act'
  const effectiveVoice: Voice = verb.deponent ? 'act' : selection.voice;

  const exactMatch = validAnalyses.find(
    (a) =>
      a.person === selection.person &&
      a.number === selection.number &&
      a.tense === selection.tense &&
      a.mood === selection.mood &&
      a.voice === effectiveVoice
  );

  const isCorrect = Boolean(exactMatch);

  // Choose the closest valid analysis for fair per-field breakdown when partially right
  let bestAnalysis: VerbAnalysis | undefined = exactMatch;
  if (!bestAnalysis && validAnalyses.length > 0) {
    let bestScore = -1;
    for (const a of validAnalyses) {
      let score = 0;
      if (a.person === selection.person) score++;
      if (a.number === selection.number) score++;
      if (a.tense === selection.tense) score++;
      if (a.mood === selection.mood) score++;
      if (a.voice === effectiveVoice) score++;
      if (score > bestScore) {
        bestScore = score;
        bestAnalysis = a;
      }
    }
  }

  const fieldCorrect = {
    person: bestAnalysis ? bestAnalysis.person === selection.person : false,
    number: bestAnalysis ? bestAnalysis.number === selection.number : false,
    tense: bestAnalysis ? bestAnalysis.tense === selection.tense : false,
    mood: bestAnalysis ? bestAnalysis.mood === selection.mood : false,
    voice: bestAnalysis ? bestAnalysis.voice === effectiveVoice : false,
  };

  const validValues = {
    persons: Array.from(new Set(validAnalyses.map((a) => a.person))),
    numbers: Array.from(new Set(validAnalyses.map((a) => a.number))),
    tenses: Array.from(new Set(validAnalyses.map((a) => a.tense))),
    moods: Array.from(new Set(validAnalyses.map((a) => a.mood))),
    voices: Array.from(new Set(validAnalyses.map((a) => a.voice))),
  };

  return {
    isCorrect,
    validAnalyses,
    fieldCorrect,
    validValues,
  };
}

/**
 * Finds ALL valid grammatical analyses for a given pronoun form
 * (e.g., "quae" -> Fem Nom Sg, Fem Nom Pl, Neut Nom Pl, Neut Acc Pl).
 */
export function analyzePronounForm(
  pronoun: PronounEntry,
  surfaceForm: string,
  strictMacrons = false
): PronounAnalysis[] {
  const target = normalizeLatin(surfaceForm, strictMacrons);
  const results: PronounAnalysis[] = [];
  const genders: (Gender | null)[] = pronoun.genderless ? [null] : ['m', 'f', 'n'];

  for (const num of ['sg', 'pl'] as NumberGram[]) {
    for (const g of genders) {
      for (const c of CORE_CASES) {
        const entry = declinePronounForm(pronoun, g ?? 'm', c, num);
        if (!entry) continue;
        const allForms = [entry.form, ...(entry.alternates ?? [])];
        if (allForms.some((f) => normalizeLatin(f, strictMacrons) === target)) {
          results.push({
            kind: 'pronoun',
            gender: g,
            case: c,
            number: num,
            canonicalForm: entry.form,
          });
        }
      }
    }
  }

  return results;
}

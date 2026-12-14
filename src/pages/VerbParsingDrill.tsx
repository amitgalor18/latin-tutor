import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import {
  MOOD_LABELS,
  Mood,
  NUMBER_LABELS,
  NumberGram,
  PERSON_LABELS,
  Person,
  TENSE_LABELS,
  Tense,
  VOICE_LABELS,
  VerbEntry,
  Voice,
} from '../latin/types';
import { formatVerbCitation } from '../latin/verbs';
import {
  evaluateVerbParseAnswer,
  formatVerbInfinitiveMeaning,
  VerbAnalysis,
  VerbParseEvaluation,
} from '../latin/analyzer';
import { PersistedState } from '../state/storage';
import {
  generateVerbParseQuestion,
  VerbParseQuestion,
  VocabularyPool,
} from '../state/selector';
import { GrammarHintBadge } from '../components/GrammarHintBadge';

interface VerbParsingDrillProps {
  pool: VocabularyPool;
  state: PersistedState;
  sessionLength: number; // 0 = endless
  onRecordAttempt: (params: {
    wordId: string;
    slotKey: string;
    promptLabel: string;
    expectedForm: string;
    userAnswer: string;
    isCorrect: boolean;
  }) => void;
  onTogglePinWord: (wordId: string) => void;
  onExit: () => void;
}

interface SessionHistoryItem {
  question: VerbParseQuestion;
  expectedSummary: string;
  userSummary: string;
  isCorrect: boolean;
}

function formatConjugationTag(verb: VerbEntry): string {
  const base =
    verb.conjugation === 'irregular'
      ? 'Irregular'
      : verb.conjugation === '1'
        ? '1st Conj.'
        : verb.conjugation === '2'
          ? '2nd Conj.'
          : verb.conjugation === '3'
            ? '3rd Conj.'
            : verb.conjugation === '3io'
              ? '3rd-io Conj.'
              : '4th Conj.';
  return verb.deponent ? `${base} · Deponent` : base;
}

function formatAnalysisLabel(a: VerbAnalysis, isDeponent?: boolean): string {
  const voiceText = isDeponent ? 'Active (Deponent)' : VOICE_LABELS[a.voice];
  return `${PERSON_LABELS[a.person]} ${NUMBER_LABELS[a.number]} · ${TENSE_LABELS[a.tense]} ${MOOD_LABELS[a.mood]} ${voiceText}`;
}

export const VerbParsingDrill: React.FC<VerbParsingDrillProps> = ({
  pool,
  state,
  sessionLength,
  onRecordAttempt,
  onTogglePinWord,
  onExit,
}) => {
  const curr = state.curriculum;
  const showMoodPicker = curr.verbs.moods.length > 1;

  const [question, setQuestion] = useState<VerbParseQuestion | null>(null);
  const [selPerson, setSelPerson] = useState<Person | null>(null);
  const [selNum, setSelNum] = useState<NumberGram | null>(null);
  const [selTense, setSelTense] = useState<Tense | null>(null);
  const [selMood, setSelMood] = useState<Mood | null>(null);
  const [selVoice, setSelVoice] = useState<Voice | null>(null);

  const [evaluation, setEvaluation] = useState<VerbParseEvaluation | null>(null);
  const [history, setHistory] = useState<SessionHistoryItem[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());
  const [retryQueue, setRetryQueue] = useState<VerbParseQuestion[]>([]);
  const [done, setDone] = useState(false);

  const resetSelections = useCallback(() => {
    setSelPerson(null);
    setSelNum(null);
    setSelTense(curr.verbs.tenses.length === 1 ? curr.verbs.tenses[0] : null);
    setSelMood(curr.verbs.moods.length === 1 ? curr.verbs.moods[0] : null);
    setSelVoice(curr.verbs.voices.length === 1 ? curr.verbs.voices[0] : null);
    setEvaluation(null);
  }, [curr.verbs.moods, curr.verbs.tenses, curr.verbs.voices]);

  const loadNext = useCallback(
    (exclude: Set<string>, nextRetryQueue?: VerbParseQuestion[]) => {
      const qList = nextRetryQueue ?? retryQueue;
      if (qList.length > 0) {
        const [first, ...rest] = qList;
        setRetryQueue(rest);
        setQuestion(first);
        resetSelections();
        return;
      }

      let next = generateVerbParseQuestion(pool, state, false, exclude);
      if (!next) {
        next = generateVerbParseQuestion(pool, state, false, new Set());
      }
      setQuestion(next);
      resetSelections();
    },
    [pool, resetSelections, retryQueue, state]
  );

  useEffect(() => {
    loadNext(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showVoicePicker = Boolean(
    question && !question.verb.deponent && curr.verbs.voices.length > 1
  );

  const effectiveMood: Mood | null = showMoodPicker ? selMood : (curr.verbs.moods[0] ?? null);
  const effectiveVoice: Voice | null = question?.verb.deponent
    ? 'act'
    : showVoicePicker
      ? selVoice
      : (curr.verbs.voices[0] ?? null);

  const canSubmit = Boolean(
    question &&
      !evaluation &&
      selPerson &&
      selNum &&
      selTense &&
      effectiveMood &&
      effectiveVoice
  );

  const handleCheck = useCallback(() => {
    if (
      !question ||
      evaluation ||
      !selPerson ||
      !selNum ||
      !selTense ||
      !effectiveMood ||
      !effectiveVoice
    ) {
      return;
    }

    const result = evaluateVerbParseAnswer(
      question.verb,
      question.surfaceForm,
      {
        person: selPerson,
        number: selNum,
        tense: selTense,
        mood: effectiveMood,
        voice: effectiveVoice,
      },
      curr,
      state.settings.strictMacrons
    );

    setEvaluation(result);

    const userVoiceText = question.verb.deponent
      ? 'Active (Deponent)'
      : VOICE_LABELS[effectiveVoice];
    const userSummary = `${PERSON_LABELS[selPerson]} ${NUMBER_LABELS[selNum]} · ${TENSE_LABELS[selTense]} ${MOOD_LABELS[effectiveMood]} ${userVoiceText}`;

    const primaryAnalysis = result.validAnalyses[0];
    const expectedSummary = primaryAnalysis
      ? formatAnalysisLabel(primaryAnalysis, question.verb.deponent)
      : `${PERSON_LABELS[question.targetPerson]} ${NUMBER_LABELS[question.targetNumber]} · ${TENSE_LABELS[question.targetTense]} ${MOOD_LABELS[question.targetMood]} ${question.verb.deponent ? 'Active (Deponent)' : VOICE_LABELS[question.targetVoice]}`;

    setHistory((prev) => [
      ...prev,
      {
        question,
        expectedSummary,
        userSummary,
        isCorrect: result.isCorrect,
      },
    ]);
    setSeenIds((prev) => new Set(prev).add(question.id));

    onRecordAttempt({
      wordId: question.wordId,
      slotKey: question.slotKey,
      promptLabel: `Parse ${question.surfaceForm} (${formatVerbCitation(question.verb)})`,
      expectedForm: expectedSummary,
      userAnswer: userSummary,
      isCorrect: result.isCorrect,
    });
  }, [
    curr,
    effectiveMood,
    effectiveVoice,
    evaluation,
    onRecordAttempt,
    question,
    selNum,
    selPerson,
    selTense,
    state.settings.strictMacrons,
  ]);

  const handleNext = useCallback(() => {
    if (sessionLength > 0 && history.length >= sessionLength && retryQueue.length === 0) {
      setDone(true);
      return;
    }
    loadNext(seenIds);
  }, [history.length, loadNext, retryQueue.length, seenIds, sessionLength]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || done) return;
      if (evaluation) {
        e.preventDefault();
        handleNext();
      } else if (canSubmit) {
        e.preventDefault();
        handleCheck();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canSubmit, done, evaluation, handleCheck, handleNext]);

  const correctCount = history.filter((h) => h.isCorrect).length;
  const missedItems = history.filter((h) => !h.isCorrect);

  if (done) {
    const pct = history.length > 0 ? Math.round((correctCount / history.length) * 100) : 0;
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-8 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#E9F2EC] text-[#3F6B4E]">
            <Sparkles className="h-6 w-6" />
          </div>
          <h2 className="text-2xl font-semibold text-[#231F1B]">Session Complete</h2>
          <p className="mt-1 text-sm text-[#665E54]">Verb Parsing</p>

          <div className="mt-6 grid grid-cols-3 gap-4 rounded-xl bg-[#FAF7F2] p-4">
            <div>
              <div className="text-2xl font-semibold text-[#231F1B]">{history.length}</div>
              <div className="text-xs text-[#665E54]">Answered</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-[#3F6B4E]">{correctCount}</div>
              <div className="text-xs text-[#665E54]">Correct</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-[#B84A2E]">{pct}%</div>
              <div className="text-xs text-[#665E54]">Accuracy</div>
            </div>
          </div>

          {missedItems.length > 0 && (
            <div className="mt-6 text-left">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8A8075]">
                Review Missed Forms ({missedItems.length})
              </h3>
              <div className="mt-2 divide-y divide-[#F0E9DF] rounded-xl border border-[#E7DFD3]">
                {missedItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div>
                      <div className="font-latin text-lg font-semibold text-[#231F1B]">
                        {item.question.surfaceForm}
                      </div>
                      <div className="text-xs text-[#665E54]">
                        <span className="font-latin">{formatVerbCitation(item.question.verb)}</span>{' '}
                        (“{formatVerbInfinitiveMeaning(item.question.verb.meaning)}”)
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-semibold text-[#3F6B4E]">
                        {item.expectedSummary}
                      </div>
                      <div className="mt-0.5 text-xs text-[#B84A2E] line-through">
                        {item.userSummary}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {missedItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const qs = missedItems.map((m) => m.question);
                  setHistory([]);
                  setDone(false);
                  loadNext(new Set(), qs);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#B84A2E] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#943922]"
              >
                <RotateCcw className="h-4 w-4" />
                Retry {missedItems.length} Missed
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setHistory([]);
                setSeenIds(new Set());
                setDone(false);
                loadNext(new Set(), []);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DDD3C5] bg-white px-5 py-2.5 text-sm font-medium text-[#231F1B] transition hover:bg-[#FAF7F2]"
            >
              Start Another Round
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-[#665E54] hover:text-[#231F1B]"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isPinned = question ? state.pinnedWordIds.includes(question.wordId) : false;

  const optionButtonClass = (
    selected: boolean,
    isValidOption: boolean,
    fieldIsCorrect: boolean
  ) => {
    if (!evaluation) {
      return `rounded-lg border px-3 py-2 text-sm font-medium transition ${
        selected
          ? 'border-[#B84A2E] bg-[#B84A2E] text-white shadow-2xs'
          : 'border-[#DDD3C5] bg-white text-[#231F1B] hover:border-[#B84A2E]/60 hover:bg-[#FAF7F2]'
      }`;
    }

    if (selected && fieldIsCorrect) {
      return 'rounded-lg border border-[#3F6B4E] bg-[#3F6B4E] px-3 py-2 text-sm font-medium text-white';
    }
    if (selected && !fieldIsCorrect) {
      return 'rounded-lg border border-[#B84A2E] bg-[#FBECE8] px-3 py-2 text-sm font-medium text-[#B84A2E] line-through decoration-[#B84A2E]/60';
    }
    if (!selected && !fieldIsCorrect && isValidOption) {
      return 'rounded-lg border border-[#3F6B4E] bg-[#E9F2EC] px-3 py-2 text-sm font-semibold text-[#2F533B]';
    }
    return 'rounded-lg border border-[#EAE2D6] bg-[#FAF7F2]/60 px-3 py-2 text-sm font-medium text-[#A09689]';
  };

  const renderFieldHeader = (label: string, isCorrect?: boolean) => (
    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8A8075]">
      <span>{label}</span>
      {evaluation && isCorrect !== undefined && (
        isCorrect ? (
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#E9F2EC] text-[#3F6B4E]">
            <Check className="h-2.5 w-2.5 stroke-[3]" />
          </span>
        ) : (
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#FBECE8] text-[#B84A2E]">
            <X className="h-2.5 w-2.5 stroke-[3]" />
          </span>
        )
      )}
    </div>
  );

  // Count visible fields for partial feedback summary
  const fieldSummary = (() => {
    if (!evaluation) return null;
    const checks: { name: string; ok: boolean }[] = [
      { name: 'Person', ok: evaluation.fieldCorrect.person },
      { name: 'Number', ok: evaluation.fieldCorrect.number },
      { name: 'Tense', ok: evaluation.fieldCorrect.tense },
    ];
    if (showMoodPicker) checks.push({ name: 'Mood', ok: evaluation.fieldCorrect.mood });
    if (showVoicePicker) checks.push({ name: 'Voice', ok: evaluation.fieldCorrect.voice });
    const right = checks.filter((c) => c.ok).length;
    const missedNames = checks.filter((c) => !c.ok).map((c) => c.name);
    return { right, total: checks.length, missedNames };
  })();

  // Live preview of user's current selection before checking
  const previewParts: string[] = [];
  if (selPerson || selNum) {
    previewParts.push(
      [selPerson ? PERSON_LABELS[selPerson] : null, selNum ? NUMBER_LABELS[selNum] : null]
        .filter(Boolean)
        .join(' ')
    );
  }
  if (selTense || (showMoodPicker && selMood) || (showVoicePicker && selVoice)) {
    previewParts.push(
      [
        selTense ? TENSE_LABELS[selTense] : null,
        showMoodPicker && selMood ? MOOD_LABELS[selMood] : null,
        showVoicePicker && selVoice ? VOICE_LABELS[selVoice] : null,
      ]
        .filter(Boolean)
        .join(' ')
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#665E54] transition hover:text-[#231F1B]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        <div className="text-xs font-medium text-[#665E54]">
          {sessionLength > 0
            ? `${Math.min(history.length + (evaluation ? 0 : 1), sessionLength)} / ${sessionLength}`
            : `${history.length} answered`}
          {history.length > 0 && (
            <span className="ml-2 text-[#3F6B4E]">
              ({Math.round((correctCount / history.length) * 100)}%)
            </span>
          )}
        </div>
      </div>

      {/* Progress Header */}
      <div className="flex items-center justify-between text-xs text-[#665E54]">
        <div>
          <span className="font-semibold text-[#231F1B]">Verb Parsing</span>
          <span className="mx-1.5 text-[#C9BFB0]">·</span>
          <span>Identify person, number, tense, mood, and voice</span>
        </div>
      </div>

      {sessionLength > 0 && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EAE2D6]">
          <div
            className="h-full rounded-full bg-[#B84A2E] transition-all duration-300"
            style={{ width: `${Math.min((history.length / sessionLength) * 100, 100)}%` }}
          />
        </div>
      )}

      {!question ? (
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-8 text-center">
          <p className="font-medium text-[#231F1B]">No verbs available for parsing.</p>
          <p className="mt-1 text-sm text-[#665E54]">
            Enable verbs and at least one tense, mood, and voice in <strong>My Curriculum</strong>.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-6 shadow-xs sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#F1EAE0] px-2.5 py-0.5 text-xs font-medium text-[#665E54]">
                Parse Verb Form
              </span>
              <GrammarHintBadge
                hint={formatConjugationTag(question.verb)}
                alwaysShow={state.settings.showGrammarHints}
                resetKey={question.id}
              />
            </div>

            <button
              type="button"
              onClick={() => onTogglePinWord(question.wordId)}
              title={isPinned ? 'Unpin verb' : 'Pin verb for focused practice'}
              className={`rounded-lg p-1.5 transition ${
                isPinned
                  ? 'bg-[#FDF5E6] text-[#B47B2B]'
                  : 'text-[#A09689] hover:bg-[#FAF7F2] hover:text-[#231F1B]'
              }`}
            >
              <Star className={`h-4 w-4 ${isPinned ? 'fill-current' : ''}`} />
            </button>
          </div>

          {/* Conjugated Form Display with Principal Parts & Meaning */}
          <div className="mt-5 rounded-xl border border-[#EAE2D6] bg-[#FAF7F2] px-5 py-7 text-center">
            <div className="font-latin text-4xl font-semibold text-[#231F1B] sm:text-5xl">
              {question.surfaceForm}
            </div>
            <div className="mt-3 text-sm text-[#665E54]">
              from{' '}
              <span className="font-latin text-base font-medium text-[#231F1B]">
                {formatVerbCitation(question.verb)}
              </span>{' '}
              — “{formatVerbInfinitiveMeaning(question.verb.meaning)}”
            </div>
          </div>

          {/* Multiple-Choice Pickers */}
          <div className="mt-6 space-y-5">
            {/* 1. Person & Number */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                {renderFieldHeader('Person', evaluation?.fieldCorrect.person)}
                <div className="flex flex-wrap gap-2">
                  {([1, 2, 3] as Person[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={Boolean(evaluation)}
                      onClick={() => setSelPerson(p)}
                      className={optionButtonClass(
                        selPerson === p,
                        evaluation?.validValues.persons.includes(p) ?? false,
                        evaluation?.fieldCorrect.person ?? false
                      )}
                    >
                      {PERSON_LABELS[p]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                {renderFieldHeader('Number', evaluation?.fieldCorrect.number)}
                <div className="flex flex-wrap gap-2">
                  {(['sg', 'pl'] as NumberGram[]).map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={Boolean(evaluation)}
                      onClick={() => setSelNum(n)}
                      className={optionButtonClass(
                        selNum === n,
                        evaluation?.validValues.numbers.includes(n) ?? false,
                        evaluation?.fieldCorrect.number ?? false
                      )}
                    >
                      {NUMBER_LABELS[n]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 2. Tense */}
            <div>
              {renderFieldHeader('Tense', evaluation?.fieldCorrect.tense)}
              <div className="flex flex-wrap gap-2">
                {curr.verbs.tenses.map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={Boolean(evaluation)}
                    onClick={() => setSelTense(t)}
                    className={optionButtonClass(
                      selTense === t,
                      evaluation?.validValues.tenses.includes(t) ?? false,
                      evaluation?.fieldCorrect.tense ?? false
                    )}
                  >
                    {TENSE_LABELS[t]}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Mood & Voice (shown when checked in curriculum settings) */}
            {(showMoodPicker || showVoicePicker || question.verb.deponent) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {showMoodPicker && (
                  <div>
                    {renderFieldHeader('Mood', evaluation?.fieldCorrect.mood)}
                    <div className="flex flex-wrap gap-2">
                      {curr.verbs.moods.map((m) => (
                        <button
                          key={m}
                          type="button"
                          disabled={Boolean(evaluation)}
                          onClick={() => setSelMood(m)}
                          className={optionButtonClass(
                            selMood === m,
                            evaluation?.validValues.moods.includes(m) ?? false,
                            evaluation?.fieldCorrect.mood ?? false
                          )}
                        >
                          {MOOD_LABELS[m]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showVoicePicker ? (
                  <div>
                    {renderFieldHeader('Voice', evaluation?.fieldCorrect.voice)}
                    <div className="flex flex-wrap gap-2">
                      {curr.verbs.voices.map((v) => (
                        <button
                          key={v}
                          type="button"
                          disabled={Boolean(evaluation)}
                          onClick={() => setSelVoice(v)}
                          className={optionButtonClass(
                            selVoice === v,
                            evaluation?.validValues.voices.includes(v) ?? false,
                            evaluation?.fieldCorrect.voice ?? false
                          )}
                        >
                          {VOICE_LABELS[v]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  question.verb.deponent && (
                    <div>
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#8A8075]">
                        Voice
                      </div>
                      <div className="inline-flex items-center rounded-lg border border-[#EAE2D6] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#665E54]">
                        Active (Deponent — passive form, active meaning)
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {/* Submit / Feedback */}
          {!evaluation ? (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0E9DF] pt-5">
              <div className="min-h-5 text-xs text-[#665E54]">
                {previewParts.length > 0 ? (
                  <span>
                    Selected: <span className="font-medium text-[#231F1B]">{previewParts.join(' · ')}</span>
                  </span>
                ) : (
                  <span className="text-[#A09689]">Pick one option in each group</span>
                )}
              </div>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={handleCheck}
                className="rounded-xl bg-[#B84A2E] px-6 py-2.5 text-sm font-medium text-white transition hover:bg-[#943922] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Check Answer
              </button>
            </div>
          ) : (
            <div
              className={`mt-6 rounded-xl border p-4 ${
                evaluation.isCorrect
                  ? 'border-[#C7DFCE] bg-[#E9F2EC]'
                  : 'border-[#EBC8BE] bg-[#FBECE8]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  {evaluation.isCorrect ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#3F6B4E]" />
                  ) : (
                    <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B84A2E]" />
                  )}
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-[#231F1B]">
                      {evaluation.isCorrect
                        ? 'Correct!'
                        : fieldSummary
                          ? `${fieldSummary.right} of ${fieldSummary.total} right — check ${fieldSummary.missedNames.join(', ')}`
                          : 'Not quite'}
                    </div>
                    <div className="text-sm text-[#49423B]">
                      {evaluation.validAnalyses.length > 1 ? 'All valid analyses: ' : 'Analysis: '}
                      <span className="font-medium text-[#231F1B]">
                        {evaluation.validAnalyses
                          .map((a) => formatAnalysisLabel(a, question.verb.deponent))
                          .join(' · ')}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#231F1B] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#3A342E]"
                >
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

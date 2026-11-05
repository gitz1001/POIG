import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, Navigate } from 'react-router-dom';
import { useModelLoader } from '../hooks/useModelLoader';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { addEntry, updateEntry } from '../db';
import { chatCompletion, extractMemory, generateFollowUp, isLLMReady } from '../services/llm';
import { embedText, isEmbeddingsReady } from '../services/embeddings';
import { isWhisperReady } from '../services/whisper';
import { getRelevantMemories, getMoodContext, analyzeMoodTrend, parseExtraction } from '../services/memory';
import { buildSystemPrompt, languageRule } from '../services/systemPrompt';
import { containsSelfHarm, SAFETY_RESPONSE, SAFETY_RESOURCES } from '../services/safety';
import {
  getGuide, t, MOOD_OPTIONS, moodEmoji, fallbackFollowUp, composeEntryText,
  readGuidedDraft, writeGuidedDraft, clearGuidedDraft, type GuidedDraft,
} from '../services/guides';
import type { UserProfile, Mood, JournalEntry } from '../types';
import { BackIcon, MicIcon, XIcon, CheckIcon } from '../components/Icons';

interface GuidedSessionProps {
  profile: UserProfile;
}

type Reflection = { status: 'idle' | 'writing' | 'done' | 'unavailable' | 'safety'; text: string };

const formatElapsed = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

function MoodPicker({ value, onPick }: { value?: Mood; onPick: (m: Mood) => void }) {
  return (
    <div className="mood-grid" role="radiogroup" aria-label="Mood">
      {MOOD_OPTIONS.map(o => (
        <button
          key={o.mood}
          role="radio"
          aria-checked={value === o.mood}
          className={`glass mood-chip${value === o.mood ? ' on' : ''}`}
          onClick={() => onPick(o.mood)}
        >
          <span className="mood-emoji" aria-hidden>{o.emoji}</span>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export default function GuidedSession({ profile }: GuidedSessionProps) {
  const { guideId = '' } = useParams();
  const guide = getGuide(guideId);
  const navigate = useNavigate();
  const { progress, isComplete, loadAll } = useModelLoader();

  const [draft, setDraft] = useState<GuidedDraft | null>(() => {
    if (!guide) return null;
    const saved = readGuidedDraft();
    if (saved && saved.guideId === guide.id) return saved;
    return {
      guideId: guide.id,
      phase: 'mood-before',
      step: 0,
      answers: guide.prompts.map(p => ({ prompt: t(p.text, profile.language), answer: '' })),
      startedAt: Date.now(),
    };
  });
  const [isDeepening, setIsDeepening] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedEntry, setSavedEntry] = useState<JournalEntry | null>(null);
  const [reflection, setReflection] = useState<Reflection>({ status: 'idle', text: '' });
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // The step the voice transcript belongs to, even if it lands after a re-render
  const stepRef = useRef(draft?.step ?? 0);
  stepRef.current = draft?.step ?? 0;

  useEffect(() => { if (!isComplete) loadAll(); }, [isComplete, loadAll]);

  // Persist progress so leaving mid-session never loses answers
  useEffect(() => { if (draft && !savedEntry) writeGuidedDraft(draft); }, [draft, savedEntry]);

  // Keep focus on the answer box when moving between prompts
  useEffect(() => {
    if (draft?.phase === 'prompt') textareaRef.current?.focus();
  }, [draft?.phase, draft?.step]);

  const update = (changes: Partial<GuidedDraft>) => setDraft(d => (d ? { ...d, ...changes } : d));

  const setAnswer = (index: number, answer: string) =>
    setDraft(d => d ? { ...d, answers: d.answers.map((a, i) => (i === index ? { ...a, answer } : a)) } : d);

  const appendTranscript = (text: string) => {
    const i = stepRef.current;
    setDraft(d => d ? {
      ...d,
      answers: d.answers.map((a, idx) => idx === i
        ? { ...a, answer: a.answer.trim() ? `${a.answer.replace(/\s+$/, '')} ${text}` : text }
        : a),
    } : d);
  };

  const {
    isRecording, isTranscribing, elapsed, error: voiceError, clearError,
    startRecording, stopRecording, cancelRecording,
  } = useVoiceRecorder({ language: profile.language, onTranscript: appendTranscript });

  if (!guide || !draft) return <Navigate to="/guide" replace />;

  const { phase, step, answers } = draft;
  const current = answers[step];
  const total = answers.length;
  const whisperReady = progress[2]?.status === 'ready' || isWhisperReady();
  const needsSafety = answers.some(a => containsSelfHarm(a.answer));
  const answeredCount = answers.filter(a => a.answer.trim()).length;
  const hint = !current?.isFollowUp ? guide.prompts.find(p => t(p.text, profile.language) === current?.prompt)?.hint : undefined;

  // Progress across mood check-in, prompts and closing check-in
  const progressPct = phase === 'mood-before' ? 0 : phase === 'prompt' ? ((step + 1) / (total + 1)) * 100 : 100;

  const handleClose = () => {
    if (isRecording) cancelRecording();
    navigate('/guide');
  };

  const goNext = () => {
    if (isRecording) stopRecording();
    if (step < total - 1) update({ step: step + 1 });
    else update({ phase: 'mood-after' });
  };

  const goBack = () => {
    if (isRecording) cancelRecording();
    if (phase === 'mood-after') update({ phase: 'prompt', step: total - 1 });
    else if (step > 0) update({ step: step - 1 });
    else update({ phase: 'mood-before' });
  };

  const goDeeper = async () => {
    if (!current.answer.trim() || isDeepening) return;
    setIsDeepening(true);
    let question = '';
    if (isLLMReady()) {
      try {
        question = await generateFollowUp(current.prompt, current.answer, languageRule(profile.language));
      } catch (err) {
        console.error('Follow-up generation failed', err);
      }
    }
    if (!question) {
      const used = answers.filter(a => a.isFollowUp).length;
      question = fallbackFollowUp(profile.language, used + step);
    }
    setDraft(d => {
      if (!d) return d;
      const next = [...d.answers];
      next.splice(d.step + 1, 0, { prompt: question, answer: '', isFollowUp: true });
      return { ...d, answers: next, step: d.step + 1 };
    });
    setIsDeepening(false);
  };

  /** Ask Emoh to reflect on the finished session and attach it to the entry. */
  const enrichEntry = async (entryId: number, text: string, hasUserMood: boolean) => {
    if (!isLLMReady() || !isEmbeddingsReady()) {
      setReflection({ status: 'unavailable', text: '' });
      return;
    }
    setReflection({ status: 'writing', text: '' });
    try {
      const embedding = await embedText(text.slice(0, 2000));
      await updateEntry(entryId, { embedding });

      const recentMoods = await getMoodContext(5);
      const memories = (await getRelevantMemories(embedding, 3)).filter(m => m.id !== entryId).slice(0, 2);
      const system = buildSystemPrompt(profile, analyzeMoodTrend(recentMoods), recentMoods, memories) +
        `\nTASK:\nThe user just finished a guided journaling session called "${guide.title}". ` +
        'Write a warm reflection in 2-3 sentences. Mention one specific thing they wrote, then end with gentle encouragement. Do not ask any questions.';

      // Keep the input inside the 2048-token context window
      const reply = (await chatCompletion(system, text.slice(0, 1500), chunk => {
        setReflection({ status: 'writing', text: chunk });
      })).trim();
      setReflection({ status: 'done', text: reply });
      await updateEntry(entryId, { emohReply: reply });

      const extraction = parseExtraction(await extractMemory(text.slice(0, 1000), reply));
      if (extraction) {
        await updateEntry(entryId, {
          ...(extraction.summary ? { summary: extraction.summary } : {}),
          themes: extraction.themes,
          // A mood the user picked themselves always wins over the model's guess
          ...(hasUserMood ? {} : { mood: extraction.mood }),
        });
      }
    } catch (err) {
      console.error('Reflection failed', err);
      setReflection(r => (r.text ? { status: 'done', text: r.text } : { status: 'unavailable', text: '' }));
    }
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    const kept = answers.filter(a => a.answer.trim()).map(a => ({ ...a, answer: a.answer.trim() }));
    const text = composeEntryText(kept);
    const moodBefore = draft.moodBefore;
    const moodAfter = draft.moodAfter;
    const hasUserMood = moodBefore !== undefined || moodAfter !== undefined;
    const firstAnswer = kept[0]?.answer.replace(/\s+/g, ' ') || '';

    const entry: Omit<JournalEntry, 'id'> = {
      timestamp: Date.now(),
      userText: text,
      emohReply: needsSafety ? SAFETY_RESPONSE : '',
      summary: `${guide.title}: ${firstAnswer.length > 110 ? `${firstAnswer.slice(0, 107)}…` : firstAnswer}`,
      mood: moodBefore ?? moodAfter ?? 'neutral',
      moodSource: hasUserMood ? 'user' : 'ai',
      ...(moodAfter ? { moodAfter } : {}),
      themes: [],
      embedding: [],
      feedbackScore: 0,
      guide: { id: guide.id, title: guide.title, answers: kept },
    };

    try {
      const id = await addEntry(entry);
      clearGuidedDraft();
      setSavedEntry({ ...entry, id });
      if (needsSafety) setReflection({ status: 'safety', text: SAFETY_RESPONSE });
      else enrichEntry(id, text, hasUserMood);
    } catch (err) {
      console.error('Failed to save guided entry', err);
      alert("Couldn't save your entry. Your answers are still here, so please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const safetyCard = (
    <div className="safety-card" style={{ width: '100%' }}>
      <p className="text-sm m-0" style={{ lineHeight: 1.5 }}>{SAFETY_RESPONSE}</p>
      {SAFETY_RESOURCES.map((r, i) => (
        <a key={i} href={`tel:${r.contact.split(' or ')[0].replace(/-/g, '')}`} className="safety-resource">
          <span className="resource-name">{r.name}</span>
          <span className="resource-contact">{r.contact}</span>
        </a>
      ))}
    </div>
  );

  return (
    <>
      <div className="bg">
        <div className="blob a"></div>
        <div className="blob b"></div>
        <div className="blob c"></div>
      </div>

      <div className="app guided">
        {!savedEntry && (
          <header className="w-full flex items-center gap-2 mb-2 pt-2">
            <button className="glass round-btn" onClick={handleClose} aria-label="Close and keep progress" title="Close (your progress is kept)">
              <XIcon size={22} />
            </button>
            <div className="flex flex-col" style={{ flex: 1, gap: '6px' }}>
              <div className="flex justify-between text-xs opacity-70">
                <span>{guide.emoji} {guide.title}</span>
                <span>
                  {phase === 'mood-before' ? 'Check-in' : phase === 'prompt' ? `${step + 1} of ${total}` : 'Check-out'}
                </span>
              </div>
              <div className="progress-bar-bg" style={{ marginTop: 0 }}>
                <div className="progress-bar-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          </header>
        )}

        {/* ---------- Check-in ---------- */}
        {phase === 'mood-before' && !savedEntry && (
          <div className="guided-stage animate-slide-up" key="mood-before">
            <div className="guide-bubble" aria-hidden>{guide.emoji}</div>
            <h1 className="guided-prompt">Hi {profile.name}. How are you feeling right now?</h1>
            <p className="guided-hint">There's no wrong answer. This helps you see how journaling shifts your mood.</p>
            <MoodPicker
              value={draft.moodBefore}
              onPick={m => update({ moodBefore: m, phase: 'prompt', step: 0 })}
            />
            <button className="link-btn" onClick={() => update({ phase: 'prompt', step: 0 })}>Skip check-in</button>
          </div>
        )}

        {/* ---------- Prompts ---------- */}
        {phase === 'prompt' && current && !savedEntry && (
          <div className="guided-stage animate-slide-up" key={`prompt-${step}`}>
            {current.isFollowUp && <span className="followup-tag">Going deeper</span>}
            <h1 className="guided-prompt">{current.prompt}</h1>
            {hint && <p className="guided-hint">{t(hint, profile.language)}</p>}

            <div className="glass answer-box">
              <textarea
                ref={textareaRef}
                value={current.answer}
                onChange={e => setAnswer(step, e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); goNext(); }
                }}
                placeholder={isRecording ? 'Listening…' : isTranscribing ? 'Transcribing…' : 'Write or tap the mic to speak…'}
                disabled={isTranscribing}
                aria-label="Your answer"
              />
              <div className="answer-tools">
                <span className="text-xs opacity-60">
                  {isRecording ? (
                    <span className="flex items-center gap-2"><span className="rec-dot" /> {formatElapsed(elapsed)}</span>
                  ) : isTranscribing ? 'Turning voice into text…' : `${wordCount(current.answer)} words`}
                </span>
                <div className="flex items-center gap-2">
                  {isRecording && (
                    <button className="voice-cancel" onClick={cancelRecording} aria-label="Discard recording" title="Discard recording">
                      <XIcon size={14} />
                    </button>
                  )}
                  <button
                    className={`mic small${isRecording ? ' listening' : ''}`}
                    onClick={() => (isRecording ? stopRecording() : startRecording().catch(() => {}))}
                    disabled={!whisperReady || isTranscribing}
                    title={!whisperReady ? 'Voice model is still loading' : isRecording ? 'Stop and transcribe' : 'Dictate'}
                    aria-label={isRecording ? 'Stop and transcribe' : 'Dictate'}
                    aria-pressed={isRecording}
                  >
                    <MicIcon size={18} />
                  </button>
                </div>
              </div>
            </div>

            {voiceError && !isRecording && (
              <div className="voice-status" role="status">
                <span>{voiceError}</span>
                <button className="voice-cancel" onClick={clearError} aria-label="Dismiss"><XIcon size={14} /></button>
              </div>
            )}

            {needsSafety && safetyCard}

            <button
              className="link-btn"
              onClick={goDeeper}
              disabled={!current.answer.trim() || isDeepening || isRecording || isTranscribing}
            >
              {isDeepening ? 'Thinking of a question…' : '✨ Go deeper'}
            </button>
          </div>
        )}

        {/* ---------- Check-out ---------- */}
        {phase === 'mood-after' && !savedEntry && (
          <div className="guided-stage animate-slide-up" key="mood-after">
            <div className="guide-bubble" aria-hidden>🌱</div>
            <h1 className="guided-prompt">Nice work. How do you feel now?</h1>
            <p className="guided-hint">
              You answered {answeredCount} of {total} {total === 1 ? 'prompt' : 'prompts'}.
            </p>
            <MoodPicker value={draft.moodAfter} onPick={m => update({ moodAfter: m })} />
            {needsSafety && safetyCard}
          </div>
        )}

        {/* ---------- Saved ---------- */}
        {savedEntry && (
          <div className="guided-stage animate-slide-up" key="done">
            <div className="guide-bubble done" aria-hidden><CheckIcon size={40} /></div>
            <h1 className="guided-prompt">Saved to your journal</h1>
            {savedEntry.moodSource === 'user' && savedEntry.moodAfter && draft.moodBefore && (
              <p className="mood-shift">
                {moodEmoji(draft.moodBefore)} → {moodEmoji(savedEntry.moodAfter)}
                <span className="text-xs opacity-70" style={{ display: 'block', marginTop: '4px' }}>
                  {draft.moodBefore === savedEntry.moodAfter ? 'Your mood held steady.' : 'Your mood shifted during this session.'}
                </span>
              </p>
            )}

            {reflection.status === 'safety' ? safetyCard : (
              <div className="glass reflection-card">
                <div className="text-xs opacity-70 mb-2" style={{ fontWeight: 600 }}>Emoh's reflection</div>
                {reflection.status === 'unavailable'
                  ? <span className="opacity-70">Emoh will be able to reflect on sessions once its brain finishes loading.</span>
                  : reflection.text || <span className="opacity-70">Emoh is reading what you wrote…</span>}
              </div>
            )}

            <div className="flex gap-2 w-full mt-2">
              <button className="btn btn-secondary" onClick={() => navigate('/journal')}>View journal</button>
              <button className="btn btn-primary" onClick={() => navigate('/')} disabled={reflection.status === 'writing'}>Done</button>
            </div>
          </div>
        )}

        {/* ---------- Footer nav ---------- */}
        {!savedEntry && phase !== 'mood-before' && (
          <div className="guided-footer">
            <button className="glass round-btn" onClick={goBack} aria-label="Previous">
              <BackIcon size={22} />
            </button>
            {phase === 'prompt' ? (
              <button className="btn btn-primary" onClick={goNext} disabled={isTranscribing}>
                {!current?.answer.trim() ? 'Skip' : step === total - 1 ? 'Finish' : 'Next'}
              </button>
            ) : (
              <button className="btn btn-primary" onClick={handleSave} disabled={isSaving || answeredCount === 0}>
                {isSaving ? 'Saving…' : answeredCount === 0 ? 'Answer at least one prompt' : 'Save entry'}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

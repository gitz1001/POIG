/* ============================================================
   Guided Journaling — structured sessions with step-by-step prompts
   Prompts are written in English (en) and conversational Filipino (tl).
   Taglish and Tagalog users get the Filipino version.
   ============================================================ */

import type { Language, Mood, GuidedAnswer } from '../types';

export interface LocalizedText {
  en: string;
  tl: string;
}

export interface GuidePrompt {
  text: LocalizedText;
  hint?: LocalizedText;
}

export interface Guide {
  id: string;
  emoji: string;
  title: string;
  description: string;
  minutes: number;
  prompts: GuidePrompt[];
}

export const t = (text: LocalizedText, language: Language) =>
  language === 'english' ? text.en : text.tl;

export const MOOD_OPTIONS: { mood: Mood; emoji: string; label: string }[] = [
  { mood: 'happy', emoji: '😊', label: 'Happy' },
  { mood: 'calm', emoji: '😌', label: 'Calm' },
  { mood: 'neutral', emoji: '😐', label: 'Okay' },
  { mood: 'sad', emoji: '😢', label: 'Sad' },
  { mood: 'anxious', emoji: '😟', label: 'Anxious' },
  { mood: 'angry', emoji: '😠', label: 'Angry' },
];

export const moodEmoji = (mood?: Mood) => MOOD_OPTIONS.find(m => m.mood === mood)?.emoji ?? '';

export const GUIDES: Guide[] = [
  {
    id: 'morning',
    emoji: '☀️',
    title: 'Morning intention',
    description: 'Start the day on purpose.',
    minutes: 3,
    prompts: [
      {
        text: { en: 'How did you sleep, and how is your body feeling right now?', tl: 'Kumusta ang tulog mo, at ano ang pakiramdam ng katawan mo ngayon?' },
      },
      {
        text: { en: "What's one thing you're looking forward to today?", tl: 'Ano ang isang bagay na inaabangan mo ngayong araw?' },
        hint: { en: 'It can be tiny, like your first coffee.', tl: 'Kahit maliit lang, tulad ng unang kape mo.' },
      },
      {
        text: { en: 'What might be hard today, and how do you want to handle it?', tl: 'Ano ang posibleng mahirap ngayong araw, at paano mo ito gustong harapin?' },
      },
      {
        text: { en: 'Finish this sentence: Today, I want to be…', tl: 'Tapusin ang pangungusap: Ngayong araw, gusto kong maging…' },
        hint: { en: 'Patient, brave, gentle with myself…', tl: 'Mapagpasensya, matapang, mabait sa sarili…' },
      },
    ],
  },
  {
    id: 'evening',
    emoji: '🌙',
    title: 'Evening reflection',
    description: 'Look back on your day and let it rest.',
    minutes: 5,
    prompts: [
      {
        text: { en: 'What happened today that you want to remember?', tl: 'Ano ang nangyari ngayong araw na gusto mong maalala?' },
      },
      {
        text: { en: 'What was the hardest part of today?', tl: 'Ano ang pinakamahirap na bahagi ng araw mo?' },
      },
      {
        text: { en: 'What did you do well today, even something small?', tl: 'Ano ang nagawa mong mabuti ngayong araw, kahit maliit na bagay?' },
        hint: { en: 'Getting out of bed counts.', tl: 'Kasama na diyan ang pagbangon sa kama.' },
      },
      {
        text: { en: 'What are you ready to let go of before you sleep?', tl: 'Ano ang handa mo nang bitawan bago ka matulog?' },
      },
    ],
  },
  {
    id: 'gratitude',
    emoji: '🙏',
    title: 'Gratitude',
    description: 'Notice the good things, big and small.',
    minutes: 3,
    prompts: [
      {
        text: { en: 'Name three things you are grateful for today.', tl: 'Magbigay ng tatlong bagay na pinagpapasalamatan mo ngayong araw.' },
      },
      {
        text: { en: 'Pick one of them. Why does it matter to you?', tl: 'Pumili ng isa. Bakit ito mahalaga sa iyo?' },
      },
      {
        text: { en: 'Who made your day a little better? What would you tell them?', tl: 'Sino ang nagpagaan ng araw mo? Ano ang gusto mong sabihin sa kanila?' },
      },
    ],
  },
  {
    id: 'worry',
    emoji: '🧶',
    title: 'Untangle a worry',
    description: 'Look at an anxious thought from a calmer angle.',
    minutes: 7,
    prompts: [
      {
        text: { en: "What's worrying you? Describe what happened.", tl: 'Ano ang bumabagabag sa iyo? Ikuwento kung ano ang nangyari.' },
      },
      {
        text: { en: 'What thoughts keep running through your head about it?', tl: 'Anong mga isip ang paulit-ulit na pumapasok sa utak mo tungkol dito?' },
        hint: { en: 'Write them exactly as they sound.', tl: 'Isulat mo kung paano mo talaga naiisip.' },
      },
      {
        text: { en: 'What supports that thought? What goes against it?', tl: 'Ano ang nagpapatunay sa isip na iyon? Ano naman ang salungat dito?' },
      },
      {
        text: { en: 'If a close friend were in your place, what would you tell them?', tl: 'Kung ang matalik mong kaibigan ang nasa sitwasyon mo, ano ang sasabihin mo sa kanila?' },
      },
      {
        text: { en: "What's one small thing within your control right now?", tl: 'Ano ang isang maliit na bagay na kaya mong gawin ngayon?' },
      },
    ],
  },
  {
    id: 'self-compassion',
    emoji: '💗',
    title: 'Be kind to yourself',
    description: 'For days when you are hard on yourself.',
    minutes: 4,
    prompts: [
      {
        text: { en: 'What are you being hard on yourself about?', tl: 'Saan ka nagiging masyadong mahigpit sa sarili mo?' },
      },
      {
        text: { en: 'How would you comfort a friend who felt this way?', tl: 'Paano mo aaluin ang isang kaibigan na ganito ang nararamdaman?' },
      },
      {
        text: { en: 'Write a few kind words to yourself.', tl: 'Sumulat ng ilang mabubuting salita para sa sarili mo.' },
        hint: { en: 'Start with "It\'s okay that…"', tl: 'Simulan sa "Okay lang na…"' },
      },
    ],
  },
  {
    id: 'free-write',
    emoji: '🌊',
    title: 'Free write',
    description: 'No rules. Empty your head onto the page.',
    minutes: 5,
    prompts: [
      {
        text: { en: "Write whatever is on your mind. Don't edit, just let it flow.", tl: 'Isulat mo lang kung ano ang nasa isip mo. Huwag nang ayusin, hayaan mo lang dumaloy.' },
      },
    ],
  },
];

export const getGuide = (id: string) => GUIDES.find(g => g.id === id);

/** Offline follow-ups for "Go deeper" when the AI isn't loaded. */
const FALLBACK_FOLLOW_UPS: LocalizedText[] = [
  { en: 'What makes you feel that way?', tl: 'Bakit mo kaya ito nararamdaman?' },
  { en: 'Tell me more. What happened next?', tl: 'Kuwento ka pa. Ano ang sumunod na nangyari?' },
  { en: 'What would you like to be different?', tl: 'Ano ang gusto mong mabago?' },
  { en: 'Where do you feel this in your body?', tl: 'Saan mo ito nararamdaman sa katawan mo?' },
  { en: 'What do you need most right now?', tl: 'Ano ang pinakakailangan mo ngayon?' },
];

export function fallbackFollowUp(language: Language, seed: number): string {
  return t(FALLBACK_FOLLOW_UPS[seed % FALLBACK_FOLLOW_UPS.length], language);
}

/**
 * Pick a guide that fits the moment: a recent difficult mood first,
 * then time of day.
 */
export function suggestGuide(now: Date, recentMoods: string[]): Guide {
  const latest = recentMoods[recentMoods.length - 1];
  if (latest === 'anxious') return getGuide('worry')!;
  if (latest === 'sad' || latest === 'angry') return getGuide('self-compassion')!;
  const hour = now.getHours();
  if (hour >= 4 && hour < 12) return getGuide('morning')!;
  if (hour >= 18 || hour < 4) return getGuide('evening')!;
  return getGuide('gratitude')!;
}

/** Flatten a session into plain text for search, embeddings, export and memory. */
export function composeEntryText(answers: GuidedAnswer[]): string {
  return answers
    .filter(a => a.answer.trim())
    .map(a => `${a.prompt}\n${a.answer.trim()}`)
    .join('\n\n');
}

/* ---------- In-progress session draft (one at a time) ---------- */

const DRAFT_KEY = 'emoh-guided-draft';

export interface GuidedDraft {
  guideId: string;
  phase: 'mood-before' | 'prompt' | 'mood-after';
  step: number;
  answers: GuidedAnswer[];
  moodBefore?: Mood;
  moodAfter?: Mood;
  startedAt: number;
}

export function readGuidedDraft(): GuidedDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as GuidedDraft;
    return getGuide(draft.guideId) && Array.isArray(draft.answers) ? draft : null;
  } catch {
    return null;
  }
}

export function writeGuidedDraft(draft: GuidedDraft) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* drafts are a convenience only */ }
}

export function clearGuidedDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllEntries } from '../db';
import { getMoodContext } from '../services/memory';
import {
  GUIDES, getGuide, suggestGuide, readGuidedDraft, clearGuidedDraft, type Guide, type GuidedDraft,
} from '../services/guides';
import { BackIcon } from '../components/Icons';

export default function Guides() {
  const navigate = useNavigate();
  const [suggested, setSuggested] = useState<Guide>(() => suggestGuide(new Date(), []));
  const [completed, setCompleted] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<GuidedDraft | null>(readGuidedDraft);

  useEffect(() => {
    getMoodContext(1).then(moods => setSuggested(suggestGuide(new Date(), moods))).catch(() => {});
    getAllEntries().then(entries => {
      const counts: Record<string, number> = {};
      entries.forEach(e => { if (e.guide) counts[e.guide.id] = (counts[e.guide.id] || 0) + 1; });
      setCompleted(counts);
    }).catch(() => {});
  }, []);

  const draftGuide = draft ? getGuide(draft.guideId) : undefined;

  const discardDraft = () => {
    if (!confirm('Discard your unfinished session?')) return;
    clearGuidedDraft();
    setDraft(null);
  };

  const GuideCard = ({ guide, featured }: { guide: Guide; featured?: boolean }) => (
    <button
      className={`glass guide-card${featured ? ' featured' : ''}`}
      onClick={() => navigate(`/guide/${guide.id}`)}
    >
      <span className="guide-emoji" aria-hidden>{guide.emoji}</span>
      <span className="guide-body">
        <span className="guide-title">{guide.title}</span>
        <span className="guide-desc">{guide.description}</span>
        <span className="guide-meta">
          ~{guide.minutes} min · {guide.prompts.length} {guide.prompts.length === 1 ? 'prompt' : 'prompts'}
          {completed[guide.id] ? ` · done ${completed[guide.id]}×` : ''}
        </span>
      </span>
    </button>
  );

  return (
    <>
      <div className="bg">
        <div className="blob a"></div>
        <div className="blob b"></div>
        <div className="blob c"></div>
      </div>

      <div className="app" style={{ justifyContent: 'flex-start' }}>
        <header className="w-full flex justify-between items-center mb-4 pt-2">
          <button className="glass round-btn" onClick={() => navigate('/')} aria-label="Back">
            <BackIcon size={24} />
          </button>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 600 }}>Guided journaling</h2>
          <div style={{ width: '48px' }}></div>
        </header>

        <div className="w-full flex flex-col gap-4 pb-8 animate-slide-up">
          {draft && draftGuide && (
            <div className="glass guide-resume">
              <div className="text-sm">
                <strong>Continue {draftGuide.emoji} {draftGuide.title}</strong>
                <div className="opacity-70 text-xs mt-1">
                  {draft.answers.filter(a => a.answer.trim()).length} of {draft.answers.length} answered
                </div>
              </div>
              <div className="flex gap-2">
                <button className="btn btn-secondary" style={{ padding: '8px 14px', width: 'auto' }} onClick={discardDraft}>Discard</button>
                <button className="btn btn-primary" style={{ padding: '8px 14px', width: 'auto' }} onClick={() => navigate(`/guide/${draft.guideId}`)}>Resume</button>
              </div>
            </div>
          )}

          <section className="flex flex-col gap-2">
            <h3 className="section-label">Suggested for right now</h3>
            <GuideCard guide={suggested} featured />
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="section-label">All guides</h3>
            {GUIDES.filter(g => g.id !== suggested.id).map(g => <GuideCard key={g.id} guide={g} />)}
          </section>

          <p className="text-xs opacity-60 text-center m-0" style={{ lineHeight: 1.5 }}>
            Each session saves as one entry in your journal.<br />Skip any prompt you don't feel like answering.
          </p>
        </div>
      </div>
    </>
  );
}

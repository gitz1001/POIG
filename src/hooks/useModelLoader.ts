import { useState, useCallback, useRef } from 'react';
import { initLLM } from '../services/llm';
import { initEmbeddings } from '../services/embeddings';
import { initWhisper } from '../services/whisper';
import { initBible } from '../services/bible';
import type { ModelProgress } from '../types';

const INITIAL_PROGRESS: ModelProgress[] = [
  { modelName: 'Qwen 0.5B (Brain)', progress: 0, status: 'pending' },
  { modelName: 'MiniLM (Memory)', progress: 0, status: 'pending' },
  { modelName: 'Whisper-tiny (Ears)', progress: 0, status: 'pending' },
  { modelName: 'Bible Data', progress: 0, status: 'pending' },
];

// Rough size of everything Emoh downloads on first run
const REQUIRED_BYTES = 700 * 1024 * 1024;

/**
 * Ask the browser to keep the models and fail early when they clearly won't fit
 * (e.g. private browsing, which gets a tiny storage quota).
 */
async function prepareStorage(): Promise<void> {
  if (!navigator.storage) return;
  try {
    await navigator.storage.persist?.();
    const { quota, usage = 0 } = (await navigator.storage.estimate?.()) ?? {};
    // usage > 100MB means models are (partly) cached already, so don't second-guess it
    if (quota && usage < 100 * 1024 * 1024 && quota - usage < REQUIRED_BYTES) {
      throw new Error('STORAGE');
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'STORAGE') throw err;
  }
}

function describeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'STORAGE' || /quota/i.test(msg)) {
    return 'Not enough free storage for the AI models (about 700MB needed). Free up space or leave private browsing, then try again.';
  }
  if (!navigator.onLine) {
    return "You're offline. Emoh needs internet once to download its models. Reconnect, then try again.";
  }
  if (/network|failed to fetch|load failed/i.test(msg)) {
    return 'The download was interrupted. Check your connection and try again. Finished parts are kept.';
  }
  return msg;
}

export function useModelLoader() {
  const [progress, setProgress] = useState<ModelProgress[]>(INITIAL_PROGRESS);
  const [isComplete, setIsComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runningRef = useRef(false);

  const updateProgress = (index: number, newProgress: number, status: ModelProgress['status'] = 'downloading', error?: string) => {
    setProgress(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], progress: newProgress, status, error };
      return copy;
    });
  };

  const loadAll = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setError(null);
    setProgress(prev => prev.map(p => (p.status === 'error' ? { ...p, progress: 0, status: 'pending', error: undefined } : p)));

    try {
      await prepareStorage();

      // Load Embeddings
      updateProgress(1, 0, 'downloading');
      await initEmbeddings((info) => {
        updateProgress(1, Math.round(info.progress), 'downloading');
      });
      updateProgress(1, 100, 'ready');

      // Load Whisper — voice input is optional, so a failure here must not block the app
      updateProgress(2, 0, 'downloading');
      try {
        await initWhisper((info) => {
          updateProgress(2, Math.round(info.progress), 'downloading');
        });
        updateProgress(2, 100, 'ready');
      } catch (err) {
        console.warn('Whisper failed to load, voice input disabled', err);
        updateProgress(2, 0, 'error', 'Voice input unavailable');
      }

      // Load Bible
      updateProgress(3, 50, 'downloading');
      await initBible();
      updateProgress(3, 100, 'ready');

      // Load LLM (Last)
      updateProgress(0, 0, 'downloading');
      await initLLM((report) => {
        updateProgress(0, Math.min(99, Math.round((report.progress || 0) * 100)), 'downloading');
      });
      updateProgress(0, 100, 'ready');

      setIsComplete(true);
    } catch (err) {
      console.error('Model load failed', err);
      const message = describeError(err);
      setError(message);
      setProgress(prev => prev.map(p =>
        p.status === 'downloading' ? { ...p, status: 'error', error: message } : p
      ));
    } finally {
      runningRef.current = false;
    }
  }, []);

  return { progress, isComplete, error, loadAll };
}

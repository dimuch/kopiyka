import { useRef, useState } from 'react';
import { useAnnouncedError } from '@/announcedError';

/** Why an action didn't go through, for the form that ran it. */
interface Refusal {
  /** Shown and announced; null when the form opened another screen instead. */
  text: string | null;
  /** What the form works on can't be changed any more, so pressing again can't help. */
  isGone: boolean;
}

/**
 * Runs a modal form's save or delete, one at a time, and holds the error of a refused one. `setBusy` is the screen's:
 * its header's Back waits too.
 */
export function useFormSubmit(setBusy: (busy: boolean) => void) {
  const { error, showError, clearError } = useAnnouncedError();
  const [gone, setGone] = useState(false);
  // `busy` disables the buttons only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);

  /** `action` also leaves the screen; `refused` turns what it threw into the form's own text. */
  async function runAction(action: () => Promise<void>, refused: (err: unknown) => Refusal): Promise<void> {
    if (inFlight.current || gone) return;
    inFlight.current = true;
    setBusy(true);
    clearError();
    try {
      // A success stays locked: the screen is closing.
      await action();
    } catch (err) {
      const { text, isGone } = refused(err);
      setGone(isGone);
      if (text !== null) showError(text);
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { error, showError, clearError, gone, runAction };
}

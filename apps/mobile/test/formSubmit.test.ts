import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFormSubmit } from '@/formSubmit';

const announce = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ AccessibilityInfo: { announceForAccessibility: announce } }));

const setBusy = vi.fn();

/** The hook's result from one render. Its lock is a ref, so it works after the render; its state doesn't change. */
function renderHook(): ReturnType<typeof useFormSubmit> {
  let form: ReturnType<typeof useFormSubmit> | undefined;
  function Probe() {
    form = useFormSubmit(setBusy);
    return null;
  }
  renderToString(createElement(Probe));
  if (!form) throw new Error('the probe did not render');
  return form;
}

describe('useFormSubmit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const refusal = new Error('refused');
  const refusedAction = () => vi.fn<() => Promise<void>>().mockRejectedValue(refusal);
  const savedAction = () => vi.fn<() => Promise<void>>().mockResolvedValue();
  const neverRefused = () => {
    throw new Error('not refused');
  };

  it('runs one action for two presses in one tick', async () => {
    const { runAction } = renderHook();
    const save = savedAction();

    await Promise.all([runAction(save, neverRefused), runAction(save, neverRefused)]);

    expect(save).toHaveBeenCalledTimes(1);
  });

  it('stays locked and busy after a success', async () => {
    const { runAction } = renderHook();
    const save = savedAction();

    await runAction(save, neverRefused);
    await runAction(save, neverRefused);

    expect(save).toHaveBeenCalledTimes(1);
    expect(setBusy.mock.calls).toEqual([[true]]);
  });

  it('announces a refusal’s text and stops being busy', async () => {
    const { runAction } = renderHook();
    const refused = vi.fn(() => ({ text: 'Couldn’t save.', isGone: false }));

    await runAction(refusedAction(), refused);

    expect(refused).toHaveBeenCalledWith(refusal);
    expect(announce.mock.calls).toEqual([['Couldn’t save.']]);
    expect(setBusy.mock.calls).toEqual([[true], [false]]);
  });

  it('runs the next action after a refusal', async () => {
    const { runAction } = renderHook();
    const save = savedAction();

    await runAction(refusedAction(), () => ({ text: 'Couldn’t save.', isGone: false }));
    await runAction(save, neverRefused);

    expect(save).toHaveBeenCalledTimes(1);
  });

  it('announces nothing for a null text, and still unlocks', async () => {
    const { runAction } = renderHook();
    const save = savedAction();

    await runAction(refusedAction(), () => ({ text: null, isGone: false }));
    await runAction(save, neverRefused);

    expect(announce).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
  });
});

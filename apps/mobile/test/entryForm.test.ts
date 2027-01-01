import { describe, expect, it } from 'vitest';
import { endedEntryText, entryRefusedText } from '@/data/entryForm';

describe('endedEntryText', () => {
  it.each([
    ['2026-12', 'December has ended, so this entry can only be deleted.'],
    ['2027-01', 'January has ended, so this entry can only be deleted.'],
  ])('%s', (month, text) => {
    expect(endedEntryText(month)).toBe(text);
  });
});

describe('entryRefusedText', () => {
  it.each([
    ['not_found', true, 'This goal isn’t there any more.'],
    ['not_found', false, 'This entry isn’t there any more.'],
    ['month_ended', false, 'October has ended, so it can’t change.'],
    ['date_in_future', true, 'That date is in the future.'],
    ['rate_unavailable', true, 'The NBU rate for that day isn’t available. Try again later.'],
  ])('%s, adding: %s', (code, adding, text) => {
    expect(entryRefusedText(code, '2026-10', adding)).toBe(text);
  });

  it.each(['invalid_request', 'internal', null])('leaves %s to the generic text', (code) => {
    expect(entryRefusedText(code, '2026-10', false)).toBeNull();
  });
});

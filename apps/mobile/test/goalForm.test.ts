import { describe, expect, it } from 'vitest';
import { changedGoalFields, checkGoal, deleteGoalWarning, goalRefusedText } from '@/data/goalForm';

const nameError = { error: 'A name needs 1 to 40 characters.' };
const amountError = { error: 'Enter an amount in euros, like 120 or 120.50.' };

describe('checkGoal', () => {
  it.each([
    ['  Vacation ', '500,5', false, { name: 'Vacation', starting: '500.50' }],
    ['Vacation', '0', false, { name: 'Vacation', starting: '0.00' }],
    ['x'.repeat(40), '1', false, { name: 'x'.repeat(40), starting: '1.00' }],
    // Blank is €0 in a new goal only, so clearing the field of an old one can't wipe its amount.
    ['Vacation', ' ', false, { name: 'Vacation', starting: '0.00' }],
    ['Vacation', ' ', true, amountError],
    ['   ', '10', false, nameError],
    ['x'.repeat(41), '10', true, nameError],
    ['Vacation', '-1', false, amountError],
    ['Vacation', '1.234', true, amountError],
    ['Vacation', '123456789', false, amountError],
  ])('%j and %j, editing %j, give %j', (name, starting, editing, expected) => {
    expect(checkGoal(name, starting, editing)).toEqual(expected);
  });
});

describe('changedGoalFields', () => {
  const vacation = { name: 'Vacation', startingEur: '500.00', icon: 'plane' };

  it.each([
    [{ name: 'Vacation', starting: '500.00', icon: 'plane' }, {}],
    // A rename doesn't send the starting amount another member may just have changed.
    [{ name: 'Italy', starting: '500.00', icon: 'plane' }, { name: 'Italy' }],
    [{ name: 'Vacation', starting: '0.00', icon: 'plane' }, { starting: '0.00' }],
    [{ name: 'Vacation', starting: '500.00', icon: null }, { icon: null }],
  ])('%j against Vacation gives %j', (fields, expected) => {
    expect(changedGoalFields(fields, vacation)).toEqual(expected);
  });
});

describe('deleteGoalWarning', () => {
  it.each([
    ['100.00', 'It holds €100.'],
    ['100.50', 'It holds €100.50.'],
    ['-20.00', 'It’s €20 short.'],
    ['0.00', 'It holds €0.'],
  ])('names the goal and its balance of %s', (balanceEur, balance) => {
    expect(deleteGoalWarning({ name: 'Vacation', balanceEur })).toEqual({
      title: 'Delete “Vacation”?',
      body:
        `${balance} The goal and the money added to it disappear from every month, ended ones too. ` +
        'Expenses paid from it stay, but no longer name it. You can undo right after.',
    });
  });
});

describe('goalRefusedText', () => {
  it.each([
    ['goal_not_empty', 'This goal can’t be deleted until its balance is €0.'],
    ['not_found', 'This goal isn’t there any more.'],
    ['internal', null],
    [null, null],
  ])('%j → %j', (code, expected) => {
    expect(goalRefusedText(code)).toBe(expected);
  });
});

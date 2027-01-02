import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { sealAccessToken } from '../src/mcp/auth.js';
import { bearerOf, fakeApi, type Answer, type RecordedCall } from './fakeApi.js';
import { rpcResult, toolData } from './rpc.js';

const PUBLIC_URL = 'https://kopiyka.example';
const HOST = 'kopiyka.example';

const config: Config = {
  env: 'test',
  host: '127.0.0.1',
  port: 0,
  logLevel: 'silent',
  publicUrl: PUBLIC_URL,
  apiUrl: 'http://api.test',
  sealKey: randomBytes(32),
  allowedRedirectUris: [],
};

/** Ledger 1 belongs to olena's token; anything else is the API's `ledger_not_found`. */
function ledgerOne(call: RecordedCall): Answer {
  if (call.path === '/api/api-tokens') return { json: { tokens: [] } };
  if (bearerOf(call) !== 'kpk.olena' || !call.path.startsWith('/api/ledgers/1/')) {
    return { status: 404, json: { error: 'ledger_not_found' } };
  }
  if (call.path === '/api/ledgers/1/categories?month=2026-10') {
    return { json: { categories: [{ categoryId: 7, displayName: 'Food', plannedEur: '100.00' }] } };
  }
  if (call.path === '/api/ledgers/1/expenses?month=2026-10') {
    return { json: { expenses: [{ categoryId: 7, amountEur: '30.50' }] } };
  }
  if (call.path === '/api/ledgers/1/months/2026-10/income') {
    return {
      json: {
        items: [
          { incomeId: 3, title: 'Salary', amountEur: '1000.00', addedBy: 'olena' },
          { incomeId: 4, title: 'Bonus', amountEur: '250.50', addedBy: 'taras' },
        ],
        earnedEur: '1250.50',
        addedToSavingsEur: '200.00',
        incomeAfterSavingsEur: '1050.50',
      },
    };
  }
  return { status: 404, json: { error: 'not_found' } };
}

describe('the budget tools', () => {
  let app: FastifyInstance;
  let answer: (call: RecordedCall) => Answer;
  let api: ReturnType<typeof fakeApi>;
  let clock: Date;

  const callTool = (name: string, args: object, apiToken = 'kpk.olena') =>
    app
      .inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: HOST,
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          authorization: `Bearer ${sealAccessToken(
            config.sealKey,
            { aud: `${PUBLIC_URL}/mcp`, apiToken, clientId: 'claude' },
            Date.now() + 3_600_000,
          )}`,
        },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      })
      .then(rpcResult);

  beforeEach(async () => {
    answer = ledgerOne;
    clock = new Date();
    api = fakeApi((call) => answer(call));
    app = await buildApp({ config, now: () => clock, fetch: api.fetch, limits: { toolCallBurst: 100 } });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('month_summary', () => {
    it('sums the month from the API’s three lists', async () => {
      const result = await callTool('month_summary', { ledgerId: 1, month: '2026-10' });

      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        month: '2026-10',
        currency: 'EUR',
        categories: [
          {
            categoryId: 7,
            name: 'Food',
            planned: { amount: '100.00', formatted: '€100.00' },
            spent: { amount: '30.50', formatted: '€30.50' },
            left: { amount: '69.50', formatted: '€69.50' },
            expenseCount: 1,
          },
        ],
        totals: {
          planned: { amount: '100.00', formatted: '€100.00' },
          spent: { amount: '30.50', formatted: '€30.50' },
          left: { amount: '69.50', formatted: '€69.50' },
        },
        income: {
          earned: { amount: '1250.50', formatted: '€1,250.50' },
          addedToSavings: { amount: '200.00', formatted: '€200.00' },
          total: { amount: '1050.50', formatted: '€1,050.50' },
          leftToPlan: { amount: '950.50', formatted: '€950.50' },
        },
      });
    });

    it('asks the API for the month’s categories, expenses and income, once each', async () => {
      await callTool('month_summary', { ledgerId: 1, month: '2026-10' });

      expect(api.calls.map((call) => [call.method, call.path])).toEqual([
        ['GET', '/api/api-tokens'],
        ['GET', '/api/ledgers/1/categories?month=2026-10'],
        ['GET', '/api/ledgers/1/expenses?month=2026-10'],
        ['GET', '/api/ledgers/1/months/2026-10/income'],
      ]);
    });

    it('answers ledger_not_found for someone else’s ledger', async () => {
      const result = await callTool('month_summary', { ledgerId: 1, month: '2026-10' }, 'kpk.taras');

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe('ledger_not_found');
    });

    it.each([
      ['a month that doesn’t exist', { ledgerId: 1, month: '2026-13' }],
      ['a path in the month', { ledgerId: 1, month: '2026-10/../../x' }],
      ['a ledger id that isn’t a positive whole number', { ledgerId: -1, month: '2026-10' }],
    ])('refuses %s without asking the API for data', async (_case, args) => {
      const result = await callTool('month_summary', args);

      expect(result.isError).toBe(true);
      expect(api.calls.map((call) => call.path)).toEqual(['/api/api-tokens']);
    });
  });

  describe('list_income', () => {
    it('lists the month with what was earned, saved and left of it', async () => {
      const result = await callTool('list_income', { ledgerId: 1, month: '2026-10' });

      expect(toolData(result)).toEqual({
        ledgerId: 1,
        month: '2026-10',
        earned: { amount: '1250.50', formatted: '€1,250.50' },
        addedToSavings: { amount: '200.00', formatted: '€200.00' },
        total: { amount: '1050.50', formatted: '€1,050.50' },
        items: [
          { incomeId: 3, title: 'Salary', amount: { amount: '1000.00', formatted: '€1,000.00' }, addedBy: 'olena' },
          { incomeId: 4, title: 'Bonus', amount: { amount: '250.50', formatted: '€250.50' }, addedBy: 'taras' },
        ],
      });
    });

    it('asks the API for the month’s income once', async () => {
      await callTool('list_income', { ledgerId: 1, month: '2026-10' });

      expect(api.calls.map((call) => [call.method, call.path])).toEqual([
        ['GET', '/api/api-tokens'],
        ['GET', '/api/ledgers/1/months/2026-10/income'],
      ]);
    });

    it('answers ledger_not_found for someone else’s ledger', async () => {
      const result = await callTool('list_income', { ledgerId: 2, month: '2026-10' });

      expect(result.content[0].text).toBe('ledger_not_found');
    });
  });

  describe('list_expenses', () => {
    const expense = (expenseId: number) => ({
      expenseId,
      categoryId: 7,
      expenseDate: '2026-10-05',
      name: `Item ${expenseId}`,
      amountEur: '12.50',
      amountUah: '631.04',
      eurUahRate: '50.4830',
      enteredCurrency: 'EUR',
      savingsGoalId: 3,
      createdBy: 1,
      createdAt: '2026-10-05T10:00:00.000Z',
      updatedAt: '2026-10-05T10:00:00.000Z',
    });
    const sixty = Array.from({ length: 60 }, (_item, index) => expense(index + 1));

    beforeEach(() => {
      answer = (call) =>
        call.path.startsWith('/api/ledgers/1/expenses') ? { json: { expenses: sixty } } : ledgerOne(call);
    });

    const ids = (data: { expenses: { expenseId: number }[] }) => data.expenses.map(({ expenseId }) => expenseId);

    it('gives the first page and says where the next starts', async () => {
      const data = toolData(await callTool('list_expenses', { ledgerId: 1, month: '2026-10' }));

      expect(data).toMatchObject({ ledgerId: 1, month: '2026-10', total: 60, offset: 0, limit: 25, nextOffset: 25 });
      expect(ids(data)).toEqual(sixty.slice(0, 25).map(({ expenseId }) => expenseId));
    });

    it('says there’s no next page at the end', async () => {
      const data = toolData(await callTool('list_expenses', { ledgerId: 1, month: '2026-10', offset: 50 }));

      expect(data).toMatchObject({ offset: 50, nextOffset: null });
      expect(ids(data)).toEqual(sixty.slice(50).map(({ expenseId }) => expenseId));
    });

    it('gives an empty page past the end', async () => {
      const data = toolData(await callTool('list_expenses', { ledgerId: 1, month: '2026-10', offset: 60 }));

      expect(data).toMatchObject({ total: 60, nextOffset: null, expenses: [] });
    });

    it('shapes each expense, with its category’s name', async () => {
      const data = toolData(await callTool('list_expenses', { ledgerId: 1, month: '2026-10', limit: 1 }));

      expect(data.expenses).toEqual([
        {
          expenseId: 1,
          date: '2026-10-05',
          name: 'Item 1',
          categoryId: 7,
          categoryName: 'Food',
          amountEur: { amount: '12.50', formatted: '€12.50' },
          amountUah: { amount: '631.04', formatted: '₴631.04' },
          enteredCurrency: 'EUR',
          eurUahRate: '50.4830',
        },
      ]);
    });

    it.each([{ limit: 51 }, { limit: 0 }, { offset: -1 }])('refuses %j', async (args) => {
      const result = await callTool('list_expenses', { ledgerId: 1, month: '2026-10', ...args });

      expect(result.isError).toBe(true);
    });

    it('passes a category on to the API', async () => {
      await callTool('list_expenses', { ledgerId: 1, month: '2026-10', categoryId: 7 });

      expect(api.calls.map((call) => call.path)).toContain('/api/ledgers/1/expenses?month=2026-10&categoryId=7');
    });

    it('answers ledger_not_found for someone else’s ledger', async () => {
      const result = await callTool('list_expenses', { ledgerId: 2, month: '2026-10' });

      expect(result.content[0].text).toBe('ledger_not_found');
    });
  });

  describe('add_expense', () => {
    const SAVED = {
      expenseId: 9,
      categoryId: 7,
      expenseDate: '2026-10-06',
      name: 'Silpo',
      amountEur: '12.50',
      amountUah: '631.04',
      eurUahRate: '50.4830',
      enteredCurrency: 'EUR',
      createdBy: 1,
    };
    const INPUT = { ledgerId: 1, categoryId: 7, date: '2026-10-06', name: 'Silpo', amount: '12.50', currency: 'EUR' };
    const posts = () => api.calls.filter((call) => call.method === 'POST');

    beforeEach(() => {
      answer = (call) => (call.method === 'POST' ? { status: 201, json: SAVED } : ledgerOne(call));
    });

    it('calls the API’s add as the token’s user, and answers with what was saved', async () => {
      const result = await callTool('add_expense', INPUT);

      expect(posts().map((call) => [call.path, call.body, bearerOf(call)])).toEqual([
        [
          '/api/ledgers/1/expenses',
          { categoryId: 7, expenseDate: '2026-10-06', name: 'Silpo', amount: '12.50', currency: 'EUR' },
          'kpk.olena',
        ],
      ]);
      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        expenseId: 9,
        date: '2026-10-06',
        name: 'Silpo',
        categoryId: 7,
        amountEur: { amount: '12.50', formatted: '€12.50' },
        amountUah: { amount: '631.04', formatted: '₴631.04' },
        enteredCurrency: 'EUR',
        eurUahRate: '50.4830',
        alreadySaved: false,
      });
    });

    it('uses today in Kyiv when no date is given', async () => {
      clock = new Date('2026-11-02T22:30:00Z');
      const { ledgerId, categoryId, name, amount, currency } = INPUT;

      await callTool('add_expense', { ledgerId, categoryId, name, amount, currency });

      expect(posts()[0]!.body).toMatchObject({ expenseDate: '2026-11-03' });
    });

    it('says when an identical expense was already saved, without calling it an error', async () => {
      answer = (call) => (call.method === 'POST' ? { json: { ...SAVED, alreadySaved: true } } : ledgerOne(call));

      const result = await callTool('add_expense', INPUT);

      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toMatchObject({
        expenseId: 9,
        alreadySaved: true,
        note: 'An identical expense was saved in the last 10 minutes, so no second one was added. To add another on purpose, give it a name that tells them apart.',
      });
    });

    const SAVED_NOTHING = 'This call saved nothing.';
    const LOST_ANSWER =
      'The answer was lost, so it may be saved. Repeat within 10 minutes with the same inputs and date set to ' +
      '2026-10-06: it’s safe.';

    it.each<[string, number, string]>([
      [
        'insufficient_scope',
        403,
        `This connection can only read. Disconnect Kopiyka in Claude’s connectors, connect, and allow it. ${SAVED_NOTHING}`,
      ],
      [
        'month_ended',
        409,
        `That month has ended and is read-only. ${SAVED_NOTHING} If an earlier call for this expense got no answer, it may have been saved: check with list_expenses.`,
      ],
      [
        'category_not_in_month',
        400,
        `That category isn’t in that month’s list; use a categoryId from month_summary for that month. ${SAVED_NOTHING}`,
      ],
      ['unknown_category', 400, `That isn’t a category of this ledger. ${SAVED_NOTHING}`],
      ['ledger_not_found', 404, `No such ledger for this user; use list_ledgers. ${SAVED_NOTHING}`],
      [
        'invalid_request',
        400,
        `The amount must be positive with at most 8 digits and 2 decimals, the date a real YYYY-MM-DD from 2000 on, and the name at most 200 characters. ${SAVED_NOTHING}`,
      ],
      ['date_in_future', 400, `The date is too far ahead. ${SAVED_NOTHING}`],
      ['rate_unavailable', 503, `The NBU rate isn’t available; try later. ${SAVED_NOTHING}`],
      ['internal', 500, LOST_ANSWER],
    ])('explains %s', async (code, status, sentence) => {
      answer = (call) => (call.method === 'POST' ? { status, json: { error: code } } : ledgerOne(call));

      const result = await callTool('add_expense', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(`${code}: ${sentence}`);
    });

    it('explains an answer the API sent but nobody could read', async () => {
      answer = (call) => (call.method === 'POST' ? { status: 502, text: '<html>' } : ledgerOne(call));

      const result = await callTool('add_expense', INPUT);

      expect(result.content[0].text).toBe(`api_error: ${LOST_ANSWER}`);
    });

    it('gives the bare code for a refusal it has no sentence for', async () => {
      answer = (call) => (call.method === 'POST' ? { status: 404, json: { error: 'not_found' } } : ledgerOne(call));

      const result = await callTool('add_expense', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe('not_found');
    });

    it('stays at one expense when the answer is lost and the call repeated', async () => {
      const kept: object[] = [];
      answer = (call) => {
        if (call.method !== 'POST') return ledgerOne(call);
        if (kept.length) return { json: { ...kept[0], alreadySaved: true } };
        kept.push(SAVED);
        return 'network_failure';
      };

      const lost = await callTool('add_expense', INPUT);
      const repeat = await callTool('add_expense', INPUT);

      expect(lost.isError).toBe(true);
      expect(lost.content[0].text).toBe(`api_unreachable: ${LOST_ANSWER}`);
      expect(toolData(repeat)).toMatchObject({ expenseId: 9, alreadySaved: true });
      const [first, second] = posts();
      expect(second!.body).toEqual(first!.body);
    });

    it('names the date it used when the call gave none and the answer was lost', async () => {
      clock = new Date('2026-11-02T22:30:00Z');
      answer = (call) => (call.method === 'POST' ? 'network_failure' : ledgerOne(call));
      const { ledgerId, categoryId, name, amount, currency } = INPUT;

      const result = await callTool('add_expense', { ledgerId, categoryId, name, amount, currency });

      expect(result.content[0].text).toContain('date set to 2026-11-03');
    });

    it('takes a tool call from the limit', async () => {
      await app.close();
      app = await buildApp({ config, now: () => clock, fetch: api.fetch, limits: { toolCallBurst: 1 } });

      await callTool('add_expense', INPUT);
      const refused = await callTool('add_expense', INPUT);

      expect(refused.isError).toBe(true);
      expect(refused.content[0].text).toMatch(/^rate_limited:/);
      expect(posts()).toHaveLength(1);
    });
  });

  describe('update_expense', () => {
    const SAVED = {
      expenseId: 9,
      categoryId: 7,
      expenseDate: '2026-10-05',
      name: 'Silpo, corrected',
      amountEur: '14.20',
      amountUah: '716.86',
      eurUahRate: '50.4830',
      enteredCurrency: 'EUR',
      createdBy: 1,
    };
    const INPUT = {
      ledgerId: 1,
      expenseId: 9,
      categoryId: 7,
      date: '2026-10-05',
      name: 'Silpo, corrected',
      amount: '14.20',
      currency: 'EUR',
    };
    const puts = () => api.calls.filter((call) => call.method === 'PUT');

    beforeEach(() => {
      answer = (call) => (call.method === 'PUT' ? { json: SAVED } : ledgerOne(call));
    });

    it('calls the API’s change as the token’s user, and answers with what was saved', async () => {
      const result = await callTool('update_expense', INPUT);

      expect(puts().map((call) => [call.path, call.body, bearerOf(call)])).toEqual([
        [
          '/api/ledgers/1/expenses/9',
          { categoryId: 7, expenseDate: '2026-10-05', name: 'Silpo, corrected', amount: '14.20', currency: 'EUR' },
          'kpk.olena',
        ],
      ]);
      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        expenseId: 9,
        date: '2026-10-05',
        name: 'Silpo, corrected',
        categoryId: 7,
        amountEur: { amount: '14.20', formatted: '€14.20' },
        amountUah: { amount: '716.86', formatted: '₴716.86' },
        enteredCurrency: 'EUR',
        eurUahRate: '50.4830',
      });
    });

    it('needs the date and the name, so leaving one out can’t move or blank the expense', async () => {
      const { date: _date, ...noDate } = INPUT;
      const { name: _name, ...noName } = INPUT;

      const withoutDate = await callTool('update_expense', noDate);
      const withoutName = await callTool('update_expense', noName);

      expect([withoutDate.isError, withoutName.isError]).toEqual([true, true]);
      expect(puts()).toEqual([]);
    });

    const CHANGED_NOTHING = 'This call changed nothing.';
    const LOST_ANSWER = 'The answer was lost, so it may be saved. The same call repeated is safe.';

    it.each<[string, number, string]>([
      [
        'insufficient_scope',
        403,
        `This connection can only read. Disconnect Kopiyka in Claude’s connectors, connect, and allow it. ${CHANGED_NOTHING}`,
      ],
      ['ledger_not_found', 404, `No such ledger for this user; use list_ledgers. ${CHANGED_NOTHING}`],
      ['not_found', 404, `No live expense with that id in this ledger; find it with list_expenses. ${CHANGED_NOTHING}`],
      [
        'month_ended',
        409,
        `That month has ended and is read-only; an expense can’t move into or out of it either. ${CHANGED_NOTHING}`,
      ],
      [
        'category_not_in_month',
        400,
        `That category isn’t in that month’s list; use a categoryId from month_summary for that month. ${CHANGED_NOTHING}`,
      ],
      ['unknown_category', 400, `That isn’t a category of this ledger. ${CHANGED_NOTHING}`],
      [
        'invalid_request',
        400,
        `The amount must be positive with at most 8 digits and 2 decimals, the date a real YYYY-MM-DD from 2000 on, and the name at most 200 characters. ${CHANGED_NOTHING}`,
      ],
      ['date_in_future', 400, `The date is too far ahead. ${CHANGED_NOTHING}`],
      ['rate_unavailable', 503, `The NBU rate isn’t available; try later. ${CHANGED_NOTHING}`],
      ['internal', 500, LOST_ANSWER],
    ])('explains %s', async (code, status, sentence) => {
      answer = (call) => (call.method === 'PUT' ? { status, json: { error: code } } : ledgerOne(call));

      const result = await callTool('update_expense', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(`${code}: ${sentence}`);
    });

    it('says a repeat is safe when the answer is lost, and the repeat gives the expense', async () => {
      let applied = false;
      answer = (call) => {
        if (call.method !== 'PUT') return ledgerOne(call);
        if (applied) return { json: SAVED };
        applied = true;
        return 'network_failure';
      };

      const lost = await callTool('update_expense', INPUT);
      const repeat = await callTool('update_expense', INPUT);

      expect(lost.content[0].text).toBe(`api_unreachable: ${LOST_ANSWER}`);
      expect(toolData(repeat)).toMatchObject({ expenseId: 9, amountEur: { amount: '14.20', formatted: '€14.20' } });
      const [first, second] = puts();
      expect(second!.body).toEqual(first!.body);
    });

    it('takes a tool call from the limit', async () => {
      await app.close();
      app = await buildApp({ config, now: () => clock, fetch: api.fetch, limits: { toolCallBurst: 1 } });

      await callTool('update_expense', INPUT);
      const refused = await callTool('update_expense', INPUT);

      expect(refused.content[0].text).toMatch(/^rate_limited:/);
      expect(puts()).toHaveLength(1);
    });
  });

  describe('delete_expense', () => {
    const EXPENSE = {
      expenseId: 9,
      categoryId: 7,
      expenseDate: '2026-10-06',
      name: 'Silpo',
      amountEur: '12.50',
      amountUah: '631.04',
      eurUahRate: '50.4830',
      enteredCurrency: 'EUR',
      createdBy: 1,
    };
    const INPUT = { ledgerId: 1, expenseId: 9 };
    const PATH = '/api/ledgers/1/expenses/9';
    const NOTE =
      'It can’t be brought back from Claude, and the app can’t restore it either. To undo, add it again with ' +
      'add_expense from this answer.';
    const deletes = () => api.calls.filter((call) => call.method === 'DELETE');
    const live = (deleteAnswer: Answer) => (call: RecordedCall) => {
      if (call.path !== PATH) return ledgerOne(call);
      return call.method === 'DELETE' ? deleteAnswer : { json: EXPENSE };
    };

    beforeEach(() => {
      answer = live({ status: 204, text: '' });
    });

    it('reads the expense, deletes it as the token’s user, and answers with what was deleted', async () => {
      const result = await callTool('delete_expense', INPUT);

      const onTheExpense = api.calls.filter((call) => call.path === PATH);
      expect(onTheExpense.map((call) => [call.method, call.path, bearerOf(call)])).toEqual([
        ['GET', PATH, 'kpk.olena'],
        ['DELETE', PATH, 'kpk.olena'],
      ]);
      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        expenseId: 9,
        date: '2026-10-06',
        name: 'Silpo',
        categoryId: 7,
        amountEur: { amount: '12.50', formatted: '€12.50' },
        amountUah: { amount: '631.04', formatted: '₴631.04' },
        enteredCurrency: 'EUR',
        eurUahRate: '50.4830',
        note: NOTE,
      });
    });

    const DELETED_NOTHING = 'This call deleted nothing.';
    const LOST_ANSWER = 'The answer was lost, so it may be deleted. The same call repeated is safe.';

    it('sends no delete when the expense is gone, and says an earlier call may have deleted it', async () => {
      answer = (call) => (call.path === PATH ? { status: 404, json: { error: 'not_found' } } : ledgerOne(call));

      const result = await callTool('delete_expense', INPUT);

      expect(deletes()).toEqual([]);
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(
        'not_found: No live expense with that id in this ledger. If an earlier call got no answer, it may already ' +
          `be deleted: check list_expenses. ${DELETED_NOTHING}`,
      );
    });

    it('explains someone else’s ledger', async () => {
      const result = await callTool('delete_expense', { ledgerId: 2, expenseId: 9 });

      expect(deletes()).toEqual([]);
      expect(result.content[0].text).toBe(
        `ledger_not_found: No such ledger for this user; use list_ledgers. ${DELETED_NOTHING}`,
      );
    });

    it.each<[string, number, string]>([
      [
        'insufficient_scope',
        403,
        `This connection can only read. Disconnect Kopiyka in Claude’s connectors, connect, and allow it. ${DELETED_NOTHING}`,
      ],
      ['month_ended', 409, `That month has ended and is read-only. ${DELETED_NOTHING}`],
      ['internal', 500, LOST_ANSWER],
    ])('explains %s from the delete', async (code, status, sentence) => {
      answer = live({ status, json: { error: code } });

      const result = await callTool('delete_expense', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(`${code}: ${sentence}`);
    });

    it('says the expense may be deleted when the delete’s answer is lost', async () => {
      answer = live('network_failure');

      const result = await callTool('delete_expense', INPUT);

      expect(result.content[0].text).toBe(`api_unreachable: ${LOST_ANSWER}`);
    });
  });

  describe('add_income', () => {
    const PATH = '/api/ledgers/1/months/2026-10/income';
    const INPUT = { ledgerId: 1, month: '2026-10', title: 'Salary', amount: '2500' };
    const posts = () => api.calls.filter((call) => call.method === 'POST');

    beforeEach(() => {
      answer = (call) =>
        call.method === 'POST' && call.path === PATH
          ? { status: 201, json: { incomeId: 5, title: 'Salary', amountEur: '2500.00', addedBy: 'olena' } }
          : ledgerOne(call);
    });

    it('calls the API’s add as the token’s user, and answers with what was saved', async () => {
      const result = await callTool('add_income', INPUT);

      expect(posts().map((call) => [call.path, call.body, bearerOf(call)])).toEqual([
        [PATH, { title: 'Salary', amount: '2500' }, 'kpk.olena'],
      ]);
      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        month: '2026-10',
        incomeId: 5,
        title: 'Salary',
        amount: { amount: '2500.00', formatted: '€2,500.00' },
        addedBy: 'olena',
      });
    });

    const SAVED_NOTHING = 'This call saved nothing.';
    const LOST_ANSWER =
      'The answer was lost, so it may be saved. Check list_income before adding it again: a repeat adds a second one.';

    it.each<[string, number, string]>([
      [
        'insufficient_scope',
        403,
        `This connection can only read. Disconnect Kopiyka in Claude’s connectors, connect, and allow it. ${SAVED_NOTHING}`,
      ],
      ['ledger_not_found', 404, `No such ledger for this user; use list_ledgers. ${SAVED_NOTHING}`],
      ['month_ended', 409, `That month has ended and is read-only. ${SAVED_NOTHING}`],
      [
        'invalid_request',
        400,
        `The title must be 1 to 40 characters, and the amount positive with at most 8 digits and 2 decimals. ${SAVED_NOTHING}`,
      ],
      ['internal', 500, LOST_ANSWER],
    ])('explains %s', async (code, status, sentence) => {
      answer = (call) => (call.method === 'POST' ? { status, json: { error: code } } : ledgerOne(call));

      const result = await callTool('add_income', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(`${code}: ${sentence}`);
    });

    it('says to check list_income before repeating when the answer is lost', async () => {
      answer = (call) => (call.method === 'POST' ? 'network_failure' : ledgerOne(call));

      const result = await callTool('add_income', INPUT);

      expect(result.content[0].text).toBe(`api_unreachable: ${LOST_ANSWER}`);
    });
  });

  describe('update_income', () => {
    const PATH = '/api/ledgers/1/income/3';
    const INPUT = { ledgerId: 1, incomeId: 3, title: ' Salary, raised ', amount: '2600.1' };
    const puts = () => api.calls.filter((call) => call.method === 'PUT');

    beforeEach(() => {
      answer = (call) => (call.method === 'PUT' && call.path === PATH ? { status: 204, text: '' } : ledgerOne(call));
    });

    it('calls the API’s change as the token’s user, and answers with what was saved', async () => {
      const result = await callTool('update_income', INPUT);

      expect(puts().map((call) => [call.path, call.body, bearerOf(call)])).toEqual([
        [PATH, { title: ' Salary, raised ', amount: '2600.1' }, 'kpk.olena'],
      ]);
      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        incomeId: 3,
        title: 'Salary, raised',
        amount: { amount: '2600.10', formatted: '€2,600.10' },
      });
    });

    const CHANGED_NOTHING = 'This call changed nothing.';
    const LOST_ANSWER = 'The answer was lost, so it may be saved. The same call repeated is safe.';

    it.each<[string, number, string]>([
      [
        'insufficient_scope',
        403,
        `This connection can only read. Disconnect Kopiyka in Claude’s connectors, connect, and allow it. ${CHANGED_NOTHING}`,
      ],
      ['ledger_not_found', 404, `No such ledger for this user; use list_ledgers. ${CHANGED_NOTHING}`],
      ['not_found', 404, `No income with that id in this ledger; use list_income. ${CHANGED_NOTHING}`],
      ['month_ended', 409, `That month has ended and is read-only. ${CHANGED_NOTHING}`],
      [
        'invalid_request',
        400,
        `The title must be 1 to 40 characters, and the amount positive with at most 8 digits and 2 decimals. ${CHANGED_NOTHING}`,
      ],
      [
        'over_income',
        409,
        `That would leave the month planned above its income; lower a planned amount in the app first. ${CHANGED_NOTHING}`,
      ],
      ['internal', 500, LOST_ANSWER],
    ])('explains %s', async (code, status, sentence) => {
      answer = (call) => (call.method === 'PUT' ? { status, json: { error: code } } : ledgerOne(call));

      const result = await callTool('update_income', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(`${code}: ${sentence}`);
    });

    it('says a repeat is safe when the answer is lost, and the repeat sends the same change', async () => {
      let applied = false;
      answer = (call) => {
        if (call.method !== 'PUT') return ledgerOne(call);
        if (applied) return { status: 204, text: '' };
        applied = true;
        return 'network_failure';
      };

      const lost = await callTool('update_income', INPUT);
      const repeat = await callTool('update_income', INPUT);

      expect(lost.content[0].text).toBe(`api_unreachable: ${LOST_ANSWER}`);
      expect(toolData(repeat)).toMatchObject({ incomeId: 3, title: 'Salary, raised' });
      const [first, second] = puts();
      expect(second!.body).toEqual(first!.body);
    });
  });

  describe('delete_income', () => {
    const LIST = '/api/ledgers/1/months/2026-10/income';
    const PATH = '/api/ledgers/1/income/3';
    const INPUT = { ledgerId: 1, month: '2026-10', incomeId: 3 };
    const NOTE = 'Deleted for good: to undo, add it again with add_income from this answer.';
    const deletes = () => api.calls.filter((call) => call.method === 'DELETE');
    const deleting = (deleteAnswer: Answer) => (call: RecordedCall) =>
      call.method === 'DELETE' && call.path === PATH ? deleteAnswer : ledgerOne(call);

    beforeEach(() => {
      answer = deleting({ status: 204, text: '' });
    });

    it('reads the month, deletes the item as the token’s user, and answers with what was deleted', async () => {
      const result = await callTool('delete_income', INPUT);

      const used = api.calls.filter((call) => call.path === LIST || call.path === PATH);
      expect(used.map((call) => [call.method, call.path, bearerOf(call)])).toEqual([
        ['GET', LIST, 'kpk.olena'],
        ['DELETE', PATH, 'kpk.olena'],
      ]);
      expect(result.isError).toBeUndefined();
      expect(toolData(result)).toEqual({
        ledgerId: 1,
        month: '2026-10',
        incomeId: 3,
        title: 'Salary',
        amount: { amount: '1000.00', formatted: '€1,000.00' },
        addedBy: 'olena',
        note: NOTE,
      });
    });

    const DELETED_NOTHING = 'This call deleted nothing.';
    const NOT_FOUND =
      'not_found: No income with that id in that month. If an earlier call got no answer, it may already be deleted: ' +
      'check list_income, and to add it back use the title and amount from an earlier list_income. ' +
      DELETED_NOTHING;
    const LOST_ANSWER = 'The answer was lost, so it may be deleted. The same call repeated is safe.';

    it('sends no delete for an id that isn’t in that month', async () => {
      const result = await callTool('delete_income', { ...INPUT, incomeId: 99 });

      expect(deletes()).toEqual([]);
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(NOT_FOUND);
    });

    it.each<[string, number, string]>([
      [
        'insufficient_scope',
        403,
        `This connection can only read. Disconnect Kopiyka in Claude’s connectors, connect, and allow it. ${DELETED_NOTHING}`,
      ],
      ['month_ended', 409, `That month has ended and is read-only. ${DELETED_NOTHING}`],
      [
        'over_income',
        409,
        `That would leave the month planned above its income; lower a planned amount in the app first. ${DELETED_NOTHING}`,
      ],
      ['internal', 500, LOST_ANSWER],
    ])('explains %s from the delete', async (code, status, sentence) => {
      answer = deleting({ status, json: { error: code } });

      const result = await callTool('delete_income', INPUT);

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(`${code}: ${sentence}`);
    });

    it('explains someone else’s ledger, and sends no delete', async () => {
      const result = await callTool('delete_income', { ...INPUT, ledgerId: 2 });

      expect(deletes()).toEqual([]);
      expect(result.content[0].text).toBe(
        `ledger_not_found: No such ledger for this user; use list_ledgers. ${DELETED_NOTHING}`,
      );
    });

    it('explains an item that went between the read and the delete', async () => {
      answer = deleting({ status: 404, json: { error: 'not_found' } });

      const result = await callTool('delete_income', INPUT);

      expect(deletes()).toHaveLength(1);
      expect(result.content[0].text).toBe(NOT_FOUND);
    });

    it('says a lost delete may have happened, and a repeat after it finds the item gone', async () => {
      let deleted = false;
      answer = (call) => {
        if (call.method === 'DELETE') {
          deleted = true;
          return 'network_failure';
        }
        if (call.path === LIST && deleted) return { json: { items: [] } };
        return ledgerOne(call);
      };

      const lost = await callTool('delete_income', INPUT);
      const repeat = await callTool('delete_income', INPUT);

      expect(lost.content[0].text).toBe(`api_unreachable: ${LOST_ANSWER}`);
      expect(repeat.content[0].text).toBe(NOT_FOUND);
      expect(deletes()).toHaveLength(1);
    });
  });

  describe('eur_uah_rate', () => {
    beforeEach(() => {
      answer = (call) =>
        call.path.startsWith('/api/rates/')
          ? { json: { date: '2026-11-03', rateDate: '2026-11-02', eurUah: 50.483 } }
          : ledgerOne(call);
    });

    it('asks for today in Kyiv and spells the rate out', async () => {
      clock = new Date('2026-11-02T22:30:00Z');
      const data = toolData(await callTool('eur_uah_rate', {}));

      expect(api.calls.map((call) => call.path)).toContain('/api/rates/eur-uah?date=2026-11-03');
      expect(data).toEqual({
        date: '2026-11-03',
        rateDate: '2026-11-02',
        eurUah: 50.483,
        formatted: '1 EUR = 50.4830 UAH',
      });
    });

    it('reports a rate the API can’t get', async () => {
      answer = (call) =>
        call.path.startsWith('/api/rates/')
          ? { status: 503, json: { error: 'rate_unavailable', reason: 'nbu_unreachable' } }
          : ledgerOne(call);

      const result = await callTool('eur_uah_rate', {});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe('rate_unavailable');
    });
  });
});

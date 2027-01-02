import type { FastifyInstance } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createDb, type Db } from '../src/db.js';
import { lockLedger } from '../src/ledgers/lock.js';
import { addMember } from '../src/ledgers/members.js';
import type { RateFetcher } from '../src/rates/nbu.js';
import {
  authHeader,
  badMonthReply,
  clearData,
  insertGoal,
  insertSavingsEntry,
  makeUser,
  resetSchema,
  storeMonthList,
  TEST_DB_URL,
  testConfig,
  testDbReachable,
  type TestUser,
} from './helpers.js';

describe.skipIf(!(await testDbReachable()))('savings goals (MySQL)', () => {
  const config = testConfig();
  const clock = new Date('2026-11-21T10:00:00Z');
  let db: Db;
  let app: FastifyInstance;
  let owner: TestUser;
  let member: TestUser;
  let stranger: TestUser;
  let auth: { authorization: string };
  /** The NBU's answer; a test may swap it. */
  let fetchRate: RateFetcher;

  const storeGoal = (name: string, { starting = '0.00', deleted = false, withMoney = false, user = owner } = {}) =>
    insertGoal(db, user.ledgerId, { name, starting, deletedAt: deleted ? clock : null, withMoney });

  const storeEntry = (goalId: number, date: string, amount: string, deleted = false) =>
    insertSavingsEntry(db, goalId, date, amount, owner.userId, deleted ? clock : null);

  /** An expense in the owner's 'car', paid from the goal, written as SQL so that any date can be used. */
  async function storeExpense(goalId: number, date: string, amount: string, deleted = false): Promise<number> {
    const [res] = await db.query<ResultSetHeader>(
      `INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by, savings_goal_id, deleted_at)
       SELECT category_id, ?, 'Tyres', ?, ?, ?, ? FROM categories WHERE ledger_id = ? AND tech_name = 'car'`,
      [date, amount, owner.userId, goalId, deleted ? clock : null, owner.ledgerId],
    );
    return res.insertId;
  }

  const list = (query: string, headers: Record<string, string> = auth, ledgerId = owner.ledgerId) =>
    app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/savings${query}`, headers });

  const create = (payload: unknown, headers: Record<string, string> = auth) =>
    app.inject({
      method: 'POST',
      url: `/api/ledgers/${owner.ledgerId}/savings/goals`,
      headers,
      payload: payload as Record<string, unknown>,
    });

  const edit = (goalId: number | string, payload: unknown, headers: Record<string, string> = auth) =>
    app.inject({
      method: 'PUT',
      url: `/api/ledgers/${owner.ledgerId}/savings/goals/${goalId}`,
      headers,
      payload: payload as Record<string, unknown>,
    });

  const remove = (goalId: number | string, headers: Record<string, string> = auth) =>
    app.inject({ method: 'DELETE', url: `/api/ledgers/${owner.ledgerId}/savings/goals/${goalId}`, headers });

  const removeWithMoney = (goalId: number | string, headers: Record<string, string> = auth, withMoney = 'true') =>
    remove(`${goalId}?withMoney=${withMoney}`, headers);

  const restoreGoal = (goalId: number | string, headers: Record<string, string> = auth) =>
    app.inject({ method: 'POST', url: `/api/ledgers/${owner.ledgerId}/savings/goals/${goalId}/restore`, headers });

  const read = (goalId: number | string, headers: Record<string, string> = auth) =>
    app.inject({ method: 'GET', url: `/api/ledgers/${owner.ledgerId}/savings/goals/${goalId}`, headers });

  const ENTRY = { entryDate: '2026-11-21', amount: '5', currency: 'EUR' };

  const add = (goalId: number | string, wanted: Record<string, unknown> = {}, headers: Record<string, string> = auth) =>
    app.inject({
      method: 'POST',
      url: `/api/ledgers/${owner.ledgerId}/savings/goals/${goalId}/entries`,
      headers,
      payload: { ...ENTRY, ...wanted },
    });

  const entryCount = async (): Promise<number> => {
    const [rows] = await db.query<RowDataPacket[]>('SELECT COUNT(*) AS entries FROM savings_entries');
    return rows[0]!.entries;
  };

  const removeEntry = (entryId: number | string, headers: Record<string, string> = auth) =>
    app.inject({ method: 'DELETE', url: `/api/ledgers/${owner.ledgerId}/savings/entries/${entryId}`, headers });

  const editEntry = (
    entryId: number | string,
    wanted: Record<string, unknown> = {},
    headers: Record<string, string> = auth,
  ) =>
    app.inject({
      method: 'PUT',
      url: `/api/ledgers/${owner.ledgerId}/savings/entries/${entryId}`,
      headers,
      payload: { ...ENTRY, ...wanted },
    });

  const restoreEntry = (entryId: number | string, headers: Record<string, string> = auth) =>
    app.inject({ method: 'POST', url: `/api/ledgers/${owner.ledgerId}/savings/entries/${entryId}/restore`, headers });

  /** Every stored entry, whole: a refused change leaves these as they were. */
  async function storedEntries(): Promise<RowDataPacket[]> {
    const [rows] = await db.query<RowDataPacket[]>('SELECT * FROM savings_entries ORDER BY entry_id');
    return rows;
  }

  /**
   * Sends a request in the middle of its goal's deletion, between the balance check and the write: it must wait for the
   * ledger's lock, and answers once the goal is deleted.
   */
  async function whileGoalIsDeleted(goalId: number, send: () => ReturnType<typeof removeEntry>, withMoney = false) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await lockLedger(conn, owner.ledgerId);
      const answer = Promise.resolve(send());
      const first = await Promise.race([
        answer.then(() => 'answered'),
        new Promise((resolve) => setTimeout(() => resolve('waiting'), 300)),
      ]);
      expect(first).toBe('waiting');
      await conn.query('UPDATE savings_goals SET deleted_at = ?, deleted_with_money = ? WHERE goal_id = ?', [
        clock,
        withMoney,
        goalId,
      ]);
      await conn.commit();
      return await answer;
    } finally {
      await conn.rollback();
      conn.release();
    }
  }

  /** The owner's goals as November lists them. */
  const listed = async () => (await list('?month=2026-11')).json().goals;

  /** What September to December list, and the goal's own page. */
  const everywhere = async (goalId: number) => {
    const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
    const lists = await Promise.all(months.map(async (month) => (await list(`?month=${month}`)).json()));
    const page = await read(goalId);
    return { lists, page: [page.statusCode, page.json()] };
  };

  /** Every goal's balance over all time, deleted or not, worked out from the rows without the API's own queries. */
  async function storedGoals(): Promise<Array<{ goalId: number; cents: number; deleted: boolean }>> {
    const cents = (table: string, goal: string) =>
      `(SELECT COALESCE(SUM(amount_eur * 100), 0) FROM ${table} WHERE ${goal} = g.goal_id AND deleted_at IS NULL)`;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT goal_id, deleted_at, starting_eur * 100 + ${cents('savings_entries', 'goal_id')}
                                   - ${cents('expenses', 'savings_goal_id')} AS cents
         FROM savings_goals g ORDER BY goal_id`,
    );
    return rows.map((row) => ({ goalId: row.goal_id, cents: Number(row.cents), deleted: row.deleted_at !== null }));
  }

  /** A goal's fields no route may take, by what is wrong with each. */
  const BAD_FIELDS: Array<[string, Record<string, unknown>]> = [
    ['a blank name', { name: '   ' }],
    ['a name of 41 characters', { name: 'x'.repeat(41) }],
    ['an unknown icon', { icon: 'not-an-icon' }],
    ['a negative starting amount', { starting: '-1' }],
    ['three decimals', { starting: '1.005' }],
    ['a number for the starting amount', { starting: 5 }],
  ];

  /** An entry's fields neither adding nor editing may take, by what is wrong with each. */
  const BAD_ENTRIES: Array<[string, Record<string, unknown>]> = [
    ['an amount of 0', { amount: '0' }],
    ['a negative amount', { amount: '-1' }],
    ['three decimals', { amount: '1.005' }],
    ['an amount that is no number', { amount: 'abc' }],
    ['a number for the amount', { amount: 5 }],
    ['an unknown currency', { currency: 'USD' }],
    ['a date that does not exist', { entryDate: '2026-11-31' }],
    ['a note of 201 characters', { note: 'x'.repeat(201) }],
  ];

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
    app = await buildApp({ config, db, now: () => clock, fetchRate: (date) => fetchRate(date) });
  });

  beforeEach(async () => {
    await clearData(db);
    fetchRate = async () => 50.483;
    owner = await makeUser(db, config, 'owner');
    member = await makeUser(db, config, 'member');
    stranger = await makeUser(db, config, 'stranger');
    await addMember(db, owner.ledgerId, member.userId);
    auth = await authHeader(app, owner, clock);
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
  });

  describe('GET /api/ledgers/:id/savings', () => {
    it('adds up entries, carries them over, and leaves later and deleted ones out', async () => {
      const vacation = await storeGoal('Vacation');
      const cushion = await storeGoal('Cushion', { starting: '20.00' });
      await storeEntry(vacation, '2026-10-01', '100.00');
      await storeEntry(vacation, '2026-10-31', '50.00');
      await storeEntry(vacation, '2026-11-01', '7.00');
      await storeEntry(vacation, '2026-10-15', '900.00', true);

      const figures = async (month: string) => {
        const res = await list(`?month=${month}`);
        expect(res.statusCode).toBe(200);
        return res.json();
      };
      const goals = (vacationBalance: string, vacationAdded: string) => ({
        goals: [
          {
            goalId: vacation,
            name: 'Vacation',
            icon: null,
            startingEur: '0.00',
            balanceEur: vacationBalance,
            addedEur: vacationAdded,
            usedEur: '0.00',
          },
          {
            goalId: cushion,
            name: 'Cushion',
            icon: null,
            startingEur: '20.00',
            balanceEur: '20.00',
            addedEur: '0.00',
            usedEur: '0.00',
          },
        ],
        deletedGoals: [],
      });
      expect(await figures('2026-09')).toEqual(goals('0.00', '0.00'));
      expect(await figures('2026-10')).toEqual(goals('150.00', '150.00'));
      expect(await figures('2026-11')).toEqual(goals('157.00', '7.00'));
    });

    it('takes the expenses paid from a goal off its balance, in the month they are dated', async () => {
      const goalId = await storeGoal('Vacation', { starting: '20.00' });
      await storeEntry(goalId, '2026-10-01', '100.00');
      await storeEntry(goalId, '2026-10-31', '50.00');
      await storeEntry(goalId, '2026-11-01', '7.00');
      await storeExpense(goalId, '2026-10-05', '30.00');
      await storeExpense(goalId, '2026-11-02', '40.00');
      await storeExpense(goalId, '2026-11-30', '0.55');
      await storeExpense(goalId, '2026-11-03', '900.00', true);

      const figures = async (month: string) => {
        const [goal] = (await list(`?month=${month}`)).json().goals;
        return [goal.balanceEur, goal.addedEur, goal.usedEur];
      };
      expect(await figures('2026-09')).toEqual(['20.00', '0.00', '0.00']);
      expect(await figures('2026-10')).toEqual(['140.00', '150.00', '30.00']); // 20 + 150 − 30
      expect(await figures('2026-11')).toEqual(['106.45', '7.00', '40.55']); // 140 + 7 − 40.55
      expect(await figures('2026-12')).toEqual(['106.45', '0.00', '0.00']);
      expect((await read(goalId)).json().balanceEur).toBe('106.45');
    });

    it("shows every member the same goals, never a deleted one or another ledger's", async () => {
      await storeGoal('Vacation');
      await storeGoal('Old', { deleted: true });
      await storeGoal('Theirs', { user: stranger });

      for (const headers of [auth, await authHeader(app, member, clock)]) {
        const res = await list('?month=2026-11', headers);
        expect(res.json().goals.map((goal: { name: string }) => goal.name)).toEqual(['Vacation']);
      }
    });

    it('answers an empty list for a ledger without goals', async () => {
      expect((await list('?month=2026-11')).json()).toEqual({ goals: [], deletedGoals: [] });
    });

    it('answers for the last month there is, which has no next month', async () => {
      const goalId = await storeGoal('Vacation');
      await storeEntry(goalId, '9999-12-31', '5.00');
      expect((await list('?month=9999-12')).json().goals).toMatchObject([{ balanceEur: '5.00', addedEur: '5.00' }]);
    });

    it('answers 400 for a missing or malformed month', async () => {
      const missing = await list('');
      expect(missing.statusCode).toBe(400);
      expect(missing.json().error).toBe('invalid_request');

      const malformed = await list('?month=2026-13');
      expect(malformed.statusCode).toBe(400);
      expect(malformed.json()).toEqual(badMonthReply('month'));
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      expect((await list('?month=2026-11', {})).statusCode).toBe(401);

      const outside = await list('?month=2026-11', await authHeader(app, stranger, clock));
      expect(outside.statusCode).toBe(404);
      expect(outside.json()).toEqual({ error: 'ledger_not_found' });
    });
  });

  describe('POST /api/ledgers/:id/savings/goals', () => {
    it('creates a goal that another member then lists with its starting amount', async () => {
      const res = await create({ name: '  Vacation ', icon: 'heart', starting: '500.5' });
      expect(res.statusCode).toBe(201);
      const goal = { goalId: expect.any(Number), name: 'Vacation', icon: 'heart', startingEur: '500.50' };
      expect(res.json()).toEqual(goal);

      const seenByMember = await list('?month=2026-11', await authHeader(app, member, clock));
      expect(seenByMember.json()).toEqual({
        goals: [{ ...goal, goalId: res.json().goalId, balanceEur: '500.50', addedEur: '0.00', usedEur: '0.00' }],
        deletedGoals: [],
      });
    });

    it('takes a goal without an icon that starts at €0', async () => {
      const res = await create({ name: 'Cushion', icon: null, starting: '0' });
      expect(res.statusCode).toBe(201);
      expect(res.json()).toEqual({ goalId: expect.any(Number), name: 'Cushion', icon: null, startingEur: '0.00' });
    });

    it.each([
      ...BAD_FIELDS,
      ['no name', { name: undefined }],
      ['no icon field', { icon: undefined }],
      ['no starting amount', { starting: undefined }],
    ])('answers 400 for %s and creates nothing', async (_, wrong) => {
      const res = await create({ name: 'Vacation', icon: null, starting: '0', ...wrong });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_request');
      expect((await list('?month=2026-11')).json()).toEqual({ goals: [], deletedGoals: [] });
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const body = { name: 'Vacation', icon: null, starting: '0' };
      expect((await create(body, {})).statusCode).toBe(401);

      const outside = await create(body, await authHeader(app, stranger, clock));
      expect(outside.statusCode).toBe(404);
      expect(outside.json()).toEqual({ error: 'ledger_not_found' });
    });
  });

  describe('GET /api/ledgers/:id/savings/goals/:goalId', () => {
    it('gives a member the balance over all time and the live entries, newest first', async () => {
      const goalId = await storeGoal('Vacation', { starting: '20.00' });
      const other = await storeGoal('Cushion');
      const first = await storeEntry(goalId, '2026-10-01', '100.00');
      const next = await storeEntry(goalId, '2026-12-01', '5.00');
      const early = await storeEntry(goalId, '2026-11-02', '50.00');
      const late = await storeEntry(goalId, '2026-11-02', '7.00');
      await storeEntry(goalId, '2026-11-03', '900.00', true);
      await storeEntry(other, '2026-11-04', '800.00');

      const res = await read(goalId, await authHeader(app, member, clock));
      expect(res.statusCode).toBe(200);
      const entry = { note: '', amountUah: '0.00', enteredCurrency: 'EUR' };
      expect(res.json()).toEqual({
        goalId,
        name: 'Vacation',
        icon: null,
        startingEur: '20.00',
        balanceEur: '182.00',
        entries: [
          { ...entry, entryId: next, entryDate: '2026-12-01', amountEur: '5.00' },
          { ...entry, entryId: late, entryDate: '2026-11-02', amountEur: '7.00' },
          { ...entry, entryId: early, entryDate: '2026-11-02', amountEur: '50.00' },
          { ...entry, entryId: first, entryDate: '2026-10-01', amountEur: '100.00' },
        ],
        expenses: [],
      });
    });

    it('gives a goal without entries its starting amount', async () => {
      const goalId = await storeGoal('Cushion', { starting: '20.00' });
      expect((await read(goalId)).json()).toMatchObject({ balanceEur: '20.00', entries: [] });
    });

    it("answers 404 for an unknown, a deleted and another ledger's goal, and 400 for a malformed id", async () => {
      const deleted = await storeGoal('Old', { deleted: true });
      const theirs = await storeGoal('Theirs', { user: stranger });
      for (const goalId of [999_999, deleted, theirs]) {
        const res = await read(goalId);
        expect(res.statusCode).toBe(404);
        expect(res.json()).toEqual({ error: 'not_found' });
      }
      expect((await read('abc')).statusCode).toBe(400);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const goalId = await storeGoal('Vacation');
      expect((await read(goalId, {})).statusCode).toBe(401);

      const outside = await read(goalId, await authHeader(app, stranger, clock));
      expect(outside.statusCode).toBe(404);
      expect(outside.json()).toEqual({ error: 'ledger_not_found' });
    });
  });

  describe('PUT /api/ledgers/:id/savings/goals/:goalId', () => {
    it("lets a member edit the owner's goal, and its balance follows the new starting amount", async () => {
      const goalId = await storeGoal('Vacation', { starting: '20.00' });
      await storeEntry(goalId, '2026-10-01', '100.00');

      const body = { name: ' Holiday ', icon: 'heart', starting: '50.5' };
      const res = await edit(goalId, body, await authHeader(app, member, clock));
      expect(res.statusCode).toBe(204);
      expect(await listed()).toEqual([
        {
          goalId,
          name: 'Holiday',
          icon: 'heart',
          startingEur: '50.50',
          balanceEur: '150.50',
          addedEur: '0.00',
          usedEur: '0.00',
        },
      ]);
    });

    it('leaves the fields it is not given as they are, and null clears the icon', async () => {
      const goalId = await storeGoal('Vacation', { starting: '20.00' });
      const stored = { goalId, balanceEur: '20.00', addedEur: '0.00', usedEur: '0.00', startingEur: '20.00' };

      expect((await edit(goalId, { icon: 'heart' })).statusCode).toBe(204);
      expect(await listed()).toEqual([{ ...stored, name: 'Vacation', icon: 'heart' }]);
      expect((await edit(goalId, { name: 'Holiday' })).statusCode).toBe(204);
      expect(await listed()).toEqual([{ ...stored, name: 'Holiday', icon: 'heart' }]);
      expect((await edit(goalId, { icon: null })).statusCode).toBe(204);
      expect(await listed()).toEqual([{ ...stored, name: 'Holiday', icon: null }]);
      expect((await edit(goalId, { starting: '0' })).statusCode).toBe(204);
      expect(await listed()).toEqual([
        { ...stored, name: 'Holiday', icon: null, startingEur: '0.00', balanceEur: '0.00' },
      ]);
    });

    it('answers 204 when nothing changes', async () => {
      const goalId = await storeGoal('Vacation');
      expect((await edit(goalId, { name: 'Vacation', icon: null, starting: '0' })).statusCode).toBe(204);
    });

    it.each([...BAD_FIELDS, ['no field at all', {}]])('answers 400 for %s and changes nothing', async (_, wrong) => {
      const goalId = await storeGoal('Vacation');
      const before = await listed();
      const res = await edit(goalId, wrong);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_request');
      expect(await listed()).toEqual(before);
    });

    it("answers 404 for an unknown, a deleted and another ledger's goal, and 400 for a malformed id", async () => {
      const deleted = await storeGoal('Old', { deleted: true });
      const theirs = await storeGoal('Theirs', { user: stranger });
      for (const goalId of [999_999, deleted, theirs]) {
        const res = await edit(goalId, { name: 'Mine' });
        expect(res.statusCode).toBe(404);
        expect(res.json()).toEqual({ error: 'not_found' });
      }
      const [rows] = await db.query<RowDataPacket[]>('SELECT name FROM savings_goals ORDER BY goal_id');
      expect(rows.map((row) => row.name)).toEqual(['Old', 'Theirs']);
      expect((await edit('abc', { name: 'Mine' })).statusCode).toBe(400);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const goalId = await storeGoal('Vacation');
      expect((await edit(goalId, { name: 'Mine' }, {})).statusCode).toBe(401);

      const outside = await edit(goalId, { name: 'Mine' }, await authHeader(app, stranger, clock));
      expect(outside.statusCode).toBe(404);
      expect(outside.json()).toEqual({ error: 'ledger_not_found' });
    });
  });

  describe('DELETE /api/ledgers/:id/savings/goals/:goalId', () => {
    it('refuses a goal with a starting amount, or with only an entry dated after this month', async () => {
      const started = await storeGoal('Cushion', { starting: '0.01' });
      const future = await storeGoal('Vacation');
      await storeEntry(future, '2026-12-01', '5.00');

      for (const goalId of [started, future]) {
        const res = await remove(goalId);
        expect(res.statusCode).toBe(409);
        expect(res.json()).toEqual({ error: 'goal_not_empty' });
      }
      expect((await listed()).map((goal: { goalId: number }) => goal.goalId)).toEqual([started, future]);
    });

    it('refuses a goal below €0, and deletes one that expenses brought to exactly €0', async () => {
      const goalId = await storeGoal('Tyres');
      await storeEntry(goalId, '2026-10-01', '300.00');
      const expenseId = await storeExpense(goalId, '2026-11-02', '300.01');
      expect(await listed()).toMatchObject([{ balanceEur: '-0.01' }]);
      const refused = await remove(goalId);
      expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'goal_not_empty' }]);

      await db.query('UPDATE expenses SET amount_eur = ? WHERE expense_id = ?', ['300.00', expenseId]);
      expect((await remove(goalId)).statusCode).toBe(204);
      expect(await storedGoals()).toEqual([{ goalId, cents: 0, deleted: true }]);
    });

    it('lets a member delete a goal at €0, and keeps its row and entries', async () => {
      const goalId = await storeGoal('Vacation');
      await storeEntry(goalId, '2026-10-01', '100.00', true);

      expect((await remove(goalId, await authHeader(app, member, clock))).statusCode).toBe(204);
      expect(await listed()).toEqual([]);
      const again = await remove(goalId);
      expect(again.statusCode).toBe(404);
      expect(again.json()).toEqual({ error: 'not_found' });

      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT g.deleted_at, s.amount_eur FROM savings_goals g JOIN savings_entries s ON s.goal_id = g.goal_id
          WHERE g.goal_id = ?`,
        [goalId],
      );
      expect(rows).toEqual([{ deleted_at: clock, amount_eur: '100.00' }]);
    });

    it('never deletes a goal that gets a starting amount at the same time', async () => {
      for (let round = 0; round < 10; round++) {
        const goalId = await storeGoal(`Goal ${round}`);
        const [edited, removed] = await Promise.all([edit(goalId, { starting: '5' }), remove(goalId)]);
        // Whichever takes the lock first wins, and the other one sees it.
        expect([
          [204, 409],
          [404, 204],
        ]).toContainEqual([edited.statusCode, removed.statusCode]);
      }
    });

    it("answers 404 for an unknown and another ledger's goal, and 400 for a malformed id", async () => {
      const theirs = await storeGoal('Theirs', { user: stranger });
      for (const goalId of [999_999, theirs]) {
        for (const res of [await remove(goalId), await removeWithMoney(goalId)]) {
          expect(res.statusCode).toBe(404);
          expect(res.json()).toEqual({ error: 'not_found' });
        }
      }
      const [rows] = await db.query<RowDataPacket[]>('SELECT deleted_at FROM savings_goals');
      expect(rows).toEqual([{ deleted_at: null }]);
      expect((await remove('abc')).statusCode).toBe(400);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const goalId = await storeGoal('Vacation');
      expect((await remove(goalId, {})).statusCode).toBe(401);

      const outside = await remove(goalId, await authHeader(app, stranger, clock));
      expect(outside.statusCode).toBe(404);
      expect(outside.json()).toEqual({ error: 'ledger_not_found' });
      expect(await listed()).toHaveLength(1);
    });
  });

  describe('deleting a goal with its money, and restoring it', () => {
    const NOWHERE = {
      lists: Array.from({ length: 4 }, () => ({ goals: [], deletedGoals: [] })),
      page: [404, { error: 'not_found' }],
    };

    it('takes money added in an ended month out of every month, and brings back exactly what it took', async () => {
      const goalId = await storeGoal('Vacation');
      await storeEntry(goalId, '2026-10-01', '100.00');
      await storeEntry(goalId, '2026-10-02', '7.00', true);
      const expenseId = await storeExpense(goalId, '2026-10-05', '30.00');
      const url = `/api/ledgers/${owner.ledgerId}/expenses/${expenseId}`;
      const link = async () => (await app.inject({ method: 'GET', url, headers: auth })).json().savingsGoalId;
      const before = await everywhere(goalId);
      expect(before.lists[1].goals).toMatchObject([{ balanceEur: '70.00', addedEur: '100.00', usedEur: '30.00' }]);

      const byMember = await authHeader(app, member, clock);
      expect((await removeWithMoney(goalId, byMember)).statusCode).toBe(204);
      expect(await everywhere(goalId)).toEqual(NOWHERE);
      expect(await link()).toBeNull();

      expect((await restoreGoal(goalId, byMember)).statusCode).toBe(204);
      expect(await everywhere(goalId)).toEqual(before);
      expect(await link()).toBe(goalId);
    });

    it.each([
      ['only a starting amount', '40.00', null],
      ['a balance below €0', '0.00', '0.01'],
    ])('takes a goal with %s', async (_, starting, spent) => {
      const goalId = await storeGoal('Vacation', { starting });
      if (spent) await storeExpense(goalId, '2026-10-05', spent);
      const before = await everywhere(goalId);
      expect((await removeWithMoney(goalId)).statusCode).toBe(204);
      expect(await everywhere(goalId)).toEqual(NOWHERE);
      expect((await restoreGoal(goalId)).statusCode).toBe(204);
      expect(await everywhere(goalId)).toEqual(before);
    });

    it('keeps the past figures of a goal at €0, as without the parameter', async () => {
      const goalId = await storeGoal('Tyres');
      await storeEntry(goalId, '2026-10-01', '300.00');
      await storeExpense(goalId, '2026-11-02', '300.00');
      const before = await everywhere(goalId);
      expect((await removeWithMoney(goalId)).statusCode).toBe(204);
      expect((await everywhere(goalId)).lists[1]).toMatchObject({
        goals: [],
        deletedGoals: [{ goalId, balanceEur: '300.00' }],
      });
      // The balance can reach €0 between the app's warning and the press, and its Undo has to work then too.
      expect((await restoreGoal(goalId)).statusCode).toBe(204);
      expect(await everywhere(goalId)).toEqual(before);
    });

    it('counts an expense changed in between as it is by then', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      const goalId = await storeGoal('Tyres', { starting: '500.00' });
      const expenseId = await storeExpense(goalId, '2026-11-02', '300.00');
      expect((await removeWithMoney(goalId)).statusCode).toBe(204);
      const [rows] = await db.query<RowDataPacket[]>('SELECT category_id FROM expenses');
      const changed = await app.inject({
        method: 'PUT',
        url: `/api/ledgers/${owner.ledgerId}/expenses/${expenseId}`,
        headers: auth,
        payload: { categoryId: rows[0]!.category_id, expenseDate: '2026-11-02', amount: '260', currency: 'EUR' },
      });
      expect(changed.statusCode).toBe(200);
      expect((await restoreGoal(goalId)).statusCode).toBe(204);
      expect(await listed()).toMatchObject([{ goalId, balanceEur: '240.00', usedEur: '260.00' }]);
    });

    it('deletes a goal that gets more money at the same time, with that money or before it', async () => {
      for (let round = 0; round < 10; round++) {
        const goalId = await storeGoal(`Goal ${round}`, { starting: '5.00' });
        const [added, removed] = await Promise.all([add(goalId), removeWithMoney(goalId)]);
        expect([
          [201, 204],
          [404, 204],
        ]).toContainEqual([added.statusCode, removed.statusCode]);
      }
      expect((await list('?month=2026-11')).json()).toEqual({ goals: [], deletedGoals: [] });
    });

    it('refuses a withMoney that isn’t a yes or no, and false is as without it', async () => {
      const goalId = await storeGoal('Vacation', { starting: '5.00' });
      expect((await removeWithMoney(goalId, auth, 'maybe')).statusCode).toBe(400);
      const refused = await removeWithMoney(goalId, auth, 'false');
      expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'goal_not_empty' }]);
      expect(await listed()).toHaveLength(1);
    });

    it("restores no unknown, live or another ledger's goal, and answers 400 for a malformed id", async () => {
      const live = await storeGoal('Vacation');
      const theirs = await storeGoal('Theirs', { user: stranger, deleted: true, withMoney: true, starting: '5.00' });
      const before = await storedGoals();
      for (const goalId of [999_999, live, theirs]) {
        const res = await restoreGoal(goalId);
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      }
      expect(await storedGoals()).toEqual(before);
      expect((await restoreGoal('abc')).statusCode).toBe(400);
    });

    it('answers a restore 401 without a session and 404 to someone outside the ledger', async () => {
      const goalId = await storeGoal('Vacation', { deleted: true, withMoney: true, starting: '5.00' });
      expect((await restoreGoal(goalId, {})).statusCode).toBe(401);
      const outside = await restoreGoal(goalId, await authHeader(app, stranger, clock));
      expect([outside.statusCode, outside.json()]).toEqual([404, { error: 'ledger_not_found' }]);
      expect(await listed()).toEqual([]);
    });
  });

  describe('POST /api/ledgers/:id/savings/goals/:goalId/entries', () => {
    it('adds €100 and then €50, which the month, the next month and the goal itself count', async () => {
      const goalId = await storeGoal('Vacation');
      const res = await add(goalId, { amount: '100', note: '  bonus ' });
      expect(res.statusCode).toBe(201);
      const bonus = {
        entryId: expect.any(Number),
        entryDate: '2026-11-21',
        note: 'bonus',
        amountEur: '100.00',
        amountUah: '5048.30',
        enteredCurrency: 'EUR',
      };
      expect(res.json()).toEqual(bonus);
      expect((await add(goalId, { amount: '50.00' }, await authHeader(app, member, clock))).statusCode).toBe(201);

      expect(await listed()).toMatchObject([{ balanceEur: '150.00', addedEur: '150.00' }]);
      expect((await list('?month=2026-12')).json().goals).toMatchObject([{ balanceEur: '150.00', addedEur: '0.00' }]);
      expect((await read(goalId)).json()).toMatchObject({
        balanceEur: '150.00',
        entries: [{ note: '', amountEur: '50.00' }, bonus],
      });
      const [rows] = await db.query<RowDataPacket[]>('SELECT created_by FROM savings_entries ORDER BY entry_id');
      expect(rows.map((row) => row.created_by)).toEqual([owner.userId, member.userId]);

      const removed = await remove(goalId);
      expect([removed.statusCode, removed.json()]).toEqual([409, { error: 'goal_not_empty' }]);
    });

    it("saves a UAH amount with its EUR value at the entry date's rate", async () => {
      fetchRate = async (date) => (date === '2026-11-20' ? 50.6 : 40);
      const goalId = await storeGoal('Vacation');
      const res = await add(goalId, { entryDate: '2026-11-20', amount: '1000', currency: 'UAH' });
      expect(res.json()).toMatchObject({ amountEur: '19.76', amountUah: '1000.00', enteredCurrency: 'UAH' });
      expect(await listed()).toMatchObject([{ balanceEur: '19.76' }]);
      const [rows] = await db.query<RowDataPacket[]>('SELECT eur_uah_rate FROM savings_entries');
      expect(rows).toEqual([{ eur_uah_rate: '50.6000' }]);
    });

    it('takes a date up to tomorrow in Kyiv, but none in an ended month', async () => {
      const goalId = await storeGoal('Vacation');
      const ended = await add(goalId, { entryDate: '2026-10-31' });
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);
      const future = await add(goalId, { entryDate: '2026-11-23' });
      expect([future.statusCode, future.json()]).toEqual([400, { error: 'date_in_future' }]);
      expect(await entryCount()).toBe(0);

      expect((await add(goalId, { entryDate: '2026-11-22' })).statusCode).toBe(201);
    });

    it.each(BAD_ENTRIES)('answers 400 for %s and saves nothing', async (_, wrong) => {
      const res = await add(await storeGoal('Vacation'), wrong);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_request');
      expect(await entryCount()).toBe(0);
    });

    it('answers 503 and saves nothing when the rate cannot be had', async () => {
      fetchRate = async () => {
        throw new Error('NBU is down');
      };
      const res = await add(await storeGoal('Vacation'));
      expect([res.statusCode, res.json()]).toEqual([503, { error: 'rate_unavailable' }]);
      expect(await entryCount()).toBe(0);
    });

    it("answers 404 for an unknown, a deleted and another ledger's goal without asking for a rate", async () => {
      fetchRate = async () => {
        throw new Error('no rate should be asked for');
      };
      const deleted = await storeGoal('Old', { deleted: true });
      const theirs = await storeGoal('Theirs', { user: stranger });
      for (const goalId of [999_999, deleted, theirs]) {
        const res = await add(goalId);
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      }
      expect(await entryCount()).toBe(0);
      expect((await add('abc')).statusCode).toBe(400);
    });

    it('answers 404 when the goal is deleted while its rate is being fetched', async () => {
      const goalId = await storeGoal('Vacation');
      fetchRate = async () => {
        expect((await remove(goalId)).statusCode).toBe(204);
        return 50.483;
      };
      const res = await add(goalId);
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      expect(await entryCount()).toBe(0);
    });

    it('never loses money added while the goal is being deleted', async () => {
      for (let round = 0; round < 10; round++) {
        const goalId = await storeGoal(`Goal ${round}`);
        const [added, removed] = await Promise.all([add(goalId), remove(goalId)]);
        // Whichever takes the lock first wins, and the other one sees it.
        expect([
          [201, 409],
          [404, 204],
        ]).toContainEqual([added.statusCode, removed.statusCode]);
      }
    });

    it('is never refused, however far it takes the month below its plan', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      await db.query(
        'INSERT INTO income_items (ledger_id, income_month, title, amount_eur, created_by) VALUES (?, ?, ?, ?, ?)',
        [owner.ledgerId, '2026-11-01', 'Salary', '100.00', owner.userId],
      );
      await db.query(
        `INSERT INTO category_budgets (category_id, budget_month, planned_eur)
         SELECT category_id, '2026-11-01', '100.00' FROM categories WHERE ledger_id = ? AND tech_name = 'rent'`,
        [owner.ledgerId],
      );

      const added = await add(await storeGoal('School'), { amount: '50' });
      expect(added.statusCode).toBe(201);
      const { entryId } = added.json();
      expect((await editEntry(entryId, { amount: '500' })).statusCode).toBe(200);
      expect((await removeEntry(entryId)).statusCode).toBe(204);
      expect((await restoreEntry(entryId)).statusCode).toBe(200);
    });

    it('changes no income item, budget or expense, nor what the summary says was earned, spent and left', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-10', []);
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      await db.query(
        'INSERT INTO income_items (ledger_id, income_month, title, amount_eur, created_by) VALUES (?, ?, ?, ?, ?)',
        [owner.ledgerId, '2026-11-01', 'Salary', '2000.00', owner.userId],
      );
      await db.query(
        `INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by)
         SELECT category_id, '2026-11-20', 'Shop', '30.00', ? FROM categories WHERE ledger_id = ? AND tech_name = 'rent'`,
        [owner.userId, owner.ledgerId],
      );
      // The figures that count savings do change (income, summary and balances tests), so they are left out here.
      const savingsFields = [
        'savedEur',
        'goals',
        'deletedGoals',
        'addedToSavingsEur',
        'incomeAfterSavingsEur',
        'leftAfterSavingsEur',
      ];
      const figures = () =>
        Promise.all(
          [
            'months/2026-11/income',
            'categories?month=2026-11',
            'expenses?month=2026-11',
            'summary?from=2026-11&to=2026-11',
            'summary?from=2026-10&to=2026-11',
          ].map(async (path) => {
            const url = `/api/ledgers/${owner.ledgerId}/${path}`;
            const res = await app.inject({ method: 'GET', url, headers: auth });
            expect(res.statusCode).toBe(200);
            return JSON.parse(res.body, (key, value) => (savingsFields.includes(key) ? undefined : value));
          }),
        );
      const before = await figures();
      expect(before[3]).toMatchObject({ totals: { incomeEur: '2000.00', spentEur: '30.00', leftEur: '1970.00' } });

      const added = await add(await storeGoal('Vacation'), { amount: '100' });
      expect(added.statusCode).toBe(201);
      expect(await figures()).toEqual(before);
      expect((await editEntry(added.json().entryId, { amount: '60' })).statusCode).toBe(200);
      expect(await figures()).toEqual(before);
      expect((await removeEntry(added.json().entryId)).statusCode).toBe(204);
      expect(await figures()).toEqual(before);
      expect((await restoreEntry(added.json().entryId)).statusCode).toBe(200);
      expect(await figures()).toEqual(before);
      const [vacation] = await listed();
      expect((await removeWithMoney(vacation.goalId)).statusCode).toBe(204);
      expect(await figures()).toEqual(before);
      expect((await restoreGoal(vacation.goalId)).statusCode).toBe(204);
      expect(await figures()).toEqual(before);
      // An ended month's entry: October's figures stay too.
      const october = await storeEntry(vacation.goalId, '2026-10-01', '500.00');
      expect((await removeEntry(october)).statusCode).toBe(204);
      expect(await figures()).toEqual(before);
      expect((await restoreEntry(october)).statusCode).toBe(200);
      expect(await figures()).toEqual(before);
      expect((await removeEntry(october)).statusCode).toBe(204);

      // Paying the expense from the goal changes only the goal it names.
      const goalId = (await listed())[0].goalId;
      await db.query('UPDATE expenses SET savings_goal_id = ?, updated_at = updated_at', [goalId]);
      const [shop] = before[2].expenses;
      expect(await figures()).toEqual(before.with(2, { expenses: [{ ...shop, savingsGoalId: goalId }] }));
      expect(await listed()).toMatchObject([{ balanceEur: '30.00' }]);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const goalId = await storeGoal('Vacation');
      expect((await add(goalId, {}, {})).statusCode).toBe(401);

      const outside = await add(goalId, {}, await authHeader(app, stranger, clock));
      expect([outside.statusCode, outside.json()]).toEqual([404, { error: 'ledger_not_found' }]);
      expect(await entryCount()).toBe(0);
    });
  });

  describe('PUT /api/ledgers/:id/savings/entries/:entryId', () => {
    it("lets a member lower the owner's €100 to €60, which stays the owner's and in its goal", async () => {
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, '2026-11-02', '100.00');
      await storeEntry(goalId, '2026-11-03', '7.00');

      const wanted = { entryDate: '2026-11-02', amount: '60', note: ' less ' };
      const res = await editEntry(entryId, wanted, await authHeader(app, member, clock));
      expect(res.statusCode).toBe(200);
      const edited = {
        entryId,
        entryDate: '2026-11-02',
        note: 'less',
        amountEur: '60.00',
        amountUah: '3028.98',
        enteredCurrency: 'EUR',
      };
      expect(res.json()).toEqual(edited);
      expect(await listed()).toMatchObject([{ balanceEur: '67.00', addedEur: '67.00' }]);
      const goal = (await read(goalId)).json();
      expect([goal.balanceEur, goal.entries[1]]).toEqual(['67.00', edited]);
      expect((await storedEntries())[0]).toMatchObject({ goal_id: goalId, created_by: owner.userId });

      const again = await editEntry(entryId, wanted);
      expect([again.statusCode, again.json()]).toEqual([200, edited]);
      const { note: _, ...withoutNote } = wanted;
      expect((await editEntry(entryId, withoutNote)).json()).toEqual({ ...edited, note: '' });
    });

    it("moves an entry to its new date's month, at that date's rate", async () => {
      fetchRate = async (date) => (date === '2026-11-20' ? 50.6 : 40);
      const entryId = await storeEntry(await storeGoal('Vacation'), '2026-12-01', '100.00');
      const res = await editEntry(entryId, { entryDate: '2026-11-20', amount: '1000', currency: 'UAH' });
      expect(res.json()).toMatchObject({ amountEur: '19.76', amountUah: '1000.00', enteredCurrency: 'UAH' });
      expect(await listed()).toMatchObject([{ balanceEur: '19.76', addedEur: '19.76' }]);
      expect((await list('?month=2026-12')).json().goals).toMatchObject([{ balanceEur: '19.76', addedEur: '0.00' }]);
      expect((await storedEntries())[0]!.eur_uah_rate).toBe('50.6000');
    });

    it('refuses an ended month on either side, a date after tomorrow and a missing rate', async () => {
      fetchRate = async () => {
        throw new Error('NBU is down');
      };
      const goalId = await storeGoal('Vacation');
      const october = await storeEntry(goalId, '2026-10-31', '5.00');
      const november = await storeEntry(goalId, '2026-11-02', '5.00');
      const before = await storedEntries();
      const refusals: Array<[number, string, number, string]> = [
        [october, '2026-10-30', 409, 'month_ended'],
        [october, '2026-11-02', 409, 'month_ended'],
        [november, '2026-10-31', 409, 'month_ended'],
        [november, '2026-11-23', 400, 'date_in_future'],
        [november, '2026-11-22', 503, 'rate_unavailable'],
      ];
      for (const [entryId, entryDate, status, error] of refusals) {
        const res = await editEntry(entryId, { entryDate });
        expect([entryDate, res.statusCode, res.json()]).toEqual([entryDate, status, { error }]);
      }
      expect(await storedEntries()).toEqual(before);
    });

    it.each([
      ...BAD_ENTRIES,
      // The whole entry is sent: a field left out isn't kept as it was.
      ['no amount', { amount: undefined }],
      ['no date', { entryDate: undefined }],
    ])('answers 400 for %s and changes nothing', async (_, wrong) => {
      const entryId = await storeEntry(await storeGoal('Vacation'), '2026-11-02', '100.00');
      const before = await storedEntries();
      const res = await editEntry(entryId, wrong);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_request');
      expect(await storedEntries()).toEqual(before);
    });

    it("answers 404 for an unknown, a deleted, a deleted goal's and another ledger's entry, asking for no rate", async () => {
      fetchRate = async () => {
        throw new Error('no rate should be asked for');
      };
      const deleted = await storeEntry(await storeGoal('Vacation'), '2026-10-01', '5.00', true);
      const orphan = await storeEntry(await storeGoal('Old', { deleted: true }), '2026-10-01', '0.00');
      const theirs = await storeEntry(await storeGoal('Theirs', { user: stranger }), '2026-10-01', '5.00');
      const before = await storedEntries();
      for (const entryId of [999_999, deleted, orphan, theirs]) {
        const res = await editEntry(entryId);
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      }
      expect(await storedEntries()).toEqual(before);
      expect((await editEntry('abc')).statusCode).toBe(400);
    });

    it('answers 404 when the entry is deleted while its rate is being fetched', async () => {
      const entryId = await storeEntry(await storeGoal('Vacation'), '2026-11-02', '100.00');
      fetchRate = async () => {
        expect((await removeEntry(entryId)).statusCode).toBe(204);
        return 50.483;
      };
      const res = await editEntry(entryId);
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      expect(await storedEntries()).toMatchObject([{ amount_eur: '100.00', deleted_at: clock }]);
    });

    it('waits for the deletion of its goal, and is then refused', async () => {
      // Worth €0.00, so the goal could be deleted with it, and the edit would leave €5 in it.
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, '2026-11-02', '0.00');
      const before = await storedEntries();
      const res = await whileGoalIsDeleted(goalId, () => editEntry(entryId));
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      expect(await storedEntries()).toEqual(before);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const entryId = await storeEntry(await storeGoal('Vacation'), '2026-11-02', '100.00');
      const before = await storedEntries();
      expect((await editEntry(entryId, {}, {})).statusCode).toBe(401);

      const outside = await editEntry(entryId, {}, await authHeader(app, stranger, clock));
      expect([outside.statusCode, outside.json()]).toEqual([404, { error: 'ledger_not_found' }]);
      expect(await storedEntries()).toEqual(before);
    });
  });

  describe('DELETE /api/ledgers/:id/savings/entries/:entryId', () => {
    it('lets a member delete an entry the owner added, and keeps its row', async () => {
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, '2026-11-02', '100.00');
      const other = await storeEntry(goalId, '2026-11-03', '7.00');

      expect((await removeEntry(entryId, await authHeader(app, member, clock))).statusCode).toBe(204);
      expect(await listed()).toMatchObject([{ balanceEur: '7.00', addedEur: '7.00' }]);
      const goal = (await read(goalId)).json();
      expect(goal.balanceEur).toBe('7.00');
      expect(goal.entries.map((entry: { entryId: number }) => entry.entryId)).toEqual([other]);
      expect(await storedEntries()).toMatchObject([
        { entry_id: entryId, amount_eur: '100.00', deleted_at: clock },
        { entry_id: other, deleted_at: null },
      ]);
    });

    it("answers 404 for an unknown, a deleted, a deleted goal's and another ledger's entry", async () => {
      const deleted = await storeEntry(await storeGoal('Vacation'), '2026-10-01', '5.00', true);
      const orphan = await storeEntry(await storeGoal('Old', { deleted: true }), '2026-10-01', '0.00');
      const theirs = await storeEntry(await storeGoal('Theirs', { user: stranger }), '2026-10-01', '5.00');
      const before = await storedEntries();
      for (const entryId of [999_999, deleted, orphan, theirs]) {
        const res = await removeEntry(entryId);
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      }
      expect(await storedEntries()).toEqual(before);
      expect((await removeEntry('abc')).statusCode).toBe(400);
    });

    it('takes an ended month’s entry out of that month and every later one, and a restore puts it back', async () => {
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, '2026-10-01', '100.00');
      await storeExpense(goalId, '2026-10-05', '30.00');
      const url = `/api/ledgers/${owner.ledgerId}/summary?from=2026-10&to=2026-10`;
      const savedInOctober = async () =>
        (await app.inject({ method: 'GET', url, headers: auth })).json().totals.savedEur;
      const balances = async () =>
        (await everywhere(goalId)).lists.map(({ goals }) =>
          goals.map((goal: { balanceEur: string }) => goal.balanceEur),
        );
      const before = await everywhere(goalId);
      expect(await balances()).toEqual([['0.00'], ['70.00'], ['70.00'], ['70.00']]);
      expect(await savedInOctober()).toBe('70.00');

      const byMember = await authHeader(app, member, clock);
      expect((await removeEntry(entryId, byMember)).statusCode).toBe(204);
      expect(await balances()).toEqual([['0.00'], ['-30.00'], ['-30.00'], ['-30.00']]);
      expect((await read(goalId)).json()).toMatchObject({ balanceEur: '-30.00', entries: [] });
      expect(await savedInOctober()).toBe('-30.00');

      expect((await restoreEntry(entryId, byMember)).statusCode).toBe(200);
      expect(await everywhere(goalId)).toEqual(before);
      expect(await savedInOctober()).toBe('70.00');
    });

    it('waits for the deletion of its goal, and is then refused', async () => {
      // Worth €0.00, so the goal could be deleted with it.
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, '2026-11-02', '0.00');
      const before = await storedEntries();
      const res = await whileGoalIsDeleted(goalId, () => removeEntry(entryId));
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      expect(await storedEntries()).toEqual(before);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const entryId = await storeEntry(await storeGoal('Vacation'), '2026-11-02', '5.00');
      const before = await storedEntries();
      expect((await removeEntry(entryId, {})).statusCode).toBe(401);

      const outside = await removeEntry(entryId, await authHeader(app, stranger, clock));
      expect([outside.statusCode, outside.json()]).toEqual([404, { error: 'ledger_not_found' }]);
      expect(await storedEntries()).toEqual(before);
    });
  });

  describe('POST /api/ledgers/:id/savings/entries/:entryId/restore', () => {
    it('brings an entry another member deleted back exactly as it was, without asking for a rate', async () => {
      const goalId = await storeGoal('Vacation');
      await storeEntry(goalId, '2026-11-03', '7.00');
      const added = await add(goalId, { amount: '1000', currency: 'UAH', note: 'bonus' });
      const { entryId } = added.json();
      const everything = async () => [await listed(), (await read(goalId)).json(), await storedEntries()];
      const before = await everything();

      expect((await removeEntry(entryId)).statusCode).toBe(204);
      expect(await everything()).not.toEqual(before);
      await db.query('DELETE FROM exchange_rates');
      fetchRate = async () => {
        throw new Error('no rate should be asked for');
      };
      const res = await restoreEntry(entryId, await authHeader(app, member, clock));
      expect([res.statusCode, res.json()]).toEqual([200, added.json()]);
      expect(await everything()).toEqual(before);
    });

    it.each([
      ['5.00', '2026-11-02'],
      ['0.00', '2026-11-02'],
      ['5.00', '2026-10-31'], // in an ended month
    ])('brings back a goal deleted since, with its entry of €%s on %s', async (amount, date) => {
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, date, amount);
      const before = await listed();
      await storeGoal('Old', { deleted: true });

      expect((await removeEntry(entryId)).statusCode).toBe(204);
      expect((await remove(goalId)).statusCode).toBe(204);
      expect(await listed()).toEqual([]);
      expect((await restoreEntry(entryId)).statusCode).toBe(200);
      expect(await listed()).toEqual(before);
    });

    it("answers 404 for an unknown, a live and another ledger's entry", async () => {
      const live = await storeEntry(await storeGoal('Vacation'), '2026-10-01', '5.00');
      const theirs = await storeEntry(await storeGoal('Theirs', { user: stranger }), '2026-10-01', '5.00', true);
      const before = await storedEntries();
      for (const entryId of [999_999, live, theirs]) {
        const res = await restoreEntry(entryId);
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      }
      expect(await storedEntries()).toEqual(before);
      expect((await restoreEntry('abc')).statusCode).toBe(400);
    });

    it('waits for the deletion of its goal, and then brings it back', async () => {
      const goalId = await storeGoal('Vacation');
      const entryId = await storeEntry(goalId, '2026-11-02', '5.00', true);
      const res = await whileGoalIsDeleted(goalId, () => restoreEntry(entryId));
      expect(res.statusCode).toBe(200);
      expect(await listed()).toMatchObject([{ goalId, balanceEur: '5.00' }]);
    });

    it('answers 401 without a session and 404 to someone outside the ledger', async () => {
      const entryId = await storeEntry(await storeGoal('Vacation'), '2026-11-02', '5.00', true);
      const before = await storedEntries();
      expect((await restoreEntry(entryId, {})).statusCode).toBe(401);

      const outside = await restoreEntry(entryId, await authHeader(app, stranger, clock));
      expect([outside.statusCode, outside.json()]).toEqual([404, { error: 'ledger_not_found' }]);
      expect(await storedEntries()).toEqual(before);
    });
  });

  describe('expenses paid from a goal', () => {
    let car: number;
    let fun: number;

    const expense = (method: 'POST' | 'PUT' | 'DELETE', path: string, payload?: object) =>
      app.inject({ method, url: `/api/ledgers/${owner.ledgerId}/expenses${path}`, headers: auth, payload });
    const category = (method: 'POST' | 'DELETE', path = '') =>
      app.inject({
        method,
        url: `/api/ledgers/${owner.ledgerId}/categories/${car}/months/2026-11${path}`,
        headers: auth,
      });
    const tyres = (extra: object = {}) => ({
      categoryId: car,
      expenseDate: '2026-11-20',
      name: 'Tyres',
      amount: '300',
      currency: 'EUR',
      ...extra,
    });
    /** Every goal's balance in cents, and whether it's deleted. */
    const goals = async () => (await storedGoals()).map(({ cents, deleted }) => [cents, deleted]);

    /** A deleted goal at €0: €300 was added to it in October, and an expense of 2 November took it. */
    async function spentGoal(): Promise<{ goalId: number; expenseId: number }> {
      const goalId = await storeGoal('Tyres', { deleted: true });
      await storeEntry(goalId, '2026-10-01', '300.00');
      return { goalId, expenseId: await storeExpense(goalId, '2026-11-02', '300.00') };
    }

    beforeEach(async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT category_id FROM categories WHERE ledger_id = ? AND tech_name IN ('car', 'fun') ORDER BY tech_name",
        [owner.ledgerId],
      );
      [car, fun] = rows.map((row) => row.category_id as number) as [number, number];
    });

    it('moves the balance when their category is removed from a month and restored, and brings deleted goals back', async () => {
      const { expenseId } = await spentGoal();
      const other = await storeGoal('Cushion', { starting: '500.00' });
      await storeExpense(other, '2026-11-03', '100.00');
      await storeGoal('Old', { deleted: true });

      expect((await category('DELETE')).statusCode).toBe(204);
      expect(await goals()).toEqual([
        [30000, false],
        [50000, false],
        [0, true],
      ]);

      // Its category's Undo takes the €300 again. A goal emptied and deleted in between comes back below €0.
      await db.query('UPDATE savings_entries SET deleted_at = ?', [clock]);
      await db.query("UPDATE savings_goals SET deleted_at = ? WHERE name = 'Tyres'", [clock]);
      expect((await category('POST', '/restore')).statusCode).toBe(204);
      expect(await goals()).toEqual([
        [-30000, false],
        [40000, false],
        [0, true],
      ]);
      expect((await listed())[0]).toMatchObject({ balanceEur: '-300.00' });
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/api/ledgers/${owner.ledgerId}/expenses/${expenseId}`,
            headers: auth,
          })
        ).statusCode,
      ).toBe(200);
    });

    it('gives the money back when deleted and takes it again when restored, with a deleted goal back each time', async () => {
      const { goalId, expenseId } = await spentGoal();
      await storeGoal('Theirs', { user: stranger, deleted: true, starting: '5.00' });

      expect((await expense('DELETE', `/${expenseId}`)).statusCode).toBe(204);
      expect(await goals()).toEqual([
        [30000, false],
        [500, true],
      ]);

      await db.query('UPDATE savings_entries SET deleted_at = ?', [clock]);
      expect((await remove(goalId)).statusCode).toBe(204);
      expect((await expense('POST', `/${expenseId}/restore`)).statusCode).toBe(200);
      expect(await goals()).toEqual([
        [-30000, false],
        [500, true],
      ]);
    });

    it('waits for the deletion of its goal, and then brings it back', async () => {
      const { goalId, expenseId } = await spentGoal();
      await db.query('UPDATE savings_goals SET deleted_at = NULL');
      const res = await whileGoalIsDeleted(goalId, () => expense('DELETE', `/${expenseId}`));
      expect(res.statusCode).toBe(204);
      expect(await goals()).toEqual([[30000, false]]);
    });

    it('counts €300 as spent in its category and as used from its goal, which keeps €200', async () => {
      const goalId = await storeGoal('Tyres');
      await storeEntry(goalId, '2026-11-02', '500.00');
      const res = await expense('POST', '', tyres({ savingsGoalId: goalId }));
      expect([res.statusCode, res.json().savingsGoalId]).toEqual([201, goalId]);

      expect(await listed()).toMatchObject([{ balanceEur: '200.00', addedEur: '500.00', usedEur: '300.00' }]);
      expect((await list('?month=2026-12')).json().goals).toMatchObject([
        { balanceEur: '200.00', addedEur: '0.00', usedEur: '0.00' },
      ]);
      expect((await read(goalId)).json().balanceEur).toBe('200.00');
      const spent = await app.inject({
        method: 'GET',
        url: `/api/ledgers/${owner.ledgerId}/categories/${car}?month=2026-11`,
        headers: auth,
      });
      expect(spent.json().totalEur).toBe('300.00');

      // More than it holds is saved too.
      expect((await expense('POST', '', tyres({ amount: '200.01', savingsGoalId: goalId }))).statusCode).toBe(201);
      expect(await listed()).toMatchObject([{ balanceEur: '-0.01', usedEur: '500.01' }]);
    });

    it('keeps every goal right as an expense changes its amount, date, category and goal', async () => {
      const [first, second] = [await storeGoal('Tyres'), await storeGoal('Cushion', { starting: '1000.00' })];
      const { expenseId } = (await expense('POST', '', tyres())).json();
      const put = async (change: object) => {
        const res = await expense('PUT', `/${expenseId}`, tyres(change));
        expect(res.statusCode).toBe(200);
        return [res.json().savingsGoalId, (await goals()).map(([cents]) => cents)];
      };
      expect(await put({ savingsGoalId: first })).toEqual([first, [-30000, 100000]]);
      expect(await put({ amount: '100' })).toEqual([first, [-10000, 100000]]);
      expect(await put({ expenseDate: '2026-11-21', categoryId: fun })).toEqual([first, [-30000, 100000]]);
      expect(await put({ savingsGoalId: second })).toEqual([second, [0, 70000]]);
      expect(await put({ savingsGoalId: null })).toEqual([null, [0, 100000]]);
      expect(await put({})).toEqual([null, [0, 100000]]);
    });

    it('refuses an unknown, a deleted and another ledger’s goal, asking for no rate, and a malformed one', async () => {
      const live = await storeGoal('Cushion');
      const deleted = await storeGoal('Old', { deleted: true });
      const theirs = await storeGoal('Theirs', { user: stranger });
      const expenseId = await storeExpense(live, '2026-11-02', '5.00');
      fetchRate = async () => {
        throw new Error('no rate should be asked for');
      };
      for (const savingsGoalId of [999_999, deleted, theirs]) {
        for (const res of [
          await expense('POST', '', tyres({ savingsGoalId })),
          await expense('PUT', `/${expenseId}`, tyres({ savingsGoalId })),
        ]) {
          expect([res.statusCode, res.json()]).toEqual([400, { error: 'unknown_goal' }]);
        }
      }
      for (const savingsGoalId of ['1', 0, 1.5]) {
        for (const res of [
          await expense('POST', '', tyres({ savingsGoalId })),
          await expense('PUT', `/${expenseId}`, tyres({ savingsGoalId })),
        ]) {
          expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
        }
      }
      expect((await goals()).map(([cents]) => cents)).toEqual([-500, 0, 0]);
    });

    it('can still change when its goal was deleted, which stays deleted at €0 and comes back at any other balance', async () => {
      const { goalId, expenseId } = await spentGoal();
      const put = async (change: object) => {
        const res = await expense('PUT', `/${expenseId}`, tyres({ savingsGoalId: goalId, ...change }));
        return [res.statusCode, res.json().savingsGoalId, ...(await goals())];
      };
      expect(await put({ name: 'Winter tyres' })).toEqual([200, goalId, [0, true]]);
      expect(await put({ amount: '260' })).toEqual([200, goalId, [4000, false]]);

      await db.query('UPDATE savings_goals SET deleted_at = ?', [clock]);
      expect(await put({ savingsGoalId: null })).toEqual([200, null, [30000, false]]);
    });

    it('answers unknown_goal when the goal is deleted while the rate is being fetched', async () => {
      const goalId = await storeGoal('Tyres');
      const { expenseId } = (await expense('POST', '', tyres())).json();
      fetchRate = async () => {
        expect((await remove(goalId)).statusCode).toBe(204);
        return 50.483;
      };
      for (const send of [
        () => expense('POST', '', tyres({ expenseDate: '2026-11-19', savingsGoalId: goalId })),
        () => expense('PUT', `/${expenseId}`, tyres({ expenseDate: '2026-11-18', savingsGoalId: goalId })),
      ]) {
        const res = await send();
        expect([res.statusCode, res.json()]).toEqual([400, { error: 'unknown_goal' }]);
        expect(await goals()).toEqual([[0, true]]);
        await db.query('UPDATE savings_goals SET deleted_at = NULL');
      }
    });

    it.each([
      ['a new expense is refused', 'POST', 400, [0, true]],
      ['a smaller one brings it back', 'PUT', 200, [4000, false]],
    ] as const)('waits for the deletion of its goal: %s', async (_, method, status, after) => {
      const { goalId, expenseId } = await spentGoal();
      await db.query('UPDATE savings_goals SET deleted_at = NULL');
      const body = tyres({ amount: '260', savingsGoalId: goalId });
      const res = await whileGoalIsDeleted(goalId, () =>
        expense(method, method === 'POST' ? '' : `/${expenseId}`, body),
      );
      expect(res.statusCode).toBe(status);
      expect(await goals()).toEqual([after]);
    });

    it('keeps the goal another member gave it while the rate was being fetched, when it says nothing of one', async () => {
      const goalId = await storeGoal('Tyres');
      const { expenseId } = (await expense('POST', '', tyres())).json();
      fetchRate = async () => {
        await db.query('UPDATE expenses SET savings_goal_id = ?', [goalId]);
        return 50.483;
      };
      const res = await expense('PUT', `/${expenseId}`, tyres({ expenseDate: '2026-11-19' }));
      expect([res.statusCode, res.json().savingsGoalId]).toEqual([200, goalId]);
    });

    it('lists a deleted goal apart, only in the months it held or moved money', async () => {
      const goalId = await storeGoal('Tyres', { deleted: true });
      await storeEntry(goalId, '2026-08-10', '300.00');
      await storeExpense(goalId, '2026-10-02', '300.00');
      // Worth €0.00, but the expense form still has to name its goal.
      await storeExpense(await storeGoal('Pantry', { deleted: true }), '2026-10-03', '0.00');
      const live = await storeGoal('Cushion');
      const figures = async (month: string) => {
        const { goals: shown, deletedGoals } = (await list(`?month=${month}`)).json();
        expect(shown.map((goal: { goalId: number }) => goal.goalId)).toEqual([live]);
        return deletedGoals.map((goal: Record<string, string>) => [goal.balanceEur, goal.addedEur, goal.usedEur]);
      };
      expect(await figures('2026-07')).toEqual([]);
      expect(await figures('2026-08')).toEqual([['300.00', '300.00', '0.00']]);
      expect(await figures('2026-09')).toEqual([['300.00', '0.00', '0.00']]);
      expect(await figures('2026-10')).toEqual([
        ['0.00', '0.00', '300.00'],
        ['0.00', '0.00', '0.00'],
      ]);
      expect(await figures('2026-11')).toEqual([]);
      expect((await list('?month=2026-10')).json().deletedGoals[0]).toEqual({
        goalId,
        name: 'Tyres',
        icon: null,
        startingEur: '0.00',
        balanceEur: '0.00',
        addedEur: '0.00',
        usedEur: '300.00',
      });
    });

    it("are listed on the goal's page, newest first, with the category's name in their month", async () => {
      const goalId = await storeGoal('Tyres');
      const october = await storeExpense(goalId, '2026-10-05', '10.00');
      await storeExpense(goalId, '2026-11-03', '900.00', true);
      await storeExpense(await storeGoal('Cushion'), '2026-11-04', '800.00');
      await db.query(
        "UPDATE category_months SET display_name = 'Garage' WHERE category_id = ? AND list_month = '2026-11-01'",
        [car],
      );
      const november = (await expense('POST', '', tyres({ savingsGoalId: goalId }))).json().expenseId;

      expect((await read(goalId)).json()).toMatchObject({ balanceEur: '-310.00', entries: [] });
      const common = { name: 'Tyres', categoryId: car, enteredCurrency: 'EUR' };
      expect((await read(goalId)).json().expenses).toEqual([
        {
          ...common,
          expenseId: november,
          expenseDate: '2026-11-20',
          categoryName: 'Garage',
          amountEur: '300.00',
          amountUah: '15144.90',
        },
        {
          ...common,
          expenseId: october,
          expenseDate: '2026-10-05',
          categoryName: 'car',
          amountEur: '10.00',
          amountUah: '0.00',
        },
      ]);
    });

    describe('deleted with its money', () => {
      /** A goal deleted with €200 in it: €500 was added in October, and an expense of 2 November took €300. */
      async function goneGoal(): Promise<{ goalId: number; expenseId: number }> {
        const goalId = await storeGoal('Trip', { deleted: true, withMoney: true });
        await storeEntry(goalId, '2026-10-01', '500.00');
        return { goalId, expenseId: await storeExpense(goalId, '2026-11-02', '300.00') };
      }
      const storedLink = async (expenseId: number): Promise<number | null> => {
        const [rows] = await db.query<RowDataPacket[]>('SELECT savings_goal_id FROM expenses WHERE expense_id = ?', [
          expenseId,
        ]);
        return rows[0]!.savings_goal_id;
      };
      const isDeleted = async (goalId: number) => (await storedGoals()).find((goal) => goal.goalId === goalId)!.deleted;

      it('counts in no month, while one deleted at €0 still does', async () => {
        const gone = await storeGoal('Trip', { deleted: true, withMoney: true, starting: '40.00' });
        await storeEntry(gone, '2026-10-01', '500.00');
        await storeExpense(gone, '2026-10-02', '100.00');
        const { goalId: spent } = await spentGoal();
        const saved = async (from: string, to: string) => {
          const url = `/api/ledgers/${owner.ledgerId}/summary?from=${from}&to=${to}`;
          const summary = (await app.inject({ method: 'GET', url, headers: auth })).json();
          const ids = summary.deletedGoals.map((goal: { goalId: number }) => goal.goalId);
          return [summary.totals.savedEur, summary.goals, ids];
        };

        expect((await list('?month=2026-10')).json()).toMatchObject({
          goals: [],
          deletedGoals: [{ goalId: spent, balanceEur: '300.00' }],
        });
        expect((await list('?month=2026-11')).json()).toMatchObject({
          goals: [],
          deletedGoals: [{ goalId: spent, balanceEur: '0.00' }],
        });
        expect(await saved('2026-10', '2026-10')).toEqual(['300.00', [], [spent]]);
        expect(await saved('2026-11', '2026-11')).toEqual(['-300.00', [], [spent]]);
        expect(await saved('2026-10', '2026-11')).toEqual(['0.00', [], [spent]]);
      });

      it('leaves its expense as it was, naming no goal', async () => {
        const { expenseId } = await goneGoal();
        const same = {
          expenseId,
          categoryId: car,
          expenseDate: '2026-11-02',
          amountEur: '300.00',
          savingsGoalId: null,
        };
        const url = `/api/ledgers/${owner.ledgerId}/expenses`;
        const alone = await app.inject({ method: 'GET', url: `${url}/${expenseId}`, headers: auth });
        expect(alone.json()).toMatchObject(same);
        const month = await app.inject({ method: 'GET', url: `${url}?month=2026-11`, headers: auth });
        expect(month.json().expenses).toMatchObject([same]);
      });

      it('stays deleted whatever happens to its expense, which keeps its hidden link', async () => {
        const { goalId, expenseId } = await goneGoal();
        const changes: Array<[number, () => ReturnType<typeof expense>]> = [
          [200, () => expense('PUT', `/${expenseId}`, tyres({ amount: '260' }))],
          [204, () => expense('DELETE', `/${expenseId}`)],
          [200, () => expense('POST', `/${expenseId}/restore`)],
          [204, () => category('DELETE')],
          [204, () => category('POST', '/restore')],
        ];
        for (const [status, change] of changes) {
          const res = await change();
          expect(res.statusCode).toBe(status);
          if (status === 200) expect(res.json().savingsGoalId).toBeNull();
          expect([await isDeleted(goalId), await storedLink(expenseId)]).toEqual([true, goalId]);
        }
      });

      it('can’t be named by an edit, and one naming none clears the link for good', async () => {
        const { goalId, expenseId } = await goneGoal();
        const named = await expense('PUT', `/${expenseId}`, tyres({ savingsGoalId: goalId }));
        expect([named.statusCode, named.json()]).toEqual([400, { error: 'unknown_goal' }]);
        expect(await storedLink(expenseId)).toBe(goalId);

        expect((await expense('PUT', `/${expenseId}`, tyres({ savingsGoalId: null }))).statusCode).toBe(200);
        expect([await isDeleted(goalId), await storedLink(expenseId)]).toEqual([true, null]);
      });

      it('does not come back with an entry deleted before it', async () => {
        const { goalId } = await goneGoal();
        const entryId = await storeEntry(goalId, '2026-11-03', '5.00', true);
        const before = await storedEntries();
        const res = await restoreEntry(entryId);
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
        expect(await storedEntries()).toEqual(before);
        expect(await isDeleted(goalId)).toBe(true);
      });

      it('does not come back when its expense’s deletion waited for its own', async () => {
        const { goalId, expenseId } = await goneGoal();
        await db.query('UPDATE savings_goals SET deleted_at = NULL, deleted_with_money = 0');
        const res = await whileGoalIsDeleted(goalId, () => expense('DELETE', `/${expenseId}`), true);
        expect(res.statusCode).toBe(204);
        expect(await isDeleted(goalId)).toBe(true);
      });

      it('is listed again once it is live, even with the flag left set by an older release', async () => {
        const goalId = await storeGoal('Trip', { withMoney: true, starting: '5.00' });
        expect(await listed()).toMatchObject([{ goalId, balanceEur: '5.00' }]);
      });
    });
  });
});

import type { FastifyInstance } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createDb, type Db } from '../src/db.js';
import { addMember } from '../src/ledgers/members.js';
import {
  authHeader,
  badMonthReply,
  clearData,
  makeUser,
  resetSchema,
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

  async function storeGoal(name: string, { starting = '0.00', deleted = false, user = owner } = {}): Promise<number> {
    const [res] = await db.query<ResultSetHeader>(
      'INSERT INTO savings_goals (ledger_id, name, icon, starting_eur, deleted_at) VALUES (?, ?, ?, ?, ?)',
      [user.ledgerId, name, null, starting, deleted ? clock : null],
    );
    return res.insertId;
  }

  async function storeEntry(goalId: number, date: string, amount: string, deleted = false): Promise<number> {
    const [res] = await db.query<ResultSetHeader>(
      `INSERT INTO savings_entries (goal_id, entry_date, amount_eur, amount_uah, eur_uah_rate, entered_currency,
                                    created_by, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [goalId, date, amount, '0.00', '50.0000', 'EUR', owner.userId, deleted ? clock : null],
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

  const read = (goalId: number | string, headers: Record<string, string> = auth) =>
    app.inject({ method: 'GET', url: `/api/ledgers/${owner.ledgerId}/savings/goals/${goalId}`, headers });

  /** The owner's goals as November lists them. */
  const listed = async () => (await list('?month=2026-11')).json().goals;

  /** A goal's fields no route may take, by what is wrong with each. */
  const BAD_FIELDS: Array<[string, Record<string, unknown>]> = [
    ['a blank name', { name: '   ' }],
    ['a name of 41 characters', { name: 'x'.repeat(41) }],
    ['an unknown icon', { icon: 'not-an-icon' }],
    ['a negative starting amount', { starting: '-1' }],
    ['three decimals', { starting: '1.005' }],
    ['a number for the starting amount', { starting: 5 }],
  ];

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
    app = await buildApp({ config, db, now: () => clock, fetchRate: async () => 50.483 });
  });

  beforeEach(async () => {
    await clearData(db);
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
          },
          {
            goalId: cushion,
            name: 'Cushion',
            icon: null,
            startingEur: '20.00',
            balanceEur: '20.00',
            addedEur: '0.00',
          },
        ],
      });
      expect(await figures('2026-09')).toEqual(goals('0.00', '0.00'));
      expect(await figures('2026-10')).toEqual(goals('150.00', '150.00'));
      expect(await figures('2026-11')).toEqual(goals('157.00', '7.00'));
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
      expect((await list('?month=2026-11')).json()).toEqual({ goals: [] });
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
        goals: [{ ...goal, goalId: res.json().goalId, balanceEur: '500.50', addedEur: '0.00' }],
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
      expect((await list('?month=2026-11')).json()).toEqual({ goals: [] });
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
        { goalId, name: 'Holiday', icon: 'heart', startingEur: '50.50', balanceEur: '150.50', addedEur: '0.00' },
      ]);
    });

    it('leaves the fields it is not given as they are, and null clears the icon', async () => {
      const goalId = await storeGoal('Vacation', { starting: '20.00' });
      const stored = { goalId, balanceEur: '20.00', addedEur: '0.00', startingEur: '20.00' };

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
        const res = await remove(goalId);
        expect(res.statusCode).toBe(404);
        expect(res.json()).toEqual({ error: 'not_found' });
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
});

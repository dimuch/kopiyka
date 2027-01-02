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
  insertGoal,
  insertSavingsEntry,
  offlineRates,
  makeUser,
  resetSchema,
  storeMonthList,
  TEST_DB_URL,
  testConfig,
  testDbReachable,
  type TestUser,
} from './helpers.js';

describe.skipIf(!(await testDbReachable()))('categories API (MySQL)', () => {
  const config = testConfig();
  const clock = new Date('2026-10-06T10:00:00Z');
  let now = clock;
  let db: Db;
  let app: FastifyInstance;
  let owner: TestUser;
  let auth: { authorization: string };

  const get = (ledgerId: number, headers: Record<string, string> = auth) =>
    app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/categories?month=2026-10`, headers });

  const listOf = async (month: string) => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    return res.json().categories.map((c: { techName: string }) => c.techName) as string[];
  };

  const one = (categoryId: number | string, headers: Record<string, string> = auth, ledgerId = owner.ledgerId) =>
    app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/categories/${categoryId}`, headers });

  const removeFrom = (
    categoryId: number | string,
    headers: Record<string, string> = auth,
    ledgerId = owner.ledgerId,
    month = '2026-10',
  ) =>
    app.inject({ method: 'DELETE', url: `/api/ledgers/${ledgerId}/categories/${categoryId}/months/${month}`, headers });

  const restoreTo = (
    categoryId: number | string,
    headers: Record<string, string> = auth,
    ledgerId = owner.ledgerId,
    month = '2026-10',
  ) =>
    app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/categories/${categoryId}/months/${month}/restore`,
      headers,
    });

  const copy = (month: string, headers: Record<string, string> = auth, ledgerId = owner.ledgerId) =>
    app.inject({ method: 'POST', url: `/api/ledgers/${ledgerId}/months/${month}/copy`, headers });

  const edit = (
    categoryId: number | string,
    headers: Record<string, string> = auth,
    ledgerId = owner.ledgerId,
    month = '2026-10',
    payload: Record<string, unknown> = { name: 'food out', amount: '120.50' },
  ) =>
    app.inject({
      method: 'PATCH',
      url: `/api/ledgers/${ledgerId}/categories/${categoryId}/months/${month}`,
      payload,
      headers,
    });

  const rename = (
    categoryId: number | string,
    headers: Record<string, string> = auth,
    ledgerId = owner.ledgerId,
    month = '2026-10',
    name: unknown = 'food out',
  ) => edit(categoryId, headers, ledgerId, month, { name });

  const plan = (
    categoryId: number | string,
    headers: Record<string, string> = auth,
    ledgerId = owner.ledgerId,
    month = '2026-10',
    amount: unknown = '120.50',
  ) => edit(categoryId, headers, ledgerId, month, { amount });

  /** A category's name and planned amount in a month. */
  const fieldsIn = async (categoryId: number, month = '2026-10') => {
    const { displayName, plannedEur } = (await one(`${categoryId}?month=${month}`)).json();
    return { displayName, plannedEur };
  };

  const add = (
    headers: Record<string, string> = auth,
    ledgerId = owner.ledgerId,
    month = '2026-10',
    name: unknown = 'pets',
    amount?: unknown,
  ) =>
    app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/months/${month}/categories`,
      payload: { name, amount },
      headers,
    });

  /** A category's stored icon (brief 114). */
  async function storedIcon(categoryId: number): Promise<string | null> {
    const [[row]] = await db.query<RowDataPacket[]>('SELECT icon FROM categories WHERE category_id = ?', [categoryId]);
    return row!.icon;
  }

  /** How many categories the ledger has, deleted ones included. */
  async function categoryCount(ledgerId = owner.ledgerId): Promise<number> {
    const [[row]] = await db.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM categories WHERE ledger_id = ?', [
      ledgerId,
    ]);
    return Number(row!.n);
  }

  const expense = (method: 'GET' | 'DELETE' | 'POST', expenseId: number, path = '') =>
    app.inject({ method, url: `/api/ledgers/${owner.ledgerId}/expenses/${expenseId}${path}`, headers: auth });

  /** Stores a month's income item with raw SQL, as the owner (brief 060's rule sums it). Returns its id. */
  async function storeIncome(month: string, amount: string): Promise<number> {
    const [res] = await db.query<ResultSetHeader>(
      'INSERT INTO income_items (ledger_id, income_month, title, amount_eur, created_by) VALUES (?, ?, ?, ?, ?)',
      [owner.ledgerId, `${month}-01`, 'Salary', amount, owner.userId],
    );
    return res.insertId;
  }

  async function idOf(techName: string, ledgerId = owner.ledgerId): Promise<number> {
    const [rows] = await db.query<RowDataPacket[]>(
      'SELECT category_id FROM categories WHERE ledger_id = ? AND tech_name = ?',
      [ledgerId, techName],
    );
    return rows[0]!.category_id;
  }

  /** An expense with fixed created_at/updated_at, so a write that bumps updated_at shows up. Returns its id. */
  async function addSpend(techName: string, expenseDate: string, amountEur: string, deletedAt: Date | null = null) {
    const [res] = await db.query<ResultSetHeader>(
      `INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by, created_at, updated_at, deleted_at)
       VALUES (?, ?, 'spend', ?, ?, ?, ?, ?)`,
      [await idOf(techName), expenseDate, amountEur, owner.userId, clock, clock, deletedAt],
    );
    return res.insertId;
  }

  async function addExpense(techName: string, createdAt: string): Promise<void> {
    await db.query(
      `INSERT INTO expenses (category_id, expense_date, amount_eur, created_by, created_at)
       SELECT category_id, '2026-10-01', 10, ?, ? FROM categories WHERE ledger_id = ? AND tech_name = ?`,
      [owner.userId, new Date(createdAt), owner.ledgerId, techName],
    );
  }

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
    app = await buildApp({ config, db, now: () => now, fetchRate: offlineRates });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
  });

  beforeEach(async () => {
    now = clock;
    await clearData(db);
    owner = await makeUser(db, config, 'ivanka');
    auth = await authHeader(app, owner, clock);
  });

  it('lists the 15 seeded categories in their default order', async () => {
    const res = await get(owner.ledgerId);
    expect(res.statusCode).toBe(200);
    const { categories, quickCategoryIds } = res.json();
    expect(categories).toHaveLength(15);
    expect(categories[0]).toMatchObject({ techName: 'rent', displayName: 'rent' });
    expect(categories[7]).toMatchObject({ techName: 'eating_out', displayName: 'eating out' });
    expect(quickCategoryIds).toEqual(categories.slice(0, 5).map((c: { categoryId: number }) => c.categoryId));
  });

  it('lists every seeded category with no icon', async () => {
    const { categories } = (await get(owner.ledgerId)).json();
    expect(categories.map((c: { icon: string | null }) => c.icon)).toEqual(Array(15).fill(null));
  });

  it("gives a category's icon in the list and on its own, to every member", async () => {
    const rent = await idOf('rent');
    await db.query("UPDATE categories SET icon = 'dog' WHERE category_id = ?", [rent]);
    const member = await makeUser(db, config, 'olena');
    await addMember(db, owner.ledgerId, member.userId);
    const memberAuth = await authHeader(app, member, clock);

    for (const headers of [auth, memberAuth]) {
      const { categories } = (await get(owner.ledgerId, headers)).json();
      const iconOf = (id: number) => categories.find((c: { categoryId: number }) => c.categoryId === id).icon;
      expect(iconOf(rent)).toBe('dog');
      expect(iconOf(await idOf('groceries'))).toBeNull();
      expect((await one(`${rent}?month=2026-10`, headers)).json().icon).toBe('dog');
    }
  });

  it('keeps the quick row to the first five, whatever was spent last', async () => {
    // Brief 099: both are newer than anything else and outside the first five, so the old most-recent rule put them
    // first.
    await addExpense('gym', '2026-10-02T09:00:00Z');
    await addExpense('car', '2026-10-04T09:00:00Z');

    const { categories, quickCategoryIds } = (await get(owner.ledgerId)).json();
    const idOf = (t: string) => categories.find((c: { techName: string }) => c.techName === t).categoryId;
    expect(quickCategoryIds).toEqual(['rent', 'groceries', 'education', 'personal', 'parking'].map(idOf));
  });

  it('leaves deleted categories out of the list and the quick row', async () => {
    // Without the filter, rent would lead the quick row.
    await db.query("UPDATE categories SET deleted_at = ? WHERE ledger_id = ? AND tech_name = 'rent'", [
      clock,
      owner.ledgerId,
    ]);
    const { categories, quickCategoryIds } = (await get(owner.ledgerId)).json();
    expect(categories).toHaveLength(14);
    expect(categories.map((c: { techName: string }) => c.techName)).not.toContain('rent');
    expect(quickCategoryIds).toEqual(categories.slice(0, 5).map((c: { categoryId: number }) => c.categoryId));
  });

  it('needs a session', async () => {
    expect((await get(owner.ledgerId, {})).statusCode).toBe(401);
  });

  it("answers 404 for someone else's ledger", async () => {
    const other = await makeUser(db, config, 'stranger');
    expect((await get(other.ledgerId)).statusCode).toBe(404);
    expect((await get(999_999)).statusCode).toBe(404);
  });

  it('rejects a non-numeric ledger id', async () => {
    expect((await get('abc' as unknown as number)).statusCode).toBe(400);
  });

  it('gives each category its planned amount for the month, €0 without one', async () => {
    const rent = await idOf('rent');
    await db.query(
      "INSERT INTO category_budgets (category_id, budget_month, planned_eur) VALUES (?, '2026-10-01', 120.50), (?, '2026-09-01', 99)",
      [rent, rent],
    );
    const planned = async (month: string) =>
      (
        await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
          headers: auth,
        })
      ).json().categories as Array<{ techName: string; plannedEur: string }>;

    const october = await planned('2026-10');
    expect(october.find((c) => c.techName === 'rent')?.plannedEur).toBe('120.50');
    expect(october.filter((c) => c.techName !== 'rent').map((c) => c.plannedEur)).toEqual(Array(14).fill('0.00'));
    expect((await planned('2026-09')).find((c) => c.techName === 'rent')?.plannedEur).toBe('99.00');
    expect((await one(`${rent}?month=2026-10`)).json()).toMatchObject({ plannedEur: '120.50', expenseCount: 0 });
    expect((await one(`${rent}?month=2026-12`)).json()).toMatchObject({ plannedEur: '0.00', inMonth: false });
  });

  /** techName → displayName in a month's list. */
  const namesIn = async (month: string) =>
    Object.fromEntries(
      (
        (
          await app.inject({
            method: 'GET',
            url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
            headers: auth,
          })
        ).json().categories as Array<{ techName: string; displayName: string }>
      ).map((c) => [c.techName, c.displayName]),
    );
  const nameMonth = (techName: string, month: string, name: string) =>
    db.query(
      `UPDATE category_months m JOIN categories c ON c.category_id = m.category_id
          SET m.display_name = ? WHERE c.ledger_id = ? AND c.tech_name = ? AND m.list_month = ?`,
      [name, owner.ledgerId, techName, `${month}-01`],
    );

  describe('month lists', () => {
    it('names each category as its month does', async () => {
      await nameMonth('eating_out', '2026-10', 'food out');
      const eatingOut = await idOf('eating_out');

      expect((await namesIn('2026-10')).eating_out).toBe('food out');
      expect((await namesIn('2026-09')).eating_out).toBe('eating out');
      expect((await one(`${eatingOut}?month=2026-10`)).json()).toMatchObject({
        displayName: 'food out',
        techName: 'eating_out',
      });
      expect((await one(`${eatingOut}?month=2026-09`)).json()).toMatchObject({ displayName: 'eating out' });
      // No row there: the latest earlier month names it, or the category itself before its first row.
      expect((await one(`${eatingOut}?month=2026-12`)).json()).toMatchObject({ displayName: 'food out' });
      expect((await one(`${eatingOut}?month=2026-08`)).json()).toMatchObject({ displayName: 'eating out' });

      expect((await removeFrom(eatingOut)).statusCode).toBe(204);
      expect((await one(`${eatingOut}?month=2026-10`)).json()).toMatchObject({
        displayName: 'food out',
        inMonth: false,
      });
    });

    it("reads a row written without a name, as code from before 037 writes it, as its category's name", async () => {
      await nameMonth('eating_out', '2026-10', 'food out');
      await db.query(
        `INSERT INTO category_months (category_id, list_month)
         SELECT category_id, '2026-11-01' FROM categories WHERE ledger_id = ?`,
        [owner.ledgerId],
      );
      const november = await namesIn('2026-11');
      expect(Object.values(november)).not.toContain('');
      expect(november.eating_out).toBe('eating out');
      expect(november.sviat).toBe('Sviat');
      expect((await one(`${await idOf('eating_out')}?month=2026-11`)).json()).toMatchObject({
        displayName: 'eating out',
      });
    });

    it("lists exactly the month's own list", async () => {
      await storeMonthList(db, owner.ledgerId, '2026-10', ['eating_out']);

      const october = await listOf('2026-10');
      expect(october).toHaveLength(14);
      expect(october).not.toContain('eating_out');
      expect(await listOf('2026-09')).toHaveLength(15);
      for (const month of ['2026-11', '2000-01', '1999-12']) {
        const before = await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
          headers: auth,
        });
        expect(before.json()).toEqual({ categories: [], quickCategoryIds: [] });
      }
    });

    it('leaves a removed row out of its own month only', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      await db.query("UPDATE category_months SET deleted_at = ? WHERE category_id = ? AND list_month = '2026-11-01'", [
        clock,
        await idOf('gym'),
      ]);

      const november = await listOf('2026-11');
      expect(november).toHaveLength(14);
      expect(november).not.toContain('gym');
      expect(november).toContain('eating_out');
      expect(await listOf('2026-12')).toEqual([]);
      expect(await listOf('2026-10')).toContain('gym');
    });

    it('requires a month', async () => {
      for (const query of ['', '?month=']) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories${query}`,
          headers: auth,
        });
        expect([res.statusCode, res.json()], query).toMatchObject([400, { error: 'invalid_request' }]);
      }
    });

    it('rejects a malformed month', async () => {
      for (const month of ['2026-13', '2026-1']) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
          headers: auth,
        });
        expect(res.statusCode).toBe(400);
        expect(res.json()).toMatchObject({ error: 'invalid_request' });
      }
    });
  });

  describe('one category', () => {
    it('requires a month', async () => {
      for (const query of ['', '?month=']) {
        const res = await one(`${await idOf('groceries')}${query}`);
        expect([res.statusCode, res.json()], query).toMatchObject([400, { error: 'invalid_request' }]);
      }
    });

    it("counts only one month's expenses with ?month=", async () => {
      await addSpend('groceries', '2026-09-15', '12.50');
      await addSpend('groceries', '2026-10-01', '1222.00');
      await addSpend('groceries', '2026-10-02', '5.00', clock);
      await addSpend('car', '2026-10-01', '99.00');
      const inMonth = async (techName: string, month: string) =>
        (await one(`${await idOf(techName)}?month=${month}`)).json();

      expect(await inMonth('groceries', '2026-10')).toMatchObject({
        expenseCount: 1,
        totalEur: '1222.00',
        inMonth: true,
      });
      expect(await inMonth('groceries', '2026-09')).toMatchObject({ expenseCount: 1, totalEur: '12.50' });
      expect(await inMonth('gym', '2026-10')).toMatchObject({ expenseCount: 0, totalEur: '0.00' });

      // Not in that month's list, or the month has none: named, with nothing counted.
      await storeMonthList(db, owner.ledgerId, '2026-11', ['groceries']);
      for (const month of ['2026-11', '2026-12']) {
        expect(await inMonth('groceries', month), month).toMatchObject({
          techName: 'groceries',
          expenseCount: 0,
          totalEur: '0.00',
          inMonth: false,
        });
      }
      expect(await inMonth('groceries', '2026-13')).toMatchObject({ error: 'invalid_request' });
    });

    it('answers 404 for an unknown, foreign or deleted category', async () => {
      const stranger = await makeUser(db, config, 'stranger');
      await db.query('UPDATE categories SET deleted_at = ? WHERE category_id = ?', [clock, await idOf('groceries')]);
      for (const id of [999_999, await idOf('rent', stranger.ledgerId), await idOf('groceries')]) {
        expect((await one(`${id}?month=2026-10`)).json(), String(id)).toEqual({ error: 'not_found' });
      }
    });
  });

  it('no longer sets a name or an amount on its own routes', async () => {
    const rent = await idOf('rent');
    for (const [path, payload] of [
      ['name', { name: 'home' }],
      ['planned', { amount: '10' }],
    ] as const) {
      const url = `/api/ledgers/${owner.ledgerId}/categories/${rent}/months/2026-10/${path}`;
      const res = await app.inject({ method: 'PUT', url, payload, headers: auth });
      expect([res.statusCode, res.json()], path).toEqual([404, { error: 'not_found' }]);
    }
    expect(await fieldsIn(rent)).toEqual({ displayName: 'rent', plannedEur: '0.00' });
  });

  it('no longer deletes or restores a category in every month', async () => {
    const eatingOut = await idOf('eating_out');
    const lunch = await addSpend('eating_out', '2026-10-01', '20.00');
    for (const method of ['DELETE', 'POST'] as const) {
      const url = `/api/ledgers/${owner.ledgerId}/categories/${eatingOut}${method === 'POST' ? '/restore' : ''}`;
      const res = await app.inject({ method, url, headers: auth });
      expect([res.statusCode, res.json()], method).toEqual([404, { error: 'not_found' }]);
    }
    expect(await listOf('2026-10')).toContain('eating_out');
    expect((await expense('GET', lunch)).statusCode).toBe(200);
  });

  describe('remove from a month', () => {
    const monthRows = async () => {
      const [rows] = await db.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM category_months');
      return Number(rows[0]!.n);
    };
    const expenseIds = async (month: string) =>
      (
        await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/expenses?month=${month}`,
          headers: auth,
        })
      ).json().expenses as Array<{ expenseId: number; amountEur: string }>;

    it('removes it and its expenses from that month only', async () => {
      now = new Date('2026-10-31T10:00:00Z'); // so an expense can be dated 1 November
      auth = await authHeader(app, owner, now);
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      const sep = await addSpend('eating_out', '2026-09-15', '12.50');
      const oct1 = await addSpend('eating_out', '2026-10-01', '20.00');
      const oct2 = await addSpend('eating_out', '2026-10-02', '30.00');
      const nov = await addSpend('eating_out', '2026-11-01', '7.00');
      const car = await addSpend('car', '2026-10-03', '40.00');
      const eatingOut = await idOf('eating_out');

      expect((await removeFrom(eatingOut)).statusCode).toBe(204);

      for (const [month, n] of [
        ['2026-09', 15],
        ['2026-10', 14],
        ['2026-11', 15],
        ['2026-12', 0],
      ] as const) {
        expect(await listOf(month), month).toHaveLength(n);
      }
      expect(await listOf('2026-10')).not.toContain('eating_out');

      const october = await expenseIds('2026-10');
      expect(october.map((e) => e.expenseId)).toEqual([car]);
      expect(october.reduce((sum, e) => sum + Number(e.amountEur), 0).toFixed(2)).toBe('40.00');
      expect((await expenseIds('2026-09')).map((e) => e.expenseId)).toEqual([sep]);
      expect((await expenseIds('2026-11')).map((e) => e.expenseId)).toEqual([nov]);
      expect((await one(`${eatingOut}?month=2026-09`)).json()).toMatchObject({ expenseCount: 1, totalEur: '12.50' });
      expect((await one(`${eatingOut}?month=2026-11`)).json()).toMatchObject({ expenseCount: 1, totalEur: '7.00' });
      // What the app reads after a Remove.
      expect((await one(`${eatingOut}?month=2026-10`)).json()).toMatchObject({
        inMonth: false,
        expenseCount: 0,
        totalEur: '0.00',
      });

      const [stamps] = await db.query<RowDataPacket[]>(
        'SELECT expense_id, deleted_at FROM expenses WHERE category_id = ? ORDER BY expense_id',
        [eatingOut],
      );
      expect(stamps.map((r) => [r.expense_id, r.deleted_at])).toEqual([
        [sep, null],
        [oct1, now],
        [oct2, now],
        [nov, null],
      ]);
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT DATE_FORMAT(list_month, '%Y-%m') AS month, deleted_at FROM category_months
          WHERE category_id = ? ORDER BY list_month`,
        [eatingOut],
      );
      expect(rows.map((r) => [r.month, r.deleted_at])).toEqual([
        ['2026-09', null],
        ['2026-10', now],
        ['2026-11', null],
      ]);
    });

    it("leaves the other months' lists as they are", async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      await storeMonthList(db, owner.ledgerId, '2026-12', []);
      expect((await removeFrom(await idOf('gym'), auth, owner.ledgerId, '2026-12')).statusCode).toBe(204);
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);

      const december = await listOf('2026-12');
      expect(december).not.toContain('gym');
      expect(december).toContain('eating_out');
      const november = await listOf('2026-11');
      expect(november).toContain('gym');
      expect(november).toContain('eating_out');
      const october = await listOf('2026-10');
      expect(october).not.toContain('eating_out');
      expect(october).toContain('gym');
    });

    it('refuses a month that has ended in Kyiv, changing nothing', async () => {
      const sep = await addSpend('eating_out', '2026-09-15', '12.50');
      const rowsBefore = await monthRows();

      now = new Date('2026-09-30T21:00:00Z'); // 1 October, 00:00 in Kyiv
      const ended = await removeFrom(await idOf('eating_out'), auth, owner.ledgerId, '2026-09');
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);
      expect(await listOf('2026-09')).toHaveLength(15);
      expect((await expenseIds('2026-09')).map((e) => e.expenseId)).toEqual([sep]);
      expect(await monthRows()).toBe(rowsBefore);

      now = new Date('2026-09-30T20:59:59Z'); // still 30 September in Kyiv
      expect((await removeFrom(await idOf('eating_out'), auth, owner.ledgerId, '2026-09')).statusCode).toBe(204);
    });

    it('answers 404 for a category not in that month, changing nothing', async () => {
      const stranger = await makeUser(db, config, 'stranger');
      // Deleted before brief 028, the only way such a category exists now.
      await db.query('UPDATE categories SET deleted_at = ? WHERE category_id = ?', [clock, await idOf('groceries')]);
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      const rowsBefore = await monthRows();

      for (const [id, month] of [
        [999_999, '2026-10'],
        [await idOf('rent', stranger.ledgerId), '2026-10'],
        [await idOf('groceries'), '2026-10'],
        [await idOf('eating_out'), '2026-10'],
        [await idOf('eating_out'), '2026-11'], // the month has no list
      ] as const) {
        expect((await removeFrom(id, auth, owner.ledgerId, month)).json(), `${id} ${month}`).toEqual({
          error: 'not_found',
        });
      }
      expect(await monthRows()).toBe(rowsBefore);
    });

    it('rejects a malformed month', async () => {
      for (const month of ['2026-13', '2026-1', 'abc']) {
        expect((await removeFrom(await idOf('rent'), auth, owner.ledgerId, month)).json(), month).toMatchObject({
          error: 'invalid_request',
        });
      }
    });
  });

  describe('restore to a month', () => {
    it("refuses to bring back a name another category took meanwhile, until it's free again", async () => {
      const eatingOut = await idOf('eating_out');
      const lunch = await addSpend('eating_out', '2026-10-03', '15.00');
      expect((await removeFrom(eatingOut)).statusCode).toBe(204);
      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-10', 'Eating Out')).statusCode).toBe(204);

      const refused = await restoreTo(eatingOut);
      expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'name_taken' }]);
      expect(await listOf('2026-10')).not.toContain('eating_out');
      expect((await expense('GET', lunch)).statusCode).toBe(404);

      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-10', 'gym')).statusCode).toBe(204);
      expect((await restoreTo(eatingOut)).statusCode).toBe(204);
      expect((await expense('GET', lunch)).statusCode).toBe(200);
    });

    it('brings back exactly what that removal took', async () => {
      const eatingOut = await idOf('eating_out');
      const a = await addSpend('eating_out', '2026-10-01', '20.00');
      const b = await addSpend('eating_out', '2026-10-02', '30.00');
      const c = await addSpend('eating_out', '2026-10-03', '5.00');
      expect((await expense('DELETE', c)).statusCode).toBe(204);
      const before = [(await expense('GET', a)).json(), (await expense('GET', b)).json()];

      now = new Date(clock.getTime() + 5 * 60_000);
      expect((await removeFrom(eatingOut)).statusCode).toBe(204);
      expect((await restoreTo(eatingOut)).statusCode).toBe(204);

      expect([(await expense('GET', a)).json(), (await expense('GET', b)).json()]).toEqual(before);
      expect((await expense('GET', c)).statusCode).toBe(404);
      expect(await listOf('2026-10')).toContain('eating_out');
      expect((await one(`${eatingOut}?month=2026-10`)).json()).toMatchObject({ expenseCount: 2 });

      expect((await restoreTo(eatingOut)).json()).toEqual({ error: 'not_found' });
    });

    it('brings it back to that month only', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      expect((await removeFrom(await idOf('eating_out'), auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      expect((await restoreTo(await idOf('eating_out'))).statusCode).toBe(204);

      expect(await listOf('2026-10')).toContain('eating_out');
      expect(await listOf('2026-11')).not.toContain('eating_out');
    });

    it('refuses a month that has ended in Kyiv, changing nothing', async () => {
      const eatingOut = await idOf('eating_out');
      const sep = await addSpend('eating_out', '2026-09-15', '12.50');
      now = new Date('2026-09-30T20:59:59Z'); // still 30 September in Kyiv
      expect((await removeFrom(eatingOut, auth, owner.ledgerId, '2026-09')).statusCode).toBe(204);

      now = new Date('2026-09-30T21:00:00Z'); // 1 October, 00:00 in Kyiv
      const ended = await restoreTo(eatingOut, auth, owner.ledgerId, '2026-09');
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);
      expect(await listOf('2026-09')).not.toContain('eating_out');
      expect((await expense('GET', sep)).statusCode).toBe(404);
    });

    it('answers 404 for a category not removed in that month', async () => {
      const stranger = await makeUser(db, config, 'stranger');
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      expect((await removeFrom(await idOf('groceries'))).statusCode).toBe(204);
      // Deleted before brief 028, the only way such a category exists now.
      await db.query('UPDATE categories SET deleted_at = ? WHERE category_id = ?', [clock, await idOf('groceries')]);

      for (const [id, month] of [
        [await idOf('rent'), '2026-10'], // in the list
        [await idOf('eating_out'), '2026-11'], // the month has no list
        [999_999, '2026-10'],
        [await idOf('rent', stranger.ledgerId), '2026-10'],
        [await idOf('groceries'), '2026-10'], // deleted (before brief 028) after its removal
      ] as const) {
        expect((await restoreTo(id, auth, owner.ledgerId, month)).json(), `${id} ${month}`).toEqual({
          error: 'not_found',
        });
      }
    });

    it('rejects a malformed month', async () => {
      for (const month of ['2026-13', '2026-1', 'abc']) {
        expect((await restoreTo(await idOf('rent'), auth, owner.ledgerId, month)).json(), month).toMatchObject({
          error: 'invalid_request',
        });
      }
    });
  });

  describe('copy the previous month', () => {
    it('names the copy as the month it came from', async () => {
      await nameMonth('eating_out', '2026-10', 'food out');
      expect((await copy('2026-11')).statusCode).toBe(204);
      expect((await namesIn('2026-11')).eating_out).toBe('food out');
      expect((await namesIn('2026-09')).eating_out).toBe('eating out');
    });

    const monthRows = async () => {
      const [rows] = await db.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM category_months');
      return Number(rows[0]!.n);
    };

    const plannedIn = async (month: string) =>
      (
        await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
          headers: auth,
        })
      ).json().categories as Array<{ techName: string; plannedEur: string }>;

    it("sets up a month with the previous month's list, in its order, with its planned amounts", async () => {
      // A removed category keeps its amount in its own month, so the copy has to leave it behind.
      expect((await plan(await idOf('eating_out'), auth, owner.ledgerId, '2026-10', '30.00')).statusCode).toBe(204);
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      expect((await plan(await idOf('rent'), auth, owner.ledgerId, '2026-10', '120.00')).statusCode).toBe(204);
      expect((await copy('2026-11')).statusCode).toBe(204);

      expect(await listOf('2026-11')).toEqual(await listOf('2026-10'));
      expect(await listOf('2026-11')).toHaveLength(14);
      expect(await listOf('2026-09')).toHaveLength(15);
      const planned = (await plannedIn('2026-11')).filter((c) => c.plannedEur !== '0.00');
      expect(planned.map((c) => [c.techName, c.plannedEur])).toEqual([['rent', '120.00']]);
      const [budgets] = await db.query<RowDataPacket[]>(
        "SELECT category_id FROM category_budgets WHERE budget_month = '2026-11-01'",
      );
      expect(budgets).toEqual([{ category_id: await idOf('rent') }]);
      expect((await plannedIn('2026-10')).find((c) => c.techName === 'rent')?.plannedEur).toBe('120.00');
    });

    it("leaves another ledger's amounts alone", async () => {
      const stranger = await makeUser(db, config, 'stranger');
      await storeMonthList(db, stranger.ledgerId, '2026-11', []);
      await db.query(
        `INSERT INTO category_budgets (category_id, budget_month, planned_eur)
         SELECT category_id, '2026-10-01', 70 FROM categories WHERE ledger_id = ? AND tech_name = 'rent'`,
        [stranger.ledgerId],
      );

      expect((await copy('2026-11')).statusCode).toBe(204);
      const [budgets] = await db.query<RowDataPacket[]>(
        `SELECT DATE_FORMAT(b.budget_month, '%Y-%m') AS month, b.planned_eur
           FROM category_budgets b JOIN categories c ON c.category_id = b.category_id
          WHERE c.ledger_id = ?`,
        [stranger.ledgerId],
      );
      expect(budgets).toEqual([{ month: '2026-10', planned_eur: '70.00' }]);
    });

    // Brief 149: the copy goes past the income rule (brief 060), which holds again right after it.
    it.each([
      { income: null, over: '200.01' },
      { income: '100.00', over: '100.01' },
    ])('copies amounts above an income of $income, and still refuses a raise after', async ({ income, over }) => {
      const planIn = async (techName: string, month: string, amount: string) =>
        plan(await idOf(techName), auth, owner.ledgerId, month, amount);
      const addIncome = (amount: string) =>
        app.inject({
          method: 'POST',
          url: `/api/ledgers/${owner.ledgerId}/months/2026-11/income`,
          payload: { title: 'salary', amount },
          headers: auth,
        });
      expect((await planIn('rent', '2026-10', '120.00')).statusCode).toBe(204);
      expect((await planIn('groceries', '2026-10', '80.00')).statusCode).toBe(204);
      if (income) await storeIncome('2026-11', income);

      expect((await copy('2026-11')).statusCode).toBe(204);
      const planned = Object.fromEntries((await plannedIn('2026-11')).map((c) => [c.techName, c.plannedEur]));
      expect(planned).toMatchObject({ rent: '120.00', groceries: '80.00' });

      const raise = await planIn('rent', '2026-11', '120.01');
      expect([raise.statusCode, raise.json()]).toEqual([
        409,
        { error: 'over_income', overEur: over, incomeAfterSavingsEur: income ?? '0.00' },
      ]);
      expect((await planIn('rent', '2026-11', '110.00')).statusCode).toBe(204);
      expect((await addIncome('50.00')).statusCode).toBe(201);
      expect((await planIn('groceries', '2026-11', '80.01')).statusCode).toBe(409);
      expect((await addIncome('200.00')).statusCode).toBe(201);
      expect((await planIn('groceries', '2026-11', '90.00')).statusCode).toBe(204);
    });

    it('refuses a month that has a budget', async () => {
      const rowsBefore = await monthRows();
      const res = await copy('2026-10');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'budget_exists' }]);
      expect(await monthRows()).toBe(rowsBefore);
    });

    it('refuses when the previous month has no budget', async () => {
      const res = await copy('2026-12');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'no_previous_budget' }]);
      expect(await listOf('2026-12')).toEqual([]);

      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      await db.query(
        `UPDATE category_months m JOIN categories c ON c.category_id = m.category_id
            SET m.deleted_at = ? WHERE c.ledger_id = ? AND m.list_month = '2026-11-01'`,
        [clock, owner.ledgerId],
      );
      expect((await copy('2026-12')).json()).toEqual({ error: 'no_previous_budget' });
    });

    it('starts a month whose categories were all removed afresh', async () => {
      expect((await plan(await idOf('gym'), auth, owner.ledgerId, '2026-10', '20.00')).statusCode).toBe(204);
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      // November is under the income rule (brief 060).
      await storeIncome('2026-11', '25.00');
      expect((await plan(await idOf('rent'), auth, owner.ledgerId, '2026-11', '10.00')).statusCode).toBe(204);
      expect((await plan(await idOf('gym'), auth, owner.ledgerId, '2026-11', '15.00')).statusCode).toBe(204);
      const gym = await addSpend('gym', '2026-11-02', '15.00');
      await db.query(
        `UPDATE category_months m JOIN categories c ON c.category_id = m.category_id
            SET m.deleted_at = ? WHERE c.ledger_id = ? AND m.list_month = '2026-11-01'`,
        [clock, owner.ledgerId],
      );
      await db.query('UPDATE expenses SET deleted_at = ? WHERE expense_id = ?', [clock, gym]);
      expect(await listOf('2026-11')).toEqual([]);

      expect((await copy('2026-11')).statusCode).toBe(204);
      expect(await listOf('2026-11')).toHaveLength(15);
      // The removed rows' amounts go with them: every amount is the previous month's.
      const planned = (await plannedIn('2026-11')).filter((c) => c.plannedEur !== '0.00');
      expect(planned.map((c) => [c.techName, c.plannedEur])).toEqual([['gym', '20.00']]);
      expect((await expense('GET', gym)).statusCode).toBe(404);
      expect((await restoreTo(await idOf('gym'), auth, owner.ledgerId, '2026-11')).json()).toEqual({
        error: 'not_found',
      });
    });

    it('refuses a month that has ended in Kyiv, changing nothing', async () => {
      const rowsBefore = await monthRows();
      const res = await copy('2026-08');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'month_ended' }]);
      expect(await monthRows()).toBe(rowsBefore);
    });

    it('rejects a malformed month', async () => {
      for (const month of ['2026-13', '2026-1', 'abc']) {
        expect((await copy(month)).json(), month).toMatchObject({ error: 'invalid_request' });
      }
    });

    it('needs a session and a ledger of mine', async () => {
      const stranger = await makeUser(db, config, 'stranger');
      expect((await copy('2026-11', {})).statusCode).toBe(401);
      expect((await copy('2026-11', auth, stranger.ledgerId)).statusCode).toBe(404);
    });
  });

  describe('planned amounts', () => {
    const plannedOf = async (month: string) =>
      Object.fromEntries(
        (
          (
            await app.inject({
              method: 'GET',
              url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
              headers: auth,
            })
          ).json().categories as Array<{ techName: string; plannedEur: string }>
        ).map((c) => [c.techName, c.plannedEur]),
      );
    const budgetRows = async () => {
      const [rows] = await db.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM category_budgets');
      return Number(rows[0]!.n);
    };

    it('sets and replaces the amount for that month only', async () => {
      const rent = await idOf('rent');
      expect((await plan(rent)).statusCode).toBe(204);
      expect((await plannedOf('2026-10')).rent).toBe('120.50');
      expect((await plan(rent, auth, owner.ledgerId, '2026-10', '0')).statusCode).toBe(204);
      expect((await plannedOf('2026-10')).rent).toBe('0.00');
      expect((await plan(rent, auth, owner.ledgerId, '2026-10', '99999999.99')).statusCode).toBe(204);
      expect((await plannedOf('2026-10')).rent).toBe('99999999.99');
      expect((await plannedOf('2026-09')).rent).toBe('0.00');

      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      // November is under the income rule (brief 060).
      await storeIncome('2026-11', '40.00');
      expect((await plan(await idOf('gym'), auth, owner.ledgerId, '2026-11', '40')).statusCode).toBe(204);
      const november = await plannedOf('2026-11');
      expect(november.gym).toBe('40.00');
      expect(november.rent).toBe('0.00');
      expect((await plannedOf('2026-10')).gym).toBe('0.00');
    });

    it('rejects a negative or malformed amount, changing nothing', async () => {
      const rent = await idOf('rent');
      for (const amount of ['-1', '-0.01', '1.234', 'abc', '', '123456789', 120, null]) {
        const res = await plan(rent, auth, owner.ledgerId, '2026-10', amount);
        expect([res.statusCode, res.json()], String(amount)).toMatchObject([400, { error: 'invalid_request' }]);
      }
      const noBody = await app.inject({
        method: 'PATCH',
        url: `/api/ledgers/${owner.ledgerId}/categories/${rent}/months/2026-10`,
        headers: auth,
      });
      expect(noBody.statusCode).toBe(400);
      expect((await plan(rent, auth, owner.ledgerId, '2026-13')).json()).toMatchObject({ error: 'invalid_request' });
      expect(await budgetRows()).toBe(0);
    });

    it("answers 404 for a category not in that month's list, changing nothing", async () => {
      const stranger = await makeUser(db, config, 'stranger');
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      // Deleted before brief 028, the only way such a category exists now.
      await db.query('UPDATE categories SET deleted_at = ? WHERE category_id = ?', [clock, await idOf('groceries')]);

      for (const [id, month] of [
        [await idOf('eating_out'), '2026-10'], // removed there
        [await idOf('rent'), '2026-12'], // the month has no budget
        [await idOf('groceries'), '2026-10'],
        [999_999, '2026-10'],
        [await idOf('rent', stranger.ledgerId), '2026-10'],
      ] as const) {
        expect((await plan(id, auth, owner.ledgerId, month)).json(), `${id} ${month}`).toEqual({ error: 'not_found' });
      }
      expect(await budgetRows()).toBe(0);
    });

    it('refuses a month that has ended in Kyiv, changing nothing', async () => {
      const res = await plan(await idOf('rent'), auth, owner.ledgerId, '2026-09');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'month_ended' }]);
      expect(await budgetRows()).toBe(0);
    });

    it('keeps the amount through Remove and Undo', async () => {
      const gym = await idOf('gym');
      expect((await plan(gym, auth, owner.ledgerId, '2026-10', '50.00')).statusCode).toBe(204);
      expect((await removeFrom(gym)).statusCode).toBe(204);
      expect(await plannedOf('2026-10')).not.toHaveProperty('gym');
      expect((await restoreTo(gym)).statusCode).toBe(204);
      expect((await plannedOf('2026-10')).gym).toBe('50.00');
    });
  });

  describe('rename in a month', () => {
    it('renames it in that month only', async () => {
      await addSpend('car', '2026-10-02', '60.00');
      const eatingOut = await idOf('eating_out');
      expect((await rename(eatingOut, auth, owner.ledgerId, '2026-10', '  food out  ')).statusCode).toBe(204);

      expect((await namesIn('2026-10')).eating_out).toBe('food out');
      expect((await namesIn('2026-09')).eating_out).toBe('eating out');
      expect((await one(`${eatingOut}?month=2026-10`)).json()).toMatchObject({
        displayName: 'food out',
        techName: 'eating_out',
      });
      const [[category]] = await db.query<RowDataPacket[]>(
        'SELECT tech_name, display_name FROM categories WHERE category_id = ?',
        [eatingOut],
      );
      expect(category).toEqual({ tech_name: 'eating_out', display_name: 'eating out' });

      // Its own name in another case is fine.
      expect((await rename(await idOf('rent'), auth, owner.ledgerId, '2026-10', 'Rent')).statusCode).toBe(204);
      expect((await namesIn('2026-10')).rent).toBe('Rent');
    });

    it("a later copy takes the source month's names and stays apart", async () => {
      const eatingOut = await idOf('eating_out');
      expect((await rename(eatingOut)).statusCode).toBe(204);
      expect((await copy('2026-11')).statusCode).toBe(204);
      expect((await namesIn('2026-11')).eating_out).toBe('food out');

      expect((await rename(eatingOut, auth, owner.ledgerId, '2026-11', 'restaurants')).statusCode).toBe(204);
      expect((await namesIn('2026-10')).eating_out).toBe('food out');
      expect((await namesIn('2026-11')).eating_out).toBe('restaurants');
    });

    it('rejects an empty or too long name, changing nothing', async () => {
      const gym = await idOf('gym');
      for (const name of ['', '   ', 'x'.repeat(41), 123, null]) {
        const res = await rename(gym, auth, owner.ledgerId, '2026-10', name);
        expect([res.statusCode, res.json()], String(name)).toMatchObject([400, { error: 'invalid_request' }]);
      }
      const noBody = await app.inject({
        method: 'PATCH',
        url: `/api/ledgers/${owner.ledgerId}/categories/${gym}/months/2026-10`,
        headers: auth,
      });
      expect(noBody.statusCode).toBe(400);
      expect((await rename(gym, auth, owner.ledgerId, '2026-13')).json()).toMatchObject({ error: 'invalid_request' });
      expect((await namesIn('2026-10')).gym).toBe('gym');

      expect((await rename(gym, auth, owner.ledgerId, '2026-10', 'x'.repeat(40))).statusCode).toBe(204);
    });

    it('refuses a name another category has in that month, ignoring case and accents', async () => {
      const gym = await idOf('gym');
      for (const name of ['RENT', 'Grocéries']) {
        const res = await rename(gym, auth, owner.ledgerId, '2026-10', name);
        expect([res.statusCode, res.json()], name).toEqual([400, { error: 'name_taken' }]);
      }
      expect((await namesIn('2026-10')).gym).toBe('gym');

      // A row without a name of its own (written before 037) still blocks its category's name.
      await db.query(
        `INSERT INTO category_months (category_id, list_month)
         SELECT category_id, '2026-11-01' FROM categories WHERE ledger_id = ?`,
        [owner.ledgerId],
      );
      expect((await rename(gym, auth, owner.ledgerId, '2026-11', 'rent')).json()).toEqual({ error: 'name_taken' });
      expect((await rename(gym, auth, owner.ledgerId, '2026-11', 'food')).statusCode).toBe(204);

      // A removed row doesn't block.
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      expect((await rename(gym, auth, owner.ledgerId, '2026-10', 'eating out')).statusCode).toBe(204);

      // Another month's name doesn't block.
      const rent = await idOf('rent');
      expect((await rename(rent, auth, owner.ledgerId, '2026-11', 'housing')).statusCode).toBe(204);
      expect((await rename(await idOf('car'), auth, owner.ledgerId, '2026-11', 'rent')).statusCode).toBe(204);
      expect((await namesIn('2026-10')).rent).toBe('rent');
    });

    it("answers 404 for a category not in that month's list, changing nothing", async () => {
      const stranger = await makeUser(db, config, 'stranger');
      expect((await removeFrom(await idOf('eating_out'))).statusCode).toBe(204);
      // Deleted before brief 028, the only way such a category exists now.
      await db.query('UPDATE categories SET deleted_at = ? WHERE category_id = ?', [clock, await idOf('groceries')]);

      for (const [id, month] of [
        [await idOf('eating_out'), '2026-10'], // removed there
        [await idOf('rent'), '2026-12'], // the month has no budget
        [await idOf('groceries'), '2026-10'],
        [999_999, '2026-10'],
        [await idOf('rent', stranger.ledgerId), '2026-10'],
      ] as const) {
        expect((await rename(id, auth, owner.ledgerId, month)).json(), `${id} ${month}`).toEqual({
          error: 'not_found',
        });
      }
      expect((await namesIn('2026-10')).rent).toBe('rent');
    });

    it('refuses a month that has ended in Kyiv, changing nothing', async () => {
      const res = await rename(await idOf('rent'), auth, owner.ledgerId, '2026-09');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'month_ended' }]);
      expect((await namesIn('2026-09')).rent).toBe('rent');
    });
  });

  describe('icons (brief 114)', () => {
    const addWith = (payload: Record<string, unknown>, month = '2026-10') =>
      app.inject({
        method: 'POST',
        url: `/api/ledgers/${owner.ledgerId}/months/${month}/categories`,
        payload,
        headers: auth,
      });

    it('sets the icon on the category, in every month and for every member', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      const groceries = await idOf('groceries');
      const before = await fieldsIn(groceries);

      const res = await edit(groceries, auth, owner.ledgerId, '2026-10', { icon: 'shopping-cart' });
      expect(res.statusCode).toBe(204);

      const member = await makeUser(db, config, 'olena');
      await addMember(db, owner.ledgerId, member.userId);
      const memberAuth = await authHeader(app, member, clock);
      for (const [month, headers] of [
        ['2026-10', auth],
        ['2026-11', auth],
        ['2026-10', memberAuth],
      ] as const) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories?month=${month}`,
          headers,
        });
        const listed = res.json().categories.find((c: { categoryId: number }) => c.categoryId === groceries);
        expect(listed.icon, month).toBe('shopping-cart');
      }
      expect((await one(`${groceries}?month=2026-10`)).json().icon).toBe('shopping-cart');
      expect(await fieldsIn(groceries)).toEqual(before);
    });

    it('clears it with null', async () => {
      const groceries = await idOf('groceries');
      await db.query("UPDATE categories SET icon = 'carrot' WHERE category_id = ?", [groceries]);
      expect((await edit(groceries, auth, owner.ledgerId, '2026-10', { icon: null })).statusCode).toBe(204);
      expect(await storedIcon(groceries)).toBeNull();
    });

    it('rejects a key not in the list, storing nothing', async () => {
      const rent = await idOf('rent');
      await db.query("UPDATE categories SET icon = 'house' WHERE category_id = ?", [rent]);
      for (const payload of [
        { icon: 'rocket' },
        { icon: 'Shopping-Cart' },
        { icon: '' },
        { icon: 5 },
        { name: 'home', icon: 'rocket' },
      ]) {
        const res = await edit(rent, auth, owner.ledgerId, '2026-10', payload);
        expect([res.statusCode, res.json().error], JSON.stringify(payload)).toEqual([400, 'invalid_request']);
      }
      expect(await storedIcon(rent)).toBe('house');
      expect((await fieldsIn(rent)).displayName).toBe('rent');
    });

    it('stores no icon when the edit is refused', async () => {
      const gym = await idOf('gym');
      const taken = await edit(gym, auth, owner.ledgerId, '2026-10', { name: 'rent', icon: 'dumbbell' });
      expect([taken.statusCode, taken.json()]).toEqual([400, { error: 'name_taken' }]);

      const ended = await edit(gym, auth, owner.ledgerId, '2026-09', { icon: 'dumbbell' });
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);

      expect((await removeFrom(gym)).statusCode).toBe(204);
      const removed = await edit(gym, auth, owner.ledgerId, '2026-10', { icon: 'dumbbell' });
      expect([removed.statusCode, removed.json()]).toEqual([404, { error: 'not_found' }]);

      expect(await storedIcon(gym)).toBeNull();
    });

    it('adds a category with an icon', async () => {
      const res = await addWith({ name: 'pets', icon: 'dog' });
      expect(res.statusCode).toBe(201);
      expect(res.json()).toMatchObject({ techName: 'pets', icon: 'dog' });
      expect(await storedIcon(res.json().categoryId)).toBe('dog');
    });

    it("keeps a reused category's icon unless one is sent", async () => {
      const eatingOut = await idOf('eating_out');
      await db.query("UPDATE categories SET icon = 'pizza' WHERE category_id = ?", [eatingOut]);
      await storeMonthList(db, owner.ledgerId, '2026-11', ['eating_out']);

      const res = await addWith({ name: 'eating out' }, '2026-11');
      expect([res.statusCode, res.json().categoryId, res.json().icon]).toEqual([201, eatingOut, 'pizza']);
      expect(await storedIcon(eatingOut)).toBe('pizza');
    });

    it('… replaces it when one is sent', async () => {
      const eatingOut = await idOf('eating_out');
      await db.query("UPDATE categories SET icon = 'pizza' WHERE category_id = ?", [eatingOut]);
      await storeMonthList(db, owner.ledgerId, '2026-11', ['eating_out']);

      const res = await addWith({ name: 'eating out', icon: 'coffee' }, '2026-11');
      expect([res.statusCode, res.json().categoryId, res.json().icon]).toEqual([201, eatingOut, 'coffee']);
      expect(await storedIcon(eatingOut)).toBe('coffee');
    });

    it('… and clears it when null is sent', async () => {
      const eatingOut = await idOf('eating_out');
      await db.query("UPDATE categories SET icon = 'pizza' WHERE category_id = ?", [eatingOut]);
      await storeMonthList(db, owner.ledgerId, '2026-11', ['eating_out']);

      const res = await addWith({ name: 'eating out', icon: null }, '2026-11');
      expect([res.statusCode, res.json().categoryId, res.json().icon]).toEqual([201, eatingOut, null]);
      expect(await storedIcon(eatingOut)).toBeNull();
    });

    it('rejects an add with an unknown key, adding nothing', async () => {
      const res = await addWith({ name: 'pets', icon: 'rocket' });
      expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
      expect(await categoryCount()).toBe(15);
    });
  });

  describe('add to a month', () => {
    it("creates a category at the end of the month's list, at €0", async () => {
      const res = await add();
      expect(res.statusCode).toBe(201);
      expect(res.json()).toEqual({
        categoryId: expect.any(Number),
        techName: 'pets',
        displayName: 'pets',
        sortOrder: 160,
        plannedEur: '0.00',
        icon: null,
      });
      const october = await listOf('2026-10');
      expect(october).toHaveLength(16);
      expect(october.at(-1)).toBe('pets');
      expect(await listOf('2026-09')).not.toContain('pets');
      expect((await one(`${res.json().categoryId}?month=2026-10`)).json()).toMatchObject({ inMonth: true });

      const dogFood = await add(auth, owner.ledgerId, '2026-10', '  Dog Food  ');
      expect(dogFood.json()).toMatchObject({ techName: 'dog_food', displayName: 'Dog Food', sortOrder: 170 });
      const [[category]] = await db.query<RowDataPacket[]>(
        'SELECT display_name FROM categories WHERE category_id = ?',
        [dogFood.json().categoryId],
      );
      expect(category).toEqual({ display_name: 'Dog Food' });
    });

    it('plans the given amount in that month only', async () => {
      const res = await add(auth, owner.ledgerId, '2026-10', 'pets', '120.5');
      expect(res.statusCode).toBe(201);
      expect(res.json()).toMatchObject({ displayName: 'pets', plannedEur: '120.50' });
      const [rows] = await db.query<RowDataPacket[]>('SELECT planned_eur FROM category_budgets WHERE category_id = ?', [
        res.json().categoryId,
      ]);
      expect(rows.map((row) => row.planned_eur)).toEqual(['120.50']);
      expect((await one(`${res.json().categoryId}?month=2026-10`)).json()).toMatchObject({ plannedEur: '120.50' });

      const zero = await add(auth, owner.ledgerId, '2026-10', 'fish', '0');
      expect(zero.json()).toMatchObject({ displayName: 'fish', plannedEur: '0.00' });
    });

    it('rejects a malformed amount, adding nothing', async () => {
      const before = await categoryCount();
      for (const amount of ['-1', '1.234', 'abc', '', 12]) {
        const res = await add(auth, owner.ledgerId, '2026-10', 'pets', amount);
        expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
      }
      expect(await categoryCount()).toBe(before);
    });

    it('starts an empty month', async () => {
      expect((await add(auth, owner.ledgerId, '2026-11')).statusCode).toBe(201);
      expect(await listOf('2026-11')).toEqual(['pets']);
      expect((await copy('2026-11')).json()).toEqual({ error: 'budget_exists' });
    });

    it('keeps tech_names unique, deleted categories included', async () => {
      // Deleted before brief 028, the only way such a category exists now.
      const gym = await idOf('gym');
      await db.query('UPDATE categories SET deleted_at = ? WHERE category_id = ?', [clock, gym]);

      // 'gym' equals the deleted row's tech_name under the column's collation.
      const upper = await add(auth, owner.ledgerId, '2026-10', 'GYM');
      expect(upper.statusCode).toBe(201);
      expect(upper.json()).toMatchObject({ techName: 'gym_2', displayName: 'GYM' });
      expect(upper.json().categoryId).not.toBe(gym);

      // 'gym 2' isn't taken in the month (gym_2 is called 'GYM' there), but its slug is.
      expect((await add(auth, owner.ledgerId, '2026-10', 'gym 2')).json()).toMatchObject({ techName: 'gym_2_2' });
    });

    it('refuses a name another category has in that month, ignoring case and accents, adding nothing', async () => {
      for (const name of ['RENT', 'Grocéries']) {
        const res = await add(auth, owner.ledgerId, '2026-10', name);
        expect([res.statusCode, res.json()], name).toEqual([400, { error: 'name_taken' }]);
      }
      expect(await categoryCount()).toBe(15);

      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-10', 'sport')).statusCode).toBe(204);
      expect((await add(auth, owner.ledgerId, '2026-10', 'Sport')).json()).toEqual({ error: 'name_taken' });
      expect(await categoryCount()).toBe(15);
    });

    it('rejects an empty or too long name and a malformed month, adding nothing', async () => {
      for (const name of ['', '   ', 'x'.repeat(41), 123, null]) {
        const res = await add(auth, owner.ledgerId, '2026-10', name);
        expect([res.statusCode, res.json()], String(name)).toMatchObject([400, { error: 'invalid_request' }]);
      }
      const noBody = await app.inject({
        method: 'POST',
        url: `/api/ledgers/${owner.ledgerId}/months/2026-10/categories`,
        headers: auth,
      });
      expect(noBody.statusCode).toBe(400);
      expect((await add(auth, owner.ledgerId, '2026-13')).json()).toMatchObject({ error: 'invalid_request' });
      expect(await categoryCount()).toBe(15);

      expect((await add(auth, owner.ledgerId, '2026-10', 'x'.repeat(40))).statusCode).toBe(201);
    });

    it('refuses a month that has ended in Kyiv, adding nothing', async () => {
      const res = await add(auth, owner.ledgerId, '2026-09');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'month_ended' }]);
      expect(await categoryCount()).toBe(15);
      expect(await listOf('2026-09')).toHaveLength(15);
    });

    it('reuses the category a name has in any month, latest first', async () => {
      const eatingOut = await idOf('eating_out');
      const res = await add(auth, owner.ledgerId, '2026-11', 'Eating Out');
      expect(res.statusCode).toBe(201);
      expect(res.json()).toEqual({
        categoryId: eatingOut,
        techName: 'eating_out',
        displayName: 'Eating Out',
        sortOrder: 80,
        plannedEur: '0.00',
        icon: null,
      });
      expect(await listOf('2026-11')).toEqual(['eating_out']);

      // Both are called 'sport' somewhere; October is later than September (ended, so named in SQL).
      await db.query("UPDATE category_months SET display_name = 'sport' WHERE category_id = ? AND list_month = ?", [
        await idOf('car'),
        '2026-09-01',
      ]);
      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-10', 'sport')).statusCode).toBe(204);
      expect((await add(auth, owner.ledgerId, '2026-11', 'sport')).json().categoryId).toBe(await idOf('gym'));

      // A category with no month rows is found by its own name.
      const gift = await idOf('gift');
      await db.query('DELETE FROM category_months WHERE category_id = ?', [gift]);
      expect((await add(auth, owner.ledgerId, '2026-11', 'GIFT')).json().categoryId).toBe(gift);

      expect(await categoryCount()).toBe(15);
    });

    it('brings back a category removed from the month at €0, its expenses still deleted', async () => {
      const eatingOut = await idOf('eating_out');
      expect((await plan(eatingOut, auth, owner.ledgerId, '2026-10', '50.00')).statusCode).toBe(204);
      const spend = await addSpend('eating_out', '2026-10-03', '15.00');
      expect((await removeFrom(eatingOut)).statusCode).toBe(204);
      // gym is a candidate too: out of October, and November's only 'eating out'. Without the month's own row
      // first, gym's later row would win.
      expect((await removeFrom(await idOf('gym'))).statusCode).toBe(204);
      await storeMonthList(db, owner.ledgerId, '2026-11', ['eating_out']);
      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-11', 'eating out')).statusCode).toBe(204);

      const res = await add(auth, owner.ledgerId, '2026-10', 'eating out');
      expect(res.json()).toMatchObject({ categoryId: eatingOut, plannedEur: '0.00' });
      const october = (await get(owner.ledgerId)).json().categories;
      expect(october.find((category: { categoryId: number }) => category.categoryId === eatingOut)).toMatchObject({
        plannedEur: '0.00',
      });
      expect((await expense('GET', spend)).statusCode).toBe(404);
      expect((await restoreTo(eatingOut)).json()).toEqual({ error: 'not_found' });
    });

    it('prefers a category still in that month over one removed from it', async () => {
      // October has 'x' twice: car's removed row and gym's live one. car has the lower id, so only the live-first
      // order makes a later month pick gym.
      const car = await idOf('car');
      expect((await rename(car, auth, owner.ledgerId, '2026-10', 'x')).statusCode).toBe(204);
      expect((await removeFrom(car)).statusCode).toBe(204);
      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-10', 'x')).statusCode).toBe(204);
      expect((await add(auth, owner.ledgerId, '2026-11', 'x')).json().categoryId).toBe(await idOf('gym'));
    });

    it("makes a new category when the name's category is already in the month under another name", async () => {
      expect((await rename(await idOf('eating_out'))).statusCode).toBe(204); // 'food out' in October
      const res = await add(auth, owner.ledgerId, '2026-10', 'eating out');
      expect(res.json()).toMatchObject({ techName: 'eating_out_2', displayName: 'eating out' });
      expect(res.json().categoryId).not.toBe(await idOf('eating_out'));
      expect(await listOf('2026-10')).toEqual(expect.arrayContaining(['eating_out', 'eating_out_2']));
    });

    it('needs a session and a ledger of mine', async () => {
      expect((await add({})).statusCode).toBe(401);
      const stranger = await makeUser(db, config, 'stranger');
      expect((await add(auth, stranger.ledgerId)).statusCode).toBe(404);
      expect(await categoryCount(stranger.ledgerId)).toBe(15);
    });
  });

  describe('edit in a month', () => {
    it('changes the name and the amount in that month only', async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
      const rent = await idOf('rent');
      const november = await fieldsIn(rent, '2026-11');

      const res = await edit(rent, auth, owner.ledgerId, '2026-10', { name: 'home', amount: '120.5' });
      expect([res.statusCode, res.body]).toEqual([204, '']);
      expect(await fieldsIn(rent)).toEqual({ displayName: 'home', plannedEur: '120.50' });
      expect(await fieldsIn(rent, '2026-11')).toEqual(november);
    });

    it('changes only what it is sent', async () => {
      const rent = await idOf('rent');
      expect((await edit(rent, auth, owner.ledgerId, '2026-10', { amount: '50' })).statusCode).toBe(204);
      expect(await fieldsIn(rent)).toEqual({ displayName: 'rent', plannedEur: '50.00' });

      expect((await edit(rent, auth, owner.ledgerId, '2026-10', { name: 'home' })).statusCode).toBe(204);
      expect(await fieldsIn(rent)).toEqual({ displayName: 'home', plannedEur: '50.00' });
    });

    it('stores neither when the name is taken', async () => {
      const rent = await idOf('rent');
      const res = await edit(rent, auth, owner.ledgerId, '2026-10', { name: 'groceries', amount: '5' });
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'name_taken' }]);
      expect(await fieldsIn(rent)).toEqual({ displayName: 'rent', plannedEur: '0.00' });
    });

    it('rejects an empty body, a bad name or a bad amount, storing neither', async () => {
      const rent = await idOf('rent');
      const bodies = [{}, { name: '   ', amount: '5' }, { name: 'x'.repeat(41) }, { name: 'home', amount: '-1' }];
      for (const body of bodies) {
        const res = await edit(rent, auth, owner.ledgerId, '2026-10', body);
        expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
      }
      expect(await fieldsIn(rent)).toEqual({ displayName: 'rent', plannedEur: '0.00' });
    });

    it('answers 404 for a category not in the month', async () => {
      const gym = await idOf('gym');
      expect((await removeFrom(gym)).statusCode).toBe(204);
      const res = await edit(gym);
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
    });

    it('refuses a month that has ended', async () => {
      const res = await edit(await idOf('rent'), auth, owner.ledgerId, '2026-09');
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'month_ended' }]);
    });
  });

  describe.each([
    ['GET one', one],
    ['remove from month', removeFrom],
    ['restore to month', restoreTo],
    ['set planned amount', plan],
    ['rename in month', rename],
    ['edit in month', edit],
  ])('%s guards', (_name, call) => {
    it('needs a session, a ledger of mine and a numeric id', async () => {
      const id = await idOf('rent');
      expect((await call(id, {})).statusCode).toBe(401);
      const stranger = await makeUser(db, config, 'stranger');
      expect((await call(await idOf('rent', stranger.ledgerId), auth, stranger.ledgerId)).statusCode).toBe(404);
      expect((await call('abc')).json()).toMatchObject({ error: 'invalid_request' });
    });
  });

  describe('over-income rule (brief 060)', () => {
    /** A category's stored November plan, or undefined when it has no row. */
    async function storedPlan(techName: string): Promise<string | undefined> {
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT planned_eur FROM category_budgets WHERE category_id = ? AND budget_month = '2026-11-01'",
        [await idOf(techName)],
      );
      return rows[0]?.planned_eur;
    }

    async function storePlan(techName: string, amount: string): Promise<void> {
      await db.query(
        "INSERT INTO category_budgets (category_id, budget_month, planned_eur) VALUES (?, '2026-11-01', ?)",
        [await idOf(techName), amount],
      );
    }

    const planNovember = async (techName: string, amount: string, headers = auth) =>
      plan(await idOf(techName), headers, owner.ledgerId, '2026-11', amount);

    const addNovember = (name: string, amount?: string, headers = auth) =>
      add(headers, owner.ledgerId, '2026-11', name, amount);

    /** When a category left November's list, or null when it's in it. */
    async function removedAt(categoryId: number): Promise<Date | null> {
      const [[row]] = await db.query<RowDataPacket[]>(
        "SELECT deleted_at FROM category_months WHERE category_id = ? AND list_month = '2026-11-01'",
        [categoryId],
      );
      return row!.deleted_at;
    }

    const changeIncome = (incomeId: number, amount: string) =>
      app.inject({
        method: 'PUT',
        url: `/api/ledgers/${owner.ledgerId}/income/${incomeId}`,
        payload: { title: 'Salary', amount },
        headers: auth,
      });

    beforeEach(async () => {
      await storeMonthList(db, owner.ledgerId, '2026-11', []);
    });

    const editNovember = async (techName: string, payload: Record<string, unknown>) =>
      edit(await idOf(techName), auth, owner.ledgerId, '2026-11', payload);

    it('stores no icon when the edit is over income', async () => {
      await storeIncome('2026-11', '100.00');
      const refused = await editNovember('rent', { amount: '101', icon: 'house' });
      expect([refused.statusCode, refused.json()]).toEqual([
        409,
        { error: 'over_income', overEur: '1.00', incomeAfterSavingsEur: '100.00' },
      ]);
      expect(await storedIcon(await idOf('rent'))).toBeNull();
    });

    it('stores neither when the amount is over income', async () => {
      await storeIncome('2026-11', '100.00');
      const refused = await editNovember('rent', { name: 'home', amount: '101' });
      expect([refused.statusCode, refused.json()]).toEqual([
        409,
        { error: 'over_income', overEur: '1.00', incomeAfterSavingsEur: '100.00' },
      ]);
      expect(await fieldsIn(await idOf('rent'), '2026-11')).toEqual({ displayName: 'rent', plannedEur: '0.00' });
      expect(await storedPlan('rent')).toBeUndefined();
    });

    it('lets a month already over change a name or lower an amount', async () => {
      await storePlan('rent', '150.00');
      expect((await editNovember('rent', { name: 'home' })).statusCode).toBe(204);
      expect((await editNovember('rent', { amount: '120' })).statusCode).toBe(204);
      expect((await editNovember('rent', { name: 'flat', amount: '120' })).statusCode).toBe(204);
      expect(await fieldsIn(await idOf('rent'), '2026-11')).toEqual({ displayName: 'flat', plannedEur: '120.00' });
    });

    it('answers name_taken before over_income on an edit', async () => {
      await storePlan('groceries', '10.00');
      const refused = await editNovember('rent', { name: 'groceries', amount: '500' });
      expect([refused.statusCode, refused.json()]).toEqual([400, { error: 'name_taken' }]);
      expect(await storedPlan('rent')).toBeUndefined();
    });

    it('refuses an add above income, adding nothing, and takes a smaller amount', async () => {
      await storeIncome('2026-11', '100.00');
      expect((await planNovember('rent', '80')).statusCode).toBe(204);
      const before = await categoryCount();

      const refused = await addNovember('pets', '20.01');
      expect([refused.statusCode, refused.json()]).toEqual([
        409,
        { error: 'over_income', overEur: '0.01', incomeAfterSavingsEur: '100.00' },
      ]);
      expect(await categoryCount()).toBe(before);
      expect(await listOf('2026-11')).not.toContain('pets');

      const added = await addNovember('pets', '20');
      expect(added.statusCode).toBe(201);
      expect(added.json()).toMatchObject({ plannedEur: '20.00' });
    });

    it('plans the given amount when reusing a removed category, without counting its old one', async () => {
      await storeIncome('2026-11', '100.00');
      expect((await planNovember('rent', '80')).statusCode).toBe(204);
      const rent = await idOf('rent');
      expect((await removeFrom(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);

      // 50 would be refused if the removed row's 80 still counted.
      const res = await addNovember('rent', '50');
      expect(res.statusCode).toBe(201);
      expect(res.json()).toMatchObject({ categoryId: rent, plannedEur: '50.00' });
      expect(await storedPlan('rent')).toBe('50.00');
    });

    it('leaves a removed category as it was when the add is refused', async () => {
      await storeIncome('2026-11', '100.00');
      expect((await planNovember('rent', '80')).statusCode).toBe(204);
      const rent = await idOf('rent');
      expect((await removeFrom(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      const stamp = await removedAt(rent);

      const refused = await addNovember('rent', '101');
      expect([refused.statusCode, refused.json()]).toEqual([
        409,
        { error: 'over_income', overEur: '1.00', incomeAfterSavingsEur: '100.00' },
      ]);
      expect(await removedAt(rent)).toEqual(stamp);
      expect(await storedPlan('rent')).toBe('80.00');

      expect((await restoreTo(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      expect(await storedPlan('rent')).toBe('80.00');
    });

    it('adds at €0 to a month that is already over', async () => {
      await storePlan('rent', '150.00');
      expect((await addNovember('pets')).statusCode).toBe(201);
      expect((await addNovember('fish', '0')).statusCode).toBe(201);
    });

    it('answers name_taken and month_ended before over_income on an add', async () => {
      await storePlan('rent', '150.00');
      const taken = await addNovember('rent', '500');
      expect([taken.statusCode, taken.json()]).toEqual([400, { error: 'name_taken' }]);

      now = new Date('2026-11-30T22:00:00Z'); // 1 December in Kyiv: November has ended.
      auth = await authHeader(app, owner, now);
      const ended = await addNovember('pets', '500');
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);
    });

    it('holds when two members add at once', async () => {
      const member = await makeUser(db, config, 'olena');
      await addMember(db, owner.ledgerId, member.userId);
      const memberAuth = await authHeader(app, member, clock);
      await storeIncome('2026-11', '60.00');
      const names = ['pets', 'fish', 'birds', 'plants', 'bikes', 'boats'];
      const codes = await Promise.all(
        names.map(async (name, index) => (await addNovember(name, '20', index % 2 ? memberAuth : auth)).statusCode),
      );
      expect(codes.sort()).toEqual([201, 201, 201, 409, 409, 409]);
      const [[row]] = await db.query<RowDataPacket[]>(
        `SELECT SUM(b.planned_eur) AS total FROM category_budgets b JOIN categories c ON c.category_id = b.category_id
          WHERE c.ledger_id = ? AND b.budget_month = '2026-11-01'`,
        [owner.ledgerId],
      );
      expect(row!.total).toBe('60.00');
    });

    it('lets a raise reach the income and refuses one cent more, writing nothing', async () => {
      await storeIncome('2026-11', '100.00');
      expect((await planNovember('rent', '100')).statusCode).toBe(204);
      const refused = await planNovember('groceries', '0.01');
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toEqual({ error: 'over_income', overEur: '0.01', incomeAfterSavingsEur: '100.00' });
      expect(await storedPlan('groceries')).toBeUndefined();
    });

    it('holds a raise and an add to the income after savings', async () => {
      await storeIncome('2026-11', '14599.00');
      const school = await insertGoal(db, owner.ledgerId);
      await insertSavingsEntry(db, school, '2026-11-02', '4400.00', owner.userId);
      // Paid from the goal: it uses what was saved, so it gives the month no more to plan.
      const fee = await addSpend('rent', '2026-11-03', '1000.00');
      await db.query('UPDATE expenses SET savings_goal_id = ? WHERE expense_id = ?', [school, fee]);

      const raise = await planNovember('rent', '10199.01');
      const refusal = [409, { error: 'over_income', overEur: '0.01', incomeAfterSavingsEur: '10199.00' }];
      expect([raise.statusCode, raise.json()]).toEqual(refusal);
      expect(await storedPlan('rent')).toBeUndefined();
      expect((await planNovember('rent', '10199')).statusCode).toBe(204);
      const added = await addNovember('pets', '0.01');
      expect([added.statusCode, added.json()]).toEqual(refusal);
    });

    it('takes a lower plan, but no higher one, in a month that savings took below its plan', async () => {
      await storeIncome('2026-11', '100.00');
      await storePlan('rent', '90.00');
      await insertSavingsEntry(db, await insertGoal(db, owner.ledgerId), '2026-11-02', '30.00', owner.userId);

      expect((await planNovember('rent', '85')).statusCode).toBe(204);
      const refused = await planNovember('rent', '86');
      expect([refused.statusCode, refused.json()]).toEqual([
        409,
        { error: 'over_income', overEur: '16.00', incomeAfterSavingsEur: '70.00' },
      ]);
    });

    it('lets a month that is over move back but never further', async () => {
      await storePlan('rent', '150.00');
      await storePlan('groceries', '50.00');
      expect((await planNovember('rent', '120')).statusCode).toBe(204);
      expect((await planNovember('rent', '120')).statusCode).toBe(204);
      const refused = await planNovember('rent', '121');
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toEqual({ error: 'over_income', overEur: '171.00', incomeAfterSavingsEur: '0.00' });
      expect(await storedPlan('rent')).toBe('120.00');

      expect((await removeFrom(await idOf('groceries'), auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      const income = await app.inject({
        method: 'POST',
        url: `/api/ledgers/${owner.ledgerId}/months/2026-11/income`,
        payload: { title: 'Salary', amount: '10' },
        headers: auth,
      });
      expect(income.statusCode).toBe(201);
    });

    it('leaves months before November 2026 unchecked', async () => {
      expect((await plan(await idOf('rent'), auth, owner.ledgerId, '2026-10', '500')).statusCode).toBe(204);
    });

    it('answers not_found and month_ended before over_income', async () => {
      await storePlan('rent', '150.00');
      await db.query("UPDATE category_months SET deleted_at = ? WHERE category_id = ? AND list_month = '2026-11-01'", [
        clock,
        await idOf('gym'),
      ]);
      const missing = await planNovember('gym', '500');
      expect([missing.statusCode, missing.json()]).toEqual([404, { error: 'not_found' }]);

      now = new Date('2026-11-30T22:00:00Z'); // 1 December in Kyiv: November has ended.
      auth = await authHeader(app, owner, now);
      const ended = await planNovember('rent', '500');
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);
    });

    // Brief 151: an Undo puts back what the removal took, whatever the month's income is by then.
    it.each([
      { when: 'the month has no income', income: null, change: null },
      {
        when: 'another amount was raised since',
        income: '100.00',
        change: () => planNovember('groceries', '50'),
      },
      {
        when: 'income was lowered since',
        income: '100.00',
        change: (incomeId: number) => changeIncome(incomeId, '50'),
      },
    ])('restores a category, its amount and its expenses above income when $when', async ({ income, change }) => {
      const incomeId = income ? await storeIncome('2026-11', income) : 0;
      await storePlan('rent', '80.00');
      const removedWithRent = await addSpend('rent', '2026-11-02', '80.00');
      const deletedBefore = await addSpend('rent', '2026-11-03', '5.00');
      expect((await expense('DELETE', deletedBefore)).statusCode).toBe(204);
      const rent = await idOf('rent');
      // A later stamp than the expense's own, or the Undo would take both for its removal's.
      now = new Date(clock.getTime() + 5 * 60_000);
      expect((await removeFrom(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      if (change) expect((await change(incomeId)).statusCode).toBe(204);

      expect((await restoreTo(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);

      expect(await listOf('2026-11')).toContain('rent');
      expect(await fieldsIn(rent, '2026-11')).toEqual({ displayName: 'rent', plannedEur: '80.00' });
      expect((await expense('GET', removedWithRent)).statusCode).toBe(200);
      expect((await expense('GET', deletedBefore)).statusCode).toBe(404);
    });

    it('still refuses going further above income after such an Undo', async () => {
      const incomeId = await storeIncome('2026-11', '100.00');
      await storePlan('rent', '80.00');
      const rent = await idOf('rent');
      expect((await removeFrom(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      expect((await planNovember('groceries', '50')).statusCode).toBe(204);
      expect((await restoreTo(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);

      // 130 is planned against 100.
      const incomeUrl = `/api/ledgers/${owner.ledgerId}/income/${incomeId}`;
      for (const [call, overEur, incomeAfterSavingsEur] of [
        [() => planNovember('groceries', '51'), '31.00', '100.00'],
        [() => addNovember('pets', '10'), '40.00', '100.00'],
        [() => changeIncome(incomeId, '90'), '40.00', '90.00'],
        [() => app.inject({ method: 'DELETE', url: incomeUrl, headers: auth }), '130.00', '0.00'],
      ] as const) {
        const refused = await call();
        expect([refused.statusCode, refused.json()]).toEqual([
          409,
          { error: 'over_income', overEur, incomeAfterSavingsEur },
        ]);
      }

      expect((await planNovember('groceries', '40')).statusCode).toBe(204);
      const added = await app.inject({
        method: 'POST',
        url: `/api/ledgers/${owner.ledgerId}/months/2026-11/income`,
        payload: { title: 'Bonus', amount: '10' },
        headers: auth,
      });
      expect(added.statusCode).toBe(201);
    });

    it('restores a €0 category into a month that is already over', async () => {
      await storePlan('rent', '150.00');
      const gym = await idOf('gym');
      expect((await removeFrom(gym, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      expect((await restoreTo(gym, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
    });

    it('restores above income in a month before the rule', async () => {
      const rent = await idOf('rent');
      expect((await plan(rent, auth, owner.ledgerId, '2026-10', '500')).statusCode).toBe(204);
      expect((await removeFrom(rent)).statusCode).toBe(204);
      expect((await restoreTo(rent)).statusCode).toBe(204);
    });

    it('still refuses an Undo above income when the name is taken or the month has ended, writing nothing', async () => {
      await storePlan('rent', '80.00');
      const spend = await addSpend('rent', '2026-11-02', '80.00');
      const rent = await idOf('rent');
      expect((await removeFrom(rent, auth, owner.ledgerId, '2026-11')).statusCode).toBe(204);
      const stamp = await removedAt(rent);
      expect((await rename(await idOf('gym'), auth, owner.ledgerId, '2026-11', 'rent')).statusCode).toBe(204);
      const taken = await restoreTo(rent, auth, owner.ledgerId, '2026-11');
      expect([taken.statusCode, taken.json()]).toEqual([409, { error: 'name_taken' }]);
      expect(await removedAt(rent)).toEqual(stamp);
      expect((await expense('GET', spend)).statusCode).toBe(404);

      now = new Date('2026-11-30T22:00:00Z'); // 1 December in Kyiv: November has ended.
      auth = await authHeader(app, owner, now);
      const ended = await restoreTo(rent, auth, owner.ledgerId, '2026-11');
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: 'month_ended' }]);
      expect(await removedAt(rent)).toEqual(stamp);
      expect((await expense('GET', spend)).statusCode).toBe(404);
    });

    it('holds when two members raise plans at once', async () => {
      const member = await makeUser(db, config, 'olena');
      await addMember(db, owner.ledgerId, member.userId);
      const memberAuth = await authHeader(app, member, clock);
      await storeIncome('2026-11', '60.00');
      const names = ['rent', 'groceries', 'education', 'personal', 'parking', 'clothes'];
      const codes = await Promise.all(
        names.map(async (name, index) => (await planNovember(name, '20', index % 2 ? memberAuth : auth)).statusCode),
      );
      expect(codes.sort()).toEqual([204, 204, 204, 409, 409, 409]);
      const [[row]] = await db.query<RowDataPacket[]>(
        `SELECT SUM(b.planned_eur) AS total FROM category_budgets b JOIN categories c ON c.category_id = b.category_id
          WHERE c.ledger_id = ? AND b.budget_month = '2026-11-01'`,
        [owner.ledgerId],
      );
      expect(row!.total).toBe('60.00');
    });
  });

  describe('month checks', () => {
    it('answers a malformed month with its Zod issue, in a query and in a path', async () => {
      const gym = await idOf('gym');
      const replies = [
        await app.inject({
          method: 'GET',
          url: `/api/ledgers/${owner.ledgerId}/categories?month=2026-13`,
          headers: auth,
        }),
        await one(`${gym}?month=2026-13`),
        await removeFrom(gym, auth, owner.ledgerId, '2026-13'),
        await copy('2026-13'),
      ];
      for (const res of replies) expect([res.statusCode, res.json()]).toEqual([400, badMonthReply('month')]);
    });

    it('checks the body before whether the month has ended', async () => {
      const gym = await idOf('gym');
      const edited = await edit(gym, auth, owner.ledgerId, '2026-09', {});
      const added = await add(auth, owner.ledgerId, '2026-09', '');
      for (const res of [edited, added]) expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
    });
  });
});

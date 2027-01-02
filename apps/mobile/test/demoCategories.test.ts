import { describe, expect, it } from 'vitest';
import type { Category, CategoryWithTotals } from '@/api/types';
import { createStore } from '@/demo/store';
import { fixtureData, fixtureStore, NOW, refusal } from './demoFixture';

type MonthList = { categories: Category[]; quickCategoryIds: number[] };

describe('demo categories, a month’s list', () => {
  it('lists the month’s categories in sort order, with their planned amounts', async () => {
    const list = await fixtureStore()<MonthList>('/api/ledgers/1/categories?month=2026-11');

    expect(list.categories).toEqual([
      { categoryId: 1, techName: 'rent', displayName: 'rent', sortOrder: 10, plannedEur: '100.00', icon: null },
      { categoryId: 2, techName: 'food', displayName: 'food', sortOrder: 20, plannedEur: '50.00', icon: null },
    ]);
  });

  it('orders by sort order, then id, whatever order the store holds them in', async () => {
    const data = fixtureData();
    data.categories.unshift(
      { categoryId: 5, techName: 'gym', displayName: 'gym', sortOrder: 20 },
      { categoryId: 4, techName: 'fun', displayName: 'fun', sortOrder: 5 },
    );
    data.monthRows.push(
      { categoryId: 5, month: '2026-11', displayName: 'gym', removal: null },
      { categoryId: 4, month: '2026-11', displayName: 'fun', removal: null },
    );
    const api = createStore(data, () => NOW);

    const list = await api<MonthList>('/api/ledgers/1/categories?month=2026-11');

    // 4 (5), 1 (10), then 2 and 5 both at 20, by id.
    expect(list.categories.map((category) => category.categoryId)).toEqual([4, 1, 2, 5]);
  });

  it('gives €0 planned when none is set', async () => {
    const list = await fixtureStore()<MonthList>('/api/ledgers/1/categories?month=2026-10');

    expect(list.categories.map((category) => [category.categoryId, category.plannedEur])).toEqual([
      [1, '100.00'],
      [3, '0.00'],
    ]);
  });

  it('leaves out a removed row', async () => {
    const data = fixtureData();
    data.monthRows[3]!.removal = 1;
    const api = createStore(data, () => NOW);

    const list = await api<MonthList>('/api/ledgers/1/categories?month=2026-10');

    expect(list.categories.map((category) => category.categoryId)).toEqual([1]);
  });

  it('an empty month gives empty lists', async () => {
    await expect(fixtureStore()('/api/ledgers/1/categories?month=2026-12')).resolves.toEqual({
      categories: [],
      quickCategoryIds: [],
    });
  });

  it('names a category by its latest row on or before the month', async () => {
    const data = fixtureData();
    data.monthRows[2]!.displayName = 'flat';
    data.monthRows.push({ categoryId: 1, month: '2026-12', displayName: 'home', removal: null });
    const api = createStore(data, () => NOW);

    const october = await api<MonthList>('/api/ledgers/1/categories?month=2026-10');
    const december = await api<MonthList>('/api/ledgers/1/categories?month=2026-12');

    expect(october.categories[0]!.displayName).toBe('flat');
    expect(december.categories[0]!.displayName).toBe('home');
  });

  it('names by a removed row too, and by the category itself before its first row', async () => {
    const data = fixtureData();
    data.monthRows[2]!.displayName = 'flat';
    data.monthRows[2]!.removal = 1;
    data.categories[2]!.displayName = 'legacy';
    const api = createStore(data, () => NOW);

    // Rent's October row is removed but still names it there. Old has no row on or before September, so it takes the
    // category's own name.
    const october = await api<CategoryWithTotals>('/api/ledgers/1/categories/1?month=2026-10');
    const september = await api<CategoryWithTotals>('/api/ledgers/1/categories/3?month=2026-09');

    expect(october).toMatchObject({ displayName: 'flat', inMonth: false });
    expect(september).toMatchObject({ displayName: 'legacy', inMonth: false, plannedEur: '0.00' });
  });

  it('puts the month’s first five in the quick row, whatever was spent last', async () => {
    const data = fixtureData();
    for (const categoryId of [4, 5, 6, 7]) {
      data.categories.push({
        categoryId,
        techName: `c${categoryId}`,
        displayName: `c${categoryId}`,
        sortOrder: 50 - categoryId,
      });
      data.monthRows.push({ categoryId, month: '2026-11', displayName: `c${categoryId}`, removal: null });
    }
    // 4's expense is the newest of all; the old most-recent rule put it first.
    data.expenses.push({ ...data.expenses[0]!, expenseId: 13, categoryId: 4, createdAt: '2026-11-14T09:00:00.000Z' });
    const api = createStore(data, () => NOW);

    const list = await api<MonthList>('/api/ledgers/1/categories?month=2026-11');

    // Brief 099: 1 (10), 2 (20), 7 (43), 6 (44), 5 (45); 4 (46) is the sixth.
    expect(list.quickCategoryIds).toEqual([1, 2, 7, 6, 5]);
  });
});

describe('demo categories, one in a month', () => {
  it('counts its live expenses in the month', async () => {
    const data = fixtureData();
    data.expenses.push({ ...data.expenses[0]!, expenseId: 13, amountEur: '5.00', removal: 1 });
    const api = createStore(data, () => NOW);

    await expect(api<CategoryWithTotals>('/api/ledgers/1/categories/1?month=2026-11')).resolves.toEqual({
      categoryId: 1,
      techName: 'rent',
      displayName: 'rent',
      sortOrder: 10,
      plannedEur: '100.00',
      icon: null,
      expenseCount: 1,
      totalEur: '10.00',
      inMonth: true,
    });
  });

  it('answers a category the month doesn’t list, with no expenses there', async () => {
    await expect(
      fixtureStore()<CategoryWithTotals>('/api/ledgers/1/categories/3?month=2026-11'),
    ).resolves.toMatchObject({ categoryId: 3, displayName: 'old', expenseCount: 0, totalEur: '0.00', inMonth: false });
  });

  it('404 for an unknown category', async () => {
    expect(await refusal(fixtureStore()('/api/ledgers/1/categories/99?month=2026-11'))).toEqual([
      404,
      'not_found',
      { error: 'not_found' },
    ]);
  });
});

const addCategory = (api: ReturnType<typeof fixtureStore>, month: string, name: string, amount?: string) =>
  api(`/api/ledgers/1/months/${month}/categories`, { method: 'POST', body: { name, amount } });
const editCategory = (api: ReturnType<typeof fixtureStore>, categoryId: number, month: string, body: object) =>
  api(`/api/ledgers/1/categories/${categoryId}/months/${month}`, { method: 'PATCH', body });
const november = (api: ReturnType<typeof fixtureStore>) =>
  api<MonthList>('/api/ledgers/1/categories?month=2026-11').then((list) => list.categories);

describe('demo categories, adding and editing', () => {
  it('creates a new category at the end of the order, with its tech name and amount', async () => {
    const api = fixtureStore();

    await expect(addCategory(api, '2026-11', ' Eating   Out ', '12.5')).resolves.toEqual({
      categoryId: 100,
      techName: 'eating_out',
      displayName: 'Eating   Out',
      sortOrder: 40,
      plannedEur: '12.50',
      icon: null,
    });
    expect((await november(api)).map((category) => category.categoryId)).toEqual([1, 2, 100]);
  });

  it('plans €0 when no amount is sent', async () => {
    await expect(addCategory(fixtureStore(), '2026-11', 'Gym')).resolves.toMatchObject({ plannedEur: '0.00' });
  });

  it('reuses a category by name, keeping its expenses deleted', async () => {
    const data = fixtureData();
    data.monthRows[0]!.removal = 7;
    data.expenses[0]!.removal = 7;
    const api = createStore(data, () => NOW);

    await expect(addCategory(api, '2026-11', 'RENT', '20')).resolves.toMatchObject({
      categoryId: 1,
      displayName: 'RENT',
      plannedEur: '20.00',
    });
    expect((await november(api)).map((category) => [category.categoryId, category.displayName])).toEqual([
      [1, 'RENT'],
      [2, 'food'],
    ]);
    expect(await refusal(api('/api/ledgers/1/expenses/10'))).toEqual([404, 'not_found', { error: 'not_found' }]);
  });

  it('reuses a category from another month by its name there', async () => {
    await expect(addCategory(fixtureStore(), '2026-11', 'Old')).resolves.toMatchObject({
      categoryId: 3,
      sortOrder: 30,
    });
  });

  it('reuses a category by its name in another month, not only by its own name', async () => {
    const data = fixtureData();
    data.monthRows[3]!.displayName = 'Gym';
    const api = createStore(data, () => NOW);

    await expect(addCategory(api, '2026-11', 'gym')).resolves.toMatchObject({ categoryId: 3, displayName: 'gym' });
  });

  type Row = { categoryId: number; month: string; removal: number | null };

  it.each<[string, Row[], number]>([
    // Category 3's October row is 'Gym' in every case; the rows below decide which category wins.
    [
      'the month’s own removed row beats a later month',
      [
        { categoryId: 4, month: '2026-11', removal: 7 },
        { categoryId: 3, month: '2026-12', removal: null },
      ],
      4,
    ],
    ['the latest month beats an earlier one', [{ categoryId: 4, month: '2026-09', removal: null }], 3],
    ['a later month beats a lower id', [{ categoryId: 4, month: '2026-12', removal: null }], 4],
    [
      'in one month, a live row beats a removed one',
      [
        { categoryId: 3, month: '2026-09', removal: 8 },
        { categoryId: 4, month: '2026-09', removal: null },
      ],
      4,
    ],
  ])('when two categories have the name, %s', async (_case, rows, expected) => {
    const data = fixtureData();
    data.categories.push({ categoryId: 4, techName: 'four', displayName: 'four', sortOrder: 40 });
    data.monthRows[3]!.displayName = 'Gym';
    // In the last case October mustn't decide: category 3's October row takes another name there.
    if (rows.some((row) => row.month === '2026-09' && row.categoryId === 3)) data.monthRows[3]!.displayName = 'old';
    for (const row of rows) data.monthRows.push({ ...row, displayName: 'Gym' });
    const api = createStore(data, () => NOW);

    await expect(addCategory(api, '2026-11', 'Gym')).resolves.toMatchObject({ categoryId: expected });
  });

  it.each([
    ['an add', (api: ReturnType<typeof fixtureStore>) => addCategory(api, '2026-11', 'Food', '999')],
    [
      'an edit',
      (api: ReturnType<typeof fixtureStore>) => editCategory(api, 1, '2026-11', { name: 'Food', amount: '999' }),
    ],
  ])('refuses %s with name_taken before over_income', async (_case, call) => {
    expect(await refusal(call(fixtureStore()))).toEqual([400, 'name_taken', { error: 'name_taken' }]);
  });

  it.each([
    ['an add', (api: ReturnType<typeof fixtureStore>) => addCategory(api, '2026-11', 'Fóod')],
    ['an edit', (api: ReturnType<typeof fixtureStore>) => editCategory(api, 1, '2026-11', { name: 'FOOD' })],
  ])('refuses %s with a name the month has, ignoring case and accents', async (_case, call) => {
    expect(await refusal(call(fixtureStore()))).toEqual([400, 'name_taken', { error: 'name_taken' }]);
  });

  it('a case change of its own name passes', async () => {
    const api = fixtureStore();

    await expect(editCategory(api, 1, '2026-11', { name: ' Rent ' })).resolves.toBeUndefined();

    expect((await november(api))[0]).toMatchObject({ displayName: 'Rent', plannedEur: '100.00' });
  });

  it('edits the amount alone, leaving the name', async () => {
    const api = fixtureStore();

    await editCategory(api, 2, '2026-11', { amount: '80' });

    expect((await november(api))[1]).toMatchObject({ displayName: 'food', plannedEur: '80.00' });
  });

  // November plans €150 against €200 income.
  it('refuses an add over income, by exactly how much', async () => {
    expect(await refusal(addCategory(fixtureStore(), '2026-11', 'Gym', '60'))).toEqual([
      409,
      'over_income',
      { error: 'over_income', overEur: '10.00', incomeAfterSavingsEur: '200.00' },
    ]);
  });

  it('refuses a raise over income, by exactly how much, writing nothing', async () => {
    const api = fixtureStore();

    expect(await refusal(editCategory(api, 2, '2026-11', { name: 'Groceries', amount: '120' }))).toEqual([
      409,
      'over_income',
      { error: 'over_income', overEur: '20.00', incomeAfterSavingsEur: '200.00' },
    ]);
    expect((await november(api))[1]).toMatchObject({ displayName: 'food', plannedEur: '50.00' });
  });

  it('a cut is never refused, even in a month already over income', async () => {
    const data = fixtureData();
    data.planned.set('1/2026-11', 90000);
    const api = createStore(data, () => NOW);

    await expect(editCategory(api, 1, '2026-11', { amount: '500' })).resolves.toBeUndefined();
  });

  it.each([
    ['an add', (api: ReturnType<typeof fixtureStore>) => addCategory(api, '2026-10', 'Rent')],
    ['an edit', (api: ReturnType<typeof fixtureStore>) => editCategory(api, 99, '2026-10', { name: 'Rent' })],
  ])('refuses %s in an ended month, before anything else', async (_case, call) => {
    expect(await refusal(call(fixtureStore()))).toEqual([409, 'month_ended', { error: 'month_ended' }]);
  });

  it('404 for an edit of a category the month doesn’t list', async () => {
    expect(await refusal(editCategory(fixtureStore(), 3, '2026-11', { name: 'New' }))).toEqual([
      404,
      'not_found',
      { error: 'not_found' },
    ]);
  });
});

const removeCategory = (api: ReturnType<typeof fixtureStore>, categoryId: number, month: string) =>
  api(`/api/ledgers/1/categories/${categoryId}/months/${month}`, { method: 'DELETE' });
const restoreCategory = (api: ReturnType<typeof fixtureStore>, categoryId: number, month: string) =>
  api(`/api/ledgers/1/categories/${categoryId}/months/${month}/restore`, { method: 'POST' });
const changeIncome = (api: ReturnType<typeof fixtureStore>, amount: string) =>
  api('/api/ledgers/1/income/20', { method: 'PUT', body: { title: 'Salary', amount } });
const expenseIds = (api: ReturnType<typeof fixtureStore>, month: string) =>
  api<{ expenses: { expenseId: number }[] }>(`/api/ledgers/1/expenses?month=${month}`).then((reply) =>
    reply.expenses.map((expense) => expense.expenseId),
  );

describe('demo categories, removing and restoring', () => {
  it('removes with its expenses and restores exactly those, not one deleted earlier', async () => {
    const data = fixtureData();
    data.expenses.push({ ...data.expenses[0]!, expenseId: 13, expenseDate: '2026-11-05' });
    const api = createStore(data, () => NOW);
    await api('/api/ledgers/1/expenses/13', { method: 'DELETE' });

    await expect(removeCategory(api, 1, '2026-11')).resolves.toBeUndefined();
    expect((await november(api)).map((category) => category.categoryId)).toEqual([2]);
    expect(await expenseIds(api, '2026-11')).toEqual([11]);
    // October's rent expense isn't touched.
    expect(await expenseIds(api, '2026-10')).toEqual([12]);

    await expect(restoreCategory(api, 1, '2026-11')).resolves.toBeUndefined();
    expect(await november(api)).toEqual([
      expect.objectContaining({ categoryId: 1, plannedEur: '100.00' }),
      expect.objectContaining({ categoryId: 2 }),
    ]);
    expect(await expenseIds(api, '2026-11')).toEqual([11, 10]);
  });

  it('refuses a remove in an ended month, and 404 for a category the month doesn’t list', async () => {
    const api = fixtureStore();

    expect(await refusal(removeCategory(api, 99, '2026-10'))).toEqual([409, 'month_ended', { error: 'month_ended' }]);
    expect(await refusal(removeCategory(api, 3, '2026-11'))).toEqual([404, 'not_found', { error: 'not_found' }]);
  });

  it('404 for an edit or a second remove of a category removed from the month', async () => {
    const api = fixtureStore();
    await removeCategory(api, 1, '2026-11');

    expect(await refusal(editCategory(api, 1, '2026-11', { name: 'New' }))).toEqual([
      404,
      'not_found',
      { error: 'not_found' },
    ]);
    expect(await refusal(removeCategory(api, 1, '2026-11'))).toEqual([404, 'not_found', { error: 'not_found' }]);
  });

  it('refuses a restore in an ended month, and 404 when it isn’t removed there', async () => {
    const api = fixtureStore();

    expect(await refusal(restoreCategory(api, 99, '2026-10'))).toEqual([409, 'month_ended', { error: 'month_ended' }]);
    expect(await refusal(restoreCategory(api, 1, '2026-11'))).toEqual([404, 'not_found', { error: 'not_found' }]);
  });

  it('refuses a restore with 409 name_taken when another category now has its name', async () => {
    const api = fixtureStore();
    await removeCategory(api, 2, '2026-11');
    // An add called Food would reuse food itself, so rent takes the name instead.
    await editCategory(api, 1, '2026-11', { name: 'Food' });

    expect(await refusal(restoreCategory(api, 2, '2026-11'))).toEqual([409, 'name_taken', { error: 'name_taken' }]);
  });

  // Brief 151: an Undo puts back what the removal took, whatever the month's income is by then.
  it.each([
    { when: 'the month has no income', hasIncome: false, change: null },
    {
      when: 'income was lowered since',
      hasIncome: true,
      change: (api: ReturnType<typeof fixtureStore>) => changeIncome(api, '120'),
    },
    {
      when: 'another amount was raised since',
      hasIncome: true,
      change: (api: ReturnType<typeof fixtureStore>) => editCategory(api, 2, '2026-11', { amount: '120' }),
    },
  ])('restores above income when $when', async ({ hasIncome, change }) => {
    const data = fixtureData();
    if (!hasIncome) data.income = [];
    const api = createStore(data, () => NOW);
    await removeCategory(api, 1, '2026-11');
    await change?.(api);

    await expect(restoreCategory(api, 1, '2026-11')).resolves.toBeUndefined();

    expect((await november(api))[0]).toMatchObject({ categoryId: 1, plannedEur: '100.00' });
    expect(await expenseIds(api, '2026-11')).toEqual([11, 10]);
  });

  it('still refuses going further above income after such an Undo', async () => {
    const api = fixtureStore();
    await removeCategory(api, 1, '2026-11');
    await changeIncome(api, '120');
    await restoreCategory(api, 1, '2026-11');

    // 150 is planned against 120.
    for (const [call, overEur, incomeAfterSavingsEur] of [
      [() => editCategory(api, 2, '2026-11', { amount: '51' }), '31.00', '120.00'],
      [() => addCategory(api, '2026-11', 'Gym', '10'), '40.00', '120.00'],
      [() => changeIncome(api, '110'), '40.00', '110.00'],
      [() => api('/api/ledgers/1/income/20', { method: 'DELETE' }), '150.00', '0.00'],
    ] as const) {
      expect(await refusal(call())).toEqual([
        409,
        'over_income',
        { error: 'over_income', overEur, incomeAfterSavingsEur },
      ]);
    }

    await expect(editCategory(api, 2, '2026-11', { amount: '40' })).resolves.toBeUndefined();
    await expect(
      api('/api/ledgers/1/months/2026-11/income', { method: 'POST', body: { title: 'Bonus', amount: '10' } }),
    ).resolves.toMatchObject({ amountEur: '10.00' });
  });
});

describe('demo categories, copying a month', () => {
  it('copies last month’s names and planned amounts', async () => {
    const data = fixtureData();
    // Not November's own 100.00, which goes with its removed row.
    data.planned.set('1/2026-10', 12000);
    data.monthRows[2]!.displayName = 'flat';
    const api = createStore(data, () => NOW);
    await removeCategory(api, 1, '2026-11');
    await removeCategory(api, 2, '2026-11');

    await expect(api('/api/ledgers/1/months/2026-11/copy', { method: 'POST' })).resolves.toBeUndefined();

    expect(await november(api)).toEqual([
      expect.objectContaining({ categoryId: 1, displayName: 'flat', plannedEur: '120.00' }),
      expect.objectContaining({ categoryId: 3, displayName: 'old', plannedEur: '0.00' }),
    ]);
  });

  it('copies amounts above the month’s income, and still refuses a raise after', async () => {
    const api = fixtureStore();
    await api('/api/ledgers/1/months/2026-12/copy', { method: 'POST' });

    const { categories } = await api<MonthList>('/api/ledgers/1/categories?month=2026-12');
    expect(categories.map((category) => [category.displayName, category.plannedEur])).toEqual([
      ['rent', '100.00'],
      ['food', '50.00'],
    ]);
    const raise = api('/api/ledgers/1/categories/1/months/2026-12', { method: 'PATCH', body: { amount: '101' } });
    expect(await refusal(raise)).toEqual([
      409,
      'over_income',
      { error: 'over_income', overEur: '151.00', incomeAfterSavingsEur: '0.00' },
    ]);
  });

  it('copy clears removed rows, so their Undo is 404', async () => {
    const api = fixtureStore();
    await removeCategory(api, 2, '2026-11');
    await removeCategory(api, 1, '2026-11');
    await api('/api/ledgers/1/months/2026-11/copy', { method: 'POST' });

    expect(await refusal(restoreCategory(api, 2, '2026-11'))).toEqual([404, 'not_found', { error: 'not_found' }]);
    // Its expense stays deleted.
    expect(await expenseIds(api, '2026-11')).toEqual([]);
  });

  it.each([
    ['budget_exists', '2026-11'],
    ['no_previous_budget', '2027-01'],
    ['month_ended', '2026-10'],
  ])('refuses with %s', async (code, month) => {
    expect(await refusal(fixtureStore()(`/api/ledgers/1/months/${month}/copy`, { method: 'POST' }))).toEqual([
      409,
      code,
      { error: code },
    ]);
  });
});

const saveOrder = (api: ReturnType<typeof fixtureStore>, categoryIds: number[]) =>
  api('/api/ledgers/1/categories/order', { method: 'PUT', body: { categoryIds } });
const idsIn = (api: ReturnType<typeof fixtureStore>, month: string) =>
  api<MonthList>(`/api/ledgers/1/categories?month=${month}`).then((list) =>
    list.categories.map((category) => category.categoryId),
  );

describe('demo categories, my order', () => {
  it('keeps my order in every month, with what I didn’t move in place', async () => {
    const api = fixtureStore();

    await saveOrder(api, [2, 1]);

    // The whole order is [2, 1, 3]: 1 is the moved one on the tie and goes after 2; 3 keeps its place after both.
    expect(await idsIn(api, '2026-11')).toEqual([2, 1]);
    expect(await idsIn(api, '2026-10')).toEqual([1, 3]);
  });

  it('moves only the dragged row, so a category the month lacks stays between', async () => {
    const api = fixtureStore();

    // October lists rent (1) and old (3); dragging old to the top makes the whole order [2, 3, 1]: food (2), which
    // October lacks, stays above old.
    await saveOrder(api, [3, 1]);

    expect(await idsIn(api, '2026-10')).toEqual([3, 1]);
    expect(await idsIn(api, '2026-11')).toEqual([2, 1]);
  });

  it('puts my order’s top in the quick row', async () => {
    const data = fixtureData();
    // Equal created_at, so the old recency rule fell back to sort order ([1, 2]) and only my order can give [2, 1].
    for (const expense of data.expenses) expense.createdAt = '2026-11-10T09:00:00.000Z';
    const api = createStore(data, () => NOW);

    await saveOrder(api, [2, 1]);

    const list = await api<MonthList>('/api/ledgers/1/categories?month=2026-11');
    // Under the old rule the tie went by sort order, giving [1, 2].
    expect(list.quickCategoryIds).toEqual([2, 1]);
  });

  it('lists a category added after the save last', async () => {
    const api = fixtureStore();
    await saveOrder(api, [2, 1]);

    await addCategory(api, '2026-11', 'gym');

    expect(await idsIn(api, '2026-11')).toEqual([2, 1, 100]);
  });

  it('refuses a list that isn’t distinct live ids, changing nothing', async () => {
    const api = fixtureStore();
    await saveOrder(api, [2, 1]);

    expect((await refusal(saveOrder(api, [1, 1]))).slice(0, 2)).toEqual([400, 'invalid_request']);
    expect((await refusal(saveOrder(api, []))).slice(0, 2)).toEqual([400, 'invalid_request']);
    expect((await refusal(saveOrder(api, [0]))).slice(0, 2)).toEqual([400, 'invalid_request']);
    expect((await refusal(api('/api/ledgers/1/categories/order', { method: 'PUT', body: {} }))).slice(0, 2)).toEqual([
      400,
      'invalid_request',
    ]);
    expect((await refusal(saveOrder(api, [99]))).slice(0, 2)).toEqual([400, 'unknown_category']);
    expect(await idsIn(api, '2026-11')).toEqual([2, 1]);
  });
});

describe('demo categories, icons (brief 114)', () => {
  it('sets an icon on the category, in the list and on its own, in every month', async () => {
    const api = fixtureStore();

    await expect(editCategory(api, 1, '2026-11', { icon: 'house' })).resolves.toBeUndefined();

    expect((await november(api))[0]).toMatchObject({ categoryId: 1, displayName: 'rent', icon: 'house' });
    await expect(api<CategoryWithTotals>('/api/ledgers/1/categories/1?month=2026-10')).resolves.toMatchObject({
      icon: 'house',
    });
  });

  it('clears it with null', async () => {
    const api = fixtureStore();
    await editCategory(api, 1, '2026-11', { icon: 'house' });

    await editCategory(api, 1, '2026-11', { icon: null });

    expect((await november(api))[0]!.icon).toBeNull();
  });

  it.each([
    [
      'an edit',
      (api: ReturnType<typeof fixtureStore>) => editCategory(api, 1, '2026-11', { name: 'Home', icon: 'rocket' }),
    ],
    [
      'an edit in an ended month',
      (api: ReturnType<typeof fixtureStore>) => editCategory(api, 1, '2026-09', { icon: 'rocket' }),
    ],
    [
      'an add',
      (api: ReturnType<typeof fixtureStore>) =>
        api('/api/ledgers/1/months/2026-11/categories', { method: 'POST', body: { name: 'Pets', icon: 'rocket' } }),
    ],
  ])('refuses %s with a key it doesn’t know, changing nothing', async (_case, call) => {
    const api = fixtureStore();

    expect(await refusal(call(api))).toEqual([400, 'invalid_request', { error: 'invalid_request' }]);

    expect((await november(api)).map((category) => [category.displayName, category.icon])).toEqual([
      ['rent', null],
      ['food', null],
    ]);
  });

  it('adds a category with an icon', async () => {
    const api = fixtureStore();

    await expect(
      api('/api/ledgers/1/months/2026-11/categories', { method: 'POST', body: { name: 'Pets', icon: 'dog' } }),
    ).resolves.toMatchObject({ displayName: 'Pets', icon: 'dog' });
    expect((await november(api)).at(-1)).toMatchObject({ displayName: 'Pets', icon: 'dog' });
  });
});

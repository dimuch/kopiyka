import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  centsToInput,
  convertPreview,
  dayLabel,
  dayMonth,
  eur,
  kyivMonth,
  kyivToday,
  monthCaption,
  monthLabel,
  monthName,
  monthWeeks,
  normalizeAmount,
  normalizeBalance,
  normalizePlanned,
  numericDate,
  otherAmountText,
  parseDate,
  shiftMonth,
  shortDate,
  shortMonthLabel,
  toCents,
  uah,
} from '@/format';

describe('monthCaption', () => {
  it.each([
    ['Income', '2026-11', 'INCOME ’26'],
    ['Expenses', '2026-11', 'EXPENSES ’26'],
    ['Budget', '2026-11', 'BUDGET ’26'],
    ['Statistics', '2026-11', 'STATISTICS ’26'],
    // The year follows the month across New Year.
    ['Income', shiftMonth('2026-12', 1), 'INCOME ’27'],
  ])('%s in %s → %s', (title, month, caption) => {
    expect(monthCaption(title, month)).toBe(caption);
  });
});

describe('format: month labels', () => {
  it('labels a month short', () => {
    expect(shortMonthLabel('2027-01')).toBe('Jan 2027');
    expect(shortMonthLabel('2026-09')).toBe('Sep 2026');
  });
});

describe('format: amounts', () => {
  it('turns decimal strings into cents', () => {
    expect(toCents('12.5')).toBe(1250);
    expect(toCents('7')).toBe(700);
    expect(toCents('0.05')).toBe(5);
    expect(toCents('12.50')).toBe(1250);
    expect(toCents('1234.56')).toBe(123456);
    expect(toCents('-3.05')).toBe(-305);
    expect(toCents('-0.50')).toBe(-50);
  });

  it('normalizes typed amounts, accepting a comma', () => {
    const ok: [string, string][] = [
      ['12,5', '12.50'],
      [' 7 ', '7.00'],
      ['007.5', '7.50'],
      ['12.', '12.00'],
      ['0.01', '0.01'],
      ['99999999.99', '99999999.99'],
    ];
    for (const [typed, normalized] of ok) expect(normalizeAmount(typed)).toBe(normalized);
    for (const bad of ['0', '0.00', '1.234', '123456789', '-1', 'abc', '', '.5', '1,5,0']) {
      expect(normalizeAmount(bad)).toBeNull();
    }
  });

  it('normalizes typed planned amounts, allowing €0', () => {
    for (const [typed, normalized] of [
      ['0', '0.00'],
      ['0.00', '0.00'],
      ['120', '120.00'],
      ['12,5', '12.50'],
      [' 7 ', '7.00'],
      ['007.5', '7.50'],
      ['12.', '12.00'],
      ['99999999.99', '99999999.99'],
    ]) {
      expect(normalizePlanned(typed!), typed).toBe(normalized);
    }
    for (const bad of ['-1', '-0', '1.234', '123456789', 'abc', '', '.5', '1,5,0']) {
      expect(normalizePlanned(bad), bad).toBeNull();
    }
  });

  it('formats euros with cents only when there are any', () => {
    expect(eur(151500)).toBe('€1,515');
    expect(eur(1250)).toBe('€12.50');
    expect(eur(5)).toBe('€0.05');
    expect(eur(0)).toBe('€0');
    expect(eur(100)).toBe('€1');
    expect(eur(123456789)).toBe('€1,234,567.89');
    expect(eur(-305)).toBe('−€3.05');
  });

  it('formats hryvnias as whole amounts, rounding halves away from zero', () => {
    expect(uah(63104)).toBe('₴631');
    expect(uah(63149)).toBe('₴631');
    expect(uah(63150)).toBe('₴632');
    expect(uah(49)).toBe('₴0');
    expect(uah(50)).toBe('₴1');
    expect(uah(12345678)).toBe('₴123,457');
    // Negative halves round away from zero too, mirroring the positive ones.
    expect(uah(-63150)).toBe('−₴632');
    expect(uah(-63149)).toBe('−₴631');
    expect(uah(-50)).toBe('−₴1');
    expect(uah(-49)).toBe('₴0');
  });

  it('previews conversions rounding half up, like the server', () => {
    // 12.50 × 50.4830 = 631.0375 → 631.04
    expect(convertPreview(1250, 'EUR', 50.483)).toBe(63104);
    // 0.01 × 50.0050 = 0.50005 → 0.50
    expect(convertPreview(1, 'EUR', 50.005)).toBe(50);
    // 1000.00 / 50.4830 = 19.8086… → 19.81
    expect(convertPreview(100000, 'UAH', 50.483)).toBe(1981);
    // 25.00 / 50 = 0.50 exactly
    expect(convertPreview(2500, 'UAH', 50)).toBe(50);
    // 0.25 / 50 = 0.005 → 0.01 (half up)
    expect(convertPreview(25, 'UAH', 50)).toBe(1);
  });

  it('writes cents back as an input value', () => {
    expect(centsToInput(1250)).toBe('12.50');
    expect(centsToInput(5)).toBe('0.05');
    expect(centsToInput(0)).toBe('0.00');
    expect(centsToInput(100000)).toBe('1000.00');
  });

  it('derives the other currency field, empty without a valid amount or a rate', () => {
    expect(otherAmountText('12,5', 'EUR', 50.483)).toBe('631.04');
    expect(otherAmountText('1000', 'UAH', 50.483)).toBe('19.81');
    expect(otherAmountText('abc', 'EUR', 50.483)).toBe('');
    expect(otherAmountText('12.50', 'EUR', null)).toBe('');
    expect(otherAmountText('0', 'EUR', 50.483)).toBe('');
  });
});

describe('format: dates', () => {
  const at = (iso: string) => new Date(iso);

  it('parses a date as local noon, also on a DST-switch day', () => {
    const d = parseDate('2026-03-29');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 29, 12]);
  });

  it('adds days across month, year and leap-day ends', () => {
    expect(addDays('2026-10-01', -1)).toBe('2026-09-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
  });

  it('reads today in Kyiv in winter (UTC+2)', () => {
    expect(kyivToday(at('2026-01-15T21:59:59Z'))).toBe('2026-01-15'); // 23:59:59 Kyiv
    expect(kyivToday(at('2026-01-15T22:00:00Z'))).toBe('2026-01-16'); // 00:00 Kyiv
  });

  it('reads today in Kyiv around the spring switch (29 Mar 2026, 03:00 → 04:00)', () => {
    expect(kyivToday(at('2026-03-28T21:59:59Z'))).toBe('2026-03-28'); // 23:59:59 (UTC+2)
    expect(kyivToday(at('2026-03-28T22:00:00Z'))).toBe('2026-03-29'); // 00:00
    expect(kyivToday(at('2026-03-29T00:59:59Z'))).toBe('2026-03-29'); // 02:59:59, just before the switch
    expect(kyivToday(at('2026-03-29T01:00:00Z'))).toBe('2026-03-29'); // 04:00 (UTC+3)
    expect(kyivToday(at('2026-03-29T20:59:59Z'))).toBe('2026-03-29'); // 23:59:59
    expect(kyivToday(at('2026-03-29T21:00:00Z'))).toBe('2026-03-30'); // 00:00
  });

  it('reads today in Kyiv around the autumn switch (26 Oct 2025, 04:00 → 03:00)', () => {
    expect(kyivToday(at('2025-10-25T20:59:59Z'))).toBe('2025-10-25'); // 23:59:59 (UTC+3)
    expect(kyivToday(at('2025-10-25T21:00:00Z'))).toBe('2025-10-26'); // 00:00
    expect(kyivToday(at('2025-10-26T21:59:59Z'))).toBe('2025-10-26'); // 23:59:59 (UTC+2)
    expect(kyivToday(at('2025-10-26T22:00:00Z'))).toBe('2025-10-27'); // 00:00
  });

  it('reads the month in Kyiv across New Year', () => {
    expect(kyivMonth(at('2026-12-31T21:59:59Z'))).toBe('2026-12');
    expect(kyivMonth(at('2026-12-31T22:00:00Z'))).toBe('2027-01');
  });

  it('shifts months across year ends', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-10', 0)).toBe('2026-10');
    expect(shiftMonth('2026-03', -15)).toBe('2024-12');
    expect(shiftMonth('2026-10', 14)).toBe('2027-12');
  });

  it('labels months and days', () => {
    expect(monthName('2026-02')).toBe('February');
    expect(monthLabel('2026-10')).toBe('October 2026');
    expect(dayLabel('2026-09-29')).toBe('TUE 29 SEP');
    expect(dayLabel('2027-01-01')).toBe('FRI 1 JAN');
    expect(dayMonth('2026-12-25')).toBe('25 Dec');
    expect(dayMonth('2026-09-01')).toBe('1 Sep');
    expect(shortDate('2026-10-06')).toBe('6 Oct 2026');
    expect(shortDate('2026-03-29')).toBe('29 Mar 2026');
    // Three letters on every platform; ICU's en-GB says 'Sept'.
    expect(shortDate('2026-09-06')).toBe('6 Sep 2026');
    expect(numericDate('2026-10-13')).toBe('13/10/2026');
    expect(numericDate('2027-01-01')).toBe('01/01/2027');
  });
});

describe('normalizeBalance', () => {
  it.each([
    ['120', '120.00'],
    ['-35', '-35.00'],
    ['\u221235,5', '-35.50'],
    [' 12.05 ', '12.05'],
    ['0', '0.00'],
    ['-0', '0.00'],
  ])('reads %j as %j', (typed, amount) => {
    expect(normalizeBalance(typed)).toBe(amount);
  });

  it.each(['', '-', '12.345', '123456789', '1e3', '--5'])('refuses %j', (typed) => {
    expect(normalizeBalance(typed)).toBeNull();
  });
});

describe('monthWeeks', () => {
  afterEach(() => vi.unstubAllEnvs());

  const shape = (month: string) => {
    const weeks = monthWeeks(month);
    return {
      blanks: weeks[0]!.findIndex((date) => date !== null),
      days: weeks.flat().filter((date) => date !== null).length,
      weeks: weeks.length,
    };
  };

  it.each([
    ['2026-06', 0, 30, 5], // starts on Monday
    ['2026-11', 6, 30, 6], // starts on Sunday
    ['2027-02', 0, 28, 4], // 28 days from a Monday: no blanks at all
    ['2028-02', 1, 29, 5], // leap year
    ['2026-12', 1, 31, 5], // the next month is in another year
    ['2026-03', 6, 31, 6], // the clocks change on the 29th
  ])('%s has %i blanks, %i days and %i weeks', (month, blanks, days, weeks) => {
    expect(shape(month)).toEqual({ blanks, days, weeks });
  });

  it('puts each date under its weekday, from Monday, with null outside the month', () => {
    const weeks = monthWeeks('2026-11');
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks[1]).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      '2026-11-07',
      '2026-11-08',
    ]);
    expect(weeks[5]).toEqual(['2026-11-30', null, null, null, null, null, null]);
  });

  it.each(['Pacific/Kiritimati', 'America/Los_Angeles'])('is the same on a device in %s', (timeZone) => {
    vi.stubEnv('TZ', timeZone);
    expect(shape('2026-06')).toEqual({ blanks: 0, days: 30, weeks: 5 });
  });
});

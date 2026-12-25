import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app.js';
import { centsToString, convert, type Currency, e4ToString, rateToE4, toCents } from '../money.js';
import { getEurUahRate, isAfterRateHorizon, rateUnavailableReason } from './service.js';

/** An amount in both currencies with the rate between them, as decimal strings ready to store. */
export interface PricedAmount {
  amountEur: string;
  amountUah: string;
  rate: string;
}

/**
 * The amounts to store for `amount`, at the NBU rate of its date. Replies 400/503 and returns null when it can't;
 * other errors (DB) propagate as a 500. `what` names the thing priced in the log.
 */
export async function priceAtDate(
  { db, fetchRate, now }: AppDeps,
  req: FastifyRequest,
  reply: FastifyReply,
  { date, amount, currency }: { date: string; amount: string; currency: Currency },
  what: 'expense' | 'savings entry',
): Promise<PricedAmount | null> {
  if (isAfterRateHorizon(date, now())) {
    reply.code(400).send({ error: 'date_in_future' });
    return null;
  }
  let rateE4: bigint;
  try {
    rateE4 = rateToE4((await getEurUahRate(db, fetchRate, date)).eurUah);
  } catch (err) {
    if (!rateUnavailableReason(err)) throw err;
    req.log.warn({ err, date }, `EUR rate unavailable for ${what}`);
    reply.code(503).send({ error: 'rate_unavailable' });
    return null;
  }
  const { eurCents, uahCents } = convert(toCents(amount), currency, rateE4);
  return { amountEur: centsToString(eurCents), amountUah: centsToString(uahCents), rate: e4ToString(rateE4) };
}

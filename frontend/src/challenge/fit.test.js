import { describe, expect, it } from 'vitest';
import { decidePulse } from './decision.js';
import { previewOrders, settleRound, startChallenge, submitDecision } from './engine.js';
import { defaultFitLimits } from './fit.js';
import { challengeSetup, market } from './market.js';

const dates = ['2026-10-12', '2026-10-13', '2026-10-14'];
const bought = symbol => ({ type: 'buy', symbol });
const sold = symbol => ({ type: 'sell', symbol });
const closes = { A: 10_000, B: 10_000, C: 10_000, D: 10_000 };

function portfolio({ sectorBps = 3500, cashCents = 800_000, aShares = 20, bSector = 'Technology', bClose = closes.B } = {}) {
  return startChallenge({
    cashCents, sessionDates: dates, dataVersion: 'fit-test',
    fitLimits: { stockBps: 2500, sectorBps },
    stocks: Object.entries(closes).map(([symbol, closeCents]) => ({
      symbol, closeCents: symbol === 'B' ? bClose : closeCents, shares: symbol === 'A' ? aShares : 0, buyCandidate: true,
      sector: symbol === 'B' ? bSector : symbol === 'D' ? 'Energy' : 'Technology',
    })),
  });
}

function lock(game, visitor, pulse = []) {
  const first = submitDecision(game, game.round, 'visitor', visitor);
  return submitDecision(first, game.round, 'pulse', pulse);
}

function session(game, openCents = closes, closeCents = closes) {
  return { dataVersion: 'fit-test', date: dates[game.round], openCents, closeCents };
}

describe('portfolio fit for both participants', () => {
  it('scores the $10,000 example 10/20 at 35% and permits exactly 40%', () => {
    const game = portfolio();
    const blocked = previewOrders(game, 'visitor', [bought('B')]);
    expect(blocked.orders[0].fit).toMatchObject({
      status: 'blocked', score: 10, shares: 20, stockValue: 200_000, sectorValue: 400_000, equityCents: 1_000_000,
    });
    expect(blocked.remainingCents).toBe(800_000);
    for (const player of ['visitor', 'pulse']) {
      expect(() => submitDecision(game, 1, player, [bought('B')])).toThrow(/35% sector limit/);
    }
    const wide = portfolio({ sectorBps: 4000 });
    const locked = lock(wide, [bought('B')]);
    expect(locked.visitor.pending.orders[0].fit).toMatchObject({ status: 'pass', score: 20 });
    expect(settleRound(locked, 1, session(wide)).visitor.positions).toEqual({ A: 20, B: 20 });
  });

  it('permits exact stock equality, counts existing shares, and does not auto-sell excess', () => {
    const starting = portfolio({ aShares: 5, cashCents: 950_000 });
    expect(previewOrders(starting, 'visitor', [bought('A')]).orders[0].fit)
      .toMatchObject({ status: 'pass', score: 20, stockValue: 250_000 });
    const high = portfolio({ aShares: 40, cashCents: 600_000 });
    const locked = lock(high, [sold('A')]);
    const result = settleRound(locked, 1, session(high));
    expect(result.visitor.positions).toEqual({});
    expect(result.pulse.positions).toEqual({ A: 40 });
    expect(previewOrders(high, 'visitor', [bought('A')]).orders[0].fit).toMatchObject({ status: 'blocked', score: 0 });
  });

  it('counts earlier buys cumulatively and gives rejected reservations back to later candidates', () => {
    const game = portfolio({ sectorBps: 4000 });
    const preview = previewOrders(game, 'visitor', [bought('C'), bought('B'), bought('D')]);
    expect(preview.orders.map(row => row.fit.status)).toEqual(['pass', 'blocked', 'pass']);
    expect(preview.orders[1].fit.sectorValue).toBe(600_000);
    expect(preview.remainingCents).toBe(400_000);
    const swapped = previewOrders(game, 'visitor', [bought('B'), bought('C')]);
    expect(swapped.orders.map(row => [row.symbol, row.fit.score])).toEqual([['B', 20], ['C', 10]]);
    expect(previewOrders(game, 'visitor', [sold('A'), bought('B'), bought('C')]).orders.at(-1).fit.status)
      .toBe('blocked');
  });

  it('blocks buys independently for missing sector and cash', () => {
    const incomplete = portfolio({ bSector: '' });
    expect(previewOrders(incomplete, 'visitor', [bought('B')]).orders[0].fit)
      .toMatchObject({ status: 'unavailable', reason: 'Missing sector for B.' });
    const lowCash = portfolio({ cashCents: 1000 });
    expect(previewOrders(lowCash, 'visitor', [bought('B')]).orders[0].fit)
      .toMatchObject({ status: 'unaffordable', reason: 'Budget below one share.' });
    expect(() => lock(lowCash, [bought('B')])).toThrow(/below one share/);
  });

  it('rechecks open values cumulatively, rejecting only the newly over-limit fill', () => {
    const game = portfolio({ sectorBps: 6000 });
    const locked = lock(game, [bought('B'), bought('C')], [bought('C'), bought('B')]);
    const result = settleRound(locked, 1, session(game, { ...closes, A: 15_000 }));
    expect(result.visitor.ledger.map(row => [row.symbol, row.status])).toEqual([['B', 'filled'], ['C', 'rejected']]);
    expect(result.pulse.ledger.map(row => [row.symbol, row.status])).toEqual([['C', 'filled'], ['B', 'rejected']]);
    expect(result.visitor.positions).toEqual({ A: 20, B: 20 });
    expect(result.visitor.cashCents).toBe(600_000);
    expect(result.visitor.ledger.at(-1).reason).toMatch(/60% sector limit/);
  });

  it('uses the actual open share count, not the closing preview quantity', () => {
    const game = portfolio({ sectorBps: 3980, bClose: 11_000 });
    const locked = lock(game, [bought('B')]);
    expect(locked.visitor.pending.orders[0].fit).toMatchObject({ shares: 18, score: 20 });
    const result = settleRound(locked, 1, session(game));
    expect(result.visitor.ledger[0]).toMatchObject({
      status: 'rejected', shares: 0, fit: { shares: 20, score: 10 },
    });
    expect(result.visitor.cashCents).toBe(800_000);
  });

  it('does not buy without an opening valuation and does not block a valid sale', () => {
    const game = portfolio({ sectorBps: 4000 });
    const locked = lock(game, [sold('A'), bought('B')]);
    const opened = settleRound(locked, 1, session(game, { ...closes, B: null }));
    expect(opened.visitor.ledger[0].status).toBe('filled');
    expect(opened.visitor.ledger[1]).toMatchObject({ status: 'rejected', reason: 'Fit unavailable: Missing valid price for B.' });
    const missingHoldingQuote = settleRound(locked, 1, session(game, { ...closes, A: null }));
    expect(missingHoldingQuote.visitor.ledger[1].fit.status).toBe('unavailable');
  });

  it('values each account at the latest close and can score the same stock differently', () => {
    const game = portfolio({ sectorBps: 4000 });
    const locked = lock(game, [sold('A')]);
    const next = settleRound(locked, 1, session(game, closes, { ...closes, A: 25_000 }));
    const check = player => previewOrders(next, player, [bought('B')]).orders[0].fit;
    expect(check('visitor')).toMatchObject({ status: 'pass', score: 20 });
    expect(check('pulse')).toMatchObject({ status: 'blocked', score: 10, sectorValue: 700_000 });
    expect(previewOrders(next, 'pulse', [sold('A')]).orders).toHaveLength(1);
  });

  it('keeps the existing Pulse score while a 35% cap blocks MINT-X and 40% allows it', () => {
    const run = sectorBps => decidePulse(startChallenge(challengeSetup(806_950, [
      { symbol: 'COVE-X', shares: 18 }, { symbol: 'MINT-X', shares: 0, buyCandidate: true },
    ], { ...defaultFitLimits, sectorBps })), market);
    const blocked = run(3500);
    const allowed = run(4000);
    const mint = decision => decision.candidates.find(row => row.symbol === 'MINT-X');
    expect(blocked.orders).toEqual([]);
    expect(mint(blocked)).toMatchObject({ score: { label: '64/80' }, fit: { score: 10, status: 'blocked' } });
    expect(allowed.orders).toEqual([bought('MINT-X')]);
    expect(mint(allowed)).toMatchObject({ score: { label: '64/80' }, fit: { score: 20, status: 'pass' } });
  });
});

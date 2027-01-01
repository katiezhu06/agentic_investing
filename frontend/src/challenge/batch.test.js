import { describe, expect, it } from 'vitest';
import { previewOrders, settleRound, startChallenge, submitDecision } from './engine.js';

const buy = symbol => ({ type: 'buy', symbol });
const sell = symbol => ({ type: 'sell', symbol });
const dates = ['2026-10-12', '2026-10-13', '2026-10-14'];
const dataVersion = 'batch-1';
const prices = { A: 10000, B: 10000, C: 10000, D: 10000, E: 10000, F: 10000 };
const session = { dataVersion, date: dates[1], openCents: prices, closeCents: prices };

// $7,500 invested + $2,500 cash gives a $2,000 per-ticker limit.
function start(cashCents = 250_000) {
  const stocks = Object.entries(prices).map(([symbol, closeCents]) => ({
    symbol, closeCents, shares: ['A', 'B', 'C'].includes(symbol) ? 25 : 0, buyCandidate: true,
  }));
  return startChallenge({ cashCents, stocks, dataVersion, sessionDates: dates });
}

function lock(game, visitor, pulse = []) {
  const first = submitDecision(game, game.round, 'visitor', visitor);
  return submitDecision(first, game.round, 'pulse', pulse);
}

describe('one ordered plan per participant and round', () => {
  it('previews the visitor priority without locking and ignores proceeds and caller-supplied budgets', () => {
    const game = start();
    const choices = [sell('A'), { ...buy('D'), budgetCents: 1_000_000 }, buy('E')];
    expect(previewOrders(game, 'visitor', choices)).toEqual({
      remainingCents: 0,
      orders: [
        { type: 'sell', symbol: 'A', budgetCents: 0 },
        { type: 'buy', symbol: 'D', budgetCents: 200_000 },
        { type: 'buy', symbol: 'E', budgetCents: 50_000 },
      ],
    });
    expect(game.visitor.pending).toBeNull();
    const locked = lock(game, choices, [buy('E'), buy('D')]);
    choices[1].symbol = 'F';
    const result = settleRound(locked, 1, session);
    expect(result.visitor.positions).toEqual({ B: 25, C: 25, D: 20, E: 5 });
    expect(result.pulse.positions).toEqual({ A: 25, B: 25, C: 25, D: 5, E: 20 });
    expect(result.visitor.cashCents).toBe(250_000);
    expect(result.pulse.cashCents).toBe(0);
    expect(result.visitor.ledger.map(entry => entry.cashCents)).toEqual([500_000, 300_000, 250_000]);
    expect(result.visitor.ledger.every(entry => entry.equityCents === 1_000_000)).toBe(true);
  });

  it('can close three positions at once with zero cash, then use proceeds in the next round', () => {
    const game = start(0);
    const exits = [sell('A'), sell('B'), sell('C')];
    expect(() => submitDecision(game, 1, 'visitor', [...exits, buy('D')])).toThrow(/cash/);
    expect(game.visitor.pending).toBeNull();
    const result = settleRound(lock(game, exits, exits), 1, session);
    for (const player of ['visitor', 'pulse']) {
      expect(result[player].positions).toEqual({});
      expect(result[player].cashCents).toBe(750_000);
      expect(result[player].ledger).toHaveLength(3);
    }
    const next = lock(result, [buy('D'), buy('F')]);
    expect(next.visitor.pending.remainingCents).toBe(450_000);
    expect(next.visitor.pending.orders.map(item => item.budgetCents)).toEqual([150_000, 150_000]);
  });

  it('prevents normalized duplicates, mixed wait, unowned sells and oversubscribed plans', () => {
    const game = start();
    for (const choices of [
      [buy(' a '), sell('A')], [buy('D'), buy('d')], [sell('A'), sell('a')],
      [{ type: 'wait' }, buy('D')], [sell('A'), sell('F')], [buy('D'), buy('E'), buy('F')],
    ]) {
      expect(() => submitDecision(game, 1, 'visitor', choices)).toThrow();
      expect(game.visitor.pending).toBeNull();
    }
    expect(game.visitor.cashCents).toBe(250_000);
  });

  it('marks an empty batch as one wait, locks once, and rejects stale replays', () => {
    const locked = lock(start(), [sell('A'), sell('B')]);
    expect(() => submitDecision(locked, 1, 'visitor', [])).toThrow(/locked/);
    expect(() => submitDecision(locked, 1, 'pulse', [])).toThrow(/locked/);
    const result = settleRound(locked, 1, session);
    expect(result.pulse.ledger).toEqual([expect.objectContaining({ type: 'wait', status: 'waited' })]);
    expect(result.visitor.ledger).toHaveLength(2);
    expect(() => settleRound(result, 1, session)).toThrow(/settled/);
  });

  it('keeps the locked settlement input read-only when revealing the plan', () => {
    const locked = lock(start(), [buy('D')]);
    expect(() => { locked.visitor.pending.orders[0].budgetCents = 1; }).toThrow(TypeError);
    expect(() => { locked.visitor.pending.orders.push(sell('A')); }).toThrow(TypeError);
    expect(() => { locked.visitor.pending.orders = []; }).toThrow(TypeError);
    expect(settleRound(locked, 1, session).visitor.positions.D).toBe(20);
  });

  it('keeps the second budget fixed when an opening quote is missing or gaps above the first budget', () => {
    const locked = lock(start(), [buy('D'), buy('E')], [sell('A'), sell('B')]);
    const result = settleRound(locked, 1, {
      ...session, openCents: { ...prices, A: null, D: 201_000 },
    });
    expect(result.visitor.ledger.map(row => row.status)).toEqual(['rejected', 'filled']);
    expect(result.visitor.positions.E).toBe(5);
    expect(result.visitor.cashCents).toBe(200_000);
    expect(result.pulse.ledger.map(row => row.status)).toEqual(['cancelled', 'filled']);
    expect(result.pulse.positions).toEqual({ A: 25, C: 25 });
    expect(result.pulse.cashCents).toBe(500_000);
    const retry = settleRound(locked, 1, { ...session, openCents: { ...prices, D: null } });
    expect(retry.visitor.ledger[0].status).toBe('cancelled');
    expect(retry.visitor.positions.E).toBe(5);
  });

  it('blocks the entire round on a missing closing valuation and settles a corrected retry once', () => {
    const locked = lock(start(), [sell('A'), buy('D')], [buy('F'), sell('B')]);
    expect(() => settleRound(locked, 1, { ...session, closeCents: { ...prices, F: null } })).toThrow(/price/);
    expect(locked.visitor.ledger).toEqual([]);
    expect(locked.pulse.ledger).toEqual([]);
    expect(locked.visitor.positions.A).toBe(25);
    expect(locked.pulse.positions.B).toBe(25);
    const result = settleRound(locked, 1, session);
    expect(result.visitor.ledger).toHaveLength(2);
    expect(result.pulse.ledger).toHaveLength(2);
    expect(result.visitor.equityCents).toBe(1_000_000);
    expect(result.pulse.equityCents).toBe(1_000_000);
  });
});

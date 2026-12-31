import { describe, expect, it } from 'vitest';
import { resetChallenge, settleRound, startChallenge, submitDecision } from './engine.js';

// Fictional Step 01 scenario. All prices are cents.
function setup() {
  return {
    cashCents: 400_000,
    dataVersion: 'sample-v1',
    sessionDates: ['2026-12-17', '2026-12-18', '2026-12-21'],
    stocks: [
      { symbol: ' nova-x ', shares: 10, closeCents: 20_000 },
      { symbol: 'ARC-X', shares: 20, closeCents: 10_000 },
      { symbol: 'LUMA-X', shares: 40, closeCents: 5_000 },
      { symbol: 'VALE-X', shares: 0, closeCents: 8_000 },
    ],
  };
}

const next = {
  date: '2026-12-18',
  dataVersion: 'sample-v1',
  openCents: { 'NOVA-X': 20_000, 'ARC-X': 10_000, 'LUMA-X': 5_000, 'VALE-X': 8_000 },
  closeCents: { 'NOVA-X': 21_000, 'ARC-X': 9_500, 'LUMA-X': 5_000, 'VALE-X': 8_400 },
};
const wait = { type: 'wait' };
const sell = { type: 'sell', symbol: 'NOVA-X' };
const buy = { type: 'buy', symbol: 'VALE-X' };

function lock(game, visitor, pulse = wait) {
  const first = submitDecision(game, game.round, 'visitor', visitor);
  return submitDecision(first, game.round, 'pulse', pulse);
}

describe('starting portfolio', () => {
  it('copies actual holdings and cash, keeping observations outside the positions', () => {
    const input = setup();
    const game = startChallenge(input);
    expect(game.visitor).toEqual({
      positions: { 'NOVA-X': 10, 'ARC-X': 20, 'LUMA-X': 40 },
      cashCents: 400_000, investedCents: 600_000, equityCents: 1_000_000,
      returnPct: 0, pending: null, ledger: [],
    });
    expect(game.pulse).toEqual(game.visitor);
    expect(game.visitor.positions).not.toBe(game.pulse.positions);
    expect(game.visitor.ledger).not.toBe(game.pulse.ledger);
    expect(game.snapshot.tradable).not.toContain('VALE-X');
    expect(() => submitDecision(game, 1, 'visitor', buy)).toThrow(/outside challenge/);
    input.stocks[0].shares = 90;
    input.sessionDates.length = 0;
    expect(game.snapshot.positions['NOVA-X']).toBe(10);
    expect(game.snapshot.sessionDates).toHaveLength(3);
    expect(() => { game.snapshot.closeCents['NOVA-X'] = 1; }).toThrow();
  });

  it('values custom quantities for both participants and supports a fully invested start', () => {
    const input = setup();
    input.cashCents = 0;
    input.stocks[0].shares = 5;
    const game = startChallenge(input);
    expect(game.visitor.equityCents).toBe(500_000);
    expect(game.pulse.equityCents).toBe(500_000);
    expect(game.snapshot.buyLimitCents).toBe(100_000);
    expect(() => submitDecision(game, 1, 'pulse', { type: 'buy', symbol: 'ARC-X' })).toThrow(/cash/);
    expect(settleRound(lock(game, wait, sell), 1, next).pulse.cashCents).toBe(100_000);
  });

  it.each([
    ['duplicate symbol', input => { input.stocks[1].symbol = 'NOVA-X'; }],
    ['empty symbol', input => { input.stocks[1].symbol = ' '; }],
    ['negative shares', input => { input.stocks[0].shares = -1; }],
    ['fractional shares', input => { input.stocks[1].shares = 0.5; }],
    ['missing quote', input => { delete input.stocks[2].closeCents; }],
    ['invalid quote', input => { input.stocks[0].closeCents = Infinity; }],
    ['negative cash', input => { input.cashCents = -1; }],
    ['fractional cents', input => { input.cashCents = 0.01; }],
    ['non-numeric cash', input => { input.cashCents = '500'; }],
    ['unsafe equity', input => { input.cashCents = Number.MAX_SAFE_INTEGER; }],
    ['zero equity', input => { input.stocks = [input.stocks[3]]; input.cashCents = 0; }],
    ['invalid date', input => { input.sessionDates[0] = '2026-02-31'; }],
    ['unordered dates', input => { input.sessionDates.reverse(); }],
  ])('rejects %s', (_, edit) => {
    const input = setup();
    edit(input);
    expect(() => startChallenge(input)).toThrow();
  });
});

describe('independent execution and valuation', () => {
  it('sells NOVA-X only for the visitor, marks both accounts to the close, and resets', () => {
    const game = startChallenge(setup());
    const locked = lock(game, sell);
    expect(locked.visitor.positions['NOVA-X']).toBe(10);
    expect(locked.visitor.cashCents).toBe(400_000);
    expect(locked.visitor.ledger).toEqual([]);
    const result = settleRound(locked, 1, next);
    expect(result.visitor).toMatchObject({
      cashCents: 600_000, equityCents: 990_000, returnPct: -1, pending: null,
      positions: { 'ARC-X': 20, 'LUMA-X': 40 },
    });
    expect(result.visitor.positions).not.toHaveProperty('NOVA-X');
    expect(result.pulse.positions).toEqual(game.snapshot.positions);
    expect(result.pulse).toMatchObject({ cashCents: 400_000, equityCents: 1_000_000, returnPct: 0 });
    expect(result.visitor.ledger).toEqual([{
      round: 1, type: 'sell', symbol: 'NOVA-X', budgetCents: 0, status: 'filled', reason: null,
      decisionDate: '2026-12-17', sessionDate: '2026-12-18', shares: 10, fillCents: 20_000,
      cashCents: 600_000, equityCents: 990_000,
    }]);
    expect(result.pulse.ledger).toEqual([expect.objectContaining({
      type: 'wait', status: 'waited', shares: 0, fillCents: null, equityCents: 1_000_000,
    })]);
    expect(game.snapshot).toEqual(startChallenge(setup()).snapshot);
    expect(resetChallenge(result.snapshot)).toEqual(game);
  });

  it('buys a selected zero-share candidate and aggregates additions independently', () => {
    const input = setup();
    input.stocks[3].buyCandidate = true;
    const game = startChallenge(input);
    const result = settleRound(lock(game, buy, { type: 'buy', symbol: 'arc-x' }), 1, next);
    expect(result.visitor.positions).toEqual({ ...game.snapshot.positions, 'VALE-X': 25 });
    expect(result.visitor.cashCents).toBe(200_000);
    expect(result.visitor.equityCents).toBe(1_010_000);
    expect(result.pulse.positions).toEqual({ ...game.snapshot.positions, 'ARC-X': 40 });
    expect(result.pulse.cashCents).toBe(200_000);
    expect(result.pulse.equityCents).toBe(990_000);
  });

  it('rounds budgets and shares down, keeping the remaining cents in cash', () => {
    const game = startChallenge({ ...setup(), cashCents: 400_004 });
    const locked = lock(game, { type: 'buy', symbol: 'NOVA-X' });
    expect(locked.visitor.pending.orders[0].budgetCents).toBe(200_000);
    const result = settleRound(locked, 1, { ...next, openCents: { 'NOVA-X': 20_100 } });
    expect(result.visitor.positions['NOVA-X']).toBe(19);
    expect(result.visitor.cashCents).toBe(219_104);
  });

  it('caps a buy at cash and records a price gap without spending money', () => {
    const game = startChallenge({ ...setup(), cashCents: 10_000 });
    const locked = lock(game, { type: 'buy', symbol: 'ARC-X' });
    expect(locked.visitor.pending.orders[0].budgetCents).toBe(10_000);
    const result = settleRound(locked, 1, { ...next, openCents: { 'ARC-X': 10_001 } });
    expect(result.visitor.ledger[0]).toMatchObject({ status: 'rejected', reason: 'Budget below one share' });
    expect(result.visitor.positions).toEqual(game.snapshot.positions);
    expect(result.visitor.cashCents).toBe(10_000);
  });

  it('cancels missing opens and rejects invalid prices without partially settling either account', () => {
    const game = startChallenge(setup());
    const locked = lock(game, wait, sell);
    const cancelled = settleRound(locked, 1, { ...next, openCents: {} });
    expect(cancelled.pulse.ledger[0].status).toBe('cancelled');
    expect(cancelled.pulse.positions).toEqual(game.snapshot.positions);
    for (const open of [0, -1, NaN, Infinity, 1.5]) {
      expect(() => settleRound(locked, 1, { ...next, openCents: { 'NOVA-X': open } })).toThrow(/open/);
    }
    const missingClose = { ...next.closeCents };
    delete missingClose['NOVA-X'];
    const selling = lock(game, sell);
    expect(() => settleRound(selling, 1, { ...next, closeCents: missingClose })).toThrow(/price/);
    expect(selling.visitor.ledger).toEqual([]);
    expect(selling.visitor.positions['NOVA-X']).toBe(10);
    expect(selling.pulse.pending.orders).toEqual([]);
  });

  it('rejects unowned sales, duplicate actions and stale settlements across rounds', () => {
    const game = startChallenge(setup());
    const one = submitDecision(game, 1, 'visitor', sell);
    expect(() => submitDecision(one, 1, 'visitor', wait)).toThrow(/locked/);
    expect(() => settleRound(one, 1, next)).toThrow(/both/);
    const both = submitDecision(one, 1, 'pulse', wait);
    expect(() => settleRound(both, 1, { ...next, date: '2026-12-21' })).toThrow(/session/);
    expect(() => settleRound(both, 1, { ...next, dataVersion: 'other' })).toThrow(/version/);
    const result = settleRound(both, 1, next);
    expect(() => settleRound(result, 1, next)).toThrow(/settled/);
    expect(() => submitDecision(result, 1, 'visitor', wait)).toThrow(/settled/);
    expect(() => submitDecision(result, 2, 'visitor', sell)).toThrow(/No shares/);
    const final = settleRound(lock(result, wait, wait), 2, { ...next, date: '2026-12-21' });
    expect(final.visitor.ledger).toHaveLength(2);
    expect(() => submitDecision(final, 3, 'visitor', wait)).toThrow(/unavailable/);
  });

  it('keeps the same starting budget after a change in value and restores the starting accounts', () => {
    const game = startChallenge(setup());
    const dayTwo = settleRound(lock(game, sell), 1, next);
    const decision = { type: 'buy', symbol: 'NOVA-X' };
    const locked = submitDecision(dayTwo, 2, 'visitor', decision);
    expect(locked.visitor.pending.orders[0].budgetCents).toBe(200_000);
    expect(locked.pulse.pending).toBeNull();
    expect(resetChallenge(locked.snapshot)).toEqual(game);
  });

  it('does not settle a purchase without a closing valuation for the newly acquired shares', () => {
    const input = setup();
    input.stocks[3].buyCandidate = true;
    const locked = lock(startChallenge(input), sell, buy);
    const closeCents = { ...next.closeCents };
    delete closeCents['VALE-X'];
    expect(() => settleRound(locked, 1, { ...next, closeCents })).toThrow(/price/);
    expect(locked.visitor.cashCents).toBe(400_000);
    expect(locked.pulse.ledger).toEqual([]);
    const result = settleRound(locked, 1, next);
    expect(result.pulse.positions['VALE-X']).toBe(25);
    expect(result.visitor.ledger).toHaveLength(1);
  });
});

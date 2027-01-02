import { describe, expect, it } from 'vitest';
import { startChallenge } from './engine.js';
import { defaultFitLimits } from './fit.js';
import { challengeSetup, marketFor } from './market.js';
import {
  beginProgress, lockProgress, nextRound, restoreProgress, roundLimit, serializeProgress, settleProgress,
} from './progress.js';

const start = (limits = defaultFitLimits) => beginProgress(startChallenge(challengeSetup(400000, [
  { symbol: 'AAPL', shares: 10 }, { symbol: 'MSFT', shares: 20 },
  { symbol: 'XOM', shares: 40 }, { symbol: 'CAT', shares: 0 },
], limits)));
const save = state => serializeProgress(state, 'test-save');
const sale = [{ type: 'sell', symbol: 'AAPL' }];

describe('versioned challenge replay', () => {
  it('resumes original fictional games without accepting a mixture of the two catalogs', () => {
    const original = marketFor('fictional-50-v1');
    const initial = startChallenge(challengeSetup(400000, [
      { symbol: 'NOVA-X', shares: 10 },
    ], defaultFitLimits, original));
    const locked = lockProgress(beginProgress(initial), []);
    const restored = restoreProgress(save(locked)).state;
    expect(settleProgress(restored)).toEqual(settleProgress(locked));
    const mixed = JSON.parse(save(locked));
    mixed.initial.selections[0].symbol = 'AAPL';
    expect(() => restoreProgress(JSON.stringify(mixed))).toThrow();
  });

  it('replays the plan, reveal, and result without trusting saved balances or fills', () => {
    const opening = start();
    const revealed = lockProgress(opening, sale);
    const settled = settleProgress(revealed);
    for (const stage of [opening, revealed, settled]) {
      const saved = JSON.parse(save(stage));
      expect(saved.initial.buyLimitCents).toBe(200000);
      expect(saved.initial.selections.at(-1)).toEqual({ symbol: 'CAT', shares: 0, buyCandidate: false });
      expect(saved).not.toHaveProperty('game');
      saved.game = { visitor: { cashCents: 0, ledger: [] } };
      expect(restoreProgress(JSON.stringify(saved)).state).toEqual(stage);
    }
    expect(settled.game.visitor.cashCents).toBe(600000);
    expect(settled.game.visitor.ledger).toHaveLength(1);
    expect(settled.game.pulse.equityCents - settled.game.visitor.equityCents).toBe(10000);
  });

  it('keeps order priority and treats a settled empty batch as a round, not as lack of history', () => {
    const ordered = lockProgress(start({ stockBps: 10000, sectorBps: 10000 }), [
      { type: 'buy', symbol: 'MSFT' }, { type: 'buy', symbol: 'AAPL' },
    ]);
    expect(restoreProgress(save(ordered)).state.game.visitor.pending.orders.map(order => order.symbol))
      .toEqual(['MSFT', 'AAPL']);
    const waited = settleProgress(lockProgress(start(), []));
    const restored = restoreProgress(save(waited)).state;
    expect(restored.history).toEqual([{ visitor: [], pulse: [], settled: true }]);
    expect(restored.game.round).toBe(2);
    expect(restored.game.visitor.ledger).toHaveLength(1);
    expect(restored.game.visitor.ledger[0].status).toBe('waited');
  });

  it('restores customized limits and recomputes fit for both locked participants', () => {
    const opening = beginProgress(startChallenge(challengeSetup(806_950, [
      { symbol: 'JPM', shares: 18 }, { symbol: 'V', shares: 0, buyCandidate: true },
    ], { stockBps: 2500, sectorBps: 3990 })));
    const locked = lockProgress(opening, [{ type: 'buy', symbol: 'V' }]);
    const record = JSON.parse(save(locked));
    expect(record.initial.fitLimits).toEqual({ stockBps: 2500, sectorBps: 3990 });
    expect(restoreProgress(save(locked)).state).toEqual(locked);
    expect(restoreProgress(save(settleProgress(locked))).state).toEqual(settleProgress(locked));
    record.initial.fitLimits.sectorBps = 3500;
    expect(() => restoreProgress(JSON.stringify(record))).toThrow(/sector limit/);
  });

  it('keeps already locked trades in legacy games without applying new limits retroactively', () => {
    // The old record has no phase or limits. Its locked purchase exceeds today's default.
    const old = JSON.parse(save(start()));
    old.schema = 1;
    delete old.phase;
    delete old.initial.fitLimits;
    old.history = [{ visitor: [{ type: 'buy', symbol: 'AAPL' }], pulse: [], settled: false }];
    const restored = restoreProgress(JSON.stringify(old)).state;
    expect(restored.game.snapshot.fitLimits).toBeUndefined();
    const settled = settleProgress(restored);
    expect(settled.game.visitor.positions['AAPL']).toBe(20);
    expect(restoreProgress(save(settled)).state).toEqual(settled);
    expect(() => nextRound(settled)).toThrow();
  });

  it('upgrades earlier schema 1 games with their actual limits and first settlement', () => {
    const sample = settleProgress(lockProgress(start(), []));
    const saved = JSON.parse(save(sample));
    saved.schema = 1;
    delete saved.phase;
    const restored = restoreProgress(JSON.stringify(saved)).state;
    expect(restored).toEqual(sample);
    expect(JSON.parse(save(nextRound(restored)))).toMatchObject({
      schema: 2, round: 2, phase: 'plan', initial: { fitLimits: defaultFitLimits },
    });
  });

  it('never silently drops limits on a new save, even before any orders are confirmed', () => {
    const record = JSON.parse(save(start()));
    expect(record.schema).toBe(2);
    delete record.initial.fitLimits;
    expect(() => restoreProgress(JSON.stringify(record))).toThrow();
    record.schema = 1;
    expect(() => restoreProgress(JSON.stringify(record))).toThrow();
  });

  it('refuses to write a new game without limits as a legacy record', () => {
    const unrestricted = startChallenge(challengeSetup(400000, [
      { symbol: sale[0].symbol, shares: 10 },
    ]));
    expect(() => save(beginProgress(unrestricted))).toThrow();
  });

  it('replays every phase of five rounds without double fills, including repeated tickers and waits', () => {
    const replay = state => {
      const copy = restoreProgress(save(state)).state;
      expect(copy).toEqual(state);
      return copy;
    };
    const opening = start({ stockBps: 2500, sectorBps: 4500 });
    const symbol = sale[0].symbol;
    const actions = [sale, [{ type: 'buy', symbol }], sale, [], []];
    let state = opening;
    expect(roundLimit).toBe(5);
    for (const [index, orders] of actions.entries()) {
      state = replay(state);
      expect(state.game.round).toBe(index + 1);
      const revealed = replay(lockProgress(state, orders));
      expect(() => lockProgress(revealed, orders)).toThrow();
      const settled = replay(settleProgress(revealed));
      expect(() => settleProgress(settled)).toThrow();
      expect(settled.game.visitor.ledger).toHaveLength(index + 1);
      expect(settled.phase).toBe(index === 4 ? 'result' : 'summary');
      state = index === 4 ? settled : nextRound(settled);
    }
    expect(state.game.pulse.ledger.every(row => row.decisionReason)).toBe(true);
    expect(state.game.visitor.ledger.map(entry => entry.round)).toEqual([1, 2, 3, 4, 5]);
    expect(state.game.visitor.ledger.map(row => row.type)).toEqual(['sell', 'buy', 'sell', 'wait', 'wait']);
    expect(() => nextRound(state)).toThrow();
    expect(() => lockProgress(state, [])).toThrow();
    const invalid = JSON.parse(save(state));
    expect(invalid.history.every(batch => !Object.hasOwn(batch, 'ledger'))).toBe(true);
    invalid.phase = 'plan';
    expect(() => restoreProgress(JSON.stringify(invalid))).toThrow();
    invalid.phase = 'result';
    invalid.history[0].settled = false;
    expect(() => restoreProgress(JSON.stringify(invalid))).toThrow();
    invalid.history[0].settled = true;
    invalid.history.push(invalid.history[0]);
    expect(() => restoreProgress(JSON.stringify(invalid))).toThrow();
  });

  it('reconciles both final ledgers after a first-round sale and four holds', () => {
    let state = start();
    for (let i = 1; i <= roundLimit; i++) {
      state = settleProgress(lockProgress(state, i === 1 ? sale : []));
      if (i < roundLimit) state = nextRound(state);
    }
    const { visitor, pulse } = restoreProgress(save(state)).state.game;
    // Visitor: $6,000 + 20 × $95.90 + 40 × $50.65. Pulse: $7,911.60 + 10 × $207.50.
    expect(visitor.equityCents).toBe(994_400);
    expect(pulse.equityCents).toBe(998_660);
    expect(pulse.equityCents - visitor.equityCents).toBe(4_260);
    expect(pulse.ledger.map(row => row.type)).toEqual(['wait', 'sell', 'sell', 'wait', 'wait']);
  });

  it('preserves cash and shares for five waits and values them at the final close', () => {
    let state = start();
    const { positions, cashCents } = state.game.visitor;
    for (let round = 1; round <= roundLimit; round++) {
      state = settleProgress(lockProgress(state, []));
      if (round < roundLimit) state = nextRound(state);
    }
    const final = restoreProgress(save(state)).state;
    expect(final.game.visitor.cashCents).toBe(cashCents);
    expect(final.game.visitor.positions).toEqual(positions);
    const invested = Object.entries(positions)
      .reduce((total, [ticker, shares]) => total + shares * final.session.closeCents[ticker], 0);
    expect(final.game.visitor.equityCents).toBe(cashCents + invested);
  });

  it.each([
    ['missing stock limit', record => { delete record.initial.fitLimits.stockBps; }],
    ['missing sector limit', record => { delete record.initial.fitLimits.sectorBps; }],
    ['missing phase', record => { delete record.phase; }],
    ['incorrect phase', record => { record.phase = 'summary'; }],
    ['another schema', record => { record.schema++; }],
    ['another scenario', record => { record.scenarioVersion = 'unknown'; }],
    ['other limits', record => { record.initial.buyLimitCents++; }],
    ['malformed fit limits', record => { record.initial.fitLimits = { stockBps: 2500, sectorBps: 10_001 }; }],
    ['an impossible balance', record => { record.initial.cashCents = -1; }],
    ['a duplicate holding', record => { record.initial.selections.push(record.initial.selections[0]); }],
    ['an out-of-scope round', record => { record.history.push(record.history[0]); }],
    ['a mismatched round', record => { record.round++; }],
    ['selling a watchlist row', record => { record.history[0].visitor[0].symbol = 'CAT'; }],
    ['duplicate orders', record => { record.history[0].visitor.push(record.history[0].visitor[0]); }],
    ['an invented Pulse order', record => { record.history[0].pulse = sale; }],
  ])('rejects %s', (_label, mutate) => {
    const record = JSON.parse(save(lockProgress(start(), sale)));
    mutate(record);
    expect(() => restoreProgress(JSON.stringify(record))).toThrow();
  });
});

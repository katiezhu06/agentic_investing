import { describe, expect, it } from 'vitest';
import { startChallenge } from './engine.js';
import { challengeSetup } from './market.js';
import {
  beginProgress, lockProgress, restoreProgress, serializeProgress, settleProgress,
} from './progress.js';

const start = () => beginProgress(startChallenge(challengeSetup(400000, [
  { symbol: 'NOVA-X', shares: 10 }, { symbol: 'ARC-X', shares: 20 },
  { symbol: 'LUMA-X', shares: 40 }, { symbol: 'VALE-X', shares: 0 },
])));
const save = state => serializeProgress(state, 'test-save');
const sale = [{ type: 'sell', symbol: 'NOVA-X' }];

describe('versioned challenge replay', () => {
  it('replays the plan, reveal, and result without trusting saved balances or fills', () => {
    const opening = start();
    const revealed = lockProgress(opening, sale);
    const settled = settleProgress(revealed);
    for (const stage of [opening, revealed, settled]) {
      const saved = JSON.parse(save(stage));
      expect(saved.initial.buyLimitCents).toBe(200000);
      expect(saved.initial.selections.at(-1)).toEqual({ symbol: 'VALE-X', shares: 0, buyCandidate: false });
      expect(saved).not.toHaveProperty('game');
      saved.game = { visitor: { cashCents: 0, ledger: [] } };
      expect(restoreProgress(JSON.stringify(saved)).state).toEqual(stage);
    }
    expect(settled.game.visitor.cashCents).toBe(600000);
    expect(settled.game.visitor.ledger).toHaveLength(1);
    expect(settled.game.pulse.equityCents - settled.game.visitor.equityCents).toBe(10000);
  });

  it('keeps order priority and treats a settled empty batch as a round, not as lack of history', () => {
    const ordered = lockProgress(start(), [
      { type: 'buy', symbol: 'ARC-X' }, { type: 'buy', symbol: 'NOVA-X' },
    ]);
    expect(restoreProgress(save(ordered)).state.game.visitor.pending.orders.map(order => order.symbol))
      .toEqual(['ARC-X', 'NOVA-X']);
    const waited = settleProgress(lockProgress(start(), []));
    const restored = restoreProgress(save(waited)).state;
    expect(restored.history).toEqual([{ visitor: [], pulse: [], settled: true }]);
    expect(restored.game.round).toBe(2);
    expect(restored.game.visitor.ledger).toHaveLength(1);
    expect(restored.game.visitor.ledger[0].status).toBe('waited');
  });

  it('restores customized limits and recomputes fit for both locked participants', () => {
    const opening = beginProgress(startChallenge(challengeSetup(806_950, [
      { symbol: 'COVE-X', shares: 18 }, { symbol: 'MINT-X', shares: 0, buyCandidate: true },
    ], { stockBps: 2500, sectorBps: 3990 })));
    const locked = lockProgress(opening, [{ type: 'buy', symbol: 'MINT-X' }]);
    const record = JSON.parse(save(locked));
    expect(record.initial.fitLimits).toEqual({ stockBps: 2500, sectorBps: 3990 });
    expect(restoreProgress(save(locked)).state).toEqual(locked);
    expect(restoreProgress(save(settleProgress(locked))).state).toEqual(settleProgress(locked));
    record.initial.fitLimits.sectorBps = 3500;
    expect(() => restoreProgress(JSON.stringify(record))).toThrow(/sector limit/);
  });

  it('keeps already locked trades in legacy games without applying new limits retroactively', () => {
    const legacy = lockProgress(start(), [{ type: 'buy', symbol: 'NOVA-X' }]);
    expect(JSON.parse(save(legacy)).initial).not.toHaveProperty('fitLimits');
    const restored = restoreProgress(save(legacy)).state;
    expect(restored.game.snapshot.fitLimits).toBeUndefined();
    expect(settleProgress(restored).game.visitor.positions['NOVA-X']).toBe(20);
  });

  it.each([
    ['another schema', record => { record.schema++; }],
    ['another scenario', record => { record.scenarioVersion = 'unknown'; }],
    ['other limits', record => { record.initial.buyLimitCents++; }],
    ['malformed fit limits', record => { record.initial.fitLimits = { stockBps: 2500, sectorBps: 10_001 }; }],
    ['an impossible balance', record => { record.initial.cashCents = -1; }],
    ['a duplicate holding', record => { record.initial.selections.push(record.initial.selections[0]); }],
    ['an out-of-scope round', record => { record.history.push(record.history[0]); }],
    ['a mismatched round', record => { record.round++; }],
    ['selling a watchlist row', record => { record.history[0].visitor[0].symbol = 'VALE-X'; }],
    ['duplicate orders', record => { record.history[0].visitor.push(record.history[0].visitor[0]); }],
    ['an invented Pulse order', record => { record.history[0].pulse = sale; }],
  ])('rejects %s', (_label, mutate) => {
    const record = JSON.parse(save(lockProgress(start(), sale)));
    mutate(record);
    expect(() => restoreProgress(JSON.stringify(record))).toThrow();
  });
});

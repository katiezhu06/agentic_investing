import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { settleRound, startChallenge, submitDecision } from './engine.js';
import { decidePulse } from './decision.js';
import { calendar, challengeSetup, market, nextSession, sessionDates, stocks } from './market.js';
import { overview } from '../demo.js';

const choose = (symbol, shares = 1) => ({ symbol, shares, buyCandidate: shares === 0 });
const wait = { type: 'wait' };

function play(game, visitor = wait) {
  const decision = decidePulse(game, market);
  const locked = submitDecision(game, game.round, 'pulse', decision.orders);
  const both = submitDecision(locked, game.round, 'visitor', visitor);
  return settleRound(both, game.round, nextSession(both));
}

describe('simulated challenge universe', () => {
  it('covers 200 companies across eleven sectors with overlapping fund membership', () => {
    expect(stocks).toHaveLength(200);
    expect(new Set(stocks.map(stock => stock.symbol)).size).toBe(200);
    expect(new Set(stocks.map(stock => stock.name)).size).toBe(200);
    expect(new Set(stocks.map(stock => stock.sector)).size).toBe(11);
    expect(stocks.filter(stock => stock.qqq)).toHaveLength(100);
    expect(stocks.filter(stock => stock.sp500)).toHaveLength(185);
    expect(stocks.every(stock => stock.qqq || stock.sp500)).toBe(true);
    expect(overview.rows).toHaveLength(6);
    for (const row of overview.rows) expect(market.bySymbol[row.symbol].name).toBe(row.name);
    expect(() => challengeSetup(100, [choose('UNSUPPORTED')])).toThrow(/Unknown/);
  });

  it('ships a distinct local PNG for every selectable ticker', () => {
    const images = stocks.map(({ symbol }) => {
      const bytes = readFileSync(`demo-public/logos/${symbol}.png`);
      expect(bytes.subarray(1, 4).toString()).toBe('PNG');
      return bytes.toString('base64');
    });
    expect(new Set(images).size).toBe(stocks.length);
  });

  it('has a full prior window and valid, dated observations for every ticker and round', () => {
    expect(calendar.length).toBe(26);
    expect(sessionDates.length).toBe(6);
    for (const stock of stocks) {
      expect(Object.keys(stock.bars)).toEqual(calendar);
      for (const date of calendar) {
        const bar = stock.bars[date];
        expect(Number.isSafeInteger(bar.openCents) && bar.openCents > 0).toBe(true);
        expect(Number.isSafeInteger(bar.closeCents) && bar.closeCents > 0).toBe(true);
        if (sessionDates.includes(date)) {
          expect(bar.score.asOf).toBe(date);
          expect(bar.score.symbol).toBe(stock.symbol);
        }
      }
    }
  });

  it('reproduces the Step 01 ledger using the sample scenario with real tickers', () => {
    const game = startChallenge(challengeSetup(400_000, [
      choose('AAPL', 10), choose('MSFT', 20), choose('XOM', 40),
      { symbol: 'CAT', shares: 0 },
    ]));
    const visitor = submitDecision(game, 1, 'visitor', { type: 'sell', symbol: 'AAPL' });
    const decision = decidePulse(game, market);
    const locked = submitDecision(visitor, 1, 'pulse', decision.orders);
    const result = settleRound(locked, 1, nextSession(locked));
    expect(result.visitor.equityCents).toBe(990_000);
    expect(result.pulse.equityCents).toBe(1_000_000);
    expect(decision.candidates).toHaveLength(3);
    expect(decision.orders).toEqual([]);
  });

  it('allows a visitor to select and buy any of the 200 symbols with virtual cash', () => {
    for (const { symbol } of stocks) {
      const game = startChallenge(challengeSetup(1_000_000, [choose(symbol, 0)]));
      const result = play(game, { type: 'buy', symbol });
      expect(result.visitor.positions[symbol]).toBeGreaterThan(0);
      expect(result.visitor.cashCents).toBeGreaterThanOrEqual(800_000);
      expect(result.visitor.ledger[0].symbol).toBe(symbol);
    }
  });

  it('plays five settlements for all 200 stocks, in mixed portfolios and individually', () => {
    const types = new Set();
    for (const selection of [stocks, ...stocks.map(stock => [stock])]) {
      let game = startChallenge(challengeSetup(1_000_000, selection.map(stock => choose(stock.symbol))));
      for (let i = 1; i <= 5; i++) {
        const { candidates, orders } = decidePulse(game, market);
        expect(candidates).toHaveLength(selection.length);
        for (const row of candidates) {
          expect(row.score.error).toBeUndefined();
          expect(row.previous).toBeTruthy();
          expect(row.current.date).toBe(sessionDates[i - 1]);
        }
        for (const order of orders) types.add(order.type);
        if (!orders.length) types.add('wait');
        game = play(game);
        const entries = game.pulse.ledger.filter(entry => entry.round === i);
        expect(entries).toHaveLength(Math.max(1, orders.length));
        expect(new Set(entries.map(entry => entry.symbol)).size).toBe(entries.length);
        expect(game.pulse.cashCents).toBeGreaterThanOrEqual(0);
      }
      expect(game.visitor.positions).toEqual(game.snapshot.positions);
      expect(game.visitor.cashCents).toBe(game.snapshot.cashCents);
      expect(() => decidePulse(game, market)).toThrow(/round/);
      expect(() => nextSession(game)).toThrow(/session/);
    }
    expect(types).toEqual(new Set(['buy', 'wait', 'sell']));
  });

  it('replays identically and can select a watchlist candidate after both portfolios diverge', () => {
    const setup = challengeSetup(1_000_000, [choose('AAPL'), choose('JNJ', 0)]);
    const visitor = { type: 'sell', symbol: 'AAPL' };
    const first = play(startChallenge(setup), visitor);
    expect(first.pulse.ledger[0]).toMatchObject({ type: 'buy', symbol: 'JNJ', status: 'filled' });
    expect(first.visitor.positions).toEqual({});
    expect(first).toEqual(play(startChallenge(setup), visitor));
  });
});

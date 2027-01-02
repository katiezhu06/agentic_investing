import { describe, expect, it } from 'vitest';
import { startChallenge, submitDecision } from './engine.js';
import { decidePulse } from './decision.js';

const calendar = Array.from({ length: 22 }, (_, i) => '2026-10-' + String(i + 1).padStart(2, '0'));
const date = calendar[20];
const dataVersion = 'test';

// Only the final two observations vary. Older closes default to $100.
function fixture(stocks, cashCents = 100_000, fitLimits) {
  const bySymbol = {};
  const setup = stocks.map(({
    symbol = 'A-X', shares = 0, buyCandidate = true, close = 10500, previous = 10000,
    fundamental = 21, technical = 14, market = 7, news = null, sector = 'Technology',
  }) => {
    const base = fundamental + technical + market;
    const bars = Object.fromEntries(calendar.map(day => [day, { closeCents: 10000 }]));
    bars[calendar[19]].closeCents = previous;
    bars[date] = {
      closeCents: close,
      score: {
        symbol, asOf: date, base_score: base,
        fundamental: { fundamental_score: fundamental }, technical: { technical_score: technical },
        market: { market_score: market }, news: { news_score: news },
        total_score: news === null ? base : base + news, max_score: news === null ? 60 : 80,
      },
    };
    bySymbol[symbol] = { symbol, bars };
    return { symbol, shares, buyCandidate, closeCents: close, sector };
  });
  const game = startChallenge({ cashCents, stocks: setup, sessionDates: calendar.slice(20), dataVersion, fitLimits });
  return { game, data: { calendar: [...calendar], dataVersion, bySymbol } };
}

function decide(stock) {
  const { game, data } = fixture([stock]);
  return decidePulse(game, data);
}

describe('Pulse entry checks', () => {
  it('accepts all three cutoffs exactly, including a held stock, with missing news', () => {
    const result = decide({ shares: 1 });
    expect(result.orders).toEqual([{ type: 'buy', symbol: 'A-X' }]);
    expect(result.candidates[0].score).toMatchObject({ label: '42/60 (news unavailable)', news: null });
    expect(result.reason).toContain('$105.00 exceeds the 20-session average of $100.25');
    expect(decide({ news: 0 }).candidates[0].score.label).toBe('42/80');
  });

  it.each([
    [{ fundamental: 20 }, 'fundamentals 20/30 below 21'],
    [{ technical: 13 }, 'technicals 13/20 below 14'],
    [{ market: 6 }, 'market 6/10 below 7'],
    [{ close: 10000 }, 'must exceed'],
  ])('waits when a single check fails: %j', (stock, reason) => {
    const result = decide(stock);
    expect(result.orders).toEqual([]);
    expect(result.reason).toContain(reason);
  });

  it('explains a 68/80 wait with the actual price and average', () => {
    const result = decide({ fundamental: 26, technical: 16, news: 19, close: 9500 });
    expect(result.orders).toEqual([]);
    expect(result.reason).toBe('68/80: close $95.00 must exceed the 20-session average of $99.75.');
  });

  it('ranks only eligible candidates by fundamentals + technicals and breaks ties alphabetically', () => {
    const { game, data } = fixture([
      { symbol: 'Z-X', fundamental: 24, news: 20 },
      { symbol: 'B-X', fundamental: 24, news: null },
      { symbol: 'A-X', fundamental: 23, news: 20 },
      { symbol: 'C-X', fundamental: 30, technical: 13 },
      { symbol: 'D-X', fundamental: 30, technical: 20, buyCandidate: false },
    ]);
    const result = decidePulse(game, data);
    expect(result.orders).toEqual([
      { type: 'buy', symbol: 'B-X' }, { type: 'buy', symbol: 'Z-X' }, { type: 'buy', symbol: 'A-X' },
    ]);
    expect(result.candidates.find(row => row.symbol === 'B-X').reason).toContain('38/50');
    expect(result.candidates.map(row => row.symbol)).toEqual(['A-X', 'B-X', 'C-X', 'Z-X']);
    expect(result.candidates.every(row => row.reason)).toBe(true);
  });

  it('waits with insufficient cash, including a fully invested portfolio', () => {
    for (const cash of [0, 10499]) {
      const { game, data } = fixture([{ shares: 10 }], cash);
      const result = decidePulse(game, data);
      expect(result.orders).toEqual([]);
      expect(result.reason).toContain('budget');
    }
  });

  it('keeps the alphabetical tie-break under a sector cap and skips to a different sector', () => {
    const { game, data } = fixture([
      { symbol: 'Z-X', fundamental: 24 }, { symbol: 'B-X', fundamental: 24 }, { symbol: 'OTHER-X', sector: 'Energy' },
    ], 1_000_000, { stockBps: 2500, sectorBps: 3500 });
    const result = decidePulse(game, data);
    expect(result.orders).toEqual([{ type: 'buy', symbol: 'B-X' }, { type: 'buy', symbol: 'OTHER-X' }]);
    expect(result.candidates.find(row => row.symbol === 'Z-X')).toMatchObject({
      type: 'wait', fit: { score: 10, status: 'blocked' },
    });
  });
});

describe('Pulse portfolio orders', () => {
  it('submits three exits and uses only pre-sale cash for the highest-ranked buy', () => {
    const falling = { shares: 10, previous: 9800, close: 9600 };
    const { game, data } = fixture([
      { symbol: 'E-X', ...falling }, { symbol: 'D-X', ...falling }, { symbol: 'C-X', ...falling },
      { symbol: 'A-X', fundamental: 22, news: 20 }, { symbol: 'B-X', fundamental: 26 },
    ], 10500);
    const decision = decidePulse(game, data);
    expect(decision.orders).toEqual([
      { type: 'sell', symbol: 'C-X' }, { type: 'sell', symbol: 'D-X' },
      { type: 'sell', symbol: 'E-X' }, { type: 'buy', symbol: 'B-X' },
    ]);
    expect(decision.candidates[0]).toMatchObject({ type: 'wait', reason: expect.stringContaining('Earlier buys') });
    const locked = submitDecision(game, 1, 'pulse', decision.orders);
    expect(locked.pulse.pending.remainingCents).toBe(0);
    expect(locked.pulse.pending.orders.at(-1).budgetCents).toBe(10500);
  });

  it('skips unaffordable entries and can still fund a cheaper candidate with the remaining budget', () => {
    const { game, data } = fixture([
      { symbol: 'D-X', shares: 7, technical: 10 },
      { symbol: 'A-X', fundamental: 26 }, { symbol: 'B-X', fundamental: 25 },
      { symbol: 'C-X', fundamental: 23, close: 10100 },
    ], 31125);
    // Starting equity $1,046.25: $209.25 for A, $102 left for C but not B.
    const result = decidePulse(game, data);
    expect(result.orders.map(order => order.symbol)).toEqual(['A-X', 'C-X']);
    expect(result.candidates[1].reason).toContain('$102.00');
    expect(result.candidates[2].reason).toContain('$102.00');
  });

  it('sells every qualifying held symbol even with no cash', () => {
    const down = { shares: 5, previous: 9800, close: 9600 };
    const { game, data } = fixture([
      { symbol: 'C-X', ...down }, { symbol: 'B-X', ...down }, { symbol: 'A-X' },
    ], 0);
    expect(decidePulse(game, data).orders).toEqual([
      { type: 'sell', symbol: 'B-X' }, { type: 'sell', symbol: 'C-X' },
    ]);
  });
});

describe('Pulse exits', () => {
  it('uses each close’s own average, including the oldest close only in the previous window', () => {
    const { game, data } = fixture([{ shares: 3, previous: 10100, close: 9800 }], 0);
    expect(decidePulse(game, data).orders).toEqual([]);
    data.bySymbol['A-X'].bars[calendar[0]].closeCents = 14000;
    const result = decidePulse(game, data);
    expect(result.orders).toEqual([{ type: 'sell', symbol: 'A-X' }]);
    expect(result.candidates[0].previous.averageCents).toBe(10205);
    expect(result.candidates[0].current.averageCents).toBe(9995);
    expect(result.reason).toContain('$101.00 < $102.05, $98.00 < $99.95');
  });

  it('requires two strict declines below the averages and a current position', () => {
    expect(decide({ shares: 1, close: 9900 }).reason).toContain('Only one close');
    expect(decide({ previous: 9900, close: 9800 }).orders).toEqual([]);
    expect(decide({ shares: 1, previous: 9900, close: 10000 }).orders[0].type).toBe('buy');
  });

  it('breaks the exit sequence if a close is missing or invalid', () => {
    const { game, data } = fixture([{ shares: 2, previous: 9700, close: 9600 }]);
    const bars = data.bySymbol['A-X'].bars;
    delete bars[calendar[0]];
    expect(decidePulse(game, data).reason).toContain('Exit unconfirmed');
    delete bars[calendar[19]];
    expect(decidePulse(game, data).orders).toEqual([]);
    bars[calendar[19]] = { closeCents: -1 };
    expect(decidePulse(game, data).reason).toContain('invalid close');
  });

  it('takes all exits before affordable entries, even without news or entry scores', () => {
    const down = { shares: 2, close: 9600, previous: 9800 };
    const { game, data } = fixture([
      { symbol: 'Z-X', ...down }, { symbol: 'A-X', fundamental: 30 }, { symbol: 'B-X', ...down },
    ]);
    delete data.bySymbol['B-X'].bars[date].score;
    expect(decidePulse(game, data).orders).toEqual([
      { type: 'sell', symbol: 'B-X' }, { type: 'sell', symbol: 'Z-X' }, { type: 'buy', symbol: 'A-X' },
    ]);
  });
});

describe('decision-time evidence', () => {
  it.each([
    [score => { score.asOf = calendar[19]; }, /stale/],
    [score => { score.symbol = 'OTHER'; }, /ticker/],
    [score => { score.total_score++; }, /total/],
    [score => { score.max_score = 80; }, /denominator/],
    [score => { score.base_score--; }, /total/],
    [score => { score.fundamental = null; }, /fundamental/],
    [score => { score.technical.technical_score = 20.1; }, /technical/],
    [score => { score.market.market_score = 11; }, /market/],
    [score => { score.news.news_score = -1; }, /news/],
  ])('explains invalid evidence without blocking other symbols (%#)', (edit, reason) => {
    const { game, data } = fixture([{ symbol: 'A-X', fundamental: 30 }, { symbol: 'B-X' }]);
    edit(data.bySymbol['A-X'].bars[date].score);
    const result = decidePulse(game, data);
    expect(result.candidates[0].reason).toMatch(reason);
    expect(result.orders[0].symbol).toBe('B-X');
  });

  it('rejects mismatched starting quotes, calendars and versions', () => {
    const { game, data } = fixture([{}]);
    data.bySymbol['A-X'].bars[date].closeCents++;
    expect(decidePulse(game, data).reason).toContain('starting');
    data.calendar[19] = date;
    expect(decidePulse(game, data).orders).toEqual([]);
    expect(decidePulse(game, { ...data, dataVersion: 'old' }).reason).toContain('version');
    expect(decidePulse(game, { ...data, calendar: [] }).orders).toEqual([]);
  });

  it('does not inspect the next open, future closes, or a visitor order', () => {
    const { game, data } = fixture([{ shares: 10 }]);
    const before = decidePulse(game, data);
    const locked = submitDecision(game, 1, 'visitor', { type: 'sell', symbol: 'A-X' });
    Object.defineProperty(data.bySymbol['A-X'].bars, calendar[21], {
      get() { throw Error('Future quote read'); },
    });
    expect(decidePulse(locked, data)).toEqual(before);
    expect(game.pulse.pending).toBeNull();
  });
});

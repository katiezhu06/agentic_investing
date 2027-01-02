import { buyBudget, previewOrders } from './engine.js';

// Pulse is a rules-based agent. Scores explain entries; price history drives exits.
const windowSize = 20;
// An average of 20 integer-cent closes can differ from the close by 0.05 cent.
const usd = cents => '$' + (cents / 100).toFixed(Number.isInteger(cents) ? 2 : 4);

function trendAt(bars, dates) {
  if (dates.length !== windowSize) return null;
  let sum = 0;
  for (const date of dates) {
    const close = bars[date]?.closeCents;
    if (!Number.isSafeInteger(close) || close <= 0 || !Number.isSafeInteger(sum + close)) return null;
    sum += close;
  }
  const closeCents = bars[dates.at(-1)].closeCents;
  return { date: dates.at(-1), closeCents, averageCents: sum / windowSize };
}

function readScore(score, symbol, date) {
  if (!score) return { error: 'Missing component scores.' };
  if (score.asOf !== date) return { error: 'Scores are missing a current date or are stale.' };
  if (score.symbol !== symbol) return { error: 'Score ticker mismatch.' };
  const fundamental = score.fundamental?.fundamental_score;
  const technical = score.technical?.technical_score;
  const market = score.market?.market_score;
  const news = score.news?.news_score ?? null;
  const parts = [['fundamentals', fundamental, 30], ['technicals', technical, 20], ['market', market, 10]];
  if (news !== null) parts.push(['news', news, 20]);
  for (const [name, points, limit] of parts) {
    if (!Number.isInteger(points) || points < 0 || points > limit) {
      return { error: 'Missing or invalid ' + name + ' score.' };
    }
  }
  const base = fundamental + technical + market;
  const total = news === null ? base : base + news;
  const maximum = news === null ? 60 : 80;
  if (score.base_score !== base || score.total_score !== total || score.max_score !== maximum) {
    return { error: 'Score components disagree with the reported total or denominator.' };
  }
  return {
    fundamental, technical, market, news, total, maximum,
    label: total + '/' + maximum + (news === null ? ' (news unavailable)' : ''),
  };
}

export function stockScoreLabel(score) {
  if (!score || score.error) return 'Unavailable /80';
  return score.news === null ? `Unavailable /80 (base ${score.total}/60; no news)` : score.label;
}

export function stockScoreBreakdown(score) {
  if (!score || score.error) return null;
  const news = score.news === null ? 'News unavailable' : `News ${score.news}/20`;
  return `Fundamentals ${score.fundamental}/30 · Technicals ${score.technical}/20 · Market ${score.market}/10 · ${news}`;
}

export function sessionStockScore(stock, date) {
  return readScore(stock?.bars?.[date]?.score, stock?.symbol, date);
}

function evaluate(symbol, game, stock, dates) {
  const date = dates.at(-1);
  const shares = game.pulse.positions[symbol] ?? 0;
  const bars = stock?.bars;
  const today = bars?.[date];
  const result = { symbol, shares, type: 'wait' };
  if (stock?.symbol !== symbol || !today) {
    return { ...result, reason: 'Missing or mismatched stock observation for ' + date + '.' };
  }
  if (game.round === 1 && today.closeCents !== game.snapshot.closeCents[symbol]) {
    return { ...result, reason: 'Closing price disagrees with the starting portfolio.' };
  }
  const current = trendAt(bars, dates.slice(-windowSize));
  const previous = trendAt(bars, dates.slice(0, -1));
  const score = readScore(today.score, symbol, date);
  const evidence = { ...result, score, current, previous };
  if (!current) return { ...evidence, reason: 'Missing or invalid close in the 20-session window.' };

  // Exits require two valid price windows, independent of entry scores or cash.
  if (shares && current.closeCents < current.averageCents) {
    if (!previous) return { ...evidence, reason: 'Missing previous 20-session average. Exit unconfirmed.' };
    if (previous.closeCents < previous.averageCents) {
      return {
        ...evidence, type: 'sell',
        reason: 'Two consecutive closes below their 20-session averages: '
          + usd(previous.closeCents) + ' < ' + usd(previous.averageCents) + ', '
          + usd(current.closeCents) + ' < ' + usd(current.averageCents) + '.',
      };
    }
    return { ...evidence, reason: 'Only one close below the 20-session average. Selling requires two.' };
  }
  if (score.error) return { ...evidence, reason: score.error };
  const failures = [];
  if (score.fundamental < 21) failures.push('fundamentals ' + score.fundamental + '/30 below 21');
  if (score.technical < 14) failures.push('technicals ' + score.technical + '/20 below 14');
  if (score.market < 7) failures.push('market ' + score.market + '/10 below 7');
  if (current.closeCents <= current.averageCents) {
    failures.push('close ' + usd(current.closeCents) + ' must exceed the 20-session average of '
      + usd(current.averageCents));
  }
  const budget = buyBudget(game.snapshot, game.pulse.cashCents);
  if (budget < current.closeCents) failures.push('budget ' + usd(budget) + ' below one share at the close');
  if (failures.length) return { ...evidence, reason: score.label + ': ' + failures.join('; ') + '.' };
  return {
    ...evidence, type: 'buy', rank: score.fundamental + score.technical,
    reason: score.label + ': fundamentals ' + score.fundamental + '/30, technicals '
      + score.technical + '/20 and market ' + score.market + '/10 pass. Close '
      + usd(current.closeCents) + ' exceeds the 20-session average of ' + usd(current.averageCents) + '.',
  };
}

// Pass the entire ordered list to submitDecision. An empty list means wait.
// The UI can reveal candidates and reason once the visitor locks their decision.
export function decidePulse(game, market) {
  const { snapshot, pulse, round } = game;
  const date = snapshot.sessionDates[round - 1];
  if (!date || !snapshot.sessionDates[round]) throw new Error('No decision available for this round');
  const index = market.calendar.indexOf(date);
  if (market.dataVersion !== snapshot.dataVersion || index < 0
      || (round > 1 && market.calendar[index - 1] !== snapshot.sessionDates[round - 2])) {
    return { date, orders: [], reason: 'Scenario version or decision date mismatch.', candidates: [] };
  }
  const dates = market.calendar.slice(Math.max(0, index - windowSize), index + 1);
  if (dates.some((day, i) => i > 0 && day <= dates[i - 1])) {
    return { date, orders: [], reason: 'Inconsistent session calendar.', candidates: [] };
  }
  const symbols = [...snapshot.tradable].sort();
  const candidates = symbols.map(symbol =>
    evaluate(symbol, { snapshot, pulse, round }, market.bySymbol[symbol], dates));
  // The alphabetical input supplies a stable tie-break. Selling never funds a buy today.
  const orders = candidates.filter(item => item.type === 'sell')
    .map(({ type, symbol }) => ({ type, symbol }));
  const buys = candidates.filter(item => item.type === 'buy').sort((a, b) => b.rank - a.rank);
  let remainingCents = pulse.cashCents;
  for (const item of buys) {
    const budget = buyBudget(snapshot, remainingCents);
    if (budget < item.current.closeCents) {
      item.type = 'wait';
      item.reason += ' Earlier buys leave ' + usd(remainingCents) + ', below one share at the close.';
      continue;
    }
    const buy = { type: 'buy', symbol: item.symbol };
    if (snapshot.fitLimits) {
      const { fit } = previewOrders(game, 'pulse', [...orders, buy]).orders.at(-1);
      item.fit = fit;
      if (fit.status !== 'pass') {
        item.type = 'wait';
        item.reason += ` ${fit.status === 'unavailable' ? 'Fit unavailable: ' : ''}${fit.reason}`;
        continue;
      }
    }
    orders.push(buy);
    remainingCents -= budget;
    item.reason += ' Rank ' + item.rank + '/50. Reserved ' + usd(budget) + '.';
  }
  let reason;
  if (!orders.length) {
    reason = candidates.length === 1 ? candidates[0].reason
      : 'No qualifying exit or affordable entry. See the checks for each stock.';
  } else if (candidates.length === 1) {
    reason = candidates[0].symbol + ': ' + candidates[0].reason;
  } else {
    reason = 'Sell all qualifying exits. Rank buys by fundamentals + technicals, then ticker. '
      + usd(remainingCents) + ' left unreserved before any sales.';
  }
  return { date, orders, reason, candidates };
}

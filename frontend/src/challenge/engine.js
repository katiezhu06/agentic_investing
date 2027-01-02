import { evaluateFit, validFitLimits } from './fit.js';

// Fictional trading only. All prices and balances are integer USD cents.
const players = ['visitor', 'pulse'];

function integer(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`Invalid ${label}`);
  }
  return value;
}

function ticker(value) {
  const symbol = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z][A-Z0-9.-]*$/.test(symbol)) throw new Error('Invalid ticker');
  return symbol;
}

function price(quotes, symbol) {
  return integer(quotes?.[symbol], `price for ${symbol}`, 1);
}

function valueAccount(cashCents, positions, closes, startingEquityCents) {
  let investedCents = 0;
  for (const [symbol, shares] of Object.entries(positions)) {
    investedCents = integer(investedCents + shares * price(closes, symbol), 'position value');
  }
  const equityCents = integer(cashCents + investedCents, 'equity');
  return {
    investedCents,
    equityCents,
    returnPct: startingEquityCents ? ((equityCents - startingEquityCents) / startingEquityCents) * 100 : 0,
  };
}

// sessionDates contains the starting close and the subsequent trading sessions.
// Only the starting quotes are needed here. Future prices arrive at settlement.
export function startChallenge({ cashCents, stocks, sessionDates, dataVersion, fitLimits }) {
  integer(cashCents, 'cash');
  if (fitLimits !== undefined && !validFitLimits(fitLimits)) throw new Error('Invalid exposure limits');
  if (!Array.isArray(stocks) || !stocks.length) throw new Error('Select at least one stock');
  if (typeof dataVersion !== 'string' || !dataVersion.trim()) throw new Error('Missing data version');
  if (!Array.isArray(sessionDates) || sessionDates.length < 2) throw new Error('Missing sessions');
  for (const [i, date] of sessionDates.entries()) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
        || (i > 0 && date <= sessionDates[i - 1])) {
      throw new Error('Expected valid, increasing session dates');
    }
  }

  const positions = {};
  const closeCents = {};
  const sectors = {};
  const tradable = [];
  for (const stock of stocks) {
    const symbol = ticker(stock.symbol);
    if (Object.hasOwn(closeCents, symbol)) throw new Error(`Duplicate ticker: ${symbol}`);
    closeCents[symbol] = integer(stock.closeCents, `starting price for ${symbol}`, 1);
    sectors[symbol] = stock.sector;
    const shares = integer(stock.shares, 'shares');
    if (shares > 0) positions[symbol] = shares;
    if (shares > 0 || stock.buyCandidate === true) tradable.push(symbol);
  }

  const { equityCents } = valueAccount(cashCents, positions, closeCents);
  if (equityCents === 0) throw new Error('Starting equity must be positive');
  const snapshot = Object.freeze({
    cashCents, equityCents, dataVersion,
    sessionDates: Object.freeze([...sessionDates]),
    positions: Object.freeze(positions),
    closeCents: Object.freeze(closeCents),
    tradable: Object.freeze(tradable),
    buyLimitCents: Math.floor(equityCents / 5),
    ...(fitLimits && {
      fitLimits: Object.freeze({ stockBps: fitLimits.stockBps, sectorBps: fitLimits.sectorBps }),
      sectors: Object.freeze(sectors),
    }),
  });
  return resetChallenge(snapshot);
}

export function resetChallenge(snapshot) {
  function account() {
    const { cashCents, positions, closeCents, equityCents } = snapshot;
    return {
      cashCents, positions: { ...positions }, pending: null, ledger: [],
      ...valueAccount(cashCents, positions, closeCents, equityCents),
    };
  }
  return { snapshot, round: 1, visitor: account(), pulse: account() };
}

function checkRound(game, round) {
  if (round !== game.round || round >= game.snapshot.sessionDates.length) {
    throw new Error('Round already settled or unavailable');
  }
}

export function buyBudget(snapshot, remainingCents) {
  return Math.min(remainingCents, snapshot.buyLimitCents);
}

// Reserve budgets in the order chosen at the close. No opening quotes or
// estimated sale proceeds are available when a participant locks the plan.
export function previewOrders(game, player, actions) {
  if (!players.includes(player)) throw new Error('Unknown participant');
  const account = game[player];
  let remainingCents = account.cashCents;
  const { snapshot } = game;
  const projected = { ...account.positions };
  let projectedCash = account.cashCents;
  const seen = new Set();
  const orders = [];
  // A single Step 01 action remains valid. An empty list means wait.
  const choices = Array.isArray(actions) ? actions : [actions];
  for (const action of choices) {
    const type = action?.type;
    if (type === 'wait' && choices.length === 1) continue;
    if (type !== 'buy' && type !== 'sell') throw new Error('Expected buy or sell, or wait alone');
    const symbol = ticker(action.symbol);
    if (seen.has(symbol)) throw new Error('Duplicate decision for ' + symbol);
    seen.add(symbol);
    if (!game.snapshot.tradable.includes(symbol)) throw new Error('Stock outside challenge');
    if (type === 'sell' && !account.positions[symbol]) throw new Error('No shares to sell');
    const budgetCents = type === 'buy' ? buyBudget(snapshot, remainingCents) : 0;
    if (type === 'buy' && snapshot.fitLimits) {
      const fit = Object.freeze(evaluateFit({
        positions: projected, cashCents: projectedCash, quotes: game.closeCents ?? snapshot.closeCents,
        sectors: snapshot.sectors, limits: snapshot.fitLimits, symbol, budgetCents,
      }));
      orders.push({ type, symbol, budgetCents, fit });
      if (fit.status !== 'pass') continue;
      projected[symbol] = (projected[symbol] ?? 0) + fit.shares;
      projectedCash -= fit.value;
    } else {
      orders.push({ type, symbol, budgetCents });
    }
    remainingCents -= budgetCents;
  }
  return { orders, remainingCents };
}

export function submitDecision(game, round, player, actions) {
  checkRound(game, round);
  const plan = previewOrders(game, player, actions);
  const account = game[player];
  if (account.pending) throw new Error('Decision already locked');
  if (plan.orders.some(order => order.type === 'buy' && !order.budgetCents)) {
    throw new Error('Insufficient cash or buy budget');
  }
  const rejected = plan.orders.find(order => order.fit && order.fit.status !== 'pass');
  if (rejected) throw new Error(`${rejected.symbol}: ${rejected.fit.reason}`);
  // The revealed plan is also the settlement input. Keep it read-only.
  const pending = Object.freeze({ round, ...plan, orders: Object.freeze(plan.orders.map(Object.freeze)) });
  return { ...game, [player]: { ...account, pending } };
}

function executeOrder(order, positions, opens) {
  const { type, symbol, budgetCents } = order;
  const unfilled = (status, reason = null) => ({
    status, reason, shares: 0, fillCents: null,
  });
  if (type === 'wait') return unfilled('waited');
  const open = opens?.[symbol];
  if (open == null) return unfilled('cancelled', 'Missing opening price');
  integer(open, `open for ${symbol}`, 1);

  const shares = type === 'buy' ? Math.floor(budgetCents / open) : positions[symbol];
  if (!shares) return unfilled('rejected', 'Budget below one share');
  if (type === 'buy') {
    positions[symbol] = (positions[symbol] ?? 0) + shares;
  } else {
    delete positions[symbol];
  }
  return { status: 'filled', reason: null, shares, fillCents: open };
}

function settleAccount(account, snapshot, session) {
  const { round, orders } = account.pending;
  const positions = { ...account.positions };
  // Sells do not fund buys or free exposure for other buys until the next round.
  const fitPositions = { ...positions };
  let fitCash = account.cashCents;
  let cashCents = account.cashCents;
  const plan = orders.length ? orders : [{ type: 'wait', symbol: null, budgetCents: 0 }];
  const fills = plan.map(order => {
    let fit;
    if (order.type === 'buy' && snapshot.fitLimits) {
      fit = evaluateFit({
        positions: fitPositions, cashCents: fitCash, quotes: session.openCents ?? {},
        sectors: snapshot.sectors, limits: snapshot.fitLimits, symbol: order.symbol, budgetCents: order.budgetCents,
      });
      if (fit.status !== 'pass') {
        return {
          ...order, fit, status: 'rejected', shares: 0, fillCents: null, round, cashCents,
          reason: fit.status === 'unavailable' ? `Fit unavailable: ${fit.reason}` : fit.reason,
        };
      }
    }
    const execution = executeOrder(order, positions, session.openCents);
    if (execution.status === 'filled') {
      const proceeds = integer(execution.shares * execution.fillCents, 'trade value');
      cashCents = integer(cashCents + (order.type === 'buy' ? -proceeds : proceeds), 'cash');
      if (fit) {
        fitPositions[order.symbol] = (fitPositions[order.symbol] ?? 0) + execution.shares;
        fitCash -= proceeds;
      }
    }
    return { ...order, ...(fit && { fit }), ...execution, round, cashCents };
  });
  const value = valueAccount(cashCents, positions, session.closeCents, snapshot.equityCents);
  // Every execution records its running cash balance and the same round-end equity.
  const entries = fills.map(fill => ({
    ...fill, decisionDate: snapshot.sessionDates[round - 1], sessionDate: session.date,
    equityCents: value.equityCents,
  }));
  return { cashCents, positions, ...value, pending: null, ledger: [...account.ledger, ...entries] };
}

// A failed valuation leaves both batches pending so the same round can be retried.
export function settleRound(game, round, session) {
  checkRound(game, round);
  const { snapshot, visitor, pulse } = game;
  if (session.date !== snapshot.sessionDates[round] || session.dataVersion !== snapshot.dataVersion) {
    throw new Error('Unexpected settlement session or data version');
  }
  if (visitor.pending?.round !== round || pulse.pending?.round !== round) {
    throw new Error('Lock both decisions before settlement');
  }
  return {
    snapshot, round: round + 1,
    ...(snapshot.fitLimits && { closeCents: Object.freeze({ ...session.closeCents }) }),
    visitor: settleAccount(visitor, snapshot, session),
    pulse: settleAccount(pulse, snapshot, session),
  };
}

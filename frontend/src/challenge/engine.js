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
export function startChallenge({ cashCents, stocks, sessionDates, dataVersion }) {
  integer(cashCents, 'cash');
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
  const tradable = [];
  for (const stock of stocks) {
    const symbol = ticker(stock.symbol);
    if (Object.hasOwn(closeCents, symbol)) throw new Error(`Duplicate ticker: ${symbol}`);
    closeCents[symbol] = integer(stock.closeCents, `starting price for ${symbol}`, 1);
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

// Callers keep the round ID shown on the decision screen, even on a retry.
export function submitDecision(game, round, player, action) {
  checkRound(game, round);
  if (!players.includes(player)) throw new Error('Unknown participant');
  const account = game[player];
  if (account.pending) throw new Error('Decision already locked');
  const { type } = action;
  if (!['buy', 'sell', 'wait'].includes(type)) throw new Error('Unknown action');
  const symbol = type === 'wait' ? null : ticker(action.symbol);
  if (symbol && !game.snapshot.tradable.includes(symbol)) throw new Error('Stock outside challenge');
  if (type === 'sell' && !account.positions[symbol]) throw new Error('No shares to sell');
  const budgetCents = type === 'buy' ? Math.min(account.cashCents, game.snapshot.buyLimitCents) : 0;
  if (type === 'buy' && !budgetCents) throw new Error('Insufficient cash or buy budget');
  const pending = { round, type, symbol, budgetCents };
  return { ...game, [player]: { ...account, pending } };
}

function executeOrder(order, account, opens) {
  const { type, symbol, budgetCents } = order;
  const positions = { ...account.positions };
  let cashCents = account.cashCents;
  const unfilled = (status, reason = null) => ({
    positions, cashCents, status, reason, shares: 0, fillCents: null,
  });
  if (type === 'wait') return unfilled('waited');
  const open = opens?.[symbol];
  if (open == null) return unfilled('cancelled', 'Missing opening price');
  integer(open, `open for ${symbol}`, 1);

  const shares = type === 'buy' ? Math.floor(budgetCents / open) : positions[symbol];
  if (!shares) return unfilled('rejected', 'Budget below one share');
  if (type === 'buy') {
    cashCents -= shares * open;
    positions[symbol] = (positions[symbol] ?? 0) + shares;
  } else {
    cashCents = integer(cashCents + shares * open, 'sale proceeds');
    delete positions[symbol];
  }
  return { positions, cashCents, status: 'filled', reason: null, shares, fillCents: open };
}

function settleAccount(account, snapshot, session) {
  const { round } = account.pending;
  const { positions, cashCents, ...execution } = executeOrder(account.pending, account, session.openCents);
  const value = valueAccount(cashCents, positions, session.closeCents, snapshot.equityCents);
  const entry = {
    ...account.pending, ...execution, decisionDate: snapshot.sessionDates[round - 1],
    sessionDate: session.date, cashCents, equityCents: value.equityCents,
  };
  return { cashCents, positions, ...value, pending: null, ledger: [...account.ledger, entry] };
}

// Return both updated accounts together. A failed valuation leaves both orders pending.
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
    visitor: settleAccount(visitor, snapshot, session),
    pulse: settleAccount(pulse, snapshot, session),
  };
}

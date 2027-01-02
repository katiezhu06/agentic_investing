import { decidePulse } from './decision.js';
import { settleRound, startChallenge, submitDecision } from './engine.js';
import { challengeSetup, dataVersion, market, nextSession, stocks } from './market.js';

export const progressKey = 'kandy-pulse:challenge:v1';
const schema = 1;
const roundLimit = 1; // The public demo plays only the first session for now.
const tickerSet = new Set(stocks.map(stock => stock.symbol));
const orderChoices = orders => orders.map(({ type, symbol }) => ({ type, symbol }));

export function beginProgress(game) {
  return { phase: 'plan', game, history: [] };
}

export function lockProgress(state, actions) {
  const { game, history } = state;
  const visitor = submitDecision(game, game.round, 'visitor', actions);
  const decision = decidePulse(visitor, market);
  const locked = submitDecision(visitor, game.round, 'pulse', decision.orders);
  const batch = {
    visitor: orderChoices(locked.visitor.pending.orders),
    pulse: orderChoices(locked.pulse.pending.orders),
    settled: false,
  };
  return { phase: 'reveal', game: locked, decision, history: [...history, batch] };
}

export function settleProgress(state) {
  const { game, history } = state;
  const session = nextSession(game);
  return {
    phase: 'result', game: settleRound(game, game.round, session), session,
    history: [...history.slice(0, -1), { ...history.at(-1), settled: true }],
  };
}

export function newSaveId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

export function serializeProgress(state, id) {
  const { snapshot, round } = state.game;
  const selections = Object.keys(snapshot.closeCents).map(symbol => ({
    symbol, shares: snapshot.positions[symbol] ?? 0,
    buyCandidate: !snapshot.positions[symbol] && snapshot.tradable.includes(symbol),
  }));
  return JSON.stringify({
    schema, scenarioVersion: snapshot.dataVersion, id, round,
    initial: {
      cashCents: snapshot.cashCents, buyLimitCents: snapshot.buyLimitCents, selections,
      ...(snapshot.fitLimits && { fitLimits: snapshot.fitLimits }),
    },
    history: state.history,
  });
}

function requireValid(condition) {
  if (!condition) throw new Error('Invalid challenge save');
}

function validateOrders(orders) {
  requireValid(Array.isArray(orders) && orders.length <= stocks.length);
  for (const order of orders) {
    requireValid(order && (order.type === 'buy' || order.type === 'sell') && tickerSet.has(order.symbol));
  }
}

export function restoreProgress(raw) {
  const saved = JSON.parse(raw);
  requireValid(saved?.schema === schema && saved.scenarioVersion === dataVersion);
  requireValid(typeof saved.id === 'string' && saved.id.length > 0 && saved.id.length <= 100);
  const { cashCents, buyLimitCents, selections, fitLimits } = saved.initial ?? {};
  requireValid(Array.isArray(selections) && selections.length <= stocks.length);
  for (const row of selections) {
    requireValid(row && tickerSet.has(row.symbol) && Number.isSafeInteger(row.shares) && row.shares >= 0
      && typeof row.buyCandidate === 'boolean' && (row.shares === 0 || !row.buyCandidate));
  }
  requireValid(selections.some(row => row.shares > 0));
  // Saves made before Step 05 lack limits. Replay them under their original rules.
  let state = beginProgress(startChallenge(challengeSetup(cashCents, selections, fitLimits)));
  requireValid(state.game.snapshot.buyLimitCents === buyLimitCents);

  // Replay through the same engine as live play. Stored balances or fills are never trusted.
  requireValid(Array.isArray(saved.history) && saved.history.length <= roundLimit);
  for (const batch of saved.history) {
    requireValid(typeof batch?.settled === 'boolean');
    validateOrders(batch.visitor);
    validateOrders(batch.pulse);
    state = lockProgress(state, batch.visitor);
    const pulse = state.history.at(-1).pulse;
    requireValid(pulse.length === batch.pulse.length && pulse.every(({ type, symbol }, i) =>
      type === batch.pulse[i].type && symbol === batch.pulse[i].symbol));
    if (batch.settled) state = settleProgress(state);
  }
  requireValid(state.game.round === saved.round);
  const rows = selections.map(({ symbol, shares, buyCandidate }) => ({
    symbol, shares: String(shares), watch: shares === 0, buyCandidate,
  }));
  const cash = `${Math.floor(cashCents / 100)}.${String(cashCents % 100).padStart(2, '0')}`;
  return { id: saved.id, state, rows, cash };
}

export function readProgress() {
  let raw;
  try {
    raw = window.localStorage.getItem(progressKey);
  } catch {
    return { status: 'unavailable' };
  }
  try {
    return { status: 'ready', raw, restored: raw === null ? null : restoreProgress(raw) };
  } catch {
    return { status: 'invalid', raw };
  }
}

export async function writeProgress(expected, next) {
  function compareAndWrite() {
    const storage = window.localStorage;
    if (storage.getItem(progressKey) !== expected) return { status: 'conflict' };
    if (next === null) storage.removeItem(progressKey);
    else storage.setItem(progressKey, next);
    return { status: 'ready', raw: next };
  }
  try {
    // On browsers with Web Locks, the compare and write also serialize simultaneous tab updates.
    const locks = window.navigator.locks;
    return locks ? await locks.request(progressKey, compareAndWrite) : compareAndWrite();
  } catch {
    return { status: 'unavailable' };
  }
}

import { validFitLimits } from './fit.js';
import { decidePulse } from './decision.js';
import { settleRound, startChallenge, submitDecision } from './engine.js';
import { challengeSetup, marketFor, nextSession, sessionDates } from './market.js';

export const progressKey = 'kandy-pulse:challenge:v1';
// Keep the storage key stable so single-round saves are still discoverable.
const schema = 2;
export const roundLimit = sessionDates.length - 1;

const orderChoices = orders => orders.map(({ type, symbol }) => ({ type, symbol }));

export function beginProgress(game, rounds = roundLimit) {
  return { phase: 'plan', game, history: [], rounds };
}

export function lockProgress(state, actions) {
  if (state.phase !== 'plan' || state.game.round > state.rounds) {
    throw new Error('No open planning round');
  }
  const { game, history } = state;
  const visitor = submitDecision(game, game.round, 'visitor', actions);
  const decision = decidePulse(visitor, marketFor(game.snapshot.dataVersion));
  const locked = submitDecision(visitor, game.round, 'pulse', decision.orders);
  const batch = {
    visitor: orderChoices(locked.visitor.pending.orders),
    pulse: orderChoices(locked.pulse.pending.orders),
    settled: false,
  };
  return {
    phase: 'reveal', game: locked, decision, rounds: state.rounds,
    history: [...history, batch],
  };
}

export function settleProgress(state) {
  const { game, history, decision } = state;
  if (state.phase !== 'reveal') throw new Error('Lock this round before settlement');
  const session = nextSession(game);
  const settled = settleRound(game, game.round, session);
  // Derive the evidence again on replay rather than accepting reasons from a save.
  const reasons = new Map(decision.candidates.map(item => [item.symbol, item.reason]));
  const ledger = settled.pulse.ledger.map(fill => fill.round === game.round
    ? { ...fill, decisionReason: reasons.get(fill.symbol) ?? decision.reason } : fill);
  return {
    rounds: state.rounds, phase: game.round === state.rounds ? 'result' : 'summary',
    game: { ...settled, pulse: { ...settled.pulse, ledger } }, session,
    history: [...history.slice(0, -1), { ...history.at(-1), settled: true }],
  };
}

export function nextRound(state) {
  if (state.phase !== 'summary' || state.game.round > state.rounds) {
    throw new Error('No next round available');
  }
  return { phase: 'plan', game: state.game, history: state.history, rounds: state.rounds };
}

export function newSaveId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

export function serializeProgress(state, id) {
  const { snapshot, round } = state.game;
  // Only an original, single-session save may still use the pre-limit format.
  const legacy = state.rounds === 1 && snapshot.fitLimits === undefined;
  requireValid(legacy || (state.rounds === roundLimit && validFitLimits(snapshot.fitLimits)));
  const selections = Object.keys(snapshot.closeCents).map(symbol => ({
    symbol, shares: snapshot.positions[symbol] ?? 0,
    buyCandidate: !snapshot.positions[symbol] && snapshot.tradable.includes(symbol),
  }));
  return JSON.stringify({
    ...(legacy ? { schema: 1 } : { schema, phase: state.phase }),
    scenarioVersion: snapshot.dataVersion, id, round,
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

function validateOrders(orders, tickerSet) {
  requireValid(Array.isArray(orders) && orders.length <= tickerSet.size);
  for (const order of orders) {
    requireValid(order && (order.type === 'buy' || order.type === 'sell') && tickerSet.has(order.symbol));
  }
}

export function restoreProgress(raw) {
  const saved = JSON.parse(raw);
  requireValid(saved?.schema === 1 || saved?.schema === schema);
  const scenario = marketFor(saved.scenarioVersion);
  const tickerSet = new Set(Object.keys(scenario.bySymbol));
  requireValid(typeof saved.id === 'string' && saved.id.length > 0 && saved.id.length <= 100);
  const { cashCents, buyLimitCents, selections, fitLimits } = saved.initial ?? {};
  // Both Step 04 and Step 05 used schema 1. Only Step 04 legitimately omitted limits.
  const oldFormat = saved.schema === 1;
  const legacy = oldFormat && !Object.hasOwn(saved.initial ?? {}, 'fitLimits');
  requireValid(legacy || validFitLimits(fitLimits));
  if (oldFormat) requireValid(!Object.hasOwn(saved, 'phase'));
  requireValid(Array.isArray(selections) && selections.length <= tickerSet.size);
  for (const row of selections) {
    requireValid(row && tickerSet.has(row.symbol) && Number.isSafeInteger(row.shares) && row.shares >= 0
      && typeof row.buyCandidate === 'boolean' && (row.shares === 0 || !row.buyCandidate));
  }
  requireValid(selections.some(row => row.shares > 0));
  const opening = startChallenge(challengeSetup(cashCents, selections, fitLimits, scenario));
  let state = beginProgress(opening, legacy ? 1 : roundLimit);
  requireValid(state.game.snapshot.buyLimitCents === buyLimitCents);

  // Replay through the same engine as live play. Stored balances or fills are never trusted.
  requireValid(Array.isArray(saved.history) && saved.history.length <= (oldFormat ? 1 : roundLimit));
  for (const batch of saved.history) {
    requireValid(typeof batch?.settled === 'boolean');
    validateOrders(batch.visitor, tickerSet);
    validateOrders(batch.pulse, tickerSet);
    if (state.phase === 'summary') state = nextRound(state);
    state = lockProgress(state, batch.visitor);
    const pulse = state.history.at(-1).pulse;
    requireValid(pulse.length === batch.pulse.length && pulse.every(({ type, symbol }, i) =>
      type === batch.pulse[i].type && symbol === batch.pulse[i].symbol));
    if (batch.settled) state = settleProgress(state);
  }
  // A settled round can be showing its summary or the next, still-empty plan.
  if (state.phase === 'summary' && saved.phase === 'plan') state = nextRound(state);
  if (!oldFormat) requireValid(saved.phase === state.phase);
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

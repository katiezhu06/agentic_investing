import { useEffect, useRef, useState } from 'react';
import { money, sessionDate } from '../format.js';
import { previewOrders, resetChallenge, startChallenge } from './engine.js';
import { challengeSetup, market, sessionDates, stocks } from './market.js';
import {
  beginProgress, lockProgress, newSaveId, readProgress, serializeProgress, settleProgress, writeProgress,
} from './progress.js';
import './challenge.css';

const sectors = [...new Set(stocks.map(stock => stock.sector))].sort();
const usd = cents => money(cents / 100, 'USD');
const signedUsd = cents => money(cents / 100, 'USD', { signDisplay: 'exceptZero' });
const percent = value => value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const weight = (value, equity) => percent(equity ? value / equity * 100 : 0);
const emptyGame = { phase: 'setup' };

function readCash(text) {
  const valid = /^\d+(?:\.\d{0,2})?$/.test(text.trim());
  if (!valid) return null;
  const [whole, fraction = ''] = text.trim().split('.');
  // Convert the two parts separately so values such as 0.29 stay at 29 cents.
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

function readShares(text) {
  if (!/^\d+$/.test(text.trim())) return null;
  const quantity = Number(text);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

function assessSetup(rows, cash) {
  const cashCents = readCash(cash);
  const selections = rows.map(row => ({
    symbol: row.symbol, shares: row.watch ? 0 : readShares(row.shares),
    buyCandidate: row.watch && row.buyCandidate,
  }));
  if (cashCents === null || selections.some(row => row.shares === null)) return { game: null };
  if (!selections.some(row => row.shares > 0)) {
    return { game: null, error: 'Add at least one holding to start. Watchlist symbols do not count as holdings.' };
  }
  try {
    return { game: startChallenge(challengeSetup(cashCents, selections)) };
  } catch (error) {
    return { game: null, error: error.message };
  }
}

function Metrics({ entries }) {
  return (
    <dl className="challenge-metrics">
      {entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

function AccountComparison({ game, closes, opening = false }) {
  return (
    <div className="challenge-pair">
      {[['visitor', 'You'], ['pulse', 'Pulse']].map(([key, title]) => {
        const account = game[key];
        const symbols = opening ? Object.keys(game.snapshot.closeCents) : Object.keys(account.positions);
        return (
          <section className="challenge-card" key={key} aria-label={`${title} account`}>
            <h3>{title}</h3>
            <Metrics entries={[
              ['Equity', usd(account.equityCents)], ['Cash', usd(account.cashCents)],
              ['Invested', usd(account.investedCents)], ['Return', percent(account.returnPct)],
            ]} />
            {symbols.length ? <ul className="challenge-lines">
              {symbols.map(symbol => {
                const shares = account.positions[symbol] ?? 0;
                const value = shares * closes[symbol];
                return (
                  <li key={symbol}>
                    <strong>{symbol}</strong>
                    <span>{shares ? `${shares} shares` : 'Watchlist · 0 shares'} × {usd(closes[symbol])}</span>
                    <span>{usd(value)} · {weight(value, account.equityCents)}</span>
                  </li>
                );
              })}
            </ul> : <p>No positions remaining.</p>}
          </section>
        );
      })}
    </div>
  );
}

function PortfolioSetup({ rows, cash, setRows, setCash, onStart, saveChoice }) {
  const [query, setQuery] = useState('');
  const [sector, setSector] = useState('');
  const selected = new Set(rows.map(row => row.symbol));
  const search = query.trim().toLowerCase();
  const matches = stocks.filter(stock => (!sector || stock.sector === sector)
    && `${stock.symbol} ${stock.name}`.toLowerCase().includes(search));
  const { game, error } = assessSetup(rows, cash);

  function update(symbol, fields) {
    setRows(old => old.map(row => row.symbol === symbol ? { ...row, ...fields } : row));
  }

  function loadSample() {
    setCash('4000.00');
    setRows([
      { symbol: 'NOVA-X', shares: '10' }, { symbol: 'ARC-X', shares: '20' },
      { symbol: 'LUMA-X', shares: '40' }, { symbol: 'VALE-X', shares: '0', watch: true },
    ]);
  }

  return (
    <>
      <div className="challenge-pair">
        <section className="challenge-card" aria-labelledby="challenge-catalog">
          <h2 id="challenge-catalog">Find fictional stocks</h2>
          <div className="challenge-fields">
            <label>Stock search
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Ticker or company" />
            </label>
            <label>Sector
              <select value={sector} onChange={event => setSector(event.target.value)}>
                <option value="">All sectors</option>
                {sectors.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
          </div>
          <p role="status">{matches.length} of {stocks.length} fictional stocks</p>
          {matches.length ? (
            <ul className="challenge-catalog" aria-label="Matching stocks">
              {matches.map(stock => (
                <li key={stock.symbol}>
                  <span><strong>{stock.symbol}</strong> · {stock.name}<br /><small>{stock.sector}</small></span>
                  <button type="button" className="challenge-button" aria-label={`Add ${stock.symbol}`}
                    disabled={selected.has(stock.symbol)} onClick={() => setRows(old =>
                      old.some(row => row.symbol === stock.symbol) ? old : [...old, { symbol: stock.symbol, shares: '1' }])}>
                    {selected.has(stock.symbol) ? 'Added' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p>No matches. Try another ticker, company, or sector.</p>}
        </section>
        <section className="challenge-card" aria-labelledby="challenge-holdings">
          <div className="challenge-heading">
            <h2 id="challenge-holdings">Starting portfolio</h2>
            <button type="button" className="challenge-button" onClick={loadSample}>Try a sample</button>
          </div>
          <label>Available cash (USD)
            <input value={cash} onChange={event => setCash(event.target.value)} inputMode="decimal"
              aria-invalid={readCash(cash) === null} aria-describedby={readCash(cash) === null ? 'challenge-cash-error' : undefined} />
          </label>
          {readCash(cash) === null && <p className="challenge-error" id="challenge-cash-error">Enter non-negative cash with up to two decimals.</p>}
          {rows.length === 0 && <p>Add stocks from the catalog or load the editable sample.</p>}
          <ul className="challenge-positions">
            {rows.map(row => {
              const invalid = !row.watch && readShares(row.shares) === null;
              const close = market.bySymbol[row.symbol].bars[sessionDates[0]].closeCents;
              const value = (row.watch ? 0 : readShares(row.shares)) * close;
              return (
                <li key={row.symbol}>
                  <div className="challenge-heading">
                    <strong>{row.symbol}</strong>
                    <button type="button" className="challenge-button" aria-label={`Remove ${row.symbol}`}
                      onClick={() => setRows(old => old.filter(item => item.symbol !== row.symbol))}>Remove</button>
                  </div>
                  <div className="challenge-fields">
                    <label className="challenge-check">
                      <input type="checkbox" checked={Boolean(row.watch)}
                        onChange={event => update(row.symbol, { watch: event.target.checked, buyCandidate: false })} />
                      Watchlist only: {row.symbol}
                    </label>
                    {row.watch ? (
                      <label className="challenge-check">
                        <input type="checkbox" checked={Boolean(row.buyCandidate)}
                          onChange={event => update(row.symbol, { buyCandidate: event.target.checked })} />
                        Allow buys: {row.symbol}
                      </label>
                    ) : (
                      <label>Shares: {row.symbol}
                        <input value={row.shares} inputMode="numeric" aria-invalid={invalid}
                          aria-describedby={invalid ? `shares-error-${row.symbol}` : undefined}
                          onChange={event => update(row.symbol, { shares: event.target.value })} />
                      </label>
                    )}
                  </div>
                  {invalid ? <p className="challenge-error" id={`shares-error-${row.symbol}`}>Enter a positive whole number of shares.</p>
                    : <p>{usd(close)} per share · {usd(value)} position{game && ` · ${weight(value, game.visitor.equityCents)}`}</p>}
                </li>
              );
            })}
          </ul>
          {error && <p className="challenge-note">{error}</p>}
        </section>
      </div>
      <section className="challenge-step" aria-labelledby="challenge-opening">
        <h2 id="challenge-opening">Opening comparison</h2>
        <p>Both accounts start with the same positions and cash at the {sessionDate(sessionDates[0])} close.</p>
        {game ? <AccountComparison game={game} closes={game.snapshot.closeCents} opening />
          : <p>Complete your starting portfolio to compare the accounts.</p>}
        {saveChoice}
        <button type="button" className="challenge-button challenge-primary" disabled={!game}
          onClick={() => onStart(game)}>Start</button>
      </section>
    </>
  );
}

function OrderList({ orders }) {
  return orders.length ? (
    <ol className="challenge-orders">
      {orders.map(({ type, symbol, budgetCents }) => (
        <li key={symbol}>{type === 'buy' ? `Buy ${symbol} · up to ${usd(budgetCents)}` : `Sell all ${symbol} shares`}</li>
      ))}
    </ol>
  ) : <p>Wait · no orders</p>;
}

function OrderPlanner({ game, actions, setActions, onConfirm }) {
  const { orders, remainingCents } = previewOrders(game, 'visitor', actions);
  const buys = orders.filter(order => order.type === 'buy');
  const unfunded = buys.filter(order => order.budgetCents === 0);

  function changeOrder(symbol, type) {
    setActions(old => {
      const current = old.find(action => action.symbol === symbol);
      if (current?.type === type) return old;
      const kept = old.filter(action => action.symbol !== symbol);
      return type === 'wait' ? kept : [...kept, { type, symbol }];
    });
  }

  function moveBuy(symbol, shift) {
    setActions(old => {
      const indices = old.flatMap((action, index) => action.type === 'buy' ? [index] : []);
      const position = indices.findIndex(index => old[index].symbol === symbol);
      const target = indices[position + shift];
      if (position < 0 || target === undefined) return old;
      const updated = [...old];
      const source = indices[position];
      [updated[source], updated[target]] = [updated[target], updated[source]];
      return updated;
    });
  }

  return (
    <div className="challenge-pair">
      <section className="challenge-card">
        <h2>Your orders</h2>
        <p>Hold is the default. Sell exits the whole position. Watchlist-only symbols appear here only if you allowed buying.</p>
        <ul className="challenge-positions">
          {game.snapshot.tradable.map(symbol => {
            const shares = game.visitor.positions[symbol] ?? 0;
            return (
              <li key={symbol}>
                <strong>{symbol}</strong>
                <p>{shares} shares · closing price {usd(game.snapshot.closeCents[symbol])}</p>
                <label>Action for {symbol}
                  <select value={actions.find(action => action.symbol === symbol)?.type ?? 'wait'}
                    onChange={event => changeOrder(symbol, event.target.value)}>
                    <option value="wait">Hold</option><option value="buy">Buy</option>
                    {shares > 0 && <option value="sell">Sell all</option>}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="challenge-card">
        <h2>Order preview</h2>
        <p>Each buy reserves up to {usd(game.snapshot.buyLimitCents)} (20% of starting equity). Sale proceeds cannot fund this round’s buys. Fills use whole shares at the next simulated open, with no fees or borrowing.</p>
        {(orders.length === 0 || orders.some(order => order.type === 'sell')) &&
          <OrderList orders={orders.filter(order => order.type === 'sell')} />}
        {buys.length > 0 && (
          <>
            <h3>Buy priority</h3>
            <ol className="challenge-orders">
              {buys.map(({ symbol, budgetCents }, index) => (
                <li key={symbol}>
                  <strong>{symbol}</strong> · {usd(budgetCents)} reserved
                  <div className="challenge-actions">
                    <button type="button" className="challenge-button" disabled={index === 0} onClick={() => moveBuy(symbol, -1)}
                      aria-label={`Move ${symbol} earlier`}>Earlier</button>
                    <button type="button" className="challenge-button" disabled={index + 1 === buys.length} onClick={() => moveBuy(symbol, 1)}
                      aria-label={`Move ${symbol} later`}>Later</button>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
        <p aria-live="polite">Unreserved cash: <strong>{usd(remainingCents)}</strong></p>
        {unfunded.length > 0 && <p className="challenge-error" role="alert">
          No budget for {unfunded.map(order => order.symbol).join(', ')}. Remove unfunded buys or reorder and remove the ones you cannot fund.
        </p>}
        <button type="button" className="challenge-button challenge-primary" disabled={unfunded.length > 0}
          onClick={onConfirm}>Confirm &amp; Reveal</button>
      </section>
    </div>
  );
}

function RoundResult({ game, session }) {
  const gap = game.pulse.equityCents - game.visitor.equityCents;
  const cashChange = (entries, symbol) => entries
    .filter(fill => fill.symbol === symbol && fill.status === 'filled')
    .reduce((change, fill) => change + (fill.type === 'sell' ? 1 : -1) * fill.shares * fill.fillCents, 0);
  const contributions = Object.keys(game.snapshot.closeCents).flatMap(symbol => {
    const shares = (game.pulse.positions[symbol] ?? 0) - (game.visitor.positions[symbol] ?? 0);
    const value = shares * session.closeCents[symbol]
      + cashChange(game.pulse.ledger, symbol) - cashChange(game.visitor.ledger, symbol);
    return value ? [{ symbol, value }] : [];
  }).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return (
    <>
      <section className="challenge-card">
        <h2>{gap ? `${gap > 0 ? 'Pulse' : 'You'} ahead by ${usd(Math.abs(gap))}` : 'Both accounts finished with the same equity'}</h2>
        <p>Settled on {sessionDate(session.date)}. Fills used the opening price and equity uses the closing price.</p>
        {contributions.length > 0 && <>
          <h3>What changed the gap?</h3>
          <p>Each symbol includes its trade cash flows and closing position value. Positive amounts favor Pulse.</p>
          <ul className="challenge-orders">{contributions.map(({ symbol, value }) =>
            <li key={symbol}><strong>{symbol}</strong> · {signedUsd(value)}</li>)}</ul>
        </>}
      </section>
      <AccountComparison game={game} closes={session.closeCents} />
      <div className="challenge-pair">
        {[['visitor', 'Your fills'], ['pulse', 'Pulse fills']].map(([key, title]) => (
          <section className="challenge-card" key={key}>
            <h3>{title}</h3>
            <ul className="challenge-orders">{game[key].ledger.map(fill => (
              <li key={fill.symbol ?? 'wait'}>{fill.type === 'wait' ? 'Wait · no orders'
                : fill.status === 'filled' ? `${fill.type === 'sell' ? 'Sold' : 'Bought'} ${fill.shares} ${fill.symbol} at ${usd(fill.fillCents)}`
                  : `${fill.symbol} · ${fill.status}: ${fill.reason}`}</li>
            ))}</ul>
          </section>
        ))}
      </div>
    </>
  );
}

export default function Challenge() {
  const [storage, setStorage] = useState(readProgress);
  const [rows, setRows] = useState(() => storage.restored?.rows ?? []);
  const [cash, setCash] = useState(() => storage.restored?.cash ?? '4000.00');
  const [actions, setActions] = useState([]);
  const [state, setState] = useState(() => storage.restored?.state ?? emptyGame);
  const [saveEnabled, setSaveEnabled] = useState(() => Boolean(storage.restored));
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const pendingWrite = useRef(false);
  const saveId = useRef(storage.restored?.id);
  const heading = useRef(null);
  const { phase, game, decision, session, error } = state;
  useEffect(() => { heading.current.focus(); }, [phase]);

  function changeStorage(raw, after) {
    if (pendingWrite.current) return;
    pendingWrite.current = true;
    setBusy(true);
    writeProgress(storage.raw, raw).then(updated => {
      // Keep the last known save for a later reset if this browser refused an update.
      setStorage(updated.status === 'unavailable' ? { ...updated, raw: storage.raw } : updated);
      if (updated.status !== 'ready') setSaveEnabled(false);
      pendingWrite.current = false;
      setBusy(false);
      after();
    });
  }

  function advance(next) {
    // Move to the next screen after saving, or continue in memory if the write failed.
    if (saveEnabled) changeStorage(serializeProgress(next, saveId.current), () => setState(next));
    else setState(next);
  }

  function start(initial) {
    if (phase !== 'setup' || pendingWrite.current) return;
    if (saveEnabled) saveId.current = newSaveId();
    advance(beginProgress(initial));
  }

  function confirm() {
    if (phase !== 'plan' || pendingWrite.current) return;
    try {
      advance(lockProgress(state, actions));
    } catch (err) {
      setState({ ...state, error: err.message });
    }
  }

  function settle() {
    if (phase !== 'reveal' || pendingWrite.current) return;
    try {
      advance(settleProgress(state));
    } catch (err) {
      setState({ ...state, error: err.message });
    }
  }

  function restart(kind) {
    const finish = () => {
      setSaveEnabled(false);
      setActions([]);
      setConfirmation(null);
      setState(kind === 'reset' ? beginProgress(resetChallenge(game.snapshot)) : emptyGame);
    };
    if ((storage.status === 'ready' || storage.status === 'unavailable') && typeof storage.raw === 'string') {
      changeStorage(null, finish);
    } else finish();
  }

  return (
    <div className="challenge">
      <header className="challenge-intro">
        <p className="challenge-kicker">You vs. Pulse · Fictional simulation</p>
        <h1 ref={heading} tabIndex={-1}>{{
          setup: 'Build My Portfolio', plan: 'Plan your first round', reveal: 'Both plans are locked', result: 'First round results',
        }[phase]}</h1>
        <p>{phase === 'setup' ? 'Build a portfolio or edit the sample. Pulse, a rules-based agent, starts with an identical copy.'
          : phase === 'result' ? 'Compare both accounts after one simulated trading session.'
            : `Decision close: ${sessionDate(game.snapshot.sessionDates[0])}. No future prices are shown before settlement.`}</p>
      </header>
      {error && <p className="challenge-error" role="alert">{error}</p>}
      {storage.status === 'invalid' && <section className="challenge-card">
        <p role="alert">This browser’s saved challenge is damaged or incompatible. Clear it to start saving again. You can still play without saving.</p>
        <button type="button" className="challenge-button" disabled={busy} onClick={() => changeStorage(null, () => {})}>Clear unusable save</button>
      </section>}
      {storage.status === 'conflict' && <p className="challenge-error" role="alert">
        Another tab changed the saved challenge. This tab did not overwrite it and is now playing without saving. Reload to see the latest saved progress.
      </p>}
      {storage.status === 'unavailable' && <p className="challenge-error" role="alert">
        Browser storage is blocked or full. New progress will disappear on refresh; an earlier save may still be there.
      </p>}
      {saveEnabled && phase !== 'setup' && <p className="challenge-note">
        Progress is saved in this browser. Unconfirmed orders are not saved.
      </p>}
      {busy && <p role="status">Updating browser save…</p>}
      {phase === 'setup' && <fieldset className="challenge-fields-group" disabled={busy}>
        <PortfolioSetup {...{ rows, cash, setRows, setCash }} onStart={start} saveChoice={
          <label className="challenge-check">
            <input type="checkbox" checked={saveEnabled} disabled={storage.status !== 'ready'}
              onChange={event => setSaveEnabled(event.target.checked)} />
            Save progress in this browser. Clearing site data removes it.
          </label>
        } />
      </fieldset>}
      {phase === 'plan' && <fieldset className="challenge-fields-group" disabled={busy || Boolean(confirmation)}>
        <OrderPlanner {...{ game, actions, setActions }} onConfirm={confirm} />
      </fieldset>}
      {phase === 'reveal' && <div className="challenge-step">
        <div className="challenge-pair">
          <section className="challenge-card">
            <h2>Your locked plan</h2>
            <OrderList orders={game.visitor.pending.orders} />
            <p>Unreserved cash: {usd(game.visitor.pending.remainingCents)}</p>
          </section>
          <section className="challenge-card">
            <h2>Pulse’s locked plan</h2>
            <OrderList orders={game.pulse.pending.orders} />
            <p>Unreserved cash: {usd(game.pulse.pending.remainingCents)}</p>
            <p>{decision.reason}</p>
            <ul className="challenge-orders">{decision.candidates.map(item =>
              <li key={item.symbol}><strong>{item.symbol}</strong> · {item.reason}</li>)}</ul>
          </section>
        </div>
        <button type="button" className="challenge-button challenge-primary" disabled={busy || Boolean(confirmation)} onClick={settle}>Next Day</button>
      </div>}
      {phase === 'result' && <RoundResult game={game} session={session} />}
      {phase !== 'setup' && !confirmation && <div className="challenge-actions">
        <button type="button" className="challenge-button" disabled={busy} onClick={() => setConfirmation('reset')}>Reset round</button>
        <button type="button" className="challenge-button" disabled={busy} onClick={() => {
          if (typeof storage.raw === 'string' && storage.status !== 'invalid') setConfirmation('edit');
          else restart('edit');
        }}>Edit Portfolio</button>
      </div>}
      {confirmation && <section className="challenge-card" aria-label="Confirm starting over">
        <p>{confirmation === 'reset' ? 'Restore the starting accounts?' : 'Return to the portfolio builder?'}
          {' '}This clears your saved challenge in this browser, if any, but keeps other preferences.</p>
        <div className="challenge-actions">
          <button type="button" className="challenge-button" disabled={busy}
            onClick={() => restart(confirmation)}>{confirmation === 'reset' ? 'Confirm reset' : 'Confirm edit'}</button>
          <button type="button" className="challenge-button" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
        </div>
      </section>}
    </div>
  );
}

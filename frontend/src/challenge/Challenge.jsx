import { useEffect, useRef, useState } from 'react';
import { money, sessionDate } from '../format.js';
import { sessionStockScore, stockScoreBreakdown, stockScoreLabel } from './decision.js';
import { previewOrders, resetChallenge, startChallenge } from './engine.js';
import { defaultFitLimits, exposure, withinLimit } from './fit.js';
import StockLogo from '../StockLogo.jsx';
import { challengeSetup, market, marketFor, sessionDates, stocks } from './market.js';
import {
  beginProgress, lockProgress, nextRound, newSaveId, readProgress, serializeProgress, settleProgress, writeProgress,
} from './progress.js';
import './challenge.css';

const pageSize = 20;
const sectors = [...new Set(stocks.map(stock => stock.sector))].sort();
const usd = cents => money(cents / 100, 'USD');
const signedUsd = cents => money(cents / 100, 'USD', { signDisplay: 'exceptZero' });
const percent = value => value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';

function weight(value, equity, limitBps) {
  const pct = equity ? value / equity * 100 : 0;
  const rounded = percent(pct);
  if (limitBps == null || !equity || rounded !== percent(limitBps / 100)) return rounded;
  // Show the difference when rounding would make an exposure look exactly at its limit.
  const over = !withinLimit(value, equity, limitBps);
  if (!over && withinLimit(equity - value, equity, 10_000 - limitBps)) return rounded;
  const precise = pct.toLocaleString('en-US', { maximumFractionDigits: 5 }) + '%';
  return precise === rounded ? (over ? '>' : '<') + rounded : precise;
}

const emptyGame = { phase: 'setup' };
const limitForm = (limits = defaultFitLimits) => ({
  stockBps: String(limits.stockBps / 100), sectorBps: String(limits.sectorBps / 100),
});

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

function readLimit(text) {
  const bps = readCash(text); // Both fields accept at most two decimal places.
  return bps !== null && bps <= 10_000 ? bps : null;
}

function assessSetup(rows, cash, fitLimits) {
  const cashCents = readCash(cash);
  const selections = rows.map(row => ({
    symbol: row.symbol, shares: row.watch ? 0 : readShares(row.shares),
    buyCandidate: row.watch && row.buyCandidate,
  }));
  if (cashCents === null || Object.values(fitLimits).includes(null) ||
      selections.some(row => row.shares === null)) return { game: null };
  if (!selections.some(row => row.shares > 0)) {
    return { game: null, error: 'Add at least one holding to start. Watchlist symbols do not count as holdings.' };
  }
  try {
    return { game: startChallenge(challengeSetup(cashCents, selections, fitLimits)) };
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
                    <strong><StockLogo symbol={symbol} />{symbol}</strong>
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

function FitDetail({ fit, showReason = true, label = 'Portfolio Fit' }) {
  if (!fit) return null;
  if (!Object.hasOwn(fit, 'score')) {
    return showReason ? <p>{fit.status === 'unavailable' ? 'Fit unavailable: ' : 'Cash check: '}{fit.reason}</p> : null;
  }
  return <div className="challenge-fit">
    <p><strong>{label}: {fit.score}/20</strong> · {fit.shares} shares ({usd(fit.value)})</p>
    <p>Projected stock: {weight(fit.stockValue, fit.equityCents, fit.limits.stockBps)}
      {' · '}{fit.sector} sector: {weight(fit.sectorValue, fit.equityCents, fit.limits.sectorBps)}</p>
    {showReason && fit.reason && <p className="challenge-error">{fit.reason}</p>}
  </div>;
}

function ExposurePreview({ game }) {
  const { snapshot, visitor } = game;
  const { sectors: stockSectors, fitLimits } = snapshot;
  const current = exposure(visitor.positions, visitor.cashCents, game.closeCents ?? snapshot.closeCents, stockSectors);
  if (!current) return <p>Fit unavailable: holdings need valid prices and sector data.</p>;
  const { stockValues, sectorValues, equityCents } = current;
  return <section className="challenge-fit" aria-label="Portfolio exposure">
    <h3>Portfolio exposure</h3>
    <ul className="challenge-orders">
      {[[stockValues, fitLimits.stockBps, 'stock'], [sectorValues, fitLimits.sectorBps, 'sector']]
        .flatMap(([values, limit, type]) => [...values].map(([label, value]) => (
          <li key={`${type}-${label}`}>
            {label} {type}: {weight(value, equityCents, limit)} / {percent(limit / 100)} limit
            {!withinLimit(value, equityCents, limit) && <strong className="challenge-error"> · Over limit</strong>}
          </li>
        )))}
    </ul>
    <p>Starting positions stay as entered. You can hold or sell a position that is already over a limit.</p>
  </section>;
}

function PortfolioSetup({ rows, cash, limitInputs, setRows, setCash, setLimitInputs, onStart, saveChoice }) {
  const [query, setQuery] = useState('');
  const [sector, setSector] = useState('');
  const [universe, setUniverse] = useState('');
  const [visible, setVisible] = useState(pageSize);
  const list = useRef(null);

  function filter(setter, value) {
    setter(value);
    setVisible(pageSize);
    if (list.current) list.current.scrollTop = 0;
  }

  const selected = new Set(rows.map(row => row.symbol));
  const search = query.trim().toLowerCase();
  const matches = stocks.filter(stock => (!universe || stock[universe]) && (!sector || stock.sector === sector)
    && `${stock.symbol} ${stock.name} ${stock.aliases}`.toLowerCase().includes(search));
  // A short ticker such as V or T should come before matches inside company names.
  const exact = matches.findIndex(stock => stock.symbol.toLowerCase() === search);
  if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  const fitLimits = {
    stockBps: readLimit(limitInputs.stockBps), sectorBps: readLimit(limitInputs.sectorBps),
  };
  const { game, error } = assessSetup(rows, cash, fitLimits);

  function update(symbol, fields) {
    setRows(old => old.map(row => row.symbol === symbol ? { ...row, ...fields } : row));
  }

  function loadSample() {
    setCash('4000.00');
    setRows([
      { symbol: 'AAPL', shares: '10' }, { symbol: 'MSFT', shares: '20' },
      { symbol: 'XOM', shares: '40' }, { symbol: 'CAT', shares: '0', watch: true },
    ]);
  }

  return (
    <>
      <div className="challenge-pair">
        <section className="challenge-card" aria-labelledby="challenge-catalog">
          <h2 id="challenge-catalog">Choose stocks</h2>
          <div className="catalog-filters" role="group" aria-label="Stock universe">
            {[['', 'All'], ['qqq', 'QQQ'], ['sp500', 'S&P 500']].map(([key, label]) => (
              <button type="button" key={key} aria-pressed={universe === key}
                onClick={() => filter(setUniverse, key)}>{label}</button>
            ))}
          </div>
          <div className="challenge-fields">
            <label>Stock search
              <input type="search" value={query} onChange={event => filter(setQuery, event.target.value)} placeholder="AAPL, Google…" />
            </label>
            <label>Sector
              <select value={sector} onChange={event => filter(setSector, event.target.value)}>
                <option value="">All sectors</option>
                {sectors.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
          </div>
          <p role="status">{matches.length} of {stocks.length} stocks</p>
          {matches.length ? (
            <ul ref={list} className="challenge-catalog" aria-label="Matching stocks">
              {matches.slice(0, visible).map(stock => (
                <li key={stock.symbol}>
                  <StockLogo symbol={stock.symbol} />
                  <span className="catalog-identity">
                    <strong>{stock.symbol}</strong> {stock.name}
                    <small>{stock.sector}</small>
                  </span>
                  <button type="button" className="challenge-button" aria-label={`Add ${stock.symbol}`}
                    disabled={selected.has(stock.symbol)} onClick={() => setRows(old =>
                      old.some(row => row.symbol === stock.symbol) ? old : [...old, { symbol: stock.symbol, shares: '1' }])}>
                    {selected.has(stock.symbol) ? 'Added' : 'Add'}
                  </button>
                </li>
              ))}
              {visible < matches.length && <li className="catalog-more">
                <button type="button" className="challenge-button" onClick={() => setVisible(count => count + pageSize)}>
                  Show more ({matches.length - visible} left)
                </button>
              </li>}
            </ul>
          ) : <p>No matches. <button type="button" className="challenge-button" onClick={() => {
            filter(setQuery, '');
            setSector('');
            setUniverse('');
          }}>Clear filters</button></p>}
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
          <div className="challenge-fields">
            {[['stockBps', 'Stock limit (%)'], ['sectorBps', 'Sector limit (%)']].map(([key, label]) => (
              <label key={key}>{label}
                <input value={limitInputs[key]} inputMode="decimal" aria-invalid={fitLimits[key] === null}
                  aria-describedby={fitLimits[key] === null ? 'challenge-limit-error' : undefined}
                  onChange={event => setLimitInputs({ ...limitInputs, [key]: event.target.value })} />
              </label>
            ))}
          </div>
          {Object.values(fitLimits).includes(null) && <p className="challenge-error" id="challenge-limit-error">
            Enter limits from 0 to 100% with up to two decimal places.
          </p>}
          {rows.length === 0 && <p>Add stocks from the catalog or load the editable sample.</p>}
          <ul className="challenge-positions">
            {rows.map(row => {
              const invalid = !row.watch && readShares(row.shares) === null;
              const close = market.bySymbol[row.symbol].bars[sessionDates[0]].closeCents;
              const value = (row.watch ? 0 : readShares(row.shares)) * close;
              return (
                <li key={row.symbol}>
                  <div className="challenge-heading">
                    <span><strong><StockLogo symbol={row.symbol} />{row.symbol}</strong> · {market.bySymbol[row.symbol].name}</span>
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
        {game && <ExposurePreview game={game} />}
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
      {orders.map(({ type, symbol, budgetCents, fit }) => (
        <li key={symbol}>
          <StockLogo symbol={symbol} />
          {type === 'buy' ? `Buy ${symbol} · up to ${usd(budgetCents)}` : `Sell all ${symbol} shares`}
          <FitDetail fit={fit} />
        </li>
      ))}
    </ol>
  ) : <p>Wait · no orders</p>;
}

function OrderPlanner({ game, actions, setActions, onConfirm }) {
  const { orders, remainingCents } = previewOrders(game, 'visitor', actions);
  const buys = orders.filter(order => order.type === 'buy');
  const unfunded = buys.filter(order => order.budgetCents === 0);
  const blocked = buys.filter(order => order.budgetCents && order.fit && order.fit.status !== 'pass');
  const limits = game.snapshot.fitLimits;
  const scenario = marketFor(game.snapshot.dataVersion);
  const decisionDate = game.snapshot.sessionDates[game.round - 1];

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
        {limits && <p>Locked limits: {percent(limits.stockBps / 100)} per stock · {percent(limits.sectorBps / 100)} per sector.</p>}
        <ul className="challenge-positions">
          {game.snapshot.tradable.map(symbol => {
            const shares = game.visitor.positions[symbol] ?? 0;
            const score = sessionStockScore(scenario.bySymbol[symbol], decisionDate);
            const breakdown = stockScoreBreakdown(score);
            return (
              <li key={symbol}>
                <strong><StockLogo symbol={symbol} />{symbol} · {scenario.bySymbol[symbol].name}</strong>
                <p>{shares} shares · closing price {usd((game.closeCents ?? game.snapshot.closeCents)[symbol])}</p>
                <p>{scenario.bySymbol[symbol].sector} · Stock score: {stockScoreLabel(score)}</p>
                {breakdown && <p className="challenge-note">{breakdown}</p>}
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
        {limits && <p>Fit uses whole shares at the close and is checked again at the open. Earlier buys count toward both limits; sales only free room for the next round.</p>}
        {(orders.length === 0 || orders.some(order => order.type === 'sell')) &&
          <OrderList orders={orders.filter(order => order.type === 'sell')} />}
        {buys.length > 0 && (
          <>
            <h3>Buy priority</h3>
            <ol className="challenge-orders">
              {buys.map(({ symbol, budgetCents, fit }, index) => (
                <li key={symbol}>
                  <strong><StockLogo symbol={symbol} />{symbol}</strong> · {fit && fit.status !== 'pass' ? 'Not reserved' : `${usd(budgetCents)} reserved`}
                  <FitDetail fit={fit} />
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
        {blocked.length > 0 && <p className="challenge-error" role="alert">
          Remove or reorder the blocked buys before confirming: {blocked.map(order => order.symbol).join(', ')}.
        </p>}
        <button type="button" className="challenge-button challenge-primary" disabled={unfunded.length > 0 || blocked.length > 0}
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
          <h3>What explains the gap so far?</h3>
          <p>Each stock’s contribution includes all trades so far and its closing value. Positive amounts favor Pulse.</p>
          <ul className="challenge-orders">{contributions.map(({ symbol, value }) =>
            <li key={symbol}><strong><StockLogo symbol={symbol} />{symbol}</strong> · {signedUsd(value)}</li>)}</ul>
        </>}
      </section>
      <AccountComparison game={game} closes={session.closeCents} />
      <div className="challenge-pair">
        {[['visitor', 'Your fills'], ['pulse', 'Pulse fills']].map(([key, title]) => (
          <section className="challenge-card" key={key}>
            <h3>{title}</h3>
            {game.snapshot.sessionDates.slice(1, game.round).map((date, index) => {
              const fills = game[key].ledger.filter(fill => fill.round === index + 1);
              return <section key={date}>
                <h4>Round {index + 1} · {sessionDate(game.snapshot.sessionDates[index])} → {sessionDate(date)}</h4>
                <ul className="challenge-orders">{fills.map(fill => (
                  <li key={fill.symbol ?? 'wait'}>
                    <StockLogo symbol={fill.symbol} />
                    {fill.type === 'wait' ? 'Wait · no orders'
                      : fill.status === 'filled' ? `${fill.type === 'sell' ? 'Sold' : 'Bought'} ${fill.shares} ${fill.symbol} at ${usd(fill.fillCents)}`
                        : `${fill.symbol} · ${fill.status}: ${fill.reason}`}
                    {fill.decisionReason && <p>Pulse’s reason: {fill.decisionReason}</p>}
                    <p>Cash after order: {usd(fill.cashCents)}</p>
                    <FitDetail fit={fill.fit} showReason={false} label="Opening Fit" />
                  </li>
                ))}</ul>
              </section>;
            })}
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
  const [limitInputs, setLimitInputs] = useState(() => limitForm(storage.restored?.state.game.snapshot.fitLimits));
  const [actions, setActions] = useState([]);
  const [state, setState] = useState(() => storage.restored?.state ?? emptyGame);
  const [saveEnabled, setSaveEnabled] = useState(() => Boolean(storage.restored));
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const pendingWrite = useRef(false);
  const saveId = useRef(storage.restored?.id);
  const heading = useRef(null);
  const { phase, game, decision, session, error, rounds: total } = state;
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

  function continueChallenge() {
    if (phase !== 'summary' || pendingWrite.current) return;
    setActions([]);
    advance(nextRound(state));
  }

  function restart(kind) {
    const finish = () => {
      setSaveEnabled(false);
      setActions([]);
      setConfirmation(null);
      if (kind === 'edit' && game.snapshot.dataVersion !== market.dataVersion) setRows([]);
      setState(kind === 'reset' ? beginProgress(resetChallenge(game.snapshot), state.rounds) : emptyGame);
    };
    if ((storage.status === 'ready' || storage.status === 'unavailable') && typeof storage.raw === 'string') {
      changeStorage(null, finish);
    } else finish();
  }

  const settled = phase === 'summary' || phase === 'result';
  // Settlement advances the engine cursor; a summary still describes the round just played.
  const round = game && (settled ? game.round - 1 : game.round);
  const roundTitle = {
    setup: 'Build My Portfolio',
    plan: round === 1 ? 'Plan your first round' : `Plan round ${round}`,
    reveal: 'Both plans are locked',
    summary: `Round ${round} summary`,
    result: 'Challenge results',
  }[phase];

  return (
    <div className="challenge">
      <header className="challenge-intro">
        <p className="challenge-kicker">You vs. Pulse · Simulation</p>
        <h1 ref={heading} tabIndex={-1}>{roundTitle}</h1>
        {game && <p className="challenge-note">
          Round {round} of {total} · Decision close: {sessionDate(game.snapshot.sessionDates[round - 1])}
        </p>}
        <p>{phase === 'setup' ? 'Pick stocks or try the sample. You and Pulse start with the same portfolio.'
          : settled ? (phase === 'result' ? 'All sessions settled. Compare your final accounts.' : 'Compare both accounts before continuing.')
            : 'No future prices are shown before settlement.'}</p>
        <p className="challenge-note">All prices, scores and trades are simulated.</p>
      </header>
      {game && game.snapshot.dataVersion !== market.dataVersion && <p className="challenge-note">
        You’re playing a saved game with fictional companies. Edit Portfolio clears these holdings and opens the new catalog.
      </p>}
      {game && !game.snapshot.fitLimits && <p className="challenge-note">
        This original one-round game uses its saved rules. Choose Edit Portfolio to start a five-round challenge with limits.
      </p>}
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
        <PortfolioSetup {...{ rows, cash, limitInputs, setRows, setCash, setLimitInputs }} onStart={start} saveChoice={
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
              <li key={item.symbol}>
                <strong><StockLogo symbol={item.symbol} />{item.symbol}</strong> · {item.reason}
                {game.snapshot.fitLimits && <p>Stock score: {stockScoreLabel(item.score)}</p>}
                <FitDetail fit={item.fit} showReason={false} />
              </li>)}</ul>
          </section>
        </div>
        <button type="button" className="challenge-button challenge-primary" disabled={busy || Boolean(confirmation)} onClick={settle}>Next Day</button>
      </div>}
      {phase === 'summary' && <button type="button" className="challenge-button challenge-primary"
        disabled={busy || Boolean(confirmation)} onClick={continueChallenge}>Continue to round {game.round}</button>}
      {settled && <RoundResult game={game} session={session} />}
      {phase !== 'setup' && !confirmation && <div className="challenge-actions">
        <button type="button" className="challenge-button" disabled={busy} onClick={() => setConfirmation('reset')}>Restart challenge</button>
        <button type="button" className="challenge-button" disabled={busy} onClick={() => {
          if (typeof storage.raw === 'string' && storage.status !== 'invalid') setConfirmation('edit');
          else restart('edit');
        }}>Edit Portfolio</button>
      </div>}
      {confirmation && <section className="challenge-card" aria-label="Confirm starting over">
        <p>{confirmation === 'reset' ? 'Restore the starting accounts and clear all rounds?' : 'Return to the portfolio builder?'}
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

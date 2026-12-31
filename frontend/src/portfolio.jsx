import { useId, useState, useSyncExternalStore } from 'react';
import { Activity, ChevronDown, CircleAlert, Info, Layers3, Search, TrendingDown, TrendingUp } from 'lucide-react';
import { useApi } from './api.js';
import { elapsedSnapshotChange, money, number, numberOf, sessionDate, timestamp } from './format.js';
import { EmptyState, Freshness, PageHeader, PanelHeading, RequestState, Timestamp } from './ui.jsx';

function prepareHistory(history, preferredCurrency) {
  const valid = history.flatMap((snapshot) => {
    const value = numberOf(snapshot.total_value);
    const captured = Date.parse(snapshot.captured_at);
    if (value === null || !Number.isFinite(captured) || !snapshot.currency) return [];
    return [{ ...snapshot, value, captured }];
  }).sort((a, b) => a.captured - b.captured);
  const currency = preferredCurrency ?? valid.at(-1)?.currency;
  const matching = valid.filter((item) => item.currency === currency);
  return {
    points: [...new Map(matching.map((item) => [item.captured, item])).values()],
    mixed: matching.length !== valid.length,
    currency,
  };
}

function Plot({ points, active, onInspect }) {
  const gradient = useId();
  const values = points.map(({ value }) => value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const firstTime = points[0].captured;
  const timeRange = points.at(-1).captured - firstTime;
  const xy = points.map(({ value, captured }) => ({
    x: 1 + 98 * (captured - firstTime) / timeRange,
    y: max === min ? 50 : 11 + 77 * (max - value) / (max - min),
  }));
  const path = xy.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  const selected = xy[active ?? xy.length - 1];

  function inspectPointer(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width) return;
    const x = (event.clientX - bounds.left) / bounds.width * 100;
    const index = xy.reduce(
      (nearest, point, i) => Math.abs(point.x - x) < Math.abs(xy[nearest].x - x) ? i : nearest, 0,
    );
    onInspect(index);
  }

  const shown = points[active ?? points.length - 1];
  return (
    <>
      <div
        className="plot"
        onPointerMove={(event) => { if (event.pointerType !== 'touch') inspectPointer(event); }}
        onPointerDown={inspectPointer}
        onPointerLeave={(event) => { if (event.pointerType !== 'touch') onInspect(null); }}
      >
        <svg
          viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
          aria-label={`Line chart of ${points.length} recorded account values; use the snapshot slider to inspect each value.`}
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
              <stop stopColor="currentColor" stopOpacity=".17" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[12, 38, 64, 90].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} className="plot-gridline" />
          ))}
          <path d={`${path} L 99 100 L 1 100 Z`} fill={`url(#${gradient})`} />
          {active !== null && <line x1={selected.x} x2={selected.x} y1="0" y2="100" className="plot-guide" />}
          <path className="plot-line" d={path} />
        </svg>
        <span className="plot-dot" style={{ left: `${selected.x}%`, top: `${selected.y}%` }} aria-hidden="true" />
        <input
          className="sr-only plot-slider" type="range" min="0" max={points.length - 1}
          value={active ?? points.length - 1}
          aria-label="Inspect portfolio snapshots"
          aria-valuetext={`${sessionDate(shown.session_date)}: ${money(shown.total_value, shown.currency)}, captured ${timestamp(shown.captured_at)}`}
          onFocus={() => onInspect(active ?? points.length - 1)}
          onChange={(event) => onInspect(Number(event.target.value))}
          onBlur={() => onInspect(null)}
        />
      </div>
      <div className="plot-axis" aria-hidden="true">
        <span>{sessionDate(points[0].session_date, true)}</span>
        <span>{sessionDate(points.at(-1).session_date, true)}</span>
      </div>
    </>
  );
}

function AccountValue({ portfolio, history }) {
  const [active, setActive] = useState(null);
  const { points, mixed, currency } = prepareHistory(history, portfolio?.currency);
  const selected = active === null ? null : points[active];
  const chartAvailable = points.length > 1;
  const shown = selected ?? portfolio;
  const numberLabel = money(shown?.total_value, shown?.currency);
  const changeTo = selected ?? points.at(-1);
  const change = chartAvailable ? elapsedSnapshotChange(points[0], changeTo) : null;
  const Direction = change?.amount < 0 ? TrendingDown : TrendingUp;
  const tone = change?.amount < 0 ? 'negative' : change?.amount > 0 ? 'positive' : 'neutral';

  return (
    <section className="panel account-panel" aria-labelledby="account-value">
      <PanelHeading Icon={Activity} title="Account value" description="Total portfolio value, including cash" id="account-value">
        <span className="tag midpoint-tag">NYSE session midpoint</span>
      </PanelHeading>
      <div className="account-metric">
        <p className="metric-label">{selected ? `Snapshot · ${sessionDate(selected.session_date)}` : 'Latest account value'}</p>
        <div className="account-amount">
          <strong className={numberLabel === 'Unavailable' ? 'missing-amount' : ''}>{numberLabel}</strong>
          {numberLabel !== 'Unavailable' && <span>{shown.currency}</span>}
        </div>
        {selected && <p className="snapshot-time">Captured <Timestamp value={selected.captured_at} /></p>}
        {change && change.amount !== null && (
          <div className="change-row">
            <span className={`change-value ${tone}`}>
              {change.amount !== 0 && <Direction size={16} aria-hidden="true" />}
              {money(change.amount, currency, { signDisplay: 'exceptZero' })}
              {change.ratio === null
                ? ' · % unavailable'
                : ` (${number(change.ratio, { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2 })})`}
            </span>
            <span>Snapshot change · {sessionDate(points[0].session_date, true)}–{sessionDate(changeTo.session_date, true)}</span>
          </div>
        )}
      </div>
      {chartAvailable ? (
        <Plot points={points} active={active} onInspect={setActive} />
      ) : (
        <EmptyState Icon={Activity} title={points.length ? 'Only one snapshot recorded' : 'No snapshots recorded'}>
          {points.length
            ? <>Recorded <Timestamp value={points[0].captured_at} />. The chart and change need at least two snapshots.</>
            : 'The chart and change will appear once at least two NYSE session midpoint snapshots are recorded.'}
        </EmptyState>
      )}
      <p className="chart-note">
        <Info size={15} aria-hidden="true" />
        <span>Chart points are recorded around each NYSE session’s midpoint. Changes are between recorded snapshots; deposits and withdrawals affect them.{mixed && ` Only snapshots in ${currency} are shown.`}</span>
      </p>
    </section>
  );
}

function membership(row) {
  if (row.held == null) return 'Watchlist · holdings unknown';
  if (row.watched == null) return 'Held · watchlist unknown';
  if (row.held && row.watched) return 'Held + watched';
  return row.held ? 'Held only' : 'Watchlist only';
}

function coverage(row, status) {
  if (!status) return 'No run today';
  if (status === 'running') return 'Run in progress';
  if (status === 'failed') return 'Run failed';
  if (row.scored) return 'Scored';
  return row.in_run ? 'Skipped' : 'Outside run';
}

const sortKey = 'portfolio.symbolSort';

function savedSort() {
  try {
    return localStorage.getItem(sortKey) === 'value' ? 'value' : 'symbol';
  } catch {
    return 'symbol';
  }
}

function positionValue(row) {
  const shares = numberOf(row.shares);
  const price = numberOf(row.price);
  if (shares === null) return null;
  if (shares === 0) return 0;
  return price === null ? null : shares * price;
}

function comparePositions(a, b) {
  const left = positionValue(a);
  const right = positionValue(b);
  if (left === right) return a.symbol.localeCompare(b.symbol);
  if (left === null) return 1;
  if (right === null) return -1;
  return right - left;
}

const compactLayout = '(max-width: 760px)';

function subscribeLayout(update) {
  const media = window.matchMedia?.(compactLayout);
  media?.addEventListener('change', update);
  return () => media?.removeEventListener('change', update);
}

function isCompact() {
  return window.matchMedia?.(compactLayout).matches ?? false;
}

function positionLabel(row) {
  return row.held === false ? '—' : money(positionValue(row), 'USD');
}

function shareLabel(row) {
  if (row.held === false) return 'Watchlist only';
  const shares = numberOf(row.shares);
  if (shares === null) return 'Shares unknown';
  return `${number(shares)} ${shares === 1 ? 'share' : 'shares'}`;
}

function MobilePositions({ rows, status }) {
  return (
    <ul className="position-list" aria-label="Watchlist and holdings">
      {rows.map((row) => (
        <li key={row.symbol}>
          <details>
            <summary>
              <strong>{row.symbol}</strong>
              <span>{shareLabel(row)}</span>
              <span className={row.scored ? 'badge positive' : 'badge caution'}>{coverage(row, status)}</span>
              <ChevronDown className="disclosure-icon" size={16} aria-hidden="true" />
            </summary>
            <dl>
              <div><dt>Company</dt><dd>{row.name || 'Name unavailable'}</dd></div>
              <div><dt>Source</dt><dd>{membership(row)}</dd></div>
              <div><dt>Position value (USD)</dt><dd>{positionLabel(row)}</dd></div>
              <div><dt>Latest quote (USD)</dt><dd>{number(row.price, { minimumFractionDigits: 2 })}</dd></div>
              <div><dt>Quote time</dt><dd><Timestamp value={row.quote_time} /></dd></div>
            </dl>
          </details>
        </li>
      ))}
    </ul>
  );
}

function Symbols({ rows, date, status, holdingsAvailable }) {
  const compact = useSyncExternalStore(subscribeLayout, isCompact);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(savedSort);
  const [onlyUnscored, setOnlyUnscored] = useState(false);
  const missing = rows.filter((row) => row.held && !row.scored);
  const filtered = onlyUnscored && holdingsAvailable;
  const term = query.trim().toLowerCase();
  const visible = (filtered ? missing : rows).filter((row) =>
    row.symbol.toLowerCase().includes(term) || row.name?.toLowerCase().includes(term),
  );
  visible.sort(sort === 'value' ? comparePositions : (a, b) => a.symbol.localeCompare(b.symbol));
  const noHoldings = holdingsAvailable && rows.every((row) => row.held === false);
  const count = visible.length === rows.length ? rows.length : `${visible.length} of ${rows.length}`;

  function changeSort(event) {
    const next = event.target.value;
    setSort(next);
    try {
      localStorage.setItem(sortKey, next);
    } catch {
      // Sorting still works for this visit when browser storage is disabled.
    }
  }

  function clearFilters() {
    setQuery('');
    setOnlyUnscored(false);
  }

  return (
    <section className="panel symbols-panel" aria-labelledby="symbols">
      <PanelHeading Icon={Layers3} title="Watchlist & holdings" description={date ? `Analysis coverage · ${sessionDate(date)} (New York)` : "Current watchlist and holdings"} id="symbols">
        <span className="tag" role="status">{count} {rows.length === 1 ? 'symbol' : 'symbols'}</span>
      </PanelHeading>
      {noHoldings && rows.length > 0 && (
        <p className="coverage-note">No current holdings. Showing your watchlist.</p>
      )}
      {rows.length > 0 && (
        <div className="coverage-controls">
          <label className="search-field">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Search by ticker or company" placeholder="Ticker or company"
              value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="sort-control">Sort by
            <select value={sort} onChange={changeSort}>
              <option value="symbol">Symbol A–Z</option>
              <option value="value">Position value ↓</option>
            </select>
          </label>
          <button className="button" disabled={!holdingsAvailable} aria-pressed={filtered}
            onClick={() => setOnlyUnscored(!onlyUnscored)}>
            {holdingsAvailable ? `Unscored holdings (${missing.length})` : 'Holdings unavailable'}
          </button>
          {(filtered || term) && <button className="button" onClick={clearFilters}>{term ? 'Clear filters' : 'Show all'}</button>}
        </div>
      )}
      {noHoldings && !rows.length ? (
        <EmptyState Icon={Layers3} title="No current holdings">There are no positions in this account.</EmptyState>
      ) : rows.length > 0 && !visible.length && term ? (
        <EmptyState Icon={Search} title="No matching symbols">Clear filters to see all symbols.</EmptyState>
      ) : filtered && !missing.length ? (
        <EmptyState Icon={Layers3} title="No unscored holdings">
          {noHoldings ? 'There are no positions in this account.' : 'All current holdings have a recorded score.'}
        </EmptyState>
      ) : rows.length && compact ? (
        <MobilePositions rows={visible} status={status} />
      ) : rows.length ? (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Watchlist and holdings quotes">
          <table>
            <thead>
              <tr><th scope="col">Symbol / name</th><th scope="col">Source</th><th scope="col">Analysis</th><th scope="col">Position value (USD)</th><th scope="col">Latest quote (USD)</th><th scope="col">Quote time</th><th scope="col">Shares</th></tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.symbol}>
                  <th scope="row">
                    <span className="ticker-cell"><span className="ticker-icon" aria-hidden="true">{row.symbol.slice(0, 1)}</span>
                      <span><strong>{row.symbol}</strong><span className="company">{row.name || 'Name unavailable'}</span></span>
                    </span>
                  </th>
                  <td>{membership(row)}</td>
                  <td><span className={row.scored ? 'badge positive' : 'badge caution'}>{coverage(row, status)}</span></td>
                  <td>{positionLabel(row)}</td>
                  <td>{number(row.price, { minimumFractionDigits: 2 })}</td>
                  <td className="muted"><Timestamp value={row.quote_time} /></td>
                  <td>{number(row.shares)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState Icon={Layers3} title="No symbols returned">No watchlist or holding symbols were available for this dashboard response.</EmptyState>
      )}
    </section>
  );
}

export function Portfolio() {
  const request = useApi('/api/dashboard');
  const data = request.data;
  return (
    <>
      <PageHeader eyebrow="Overview" title={import.meta.env.MODE === 'demo' ? "Sample portfolio" : "Portfolio"} description="Account value, holdings, and the symbols you follow.">
        {import.meta.env.MODE !== 'demo' && data && <Freshness value={data.as_of} />}
      </PageHeader>
      {!data ? <RequestState request={request} subject="the portfolio" /> : (
        <div className="page-stack">
          {data.warnings.length > 0 && (
            <section className="notice" aria-label="Portfolio data warnings">
              <CircleAlert size={19} aria-hidden="true" />
              <div><strong>Some portfolio data may be unavailable</strong>
                <ul>{data.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
              </div>
            </section>
          )}
          <AccountValue portfolio={data.portfolio} history={data.history} />
          <Symbols rows={data.rows} date={data.session_date} status={data.analysis_status}
            holdingsAvailable={data.portfolio != null} />
        </div>
      )}
    </>
  );
}

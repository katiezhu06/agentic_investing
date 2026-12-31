import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarDays, ChevronDown, ClipboardList, LineChart } from 'lucide-react';
import { useApi } from './api.js';
import { humanize, number, numberOf, sessionDate } from './format.js';
import { DetailLink, EmptyState, PageHeader, PanelHeading, RequestState, Status, Timestamp } from './ui.jsx';

const suggestions = new Map([
  ['buy', ['positive', 'Buy']],
  ['hold', ['neutral', 'Hold']],
  ['sell', ['negative', 'Sell']],
  ['insufficient data', ['caution', 'Insufficient data']],
]);

function Suggestion({ label }) {
  const key = label?.trim().toLowerCase().replace(/[-_]+/g, ' ');
  const [tone, display] = suggestions.get(key) ?? ['neutral', label || 'No suggestion'];
  return <span className={`badge ${tone}`}>{display}</span>;
}

function FactValue({ value }) {
  if (value === null || value === undefined) return 'Unavailable';
  if (Array.isArray(value)) {
    return value.length ? (
      <ul className="fact-list">{value.map((item, index) => <li key={index}><FactValue value={item} /></li>)}</ul>
    ) : 'None recorded';
  }
  if (typeof value === 'object') return <Facts details={value} />;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return number(value);
  return String(value);
}

function Facts({ details }) {
  const entries = Object.entries(details ?? {});
  return entries.length ? (
    <dl className="fact-grid">
      {entries.map(([key, value]) => (
        <div key={key}><dt>{humanize(key)}</dt><dd><FactValue value={value} /></dd></div>
      ))}
    </dl>
  ) : <p className="muted">No further details recorded.</p>;
}

function ScoreBlock({ title, data, field, children }) {
  return (
    <div className="score-block">
      <h3>{title}<span>{numberOf(data?.[field]) === null ? 'Unavailable' : number(data[field])}</span></h3>
      {children ?? (data?.details ? <Facts details={data.details} /> : <p className="muted">No further details recorded.</p>)}
    </div>
  );
}

function signed(points) {
  return number(points, { signDisplay: 'exceptZero' });
}

function ScoreComparison({ comparison, session }) {
  const { components, session_date: previous, run_id: id } = comparison;
  return (
    <section className="score-comparison" aria-label="Base score changes">
      <p>Compared with <DetailLink id={id}>Run #{id}</DetailLink> · {sessionDate(previous)} → {sessionDate(session)}</p>
      <dl>
        {Object.entries(components).map(([name, change]) => (
          <div key={name}><dt>{humanize(name)}</dt><dd>{signed(change)}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function ScoreCard({ score, session }) {
  const { symbol, comparison, suggestion, fundamental, technical, market, news } = score;
  const card = useRef(null);
  useEffect(() => {
    if (import.meta.env.MODE === 'demo' && location.hash === '#' + symbol) {
      card.current.open = true;
      card.current.scrollIntoView?.({ block: 'start' });
      card.current.querySelector('summary')?.focus({ preventScroll: true });
    }
  }, [symbol]);
  const newsPoints = numberOf(news?.news_score);
  const total = numberOf(score.total_score);
  const maximum = numberOf(score.max_score);
  const hasTotal = total !== null && maximum > 0 && total >= 0 && total <= maximum;
  return (
    <details ref={card} className="score-card">
      <summary>
        <span className="ticker-cell">
          <span className="ticker-icon" aria-hidden="true">{symbol.slice(0, 1)}</span>
          <strong>{symbol}</strong>
        </span>
        <span className="score-card-results">
          <span className="score-total-group">
            <span className="score-total">{hasTotal ? `Total ${number(total)}/${number(maximum)}` : 'Total unavailable'}</span>
            {hasTotal && score.partial && <span className="score-partial">(partial)</span>}
          </span>
          <span className={`news-points${newsPoints !== null ? ' has-news' : ''}`}>
            News {newsPoints === null ? (news ? 'unavailable' : 'off') : `${number(newsPoints)}/20`}
          </span>
          <span className="score-delta">
            <span>Base score</span>
            {comparison && <span><span className="sr-only">Previous </span>{number(comparison.base_score)} →</span>}
            <span>{score.base_score == null ? 'incomplete' : `${number(score.base_score)}/60`}</span>
            {comparison && (
              <strong className={comparison.change > 0 ? 'positive' : comparison.change < 0 ? 'negative' : 'neutral'}>
                {signed(comparison.change)} pts
              </strong>
            )}
          </span>
          <Suggestion label={suggestion?.label} />
          <ChevronDown className="disclosure-icon" size={17} aria-hidden="true" />
        </span>
      </summary>
      <div className="score-card-body">
        {score.summary && <p className="score-summary">{score.summary}</p>}
        {comparison ? (
          <ScoreComparison comparison={comparison} session={session} />
        ) : score.base_score != null && (
          <p className="score-summary muted">No earlier complete base score for {symbol}.</p>
        )}
        <div className="score-reason">
          <strong>{import.meta.env.MODE === 'demo' ? 'Scoring method' : 'Suggestion rationale'}</strong>
          <p>{suggestion?.reason || 'No rationale recorded.'}</p>
        </div>
        <div className="score-breakdown">
          <ScoreBlock title="Fundamental" data={fundamental} field="fundamental_score" />
          <ScoreBlock title="Technical" data={technical} field="technical_score" />
          <ScoreBlock title="Market" data={market} field="market_score" />
          <ScoreBlock title="News" data={news} field="news_score">
            {news?.reason && <p className="muted">{news.reason}</p>}
            {news?.headlines?.length ? (
              <>
                <p className="headlines-label">Headlines considered</p>
                <FactValue value={news.headlines} />
              </>
            ) : <p className="muted">No headlines recorded.</p>}
          </ScoreBlock>
        </div>
      </div>
    </details>
  );
}

function RunSummary({ run, link }) {
  return (
    <section className="panel run-panel" aria-labelledby="run-summary">
      <PanelHeading Icon={ClipboardList} title="Run summary" id="run-summary">
        <Status status={run.status} />
      </PanelHeading>
      <dl className="run-facts">
        <div><dt>Market date</dt><dd>{run.session_date ? <time dateTime={run.session_date}>{sessionDate(run.session_date)}</time> : 'Not recorded'}</dd></div>
        <div><dt>Trigger</dt><dd>{run.trigger_source ? humanize(run.trigger_source) : 'Not recorded'}</dd></div>
        <div><dt>Started</dt><dd><Timestamp value={run.started_at} /></dd></div>
        <div><dt>Finished</dt><dd>{run.finished_at ? <Timestamp value={run.finished_at} /> : run.status === 'running' ? 'In progress' : 'Not recorded'}</dd></div>
        <div><dt>Symbols scored</dt><dd>{number(run.scored_count)} of {run.symbols.length}</dd></div>
        <div><dt>Run ID</dt><dd className="run-id">{run.id}</dd></div>
      </dl>
      {link && <div className="run-summary-link"><DetailLink id={run.id}>Open run record</DetailLink></div>}
    </section>
  );
}

export function RunContent({ run, link = false }) {
  const [onlyUnscored, setOnlyUnscored] = useState(false);
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const scores = run.scores ?? [];
  const newsRequested = scores.filter((score) => score.news != null);
  const newsScored = newsRequested.filter((score) => numberOf(score.news.news_score) !== null).length;
  const scoredSymbols = new Set(scores.map(({ symbol }) => symbol));
  const unscored = run.symbols.filter((symbol) => !scoredSymbols.has(symbol));
  const hasRange = minimum !== '' || maximum !== '';
  const low = minimum === '' ? 0 : Number(minimum);
  const high = maximum === '' ? 60 : Number(maximum);
  const invalid = low < 0 || high > 60 || low > high;
  const complete = scores.filter((score) => score.base_score != null);
  const visibleScores = hasRange
    ? complete.filter(({ base_score: value }) => value >= low && value <= high)
    : scores;

  function clearRange() {
    setMinimum('');
    setMaximum('');
  }
  return (
    <div className="page-stack">
      <RunSummary run={run} link={link} />
      {(run.error || run.status === 'failed') && (
        <div className="notice error-notice" role="alert">
          <AlertCircle size={19} aria-hidden="true" />
          <div><strong>{run.status === 'failed' ? 'Analysis run failed' : 'Run reported a problem'}</strong>
            <p>{run.error || 'No error details were recorded.'}</p>
          </div>
        </div>
      )}
      <section className="panel scored-panel" aria-labelledby="score-results">
        <PanelHeading Icon={LineChart} title="Symbol analysis" id="score-results" description="Totals include news when available. Rankings use the base score out of 60.">
          {newsRequested.length > 0 && <span className="tag">News scored: {newsScored} of {newsRequested.length}</span>}
        </PanelHeading>
        {(scores.length > 0 || unscored.length > 0) && (
          <div className="score-controls">
            {scores.length > 0 && (
              <fieldset className="base-range">
                <legend>Base score / 60</legend>
                <input aria-label="Minimum base score" type="number" min="0" max="60" step="any"
                  placeholder="Min" value={minimum} aria-invalid={invalid}
                  onChange={(event) => { setMinimum(event.target.value); setOnlyUnscored(false); }} />
                <span aria-hidden="true">–</span>
                <input aria-label="Maximum base score" type="number" min="0" max="60" step="any"
                  placeholder="Max" value={maximum} aria-invalid={invalid}
                  onChange={(event) => { setMaximum(event.target.value); setOnlyUnscored(false); }} />
              </fieldset>
            )}
            {hasRange && <button className="button" onClick={clearRange}>Clear filters</button>}
            {unscored.length > 0 && (
              <button className="button" aria-pressed={onlyUnscored}
                onClick={() => { clearRange(); setOnlyUnscored(!onlyUnscored); }}>
                {onlyUnscored ? 'Show all' : `Unscored (${unscored.length})`}
              </button>
            )}
            {hasRange && !invalid && (
              <div className="filter-counts" role="status">
                <span>{visibleScores.length} of {complete.length} complete base scores matched</span>
                <span>Hidden · {scores.length - complete.length} incomplete · {unscored.length} skipped or pending</span>
              </div>
            )}
          </div>
        )}
        {invalid ? (
          <p className="range-error" role="alert">Use 0–60 and keep the minimum at or below the maximum.</p>
        ) : hasRange && !visibleScores.length ? (
          <EmptyState Icon={LineChart} title="No scores in this range">Change the limits or clear filters to see all results.</EmptyState>
        ) : scores.length === 0 && !unscored.length ? (
          <EmptyState Icon={LineChart} title="No scores recorded">
            {run.status === 'running' ? 'This run is still in progress.' : 'This run has no saved symbol scores.'}
          </EmptyState>
        ) : (
          <div className="score-list">
            {(!onlyUnscored || !unscored.length) && visibleScores.map((score) => <ScoreCard key={score.symbol} score={score} session={run.session_date} />)}
            {!hasRange && unscored.map((symbol) => (
              <div className="unscored-record" key={symbol}>
                <span className="ticker-cell">
                  <span className="ticker-icon" aria-hidden="true">{symbol.slice(0, 1)}</span>
                  <span><strong>{symbol}</strong><span className="company">{run.skipped?.[symbol] ?? (run.status === 'running' ? 'Waiting for results' : 'No reason recorded')}</span></span>
                </span>
                <Suggestion label={run.status === 'success' ? 'Insufficient data' : run.status === 'running' ? 'Pending' : 'Not scored'} />
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel market-panel" aria-labelledby="market-score">
        <PanelHeading Icon={LineChart} title="Run market snapshot" id="market-score" description="Market context saved with this run." />
        <ScoreBlock title="Market score" data={run.market_snapshot} field="market_score" />
      </section>
    </div>
  );
}

export function Today() {
  const request = useApi('/api/analysis/today');
  const data = request.data;
  return (
    <>
      <PageHeader eyebrow="Research" title={import.meta.env.MODE === 'demo' ? "Sample analysis" : "Today's analysis"} description={import.meta.env.MODE === 'demo' ? "Open a symbol to see how its score changed. All inputs are fictional." : "Review the scoring run for the current New York market date."}>
        {data && <span className="date-chip"><CalendarDays size={16} aria-hidden="true" /><time dateTime={data.session_date}>{sessionDate(data.session_date)}</time></span>}
      </PageHeader>
      {!data ? <RequestState request={request} subject="today's analysis" /> : data.run ? (
        <RunContent key={data.run.id} run={data.run} link />
      ) : (
        <section className="panel">
          <EmptyState Icon={CalendarDays} title="No analysis for this date">
            No run has been recorded for {sessionDate(data.session_date)}. This view does not carry forward previous sessions.
          </EmptyState>
        </section>
      )}
    </>
  );
}

import { useState } from 'react';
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

function ScoreCard({ score }) {
  const { symbol, suggestion, fundamental, technical, market, news } = score;
  const newsPoints = numberOf(news?.news_score);
  return (
    <details className="score-card">
      <summary>
        <span className="ticker-cell">
          <span className="ticker-icon" aria-hidden="true">{symbol.slice(0, 1)}</span>
          <span><strong>{symbol}</strong><span className="company">{score.base_score == null ? 'Partial score' : 'Base score'}</span></span>
        </span>
        <span className="score-card-results">
          <span className="score-total">{score.base_score == null ? 'Incomplete' : `${number(score.base_score)}/60`}</span>
          <span className="news-points">News {newsPoints === null ? (news ? 'unavailable' : 'off') : `${number(newsPoints)}/20`}</span>
          <Suggestion label={suggestion?.label} />
          <ChevronDown className="disclosure-icon" size={17} aria-hidden="true" />
        </span>
      </summary>
      <div className="score-card-body">
        <div className="score-reason">
          <strong>Suggestion rationale</strong>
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
  const scores = run.scores ?? [];
  const scoredSymbols = new Set(scores.map(({ symbol }) => symbol));
  const unscored = run.symbols.filter((symbol) => !scoredSymbols.has(symbol));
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
        <PanelHeading Icon={LineChart} title="Symbol analysis" id="score-results" description="Ranked by base score · Fundamental 30 + technical 20 + market 10. News is shown separately.">
          {unscored.length > 0 && (
            <button className="button" aria-pressed={onlyUnscored} onClick={() => setOnlyUnscored(!onlyUnscored)}>
              {onlyUnscored ? 'Show all' : `Unscored (${unscored.length})`}
            </button>
          )}
        </PanelHeading>
        {scores.length === 0 && !unscored.length ? (
          <EmptyState Icon={LineChart} title="No scores recorded">
            {run.status === 'running' ? 'This run is still in progress.' : 'This run has no saved symbol scores.'}
          </EmptyState>
        ) : (
          <div className="score-list">
            {(!onlyUnscored || !unscored.length) && scores.map((score) => <ScoreCard key={score.symbol} score={score} />)}
            {unscored.map((symbol) => (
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
      <PageHeader eyebrow="Research" title="Today's analysis" description="Review the scoring run for the current New York market date.">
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

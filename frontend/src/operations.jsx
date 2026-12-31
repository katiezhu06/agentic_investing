import { ArrowLeft, CalendarDays, ClipboardList, Search } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useApi } from './api.js';
import { humanize, number, sessionDate } from './format.js';
import { RunContent } from './research.jsx';
import { DetailLink, EmptyState, PageHeader, PanelHeading, RequestState, Status, Timestamp } from './ui.jsx';

function SearchRuns({ search, onSearch }) {
  const field = useRef(null);
  useEffect(() => { field.current.value = search; }, [search]);

  function submit(event) {
    event.preventDefault();
    field.current.value = field.current.value.trim();
    onSearch(field.current.value);
  }
  return (
    <div className="search-panel">
      <form className="run-search" role="search" aria-label="Run history" onSubmit={submit}>
        <label htmlFor="run-query">Search by ticker or date</label>
        <p id="run-search-hint">Enter a ticker symbol or a date in YYYY-MM-DD format.</p>
        <div className="search-row">
          <div className="search-field">
            <Search size={17} aria-hidden="true" />
            <input id="run-query" name="q" type="search" maxLength={80} ref={field} defaultValue={search} aria-describedby="run-search-hint" />
          </div>
          <button type="submit" className="button primary-button">Search</button>
        </div>
        {search && <button className="text-link clear-search" type="button" onClick={() => { field.current.focus(); onSearch(''); }}>Clear search</button>}
      </form>
    </div>
  );
}

function RunList({ runs, returnTo }) {
  return (
    <ul className="run-list">
      {runs.map((run) => (
        <li key={run.id} className="run-list-item">
          <div className="run-session">
            <span className="section-icon"><CalendarDays size={18} aria-hidden="true" /></span>
            <div>
              <p className="run-date">{run.session_date ? <time dateTime={run.session_date}>{sessionDate(run.session_date)}</time> : 'Date unavailable'}</p>
              <p className="run-start">Started <Timestamp value={run.started_at} /></p>
            </div>
          </div>
          <div className="run-list-stats">
            <Status status={run.status} />
            <span className="run-count">{number(run.scored_count)} of {run.symbols.length} scored</span>
          </div>
          <div className="run-list-detail">
            <p className="run-trigger">{run.trigger_source ? humanize(run.trigger_source) : 'Trigger unavailable'}</p>
            <p className="run-symbols">{run.symbols.length ? run.symbols.join(', ') : 'No symbols recorded'}</p>
          </div>
          <DetailLink
            id={run.id}
            state={{ returnTo }}
            label={`View run for ${sessionDate(run.session_date)} (${run.id})`}
          />
        </li>
      ))}
    </ul>
  );
}

export function Operations() {
  const [params, setParams] = useSearchParams();
  const { pathname, search: locationSearch } = useLocation();
  const days = params.get('days') === '30' ? '30' : '7';
  const search = (params.get('q') ?? '').trim();
  const apiParams = new URLSearchParams({ days });
  if (search) apiParams.set('q', search);
  const request = useApi(`/api/runs?${apiParams}`);
  const runs = request.data?.runs;

  function updateFilters(range, query) {
    const next = new URLSearchParams();
    if (range !== '7') next.set('days', range);
    if (query) next.set('q', query);
    setParams(next, { preventScrollReset: true });
  }

  return (
    <>
      <PageHeader eyebrow="Activity" title={import.meta.env.MODE === 'demo' ? "Run history" : "Operations"} description="Browse saved analysis runs, their status, and recorded results." />
      <section className="panel operations-panel" aria-labelledby="run-history">
        <PanelHeading Icon={ClipboardList} title="Run history" id="run-history">
          <div className="range-switch" role="group" aria-label="Run history date range">
            {['7', '30'].map((range) => (
              <button key={range} type="button" aria-pressed={days === range} onClick={() => updateFilters(range, search)}>
                Last {range} days
              </button>
            ))}
          </div>
        </PanelHeading>
        <p className="history-caption">
          {runs && <strong>{runs.length} {runs.length === 1 ? 'run' : 'runs'} · </strong>}
          Last {days} days{search && <> · Matching <strong>“{search}”</strong></>}
        </p>
        {!runs ? <RequestState request={request} subject="run history" /> : runs.length ? (
          <RunList runs={runs} returnTo={`${pathname}${locationSearch}`} />
        ) : (
          <EmptyState Icon={ClipboardList} title={search ? 'No matching runs' : 'No runs in this range'}>
            {search
              ? `Nothing matched “${search}” in the last ${days} days. Try another ticker, a date, or a wider range.`
              : `No analysis runs were recorded in the last ${days} days.`}
          </EmptyState>
        )}
        <SearchRuns search={search} onSearch={(query) => updateFilters(days, query)} />
      </section>
    </>
  );
}

export function RunDetail() {
  const { id } = useParams();
  const { state } = useLocation();
  const returnTo = /^\/operations(?:\?|$)/.test(state?.returnTo ?? '') ? state.returnTo : '/operations';
  const request = useApi(`/api/runs/${encodeURIComponent(id)}`);
  return (
    <>
      <Link to={returnTo} className="text-link back-link"><ArrowLeft size={16} aria-hidden="true" /> Run history</Link>
      <PageHeader eyebrow="Operations / Run record" title="Analysis run" description="Review the saved inputs, outcomes, and scores for this run." />
      {request.data ? <RunContent run={request.data} /> : <RequestState request={request} subject="this run" />}
    </>
  );
}

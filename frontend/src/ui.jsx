import { AlertCircle, ArrowRight, Clock3, Inbox, LoaderCircle, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { humanize, timestamp } from './format.js';

export function PageHeader({ eyebrow, title, description, children }) {
  return (
    <header className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {children}
    </header>
  );
}

export function PanelHeading({ Icon, title, description, id, children }) {
  return (
    <header className="panel-heading">
      {Icon && <span className="section-icon"><Icon size={18} aria-hidden="true" /></span>}
      <div className="panel-heading-copy">
        <h2 id={id}>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </header>
  );
}

export function EmptyState({ Icon = Inbox, title, children }) {
  return (
    <div className="empty-state">
      <span className="section-icon"><Icon aria-hidden="true" size={20} /></span>
      <p className="empty-title">{title}</p>
      {children && <p>{children}</p>}
    </div>
  );
}

export function RequestState({ request, subject }) {
  if (request.loading) {
    return (
      <div className="panel request-state" role="status">
        <LoaderCircle aria-hidden="true" size={20} className="spinner" />
        <span>Loading {subject}…</span>
      </div>
    );
  }
  if (request.error) {
    return (
      <div className="panel request-state request-error">
        <div role="alert">
          <AlertCircle aria-hidden="true" size={20} />
          <div><strong>Could not load {subject}</strong><p>{request.error}</p></div>
        </div>
        <button className="button" onClick={request.retry}>Try again</button>
      </div>
    );
  }
  return null;
}

export function ReadOnlyBadge() {
  return <span className="top-status"><LockKeyhole size={13} aria-hidden="true" /> Read-only</span>;
}

export function Status({ status }) {
  const known = {
    success: ['positive', 'Completed'],
    running: ['caution', 'Running'],
    failed: ['negative', 'Failed'],
  };
  const [tone, label] = Object.hasOwn(known, status) ? known[status] : ['neutral', status ? humanize(status) : 'Unknown'];
  return <span className={`badge ${tone}`}><span className="status-dot" aria-hidden="true" />{label}</span>;
}

export function Timestamp({ value }) {
  return value && Number.isFinite(Date.parse(value))
    ? <time dateTime={value}>{timestamp(value)}</time>
    : <span>Timestamp unavailable</span>;
}

export function Freshness({ value }) {
  return (
    <span className="freshness">
      <Clock3 size={15} aria-hidden="true" />
      <span>Dashboard as of <Timestamp value={value} /></span>
    </span>
  );
}

export function DetailLink({ id, state, children = 'View run', label }) {
  return (
    <Link className="text-link" to={`/operations/${encodeURIComponent(id)}`} state={state} aria-label={label}>
      {children} <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}

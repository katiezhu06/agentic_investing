import { useEffect, useRef } from 'react';
import { Activity, ChartNoAxesCombined, ClipboardList, Radar, Wallet } from 'lucide-react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Operations, RunDetail } from './operations.jsx';
import { Portfolio } from './portfolio.jsx';
import { Today } from './research.jsx';
import { EmptyState, PageHeader, ReadOnlyBadge } from './ui.jsx';

const links = [
  { to: '/', label: 'Portfolio', Icon: Wallet },
  { to: '/analysis', label: "Today's analysis", Icon: Radar },
  { to: '/operations', label: 'Operations', Icon: ClipboardList },
];

function NotFound() {
  return (
    <>
      <PageHeader eyebrow="Investment Desk" title="Page not found" />
      <div className="panel">
        <EmptyState title="This address has no dashboard page">
          <Link className="text-link" to="/">Return to portfolio</Link>
        </EmptyState>
      </div>
    </>
  );
}

export function App() {
  const { pathname } = useLocation();
  const mainRef = useRef(null);
  const lastPath = useRef(pathname);
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const current = links.find(({ to }) => normalizedPath === to)?.label
    ?? (/^\/operations\/[^/]+$/.test(normalizedPath) ? 'Analysis run' : 'Page not found');

  useEffect(() => {
    document.title = `${current} · Investment Desk`;
  }, [current]);

  useEffect(() => {
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      window.scrollTo(0, 0);
      mainRef.current.focus({ preventScroll: true });
    }
  }, [pathname]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="sidebar">
        <Link className="wordmark" to="/" aria-label="Investment Desk portfolio">
          <span className="wordmark-icon"><ChartNoAxesCombined size={22} strokeWidth={2} aria-hidden="true" /></span>
          <span>Investment Desk<small>Personal workspace</small></span>
        </Link>
        <p className="nav-caption">Workspace</p>
        <nav className="main-nav" aria-label="Main navigation">
          {links.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} end={to === '/'}>
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" />{label}
            </NavLink>
          ))}
        </nav>
        <div className="side-note">
          <span className="local-dot" aria-hidden="true" />
          <div><strong>Local workspace</strong><small>Research and monitoring only</small></div>
        </div>
      </aside>
      <div className="workspace">
        <div className="topbar">
          <div className="topbar-inner">
            <span className="top-context"><Activity size={17} aria-hidden="true" /> <span>Investment workspace</span> <span className="context-divider" aria-hidden="true">/</span> {current}</span>
            <ReadOnlyBadge />
          </div>
        </div>
        <main className="content" id="main-content" ref={mainRef} tabIndex={-1}>
          <Routes>
            <Route path="/" element={<Portfolio />} />
            <Route path="/analysis" element={<Today />} />
            <Route path="/operations" element={<Operations />} />
            <Route path="/operations/:id" element={<RunDetail />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          <footer className="footer"><span>Investment Desk</span><span>Local data · Read-only workspace</span></footer>
        </main>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronRight, Copy, Download,
  QrCode, ShieldCheck, Smartphone, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Operations, RunDetail } from './operations.jsx';
import { Portfolio } from './portfolio.jsx';
import { Today } from './research.jsx';
import { money, sessionDate } from './format.js';
import { overview, sampleDate, samples } from './demo.js';
import { ContactBox, supportEmail } from './ContactBox.jsx';
import StockLogo from './StockLogo.jsx';
import Challenge from './challenge/Challenge.jsx';
import './public-desk.css';

const pages = [['/', 'Overview'], ['/portfolio', 'Portfolio'], ['/analysis', 'Analysis'], ['/operations', 'History']];
function approvedSite() {
  const origin = import.meta.env.VITE_DEMO_ORIGIN;
  return installUrl(origin, origin);
}

// Version links can accept messages for this same Netlify project.
// Keep the QR destination restricted to the primary origin.
export function acceptsMessages(origin = window.location.origin) {
  const site = approvedSite();
  if (!site || import.meta.env.VITE_CONTACT_PROVIDER !== 'netlify') return false;
  const target = new URL(site);
  if (origin === target.origin) return true;
  if (!target.hostname.endsWith('.netlify.app')) return false;
  return origin.replace(/^https:\/\/[a-f0-9]{24}--/, 'https://') === target.origin;
}

const privacyText = {
  en: {
    heading: 'Privacy & security', language: '中文', close: 'Close',
    lines: [
      'This educational demo uses fictional positions, prices, news and scores. It cannot access your brokerage account or place orders. Scores describe a simulation and are not personal investment advice.',
      'No sign-in is required. Never enter a Robinhood password, verification code, account number or API key here. If prompted, close the page and check the address.',
      'The demo filters sample data in your browser and saves your preferred sort order on this device. If you opt in, it also saves your fictional challenge portfolio and confirmed orders only in this browser. Challenge data is not sent to us. Reset the challenge to remove that save, or clear site data to remove both settings.',
      'Opening this notice or installing the app does not authorize account access.',
      'This build includes no advertising or analytics scripts. Your browser sends network information such as your IP address and requested URL to the host, which may log requests. Avoid putting private information into the history search.',
    ],
  },
  zh: {
    heading: '隐私与安全声明', language: 'English', close: '关闭',
    lines: [
      '本演示的持仓、价格、新闻与评分均为虚构，仅供学习。演示无法读取你的券商账户或下单。评分仅用于说明规则，不构成个人投资建议。',
      '无需登录。请勿输入 Robinhood 密码、验证码、账户号码或 API 密钥。若有人要求提供这些信息，请关闭页面并核对网址。',
      '演示在浏览器中筛选样例数据，并在本机保存排序偏好。只有主动启用存档，虚拟持仓和已确认的订单才会保存在此浏览器中，不会发送给我们。重置挑战可删除存档；清除网站数据可同时删除存档和排序偏好。',
      '阅读声明或添加到主屏幕均不会授权访问账户。',
      '此版本未使用广告或行为分析脚本。浏览器会把 IP 地址和访问网址等信息发送给网站托管商，托管商可能保留访问日志。请勿在历史搜索框中输入私人信息。',
    ],
  },
};

function Safety() {
  const [language, setLanguage] = useState('en');
  const copy = privacyText[language];
  return (
    <article lang={language}>
      <button className="desk-text" onClick={() => setLanguage(language === 'en' ? 'zh' : 'en')}>{copy.language}</button>
      <h2 id="desk-dialog">{copy.heading}</h2>
      {copy.lines.map((line) => <p key={line}>{line}</p>)}
      <p>{language === 'en'
        ? 'If you suspect a fake login request, close the page. Contact your broker directly through its official app if you shared credentials.'
        : '若遇到可疑登录请求，请关闭网页。如果已经泄露凭证，请直接通过券商官方应用联系券商。'}</p>
      <p>{language === 'en' ? 'Operator and support · Katie · ' : '运营及安全联系 · Katie · '}
        <a href={'mailto:' + supportEmail}>{supportEmail}</a>
      </p>
      {acceptsMessages() && <p>{language === 'en'
        ? 'Netlify hosts the site and processes contact forms. When you send a message, Netlify stores your reply address and message and may forward a copy to Katie’s Gmail. Katie uses these details to handle your inquiry. Email Katie to request deletion of your message.'
        : '本网站由 Netlify 托管。你主动提交留言后，Netlify 会保存你的回复邮箱和正文，并可将副本转发至 Katie 的 Gmail。Katie 使用这些信息处理你的来信。如需删除留言，请通过上述邮箱联系 Katie。'}</p>}
      <small>Kandy Pulse · v1.2 · 31 Dec 2026</small>
    </article>
  );
}

// Use the approved site's root only. Exclude tokens, fragments and preview hostnames.
export function installUrl(origin, approvedOrigin) {
  if (!origin || origin !== approvedOrigin || !origin.startsWith('https://')) return null;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin)) return null;
  const host = new URL(origin).hostname;
  if (!host.includes('.') || host.endsWith('.local') || /^([0-9.]+|.*\.localhost)$/.test(host)) return null;
  return origin + '/';
}

function Install({ prompt, consume }) {
  const [message, setMessage] = useState('');
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  const origin = window.location.origin;
  const url = installUrl(origin, import.meta.env.VITE_DEMO_ORIGIN);
  async function install() {
    consume();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      setMessage(choice.outcome === 'accepted' ? 'Installation requested.' : 'You can continue in your browser.');
    } catch {
      setMessage('Use the browser menu below to install.');
    }
  }
  return (
    <article>
      <Smartphone size={25} />
      <h2 id="desk-dialog">{installed ? 'Already on your home screen' : 'Get the mobile web app'}</h2>
      {url ? (
        <div className="desk-qr">
          <QRCodeSVG value={url} level="M" size={164} marginSize={4} title="Scan to open Kandy Pulse" />
          <div>
            <strong>Scan with your phone camera</strong>
            <p>Check the address before you open it.</p>
            <a href={url}>{origin}</a>
            <button className="desk-text" onClick={async () => {
              try { await navigator.clipboard.writeText(url); setMessage('Link copied.'); }
              catch { setMessage('Select the address above to copy it.'); }
            }}><Copy size={14} /> Copy link</button>
          </div>
        </div>
      ) : (
        <p className="preview-warning">Local preview · Phone scanning will be available once this demo has a public HTTPS address.</p>
      )}
      {!installed && (
        <>
          {prompt && <button className="desk-action" onClick={install}><Download size={16} />Install web app</button>}
          <p><strong>iPhone</strong> · Open in Safari, tap Share, choose Add to Home Screen, enable Open as Web App if shown, then tap Add.</p>
          <p><strong>Android</strong> · Open in Chrome, tap ⋮ and choose Install app or Add to Home screen. Follow the confirmation prompt.</p>
          <p>Inside another app? Open this page in Safari or Chrome. You can also keep using the website. Internet access is required.</p>
        </>
      )}
      <p role="status">{message}</p>
    </article>
  );
}

function ValueChart() {
  const [range, setRange] = useState(30);
  const [index, setIndex] = useState(null);
  const history = samples.filter((point) => Date.parse(sampleDate) - Date.parse(point.session_date) < range * 86400000);
  const end = history.length - 1;
  const active = index == null ? end : Math.min(index, end);
  const values = history.map((point) => point.total_value);
  const delta = values[active] - values[0];
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  const points = values.map((value, i) => [i / end * 900, 218 - (value - low) / span * 194]);
  const path = points.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ');
  const Direction = delta < 0 ? ArrowDownRight : ArrowUpRight;

  return (
    <section className="desk-chart" aria-label="Sample portfolio history">
      <div className="desk-between">
        <h2>Portfolio value</h2>
        <div className="desk-period">
          {[7, 30, 90].map((days) => <button key={days} aria-pressed={range === days}
            onClick={() => { setIndex(null); setRange(days); }}>{days}D</button>)}
        </div>
      </div>
      <div className="desk-value">{money(values[active], 'USD')} <small>USD</small></div>
      <div className="desk-change">
        <Direction size={16} />{money(delta, 'USD', { signDisplay: 'exceptZero' })} ({(delta / values[0] * 100).toFixed(2)}%)
        <span>{index == null ? `Past ${range} days` : sessionDate(history[active].session_date, true)}</span>
      </div>
      <div className="desk-plot">
        <svg viewBox="0 0 900 240" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="desk-fill" x2="0" y2="1">
              <stop stopColor="#ff750e" stopOpacity=".27" /><stop offset="1" stopColor="#ff750e" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[24, 89, 154, 218].map(y => <path key={y} d={`M0 ${y} H900`} stroke="#e4e0d9" strokeDasharray="4 6" />)}
          <g key={range} className="desk-trace">
            <path d={path + ' L900 240 L0 240 Z'} fill="url(#desk-fill)" />
            <path d={path} fill="none" stroke="#ed5b08" strokeLinejoin="round" strokeWidth="3" vectorEffect="non-scaling-stroke" />
          </g>
          <path d={`M${points[active][0]} ${points[active][1]} V240`} stroke="#d66a2b" strokeDasharray="4 4" />
        </svg>
        <span className="desk-pin" style={{left: active / end * 100 + '%',top: points[active][1] / 2.4 + '%'}} />
        <input aria-label="Inspect sample balance by date" type="range" min={0} max={end} value={active}
          aria-valuetext={sessionDate(history[active].session_date) + ' · ' + money(values[active], 'USD')}
          onPointerMove={event => {
            if (event.pointerType === 'mouse') {
              const box = event.currentTarget.getBoundingClientRect();
              setIndex(Math.max(0, Math.min(end, Math.round((event.clientX - box.left) / box.width * end))));
            }
          }}
          onPointerLeave={() => setIndex(null)} onBlur={() => setIndex(null)}
          onChange={event => setIndex(Number(event.target.value))} />
      </div>
      <div className="desk-axis">{[0, 1, 2, 3, 4].map(i =>
        <span key={i}>{sessionDate(history[Math.round(i * end / 4)].session_date, true)}</span>)}</div>
    </section>
  );
}

function Overview({ install, installed }) {
  return (
    <>
      <div className="desk-title desk-between">
        <h1>Overview</h1>
        <span>Simulated session · {sessionDate(sampleDate)}</span>
      </div>
      <div className="desk-title">
        <Link className="challenge-link" to="/challenge">Start Challenge <ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
      <div className="desk-hero">
        <ValueChart />
        <section className="desk-mobile">
          <svg viewBox="0 0 440 360" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: 55 }, (_, i) => (
              <path key={i} d={`M-50 ${270 + i*3} C180 ${410 + i}, ${252 + i*3} ${40 + i*8}, 490 ${60 + i*4}`} />
            ))}
          </svg>
          <Smartphone size={30} strokeWidth={1.7} />
          <h2>{installed ? 'Ready to explore.' : 'On the go.'}</h2>
          {installed ? (
            <>
              <p>Discover why a sample score moved from 45 to 48 points.</p>
              <Link className="desk-action" to={'/analysis#' + overview.rows[0].symbol}>See changes <ArrowRight size={17} /></Link>
            </>
          ) : (
            <>
              <p>Add the demo to your home screen for quick access.</p>
              <button className="desk-action" onClick={install}><QrCode size={18} /> Get the web app <ArrowRight size={17} /></button>
            </>
          )}
        </section>
      </div>
      <section className="desk-watch">
        <div className="desk-between"><h2>Watchlist</h2><Link to="/analysis">Explore scores <ArrowRight size={17} /></Link></div>
        <p className="desk-method">Base scores combine fundamentals (30), technicals (20) and market conditions (10). Change is measured in points since the previous sample run.</p>
        <div className="desk-stock desk-labels"><span>Company</span><span>Quote · USD</span><span>Base score</span><span>Base change</span></div>
        {overview.rows.filter(row => row.watched).map(row => (
          <Link className="desk-stock" key={row.symbol} to={'/analysis#' + row.symbol}>
            <span><StockLogo symbol={row.symbol} /><span><strong>{row.symbol}</strong><small>{row.name}</small></span></span>
            <span>{money(row.price, 'USD')}</span>
            <span>{row.base == null ? (row.scored ? 'Incomplete' : 'Skipped') : <><strong>{row.base}</strong> /60</>}</span>
            <span>{row.change == null ? '—' : signedPoints(row.change)} <ChevronRight size={16} /></span>
          </Link>
        ))}
      </section>
    </>
  );
}

function signedPoints(value) {
  return (value > 0 ? '+' : '') + value + ' pts';
}

function PublicDesk() {
  const { pathname } = useLocation();
  const dialog = useRef(null);
  const [panel, setPanel] = useState(null);
  const [prompt, setPrompt] = useState(() => window.deskInstallPrompt);
  const [notice, setNotice] = useState(true);
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  const open = (name) => { setPanel(name); dialog.current.showModal(); };
  useEffect(() => {
    function ready(event) {
      event.preventDefault();
      setPrompt(event);
    }
    function done() { setPrompt(null); window.deskInstallPrompt = null; }
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  useEffect(() => {
    const current = pages.find(([path]) => path === pathname)?.[1]
      ?? (pathname === '/challenge' ? 'Challenge' : 'Run details');
    document.title = current + ' · Kandy Pulse demo';
    if (!window.location.hash) window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="public-desk">
      <a className="skip-link" href="#demo-main">Skip to content</a>
      <header className="desk-head"><div className="desk-wrap">
        <Link to="/" className="desk-logo"><img src="/icon-192.png" width="32" height="32" alt="" /><span>Kandy <em>Pulse</em></span></Link>
        <nav aria-label="Main navigation">{pages.map(([path, name]) =>
          <NavLink key={path} to={path}>{name}</NavLink>)}</nav>
        <div className="desk-tools">
          <a className="desk-contact-link" href="#contact">Contact</a>
          <button className="desk-get" onClick={() => open('install')}><Smartphone size={16} />{installed ? 'App info' : 'Get app'}</button>
        </div>
      </div></header>
      <main className="desk-wrap" id="demo-main" tabIndex={-1}>
        {notice && <section className="desk-notice" aria-label="Safety notice">
          <ShieldCheck size={21} />
          <p><strong>Simulated prices and scores.</strong> No broker connection or trading. Never share passwords or verification codes.
            {' '}<button onClick={() => open('privacy')}>Privacy & security</button></p>
          <button aria-label="Dismiss safety notice" onClick={() => setNotice(false)}><X size={17} /></button>
        </section>}
        <Routes>
          <Route path="/" element={<Overview installed={installed} install={() => open('install')} />} />
          <Route path="/portfolio" element={<Portfolio />} />
          <Route path="/analysis" element={<Today />} />
          <Route path="/challenge" element={<Challenge />} />
          <Route path="/operations" element={<Operations />} />
          <Route path="/operations/:id" element={<RunDetail />} />
          <Route path="*" element={<Link to="/">Return to the demo</Link>} />
        </Routes>
        <ContactBox online={acceptsMessages()} publicUrl={approvedSite()} showPrivacy={() => open('privacy')} />
        <footer className="desk-foot"><span>Kandy Pulse · Fictional demo · Educational use only</span>
          <a href="#contact">Contact</a>
          <button onClick={() => open('privacy')}>Privacy & security</button></footer>
      </main>
      <dialog ref={dialog} aria-labelledby="desk-dialog" onClose={() => setPanel(null)}>
        <button aria-label="Close" className="desk-close" onClick={() => dialog.current.close()}><X size={20} /></button>
        {panel === 'privacy' && <Safety />}
        {panel === 'install' && <Install prompt={prompt} consume={() => { window.deskInstallPrompt = null; setPrompt(null); }} />}
      </dialog>
    </div>
  );
}

export default PublicDesk;

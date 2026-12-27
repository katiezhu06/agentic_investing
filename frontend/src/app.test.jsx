import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './app.jsx';

const response = (data) => Promise.resolve({ ok: true, json: async () => data });
const dashboard = {
  portfolio: { total_value: '130.00', currency: 'USD' },
  history: [
    { session_date: '2025-11-28', captured_at: '2025-11-28T16:15:00Z', total_value: '110', currency: 'USD' },
    { session_date: '2025-11-26', captured_at: '2025-11-26T17:45:00Z', total_value: '100', currency: 'USD' },
  ],
  rows: [
    { symbol: 'SYN', name: 'Synthetic Watch', shares: '0', price: '2.51', quote_time: null },
    { symbol: 'FIX', name: null, shares: null, price: null, quote_time: null },
    { symbol: 'MOCK', name: 'Mock Holding', shares: '1.125', price: '3.8125', quote_time: '2025-12-01T18:24:00Z' },
  ],
  as_of: '2025-12-01T18:30:00Z',
  warnings: ['Synthetic warning'],
};
const row = {
  id: 1,
  session_date: '2025-11-28',
  status: 'success',
  trigger_source: 'schedule',
  started_at: '2025-11-28T16:15:00Z',
  finished_at: '2025-11-28T16:16:00Z',
  symbols: ['SYN', 'MOCK'],
  scored_count: 1,
};
const run = {
  ...row,
  market_snapshot: { market_score: 9, details: { 'Synthetic benchmark': { trend: 'bullish', price_to_ma20_ratio: 1.02 } } },
  error: null,
  scores: [{
    symbol: 'SYN',
    total_score: 41,
    max_score: 60,
    partial: true,
    base_score: 41,
    fundamental: { fundamental_score: 21, details: { ROE: 5 } },
    technical: { technical_score: 11, details: { RSI: 2 } },
    market: { market_score: 9, details: {} },
    news: { news_score: null, reason: 'Synthetic feed unavailable', headlines: ['Fixture headline'] },
    suggestion: { label: 'Hold', reason: 'Synthetic rationale' },
  }],
};

function open(path) {
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Portfolio', () => {
  it('filters unscored holdings and keeps watchlist-only rows out', async () => {
    fetch.mockReturnValueOnce(response({
      ...dashboard, session_date: row.session_date, analysis_status: 'success',
      rows: [
        { ...dashboard.rows[0], held: false, watched: true, scored: false, in_run: true },
        { ...dashboard.rows[1], held: true, watched: true, scored: true, in_run: true },
        { ...dashboard.rows[2], held: true, watched: false, scored: false, in_run: false },
      ],
    }));
    open('/');
    fireEvent.click(await screen.findByText('Unscored holdings (1)'));
    expect(screen.getByText('Held only')).toBeTruthy();
    expect(screen.getByText('Outside run')).toBeTruthy();
    expect(screen.queryByText('SYN')).toBeNull();
    expect(screen.queryByText('FIX')).toBeNull();
    fireEvent.click(screen.getByText('Show all'));
    expect(screen.getByText('Skipped')).toBeTruthy();
    expect(screen.getByText('Held + watched')).toBeTruthy();
  });


  it('distinguishes current value, captured snapshots, and missing quote data', async () => {
    fetch.mockReturnValueOnce(response(dashboard));
    open('/');
    expect(await screen.findByText('$130.00')).toBeTruthy();
    expect(screen.getByText('+$10.00 (+10%)')).toBeTruthy();
    expect(screen.getByText(/deposits and withdrawals affect them/)).toBeTruthy();
    expect(screen.getByText('Synthetic warning')).toBeTruthy();
    const watch = screen.getByRole('row', { name: /SYN Synthetic Watch/ });
    expect(within(watch).getByText('0')).toBeTruthy();
    expect(within(watch).getByText('Timestamp unavailable')).toBeTruthy();
    expect(within(watch).queryByText(/1:30 PM/)).toBeNull();
    const held = screen.getByRole('row', { name: /MOCK Mock Holding/ });
    expect(within(held).getByText('3.8125')).toBeTruthy();
    expect(within(held).getByText('1.125')).toBeTruthy();
    expect(within(held).getByText(/1:24 PM EST/)).toBeTruthy();
    expect(within(screen.getByRole('row', { name: /FIX/ })).getAllByText('Unavailable')).toHaveLength(2);
    const slider = screen.getByRole('slider');
    expect(slider.getAttribute('aria-valuetext')).toMatch(/November 28, 2025: \$110\.00.*11:15 AM EST/);
    fireEvent.focus(slider);
    expect(screen.getByText('$110.00')).toBeTruthy();
    expect(screen.getByText(/11:15 AM EST/)).toBeTruthy();
    fireEvent.change(slider, { target: { value: '0' } });
    expect(screen.getByText('$100.00')).toBeTruthy();
    expect(screen.getByText(/12:45 PM EST/)).toBeTruthy();
    fireEvent.blur(slider);
    expect(screen.getByText('$130.00')).toBeTruthy();
  });

  it.each([
    [[], 'No snapshots recorded'],
    [[dashboard.history[0]], 'Only one snapshot recorded'],
  ])('does not chart or calculate change with fewer than two comparable snapshots', async (history, message) => {
    fetch.mockReturnValueOnce(response({ ...dashboard, portfolio: null, history, rows: [], warnings: [] }));
    open('/');
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByText('No symbols returned')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByText(/Snapshot change/)).toBeNull();
  });

  it('shows a real currency change and no percentage when the baseline is zero', async () => {
    fetch.mockReturnValueOnce(response({
      ...dashboard,
      history: [dashboard.history[0], { ...dashboard.history[1], total_value: '0' }],
    }));
    open('/');
    expect(await screen.findByText('+$110.00 · % unavailable')).toBeTruthy();
  });

  it('shows the request failure and lets the user retry', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Network error')).mockReturnValueOnce(response(dashboard));
    open('/');
    expect((await screen.findByRole('alert')).textContent).toContain('The local API could not be reached');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('$130.00')).toBeTruthy();
  });
});

describe('Research', () => {
  it('separates news from base points and exposes skip reasons', async () => {
    const record = { ...run, skipped: { MOCK: 'Missing EPS' },
      scores: [{ ...run.scores[0], news: { news_score: 10 }, total_score: 51, max_score: 80 }] };
    fetch.mockReturnValueOnce(response({ session_date: run.session_date, run: record }));
    open('/analysis');
    expect(await screen.findByText('41/60')).toBeTruthy();
    expect(screen.getByText('News 10/20')).toBeTruthy();
    fireEvent.click(screen.getByText('Unscored (1)'));
    expect(screen.getByText('Missing EPS')).toBeTruthy();
    expect(screen.queryByText('SYN')).toBeNull();
    fireEvent.click(screen.getByText('Show all'));
    expect(screen.getByText('SYN')).toBeTruthy();
  });


  it('uses the requested market date without carrying forward a prior run', async () => {
    fetch.mockReturnValueOnce(response({ session_date: '2025-11-29', run: null }));
    open('/analysis');
    expect(await screen.findByText('No analysis for this date')).toBeTruthy();
    expect(screen.getByText(/No run has been recorded for November 29, 2025/)).toBeTruthy();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/analysis/today']);
  });

  it('shows recorded suggestions, details, and unscored symbols', async () => {
    fetch.mockReturnValueOnce(response({ session_date: run.session_date, run }));
    open('/analysis');
    expect(await screen.findByText('Hold')).toBeTruthy();
    expect(screen.getByText('Insufficient data')).toBeTruthy();
    expect(screen.getByText('Base score')).toBeTruthy();
    fireEvent.click(screen.getByText('Base score'));
    expect(screen.getByText('Synthetic rationale')).toBeTruthy();
    expect(screen.getByText('ROE')).toBeTruthy();
    expect(screen.getByText('RSI')).toBeTruthy();
    expect(screen.getByText('Fixture headline')).toBeTruthy();
    expect(screen.getByText('Synthetic feed unavailable')).toBeTruthy();
    expect(screen.getByText('Synthetic benchmark')).toBeTruthy();
  });

  it('loads a direct run URL and reports recorded failures', async () => {
    fetch.mockReturnValueOnce(response({ ...run, status: 'failed', error: 'Synthetic failure', scores: [], scored_count: 0 }));
    open('/operations/1');
    expect(await screen.findByRole('heading', { name: 'Analysis run' })).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('Synthetic failure');
    expect(screen.getAllByText('Not scored')).toHaveLength(2);
    expect(fetch.mock.calls[0][0]).toBe('/api/runs/1');
  });
});

describe('Operations', () => {
  it('aborts stale range requests and supports both kinds of search at the bottom', async () => {
    let resolveOld;
    fetch.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockReturnValueOnce(response({ runs: [] }))
      .mockReturnValueOnce(response({ runs: [row] }))
      .mockReturnValueOnce(response({ runs: [] }));
    open('/operations');
    const sevenDaySignal = fetch.mock.calls[0][1].signal;
    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }));
    expect(sevenDaySignal.aborted).toBe(true);
    expect(await screen.findByText('No runs in this range')).toBeTruthy();
    await act(async () => { resolveOld(await response({ runs: [row] })); });
    expect(screen.getByText('No runs in this range')).toBeTruthy();
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: ' SYN ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(await screen.findByRole('link', { name: /View run for November 28/ })).toBeTruthy();
    fireEvent.change(field, { target: { value: '2025-11-29' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(await screen.findByText('No matching runs')).toBeTruthy();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/runs?days=7', '/api/runs?days=30', '/api/runs?days=30&q=SYN', '/api/runs?days=30&q=2025-11-29',
    ]);
  });

  it('links to the run detail and returns to the filtered list', async () => {
    fetch.mockReturnValueOnce(response({ runs: [row] }))
      .mockReturnValueOnce(response(run))
      .mockReturnValueOnce(response({ runs: [row] }));
    open('/operations?days=30&q=SYN');
    fireEvent.click(await screen.findByRole('link', { name: /View run for November 28/ }));
    expect(await screen.findByText(String(run.id), { selector: '.run-id' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Run history' }));
    await waitFor(() => expect(fetch.mock.calls.at(-1)[0]).toBe('/api/runs?days=30&q=SYN'));
    expect(await screen.findByRole('link', { name: /View run for November 28/ })).toBeTruthy();
    expect(screen.getByRole('searchbox').value).toBe('SYN');
  });
});

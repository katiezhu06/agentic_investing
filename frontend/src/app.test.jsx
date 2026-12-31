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
  localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Portfolio', () => {
  it('opens compact position details and preserves filters when resizing to desktop', async () => {
    const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', vi.fn(() => media));
    fetch.mockReturnValueOnce(response({ ...dashboard, analysis_status: 'success', rows: [
      { ...dashboard.rows[0], held: false, watched: true, scored: true },
      { ...dashboard.rows[2], held: true, watched: true, scored: false, in_run: true },
    ] }));
    open('/');
    const list = await screen.findByRole('list', { name: 'Watchlist and holdings' });
    expect(screen.queryByRole('table')).toBeNull();
    const summary = within(list).getByText('MOCK').closest('summary');
    expect(summary.textContent).toContain('1.125 shares');
    expect(summary.textContent).toContain('Skipped');
    expect(summary.parentElement.open).toBe(false);
    fireEvent.click(summary);
    expect(summary.parentElement.open).toBe(true);
    expect(within(summary.parentElement).getByText('Held + watched')).toBeTruthy();
    expect(within(summary.parentElement).getByText('$4.29')).toBeTruthy();
    expect(within(summary.parentElement).getByText('3.8125')).toBeTruthy();
    expect(within(summary.parentElement).getByText(/1:24 PM EST/)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'holding' } });
    expect(screen.queryByText('SYN')).toBeNull();
    media.matches = false;
    act(() => media.addEventListener.mock.calls[0][1]());
    expect(screen.getByRole('rowheader').textContent).toContain('MOCK');
    expect(screen.queryByText('SYN')).toBeNull();
  });

  it('keeps US quotes and position values in USD for a EUR account', async () => {
    fetch.mockReturnValueOnce(response({
      ...dashboard, history: [], portfolio: { ...dashboard.portfolio, currency: 'EUR' },
    }));
    open('/');
    expect(await screen.findByText('€130.00')).toBeTruthy();
    expect(screen.getByText('Position value (USD)')).toBeTruthy();
    expect(screen.getByText('Latest quote (USD)')).toBeTruthy();
    expect(screen.getByText('$4.29')).toBeTruthy();
    expect(screen.queryByText('€4.29')).toBeNull();
  });

  it('distinguishes an empty account from a failed or filtered request', async () => {
    fetch.mockReturnValueOnce(response({ ...dashboard, rows: [], warnings: [] }));
    open('/');
    expect(await screen.findByText('No current holdings')).toBeTruthy();
    expect(screen.queryByText('Clear filters')).toBeNull();
  });

  it('combines ticker and company search with coverage and clears both filters', async () => {
    fetch.mockReturnValueOnce(response({ ...dashboard, rows: [
      { ...dashboard.rows[0], held: false, scored: false },
      { ...dashboard.rows[2], held: true, scored: false },
    ] }));
    open('/');
    const search = await screen.findByRole('searchbox');
    fireEvent.change(search, { target: { value: ' sYn ' } });
    expect(screen.getByText('SYN')).toBeTruthy();
    expect(screen.queryByText('MOCK')).toBeNull();
    fireEvent.click(screen.getByText('Unscored holdings (1)'));
    expect(screen.getByText('No matching symbols')).toBeTruthy();
    fireEvent.change(search, { target: { value: 'holding' } });
    expect(screen.getByText('MOCK')).toBeTruthy();
    fireEvent.click(screen.getByText('Clear filters'));
    expect(search.value).toBe('');
    expect(screen.getByText('SYN')).toBeTruthy();
    expect(screen.getByText('MOCK')).toBeTruthy();
  });

  it('sorts by value with unknowns last and restores only the sort preference', async () => {
    fetch.mockImplementation(() => response(dashboard));
    const first = open('/');
    const sort = await screen.findByRole('combobox');
    const symbols = () => screen.getAllByRole('rowheader').map((cell) => cell.querySelector('strong').textContent);
    expect(symbols()).toEqual(['FIX', 'MOCK', 'SYN']);
    fireEvent.change(sort, { target: { value: 'value' } });
    expect(symbols()).toEqual(['MOCK', 'SYN', 'FIX']);
    expect(screen.getByText('$4.29')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SYN' } });
    first.unmount();
    open('/');
    expect((await screen.findByRole('combobox')).value).toBe('value');
    expect(symbols()).toEqual(['MOCK', 'SYN', 'FIX']);
  });

  it('keeps sorting usable when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked'); });
    fetch.mockReturnValueOnce(response(dashboard));
    open('/');
    const sort = await screen.findByRole('combobox');
    expect(sort.value).toBe('symbol');
    fireEvent.change(sort, { target: { value: 'value' } });
    expect(sort.value).toBe('value');
  });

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
    expect(within(screen.getByRole('row', { name: /FIX/ })).getAllByText('Unavailable')).toHaveLength(3);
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
  it('shows score changes with session dates, component deltas and a link to the earlier run', async () => {
    const comparison = { session_date: '2025-11-26', run_id: 8, base_score: 38, change: 3,
      components: { fundamental: 0, technical: 4, market: -1 } };
    const record = { ...run, scores: [{ ...run.scores[0], comparison }] };
    fetch.mockReturnValueOnce(response({ session_date: run.session_date, run: record }));
    open('/analysis');
    expect(await screen.findByText('+3 pts')).toBeTruthy();
    fireEvent.click(screen.getByText('Base score'));
    const details = screen.getByRole('region', { name: 'Base score changes' });
    expect(details.textContent).toContain('November 26, 2025 → November 28, 2025');
    expect(details.textContent).toContain('Technical+4');
    expect(details.textContent).toContain('Market-1');
    expect(within(details).getByRole('link').getAttribute('href')).toBe('/operations/8');
  });

  it('filters inclusive base points and restores skipped and partial records on reset', async () => {
    const record = { ...run, symbols: ['SYN', 'MOCK', 'LOW', 'HIGH', 'PART'], scores: [
      { ...run.scores[0], summary: 'Technical 11/20 is nine points below full marks.' },
      { ...run.scores[0], symbol: 'LOW', base_score: 40 },
      { ...run.scores[0], symbol: 'HIGH', base_score: 50 },
      { ...run.scores[0], symbol: 'PART', base_score: null },
    ] };
    fetch.mockReturnValueOnce(response({ session_date: run.session_date, run: record }));
    open('/analysis');
    const min = await screen.findByLabelText('Minimum base score');
    const max = screen.getByLabelText('Maximum base score');
    const change = (input, value) => fireEvent.change(input, { target: { value } });
    change(min, '0');
    change(max, '60');
    expect(screen.getByText('3 of 3 complete base scores matched')).toBeTruthy();
    expect(screen.getByText('Hidden · 1 incomplete · 1 skipped or pending')).toBeTruthy();
    change(min, '40');
    change(max, '50');
    expect(screen.getByText('LOW')).toBeTruthy();
    expect(screen.getByText('HIGH')).toBeTruthy();
    expect(screen.queryByText('PART')).toBeNull();
    expect(screen.queryByText('MOCK')).toBeNull();
    fireEvent.click(screen.getByText('SYN'));
    expect(screen.getByText(/nine points below/)).toBeTruthy();
    change(min, '51');
    expect(screen.getByRole('alert').textContent).toContain('minimum');
    change(max, '61');
    expect(screen.getByRole('alert')).toBeTruthy();
    change(max, '');
    expect(screen.getByText('No scores in this range')).toBeTruthy();
    expect(screen.getByText('0 of 3 complete base scores matched')).toBeTruthy();
    fireEvent.click(screen.getByText('Clear filters'));
    expect(screen.queryByText(/skipped or pending/)).toBeNull();
    expect(screen.getByText('PART')).toBeTruthy();
    expect(screen.getByText('MOCK')).toBeTruthy();
    fireEvent.click(screen.getByText('Unscored (1)'));
    change(max, '40');
    expect(screen.getByText('LOW')).toBeTruthy();
    expect(screen.queryByText('MOCK')).toBeNull();
  });

  it('shows the news-inclusive total alongside base points and exposes skip reasons', async () => {
    const record = { ...run, skipped: { MOCK: 'Missing EPS' },
      scores: [{ ...run.scores[0], news: { news_score: 10 }, total_score: 51, max_score: 80, partial: false }] };
    fetch.mockReturnValueOnce(response({ session_date: run.session_date, run: record }));
    open('/analysis');
    const summary = (await screen.findByText('Total 51/80')).closest('summary');
    expect(within(summary).getByText('41/60')).toBeTruthy();
    expect(within(summary).getByText('News 10/20')).toBeTruthy();
    expect(within(summary).queryByText('(partial)')).toBeNull();
    expect(screen.getByText('News scored: 1 of 1')).toBeTruthy();
    fireEvent.click(screen.getByText('Unscored (1)'));
    expect(screen.getByText('Missing EPS')).toBeTruthy();
    expect(screen.queryByText('SYN')).toBeNull();
    fireEvent.click(screen.getByText('Show all'));
    expect(screen.getByText('SYN')).toBeTruthy();
  });

  it('retains the saved denominators, including partial totals, in run details', async () => {
    const record = { ...run, symbols: ['MISSINGMARKET', 'MISSINGNEWS', 'MISSINGBOTH', 'NEWSOFF'], scores: [
      { ...run.scores[0], symbol: 'MISSINGMARKET', base_score: null, market: null, total_score: 32, max_score: 70, news: { news_score: 0 } },
      { ...run.scores[0], symbol: 'MISSINGNEWS' },
      { ...run.scores[0], symbol: 'MISSINGBOTH', base_score: null, market: null, total_score: 32, max_score: 50 },
      { ...run.scores[0], symbol: 'NEWSOFF', news: null, partial: false },
    ] };
    fetch.mockReturnValueOnce(response(record));
    open('/operations/1');
    await screen.findByText('News scored: 1 of 3');
    for (const [symbol, total, news, partial] of [
      ['MISSINGMARKET', '32/70', '0/20', true],
      ['MISSINGNEWS', '41/60', 'unavailable', true],
      ['MISSINGBOTH', '32/50', 'unavailable', true],
      ['NEWSOFF', '41/60', 'off', false],
    ]) {
      const summary = screen.getByText(symbol).closest('summary');
      expect(within(summary).getByText(`Total ${total}`)).toBeTruthy();
      expect(within(summary).getByText(`News ${news}`)).toBeTruthy();
      expect(Boolean(within(summary).queryByText('(partial)'))).toBe(partial);
    }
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
    expect(screen.getByText('No earlier complete base score for SYN.')).toBeTruthy();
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

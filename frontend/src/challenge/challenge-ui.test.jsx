import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app.jsx';
import PublicDesk from '../PublicDesk.jsx';
import { progressKey, writeProgress } from './progress.js';

const button = name => screen.getByRole('button', { name, exact: true });
const click = name => fireEvent.click(button(name));
const field = (name, value) => fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });

function open(path = '/challenge', Root = PublicDesk) {
  render(<MemoryRouter initialEntries={[path]}><Root /></MemoryRouter>);
}

function reload() {
  cleanup();
  open();
}

function chooseSavedSample() {
  click('Try a sample');
  fireEvent.click(screen.getByRole('checkbox', { name: /Save progress in this browser/ }));
  click('Start');
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(() => { throw Error('Unexpected request'); }));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('public Pulse Challenge', () => {
  it('links from Overview, builds a custom portfolio, and leaves observation-only stocks out of actions', () => {
    open('/');
    fireEvent.click(screen.getByRole('link', { name: 'Start Challenge' }));
    expect(screen.getByRole('heading', { name: 'Build My Portfolio' })).toBeTruthy();
    expect(screen.getByText('Fictional data only.')).toBeTruthy();
    field('Stock search', 'Nova Circuit');
    expect(screen.getByText('1 of 50 fictional stocks')).toBeTruthy();
    click('Add NOVA-X');
    field('Stock search', '');
    field('Sector', 'Financials');
    expect(screen.getByText('5 of 50 fictional stocks')).toBeTruthy();
    click('Add MINT-X');
    click('Add COVE-X');
    click('Remove COVE-X');
    fireEvent.click(screen.getByLabelText('Watchlist only: MINT-X'));
    field('Available cash (USD)', '0.29');
    field('Shares: NOVA-X', '2');
    const you = screen.getByRole('region', { name: 'You account' });
    const pulse = screen.getByRole('region', { name: 'Pulse account' });
    for (const account of [you, pulse]) {
      expect(within(account).getByText('$400.29')).toBeTruthy();
      expect(within(account).getByText('2 shares × $200.00')).toBeTruthy();
      expect(within(account).getByText('$400.00 · 99.93%')).toBeTruthy();
      expect(within(account).getByText('Watchlist · 0 shares × $76.20')).toBeTruthy();
    }
    click('Start');
    expect(screen.getByLabelText('Action for NOVA-X').value).toBe('wait');
    expect(screen.queryByLabelText('Action for MINT-X')).toBeNull();
    expect(screen.queryByLabelText('Available cash (USD)')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps valid rows when inputs are invalid and does not start with only watchlist rows', () => {
    open();
    expect(button('Start').disabled).toBe(true);
    field('Stock search', 'NOVA-X');
    click('Add NOVA-X');
    fireEvent.click(screen.getByLabelText('Watchlist only: NOVA-X'));
    fireEvent.click(screen.getByLabelText('Allow buys: NOVA-X'));
    expect(button('Start').disabled).toBe(true);
    click('Try a sample');
    field('Shares: ARC-X', '1.5');
    field('Available cash (USD)', '0.001');
    expect(screen.getByText('Enter a positive whole number of shares.')).toBeTruthy();
    expect(screen.getByText('Enter non-negative cash with up to two decimals.')).toBeTruthy();
    expect(screen.getByLabelText('Shares: LUMA-X').value).toBe('40');
    expect(button('Start').disabled).toBe(true);
    field('Shares: ARC-X', '20');
    field('Available cash (USD)', '0');
    expect(button('Start').disabled).toBe(false);
    click('Start');
    field('Action for NOVA-X', 'buy');
    expect(screen.getByRole('alert').textContent).toContain('No budget for NOVA-X');
    expect(button('Confirm & Reveal').disabled).toBe(true);
    field('Action for NOVA-X', 'sell');
    expect(button('Confirm & Reveal').disabled).toBe(false);
  });

  it('reprioritizes two buys and previews the smaller reservation from remaining cash', () => {
    open();
    click('Try a sample');
    fireEvent.click(screen.getByLabelText('Allow buys: VALE-X'));
    field('Available cash (USD)', '2500');
    field('Stock limit (%)', '100');
    field('Sector limit (%)', '100');
    click('Start');
    field('Action for NOVA-X', 'buy');
    field('Action for VALE-X', 'buy');
    const reservations = () => within(screen.getByRole('heading', { name: 'Buy priority' }).parentElement)
      .getAllByRole('listitem').map(item => item.textContent);
    expect(reservations()[0]).toContain('NOVA-X · $1,700.00 reserved');
    expect(reservations()[1]).toContain('VALE-X · $800.00 reserved');
    click('Move VALE-X earlier');
    expect(reservations()[0]).toContain('VALE-X · $1,700.00 reserved');
    expect(reservations()[1]).toContain('NOVA-X · $800.00 reserved');
    click('Confirm & Reveal');
    expect(screen.getByText('Buy VALE-X · up to $1,700.00')).toBeTruthy();
    expect(screen.getByText('Buy NOVA-X · up to $800.00')).toBeTruthy();
  });

  it('previews existing exposure, keeps cash unchanged when adding watchlist entries, and locks valid limits', () => {
    open();
    click('Try a sample');
    expect(screen.getByLabelText('Stock limit (%)').value).toBe('25');
    expect(screen.getByLabelText('Sector limit (%)').value).toBe('35');
    expect(screen.getByText('Technology sector: 40% / 35% limit').textContent).toContain('Over limit');
    expect(screen.getByText('NOVA-X stock: 20% / 25% limit')).toBeTruthy();
    field('Sector limit (%)', '100.01');
    expect(screen.getByText(/Enter limits from 0 to 100%/)).toBeTruthy();
    expect(button('Start').disabled).toBe(true);
    field('Sector limit (%)', '40');
    fireEvent.click(screen.getByLabelText('Allow buys: VALE-X'));
    expect(screen.getByLabelText('Available cash (USD)').value).toBe('4000.00');
    click('Start');
    expect(screen.queryByLabelText('Sector limit (%)')).toBeNull();
    expect(screen.getByText('Locked limits: 25% per stock · 40% per sector.')).toBeTruthy();
    expect(screen.getByText('10 shares · closing price $200.00')).toBeTruthy();
  });

  it.each([
    ['8069.50', '39.117%', true],
    ['8067.46', '39.12498%', false],
  ])('distinguishes rounded sector weights at the 39.12% boundary with cash %s', (cash, projected, allowed) => {
    open();
    field('Stock search', 'COVE-X');
    click('Add COVE-X');
    field('Shares: COVE-X', '18');
    field('Available cash (USD)', cash);
    field('Stock search', 'MINT-X');
    click('Add MINT-X');
    fireEvent.click(screen.getByLabelText('Watchlist only: MINT-X'));
    fireEvent.click(screen.getByLabelText('Allow buys: MINT-X'));
    field('Sector limit (%)', '39.12');
    click('Start');
    field('Action for MINT-X', 'buy');
    expect(screen.getByText(new RegExp('sector: ' + projected.replace('.', '\\.')))).toBeTruthy();
    expect(button('Confirm & Reveal').disabled).toBe(!allowed);
    expect(screen.getByText('Portfolio Fit: ' + (allowed ? '20' : '10') + '/20')).toBeTruthy();
  });

  it('blocks both participants on sector fit, then admits the same 64/80 stock at 40%', () => {
    open();
    field('Stock search', 'COVE-X');
    click('Add COVE-X');
    field('Shares: COVE-X', '18');
    field('Available cash (USD)', '8069.50');
    field('Stock search', 'MINT-X');
    click('Add MINT-X');
    fireEvent.click(screen.getByLabelText('Watchlist only: MINT-X'));
    fireEvent.click(screen.getByLabelText('Allow buys: MINT-X'));
    click('Start');
    field('Action for MINT-X', 'buy');
    expect(screen.getByText('Projected stock: 19.81% · Financials sector: 39.12%')).toBeTruthy();
    expect(screen.getByText('Portfolio Fit: 10/20')).toBeTruthy();
    expect(button('Confirm & Reveal').disabled).toBe(true);
    field('Action for MINT-X', 'wait');
    click('Confirm & Reveal');
    const pulse = () => within(screen.getByRole('heading', { name: 'Pulse’s locked plan' }).parentElement);
    expect(pulse().getByText('Wait · no orders')).toBeTruthy();
    expect(pulse().getByText('Stock score: 64/80')).toBeTruthy();
    expect(pulse().getByText('Portfolio Fit: 10/20')).toBeTruthy();

    click('Edit Portfolio');
    field('Sector limit (%)', '40');
    click('Start');
    field('Action for MINT-X', 'buy');
    expect(screen.getByText('Portfolio Fit: 20/20')).toBeTruthy();
    expect(button('Confirm & Reveal').disabled).toBe(false);
    click('Confirm & Reveal');
    expect(pulse().getByText('Buy MINT-X · up to $2,000.00')).toBeTruthy();
    expect(pulse().getByText('Stock score: 64/80')).toBeTruthy();
  });

  it('reveals only after locking, settles the $100 sample gap once, and supports reset and edit', () => {
    open();
    click('Try a sample');
    click('Start');
    field('Action for NOVA-X', 'sell');
    expect(screen.queryByText(/Pulse’s locked plan|exceeds the 20-session average/)).toBeNull();
    const confirm = button('Confirm & Reveal');
    act(() => { confirm.click(); confirm.click(); });
    expect(screen.getByRole('heading', { name: 'Both plans are locked' })).toBeTruthy();
    expect(screen.getByText('Sell all NOVA-X shares')).toBeTruthy();
    expect(screen.getByText('Wait · no orders')).toBeTruthy();
    expect(screen.queryByText('$210.00', { exact: false })).toBeNull();
    expect(screen.queryByLabelText('Action for NOVA-X')).toBeNull();
    const next = button('Next Day');
    act(() => { next.click(); next.click(); });
    expect(screen.getByRole('heading', { name: 'Pulse ahead by $100.00' })).toBeTruthy();
    expect(screen.getAllByText('Sold 10 NOVA-X at $200.00')).toHaveLength(1);
    expect(screen.getByText('10 shares × $210.00')).toBeTruthy();
    expect(screen.getByText('+$100.00', { exact: false })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'You account' })).getByText('$9,900.00')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Pulse account' })).getByText('$10,000.00')).toBeTruthy();
    click('Restart challenge');
    click('Confirm reset');
    expect(screen.getByLabelText('Action for NOVA-X').value).toBe('wait');
    expect(screen.getByText('10 shares · closing price $200.00')).toBeTruthy();
    click('Edit Portfolio');
    expect(screen.getByLabelText('Shares: NOVA-X').value).toBe('10');
    expect(screen.getByLabelText('Available cash (USD)').value).toBe('4000.00');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not save by default and starts fresh on refresh', () => {
    open();
    expect(screen.getByRole('checkbox', { name: /Save progress in this browser/ }).checked).toBe(false);
    click('Try a sample');
    click('Start');
    click('Confirm & Reveal');
    click('Next Day');
    expect(localStorage.getItem(progressKey)).toBeNull();
    reload();
    expect(screen.getByRole('heading', { name: 'Build My Portfolio' })).toBeTruthy();
  });

  it('resumes an opted-in round before confirmation, after reveal, and after the fill', async () => {
    open();
    chooseSavedSample();
    await screen.findByRole('heading', { name: 'Plan your first round' });
    expect(JSON.parse(localStorage.getItem(progressKey)).initial.fitLimits).toEqual({ stockBps: 2500, sectorBps: 3500 });
    field('Action for NOVA-X', 'sell');
    reload();
    expect(screen.getByLabelText('Action for NOVA-X').value).toBe('wait');
    expect(screen.getByText('10 shares · closing price $200.00')).toBeTruthy();
    expect(screen.getByText('Unreserved cash:').textContent).toBe('Unreserved cash: $4,000.00');
    field('Action for NOVA-X', 'sell');
    const confirm = button('Confirm & Reveal');
    act(() => { confirm.click(); confirm.click(); });
    await screen.findByRole('heading', { name: 'Both plans are locked' });
    const locked = localStorage.getItem(progressKey);
    reload();
    expect(screen.getByText('Sell all NOVA-X shares')).toBeTruthy();
    expect(screen.queryByText('$210.00', { exact: false })).toBeNull();
    expect(localStorage.getItem(progressKey)).toBe(locked);
    const next = button('Next Day');
    act(() => { next.click(); next.click(); });
    await screen.findByRole('heading', { name: 'Pulse ahead by $100.00' });
    const settled = localStorage.getItem(progressKey);
    reload();
    expect(screen.getByRole('heading', { name: 'Pulse ahead by $100.00' })).toBeTruthy();
    expect(screen.getAllByText('Sold 10 NOVA-X at $200.00')).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'You account' })).getByText('$9,900.00')).toBeTruthy();
    expect(localStorage.getItem(progressKey)).toBe(settled);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('plays five rounds, refreshes at every transition and stops after the final settlement', async () => {
    open();
    chooseSavedSample();
    for (let round = 1; round <= 5; round++) {
      const plan = round === 1 ? 'Plan your first round' : 'Plan round ' + round;
      await screen.findByRole('heading', { name: plan });
      reload();
      expect(screen.getByRole('heading', { name: plan })).toBeTruthy();
      expect(screen.getByLabelText('Action for NOVA-X').value).toBe('wait');
      if (round === 1) field('Action for NOVA-X', 'sell');
      click('Confirm & Reveal');
      await screen.findByRole('heading', { name: 'Both plans are locked' });
      reload();
      expect(screen.queryByLabelText('Action for NOVA-X')).toBeNull();
      click('Next Day');
      const title = round === 5 ? 'Challenge results' : 'Round ' + round + ' summary';
      await screen.findByRole('heading', { name: title });
      reload();
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
      const saved = JSON.parse(localStorage.getItem(progressKey));
      expect(saved.history).toHaveLength(round);
      expect(saved.history.every(batch => batch.settled)).toBe(true);
      expect(screen.getAllByText('Sold 10 NOVA-X at $200.00')).toHaveLength(1);
      if (round < 5) click('Continue to round ' + (round + 1));
    }
    expect(screen.queryByRole('button', { name: /Continue to round/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next Day' })).toBeNull();
    expect(screen.getByText(/Round 5 of 5/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  }, 15_000);

  it('cancels reset without changing storage, then clears only the challenge when confirmed', async () => {
    localStorage.setItem('portfolio.symbolSort', 'value');
    localStorage.setItem('unrelated-site-preference', 'keep');
    open();
    chooseSavedSample();
    await screen.findByRole('heading', { name: 'Plan your first round' });
    const saved = localStorage.getItem(progressKey);
    click('Restart challenge');
    click('Cancel');
    expect(localStorage.getItem(progressKey)).toBe(saved);
    click('Restart challenge');
    click('Confirm reset');
    await screen.findByRole('button', { name: 'Restart challenge' });
    expect(localStorage.getItem(progressKey)).toBeNull();
    expect(localStorage.getItem('portfolio.symbolSort')).toBe('value');
    expect(localStorage.getItem('unrelated-site-preference')).toBe('keep');
    reload();
    expect(screen.getByRole('heading', { name: 'Build My Portfolio' })).toBeTruthy();
    expect(screen.queryByLabelText('Shares: NOVA-X')).toBeNull();
  });

  it('recovers from a corrupt save only after explicitly clearing it', async () => {
    localStorage.setItem(progressKey, '{broken JSON');
    open();
    expect(screen.getByRole('alert').textContent).toContain('damaged or incompatible');
    expect(screen.getByRole('checkbox', { name: /Save progress in this browser/ }).disabled).toBe(true);
    expect(localStorage.getItem(progressKey)).toBe('{broken JSON');
    click('Clear unusable save');
    await screen.findByRole('heading', { name: 'Build My Portfolio' });
    expect(localStorage.getItem(progressKey)).toBeNull();
    chooseSavedSample();
    await screen.findByRole('heading', { name: 'Plan your first round' });
    expect(localStorage.getItem(progressKey)).not.toBeNull();
  });

  it('continues in memory when storage is blocked on load', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    open();
    expect(screen.getByRole('alert').textContent).toContain('New progress will disappear on refresh');
    click('Try a sample');
    click('Start');
    click('Confirm & Reveal');
    click('Next Day');
    expect(screen.getByRole('heading', { name: 'Both accounts finished with the same equity' })).toBeTruthy();
  });

  it('continues the current round when a full store refuses a write', async () => {
    open();
    chooseSavedSample();
    await screen.findByRole('heading', { name: 'Plan your first round' });
    const previous = localStorage.getItem(progressKey);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    field('Action for NOVA-X', 'sell');
    click('Confirm & Reveal');
    await screen.findByRole('heading', { name: 'Both plans are locked' });
    expect(screen.getByRole('alert').textContent).toContain('Browser storage is blocked or full');
    expect(localStorage.getItem(progressKey)).toBe(previous);
    click('Next Day');
    expect(screen.getByRole('heading', { name: 'Pulse ahead by $100.00' })).toBeTruthy();
    click('Restart challenge');
    click('Confirm reset');
    await screen.findByRole('heading', { name: 'Plan your first round' });
    expect(localStorage.getItem(progressKey)).toBeNull();
  });

  it('does not overwrite a newer save when a stale tab confirms', async () => {
    open();
    chooseSavedSample();
    await screen.findByRole('heading', { name: 'Plan your first round' });
    const old = localStorage.getItem(progressKey);
    const newer = JSON.stringify({ ...JSON.parse(old), id: 'another-tab' });
    expect(await writeProgress(old, newer)).toEqual({ status: 'ready', raw: newer });
    click('Confirm & Reveal');
    await screen.findByRole('heading', { name: 'Both plans are locked' });
    expect(screen.getByRole('alert').textContent).toContain('Another tab changed the saved challenge');
    expect(localStorage.getItem(progressKey)).toBe(newer);
  });

  it('does not clear another tab’s newer save when confirming a stale reset', async () => {
    open();
    chooseSavedSample();
    await screen.findByRole('heading', { name: 'Plan your first round' });
    click('Restart challenge');
    const newer = JSON.stringify({ ...JSON.parse(localStorage.getItem(progressKey)), id: 'another-tab' });
    localStorage.setItem(progressKey, newer);
    click('Confirm reset');
    await screen.findByText(/Another tab changed the saved challenge/);
    expect(localStorage.getItem(progressKey)).toBe(newer);
  });

  it('does not expose the challenge on the private dashboard', () => {
    open('/challenge', App);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Build My Portfolio' })).toBeNull();
  });
});

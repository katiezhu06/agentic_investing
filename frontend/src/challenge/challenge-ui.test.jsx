import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app.jsx';
import PublicDesk from '../PublicDesk.jsx';

const button = name => screen.getByRole('button', { name, exact: true });
const click = name => fireEvent.click(button(name));
const field = (name, value) => fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });

function open(path = '/challenge', Root = PublicDesk) {
  render(<MemoryRouter initialEntries={[path]}><Root /></MemoryRouter>);
}

beforeEach(() => {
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
    click('Reset round');
    expect(screen.getByLabelText('Action for NOVA-X').value).toBe('wait');
    expect(screen.getByText('10 shares · closing price $200.00')).toBeTruthy();
    click('Edit Portfolio');
    expect(screen.getByLabelText('Shares: NOVA-X').value).toBe('10');
    expect(screen.getByLabelText('Available cash (USD)').value).toBe('4000.00');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not expose the challenge on the private dashboard', () => {
    open('/challenge', App);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Build My Portfolio' })).toBeNull();
  });
});

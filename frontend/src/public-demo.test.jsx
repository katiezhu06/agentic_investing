import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import PublicDesk, { acceptsMessages, installUrl } from './PublicDesk.jsx';
import { ContactBox, supportEmail } from './ContactBox.jsx';
import { overview, sampleResponse } from './demo.js';

function openPage(path = '/') {
  return render(<MemoryRouter initialEntries={[path]}><PublicDesk /></MemoryRouter>);
}

beforeEach(() => {
  vi.stubEnv('MODE', 'demo');
  vi.stubGlobal('fetch', vi.fn(() => { throw Error('Unexpected network request'); }));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

it('opens safety information in either language and keeps the chart interactive', () => {
  openPage();
  expect(screen.getByText('Simulated prices and scores.')).toBeTruthy();
  fireEvent.click(screen.getAllByText('Privacy & security')[0]);
  fireEvent.click(screen.getByText('中文'));
  expect(screen.getByText(/Robinhood 密码/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Close'));
  fireEvent.click(screen.getByText('7D'));
  expect(screen.getByText('7D').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Past 7 days')).toBeTruthy();
});

it('provides installation help without a broken loopback QR code', () => {
  openPage();
  fireEvent.click(screen.getByText('Get app'));
  expect(screen.getByText(/Local preview/)).toBeTruthy();
  expect(screen.getByText('iPhone')).toBeTruthy();
  expect(screen.getByText('Android')).toBeTruthy();
});

it.each([
  ['/portfolio', 'Sample portfolio'],
  ['/analysis', 'Sample analysis'],
  ['/operations', 'Run history'],
  ['/operations/1', 'Analysis run'],
])('renders %s without contacting an API', async (path, title) => {
  openPage(path);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
  expect((await screen.findAllByText(new RegExp(overview.rows[0].symbol))).length).toBeGreaterThan(0);
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps sample comparisons consistent and rejects arbitrary private run IDs', () => {
  const { run } = sampleResponse('/api/analysis/today');
  expect(run.scores[0].base_score).toBe(48);
  expect(run.scores[0].comparison.change).toBe(3);
  expect(run.scores[0].comparison.base_score).toBe(45);
  expect(overview.rows[0].base).toBe(48);
  expect(sampleResponse('/api/runs?days=7&q=aapl').runs).toHaveLength(3);
  expect(() => sampleResponse('/api/runs/999')).toThrow();
});

it('restricts QR destinations to the exact configured public HTTPS origin', () => {
  const site = 'https://demo.example.com';
  expect(installUrl(site, site)).toBe(site + '/');
  expect(installUrl(site, undefined)).toBeNull();
  expect(installUrl('https://preview.example.com', site)).toBeNull();
  for (const origin of ['http://demo.example.com', 'https://127.0.0.1', 'https://localhost']) {
    expect(installUrl(origin, origin)).toBeNull();
  }
});

it('keeps the sample notice accessible after dismissal', () => {
  openPage();
  fireEvent.click(screen.getByLabelText('Dismiss safety notice'));
  fireEvent.click(screen.getByText('Privacy & security'));
  expect(screen.getByRole('dialog').textContent).toContain('Robinhood');
});

it('shows the new brand, an owner address and a local draft without posting', () => {
  openPage();
  expect(screen.getByRole('link', { name: 'Kandy Pulse' })).toBeTruthy();
  expect(screen.getByRole('link', { name: supportEmail }).getAttribute('href')).toBe('mailto:' + supportEmail);
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Question & feedback 中文' } });
  const draft = new URL(screen.getByText('Open email draft').getAttribute('href'));
  expect(draft.searchParams.get('body')).toEqual('Question & feedback 中文');
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Privacy details'));
  expect(screen.getByRole('dialog').textContent).toContain(supportEmail);
});

it('submits only the expected feedback fields to the same-origin receiver', async () => {
  fetch.mockResolvedValueOnce({ ok: true, redirected: false });
  render(<ContactBox online showPrivacy={() => {}} />);
  const form = screen.getByRole('form', { name: 'Contact Katie' });
  const email = screen.getByLabelText('Your email');
  const message = screen.getByLabelText('Message');
  fireEvent.change(email, { target: { value: 'visitor@example.com' } });
  fireEvent.change(message, { target: { value: '   ' } });
  fireEvent.submit(form);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(message, { target: { value: '  Hello & 你好  ' } });
  fireEvent.submit(form);
  expect(await screen.findByText('Message submitted')).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe('/');
  expect(request.credentials).toBe('same-origin');
  expect(request.redirect).toBe('error');
  expect(request.method).toBe('POST');
  expect(Object.fromEntries(request.body)).toEqual({
    'form-name': 'kandy-contact', 'bot-field': '', email: 'visitor@example.com', message: 'Hello & 你好',
  });
  fireEvent.click(screen.getByText('Write another message'));
  expect(screen.getByLabelText('Message').value).toBe('');
  expect(screen.getByLabelText('Your email').value).toBe('');
});

it('preserves the draft on failure and allows a retry', async () => {
  fetch.mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce({ ok: true });
  render(<ContactBox online showPrivacy={() => {}} />);
  fireEvent.change(screen.getByLabelText('Your email'), { target: { value: 'test@example.org' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Test message' } });
  fireEvent.click(screen.getByText('Send message'));
  expect((await screen.findByRole('alert')).textContent).toContain('could not be confirmed');
  expect(screen.getByLabelText('Message').value).toBe('Test message');
  fireEvent.click(screen.getByText('Send message'));
  expect(await screen.findByText('Message submitted')).toBeTruthy();
});

it.each([401, 403])('retains both fields when Netlify denies access (%i)', async (status) => {
  fetch.mockResolvedValueOnce({ ok: false, status });
  render(<ContactBox online showPrivacy={() => {}} />);
  const email = screen.getByLabelText('Your email');
  const message = screen.getByLabelText('Message');
  fireEvent.change(email, { target: { value: 'test@example.org' } });
  fireEvent.change(message, { target: { value: 'Keep this draft' } });
  fireEvent.click(screen.getByText('Send message'));
  expect((await screen.findByRole('alert')).textContent).toContain('blocked this request');
  expect(email.value).toBe('test@example.org');
  expect(message.value).toBe('Keep this draft');
  expect(screen.queryByText('Message submitted')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shows the web form only on the approved site and its own version URLs', () => {
  vi.stubEnv('VITE_DEMO_ORIGIN', 'https://demo-example.netlify.app');
  vi.stubEnv('VITE_CONTACT_PROVIDER', 'netlify');
  expect(acceptsMessages('https://demo-example.netlify.app')).toBe(true);
  const deploy = '0123456789abcdef01234567--demo-example.netlify.app';
  expect(acceptsMessages('https://' + deploy)).toBe(true);
  for (const url of ['http://' + deploy, 'https://' + deploy + '.example.org',
    'https://other.netlify.app', 'http://127.0.0.1:4173', 'https://demo-example.netlify.app:8080']) {
    expect(acceptsMessages(url)).toBe(false);
  }
  vi.stubEnv('VITE_CONTACT_PROVIDER', '');
  expect(acceptsMessages('https://demo-example.netlify.app')).toBe(false);
});

it('offers a direct online link from the local preview without sending the draft', () => {
  vi.stubEnv('VITE_DEMO_ORIGIN', 'https://demo-example.netlify.app');
  openPage();
  const link = screen.getByText(/Open the online contact form/);
  expect(link.getAttribute('href')).toBe('https://demo-example.netlify.app/#contact');
  expect(screen.getByText('Open email draft')).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
});

import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Mail, Send } from 'lucide-react';

export const supportEmail = 'katiejobgo666@gmail.com';
const formName = 'kandy-contact';

export function ContactBox({ online, publicUrl, showPrivacy }) {
  const [message, setMessage] = useState('');
  const [state, setState] = useState('idle');
  const sending = state === 'sending';
  const draft = 'mailto:' + supportEmail + '?subject=Kandy%20Pulse%20feedback&body=' + encodeURIComponent(message);

  async function submit(event) {
    event.preventDefault();
    if (!online || sending || state === 'accepted') return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get('email')).trim();
    const body = message.trim();
    if (!email || !body || !form.reportValidity()) {
      setState('invalid');
      return;
    }
    setState('sending');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      // Netlify registers contact.html during deployment. Post to the root
      // to avoid redirecting the POST when the host removes .html suffixes.
      const response = await fetch(form.getAttribute('action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          'form-name': formName, 'bot-field': String(data.get('bot-field') || ''), email, message: body,
        }),
        signal: controller.signal,
        redirect: 'error',
        credentials: 'same-origin',
      });
      if ([401, 403].includes(response.status)) {
        setState('restricted');
        return;
      }
      if (!response.ok || response.redirected) throw new Error('Submission failed');
      form.reset();
      setMessage('');
      setState('accepted');
    } catch {
      setState('error');
    } finally {
      clearTimeout(timeout);
    }
  }

  return (
    <section className="desk-contact" id="contact" aria-labelledby="contact-title">
      <div>
        <span className="contact-icon"><Mail aria-hidden="true" size={22} /></span>
        <h2 id="contact-title">Contact Katie</h2>
        <p>Have a question about a score or a suggestion for Kandy Pulse? Send me a note.</p>
        <a href={'mailto:' + supportEmail}>{supportEmail}</a>
      </div>
      {state === 'accepted' ? (
        <div className="contact-confirmation" role="status">
          <CheckCircle2 size={26} aria-hidden="true" />
          <h3>Message submitted</h3>
          <p>Thanks for reaching out. The form service accepted your message for forwarding to Katie.</p>
          <button className="desk-text" onClick={() => setState('idle')}>Write another message</button>
        </div>
      ) : (
        <form name={formName} aria-label="Contact Katie" onSubmit={submit} method="post" action="/">
          {online && <>
            <input type="hidden" name="form-name" value={formName} />
            <input hidden name="bot-field" tabIndex={-1} autoComplete="off" />
            <label>Your email
              <input name="email" type="email" autoComplete="email" maxLength={254}
                placeholder="you@example.com" required disabled={sending} />
            </label>
          </>}
          {!online && publicUrl && (
            <p className="contact-preview">
              <a href={publicUrl + '#contact'} target="_blank" rel="noopener noreferrer">
                Open the online contact form <ArrowUpRight size={15} />
              </a>
              {' '}Copy any draft first. It stays on this page.
            </p>
          )}
          <label>Message
            <textarea name="message" rows={4} required maxLength={1500} disabled={sending}
              placeholder="What would you like to ask?" aria-describedby="contact-help"
              value={message} onChange={(event) => setMessage(event.target.value)} />
          </label>
          <p id="contact-help">
            {online ? 'Netlify stores your email and message and can forward them to Katie’s Gmail for a reply.'
              : 'Preview mode. To send by email, open the draft and press Send in your email app.'}
            {' '}Please omit account details and passwords.{' '}
            <button className="desk-text" type="button" onClick={showPrivacy}>Privacy details</button>
          </p>
          {state === 'invalid' && <p role="alert">Enter a reply address and a message with some text.</p>}
          {state === 'restricted' && (
            <p role="alert">The site blocked this request. Copy your draft before reopening the site in an authorized browser, or use the email link above.</p>
          )}
          {state === 'error' && <p role="alert">Submission could not be confirmed. Your draft is still here. Retry or use the email link.</p>}
          {online ? (
            <button className="desk-action" type="submit" disabled={sending}>
              <Send size={16} /> {sending ? 'Submitting…' : 'Send message'}
            </button>
          ) : (
            <a className="desk-action" href={draft}>Open email draft <ArrowUpRight size={17} /></a>
          )}
        </form>
      )}
    </section>
  );
}

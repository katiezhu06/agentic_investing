import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app.jsx';
import './styles.css';

if (import.meta.env.MODE === 'demo') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    window.deskInstallPrompt = event;
  }, { once: true });
}

const Root = import.meta.env.MODE === 'demo' ? lazy(() => import('./PublicDesk.jsx')) : App;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={<p role="status">Opening Kandy Pulse…</p>}>
        <Root />
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);

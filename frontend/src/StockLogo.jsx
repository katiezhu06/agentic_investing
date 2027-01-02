import { useState } from 'react';

// The neighboring ticker identifies the image. A failed icon must never hide it.
export default function StockLogo({ symbol }) {
  const [failedSymbol, setFailedSymbol] = useState(null);
  if (!symbol || symbol.endsWith('-X')) return null;
  return (
    <span className="stock-logo" aria-hidden="true">
      {failedSymbol === symbol ? symbol[0] : (
        <img src={`/logos/${symbol}.png`} alt="" loading="lazy" width="32" height="32"
          onError={() => setFailedSymbol(symbol)} />
      )}
    </span>
  );
}

// Keep the local, private dashboard's original ticker initials.
export function TickerIcon({ symbol }) {
  return import.meta.env.MODE === 'demo'
    ? <StockLogo symbol={symbol} />
    : <span className="ticker-icon" aria-hidden="true">{symbol.slice(0, 1)}</span>;
}

const eastern = 'America/New_York';
const sessionFull = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric',
});
const sessionShort = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric',
});
const marketTimestamp = new Intl.DateTimeFormat('en-US', {
  timeZone: eastern, month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

export function numberOf(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function number(value, options = {}) {
  if (numberOf(value) === null) return 'Unavailable';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 8, ...options }).format(value);
}

export function money(value, currency, options = {}) {
  if (numberOf(value) === null || !currency) return 'Unavailable';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...options,
    }).format(value);
  } catch {
    return 'Unavailable';
  }
}

export function sessionDate(value, short = false) {
  const instant = /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return Number.isFinite(instant) ? (short ? sessionShort : sessionFull).format(instant) : 'Date unavailable';
}

export function timestamp(value) {
  const instant = Date.parse(value);
  return Number.isFinite(instant) ? marketTimestamp.format(instant) : 'Timestamp unavailable';
}

export function humanize(value) {
  const words = String(value).replace(/[_-]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function elapsedSnapshotChange(first, last) {
  const delta = last.value - first.value;
  // Avoid binary floating-point artifacts for ordinary decimal currency changes.
  const precision = Math.max(decimalPlaces(first.total_value), decimalPlaces(last.total_value));
  const amount = Number.isFinite(delta) ? Number(delta.toFixed(Math.min(precision, 12))) : null;
  return {
    amount,
    ratio: amount !== null && first.value !== 0 ? amount / first.value : null,
  };
}

function decimalPlaces(value) {
  const match = String(value).match(/^[+-]?\d*(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  return match ? Math.max(0, (match[1]?.length ?? 0) - Number(match[2] ?? 0)) : 0;
}

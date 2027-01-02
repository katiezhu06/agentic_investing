// Limits are stored in basis points (25% = 2500). Money stays in integer cents.
export const defaultFitLimits = Object.freeze({ stockBps: 2500, sectorBps: 3500 });
const bpsScale = 10_000;
const validPrice = value => Number.isSafeInteger(value) && value > 0;
const validSector = value => typeof value === 'string' && value.trim().length > 0;

export function validFitLimits(limits) {
  return ['stockBps', 'sectorBps'].every(key =>
    Number.isInteger(limits?.[key]) && limits[key] >= 0 && limits[key] <= bpsScale);
}

// Use exact integer comparisons, including at the boundary, even for large accounts.
export function withinLimit(value, equity, limitBps) {
  return BigInt(value) * BigInt(bpsScale) <= BigInt(equity) * BigInt(limitBps);
}

export function exposure(positions, cashCents, quotes, sectors) {
  const stockValues = new Map();
  const sectorValues = new Map();
  let equityCents = cashCents;
  for (const [symbol, shares] of Object.entries(positions)) {
    const price = quotes[symbol];
    const sector = sectors[symbol];
    if (!validPrice(price) || !validSector(sector)) return null;
    const value = shares * price;
    equityCents += value;
    if (!Number.isSafeInteger(equityCents)) return null;
    stockValues.set(symbol, value);
    sectorValues.set(sector, (sectorValues.get(sector) ?? 0) + value);
  }
  return equityCents > 0 ? { equityCents, stockValues, sectorValues } : null;
}

export function evaluateFit({ positions, cashCents, quotes, sectors, limits, symbol, budgetCents }) {
  const sector = sectors[symbol];
  if (!validSector(sector)) return { status: 'unavailable', reason: `Missing sector for ${symbol}.` };
  const price = quotes[symbol];
  if (!validPrice(price)) return { status: 'unavailable', reason: `Missing valid price for ${symbol}.` };
  const current = exposure(positions, cashCents, quotes, sectors);
  if (!current) return { status: 'unavailable', reason: 'Missing sector or valid valuation for existing holdings.' };
  const shares = Math.floor(budgetCents / price);
  if (!shares) return { status: 'unaffordable', reason: 'Budget below one share.' };
  const value = shares * price;
  const stockValue = (current.stockValues.get(symbol) ?? 0) + value;
  const sectorValue = (current.sectorValues.get(sector) ?? 0) + value;
  const { equityCents } = current;
  const stockPass = withinLimit(stockValue, equityCents, limits.stockBps);
  const sectorPass = withinLimit(sectorValue, equityCents, limits.sectorBps);
  const failures = [
    !stockPass && `Stock exposure exceeds the ${limits.stockBps / 100}% limit.`,
    !sectorPass && `${sector} exposure exceeds the ${limits.sectorBps / 100}% sector limit.`,
  ].filter(Boolean);
  return {
    status: stockPass && sectorPass ? 'pass' : 'blocked',
    score: 10 * (Number(stockPass) + Number(sectorPass)),
    shares, value, stockValue, sectorValue, sector, equityCents, limits,
    reason: failures.join(' '),
  };
}

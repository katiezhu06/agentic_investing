import { catalog } from './catalog.js';

// Keep the original simulation inputs stable for previously saved games.
// Symbol, company, sector, starting close in cents, fundamentals, technicals,
// optional news, and a trend path. Four symbols reproduce the Step 01 prices.
const rows = [
  ['NOVA-X', 'Nova Circuit', 'Technology', 20000, 23, 13, 10, 'rise'],
  ['ARC-X', 'Arc Systems', 'Technology', 10000, 20, 14, null, 'turn'],
  ['CHIP-X', 'Chip Harbor', 'Technology', 13440, 25, 17, 14, 'recover'],
  ['BYTE-X', 'Byte Grove', 'Technology', 6525, 22, 14, 17, 'range'],
  ['KITE-X', 'Kite Compute', 'Technology', 11250, 19, 18, 12, 'fall'],

  ['LUMA-X', 'Luma Energy', 'Energy', 5000, 18, 12, null, 'range'],
  ['WELL-X', 'Wellstone Oil', 'Energy', 7125, 23, 15, 8, 'turn'],
  ['SOLR-X', 'Solar Ferry', 'Energy', 3620, 21, 16, 11, 'recover'],
  ['TIDE-X', 'Tide Turbines', 'Energy', 9350, 26, 16, 19, 'dip'],
  ['BASN-X', 'Basin Fuels', 'Energy', 12990, 24, 13, null, 'rise'],

  ['VALE-X', 'Vale Robotics', 'Industrials', 8000, 19, 10, null, 'rise'],
  ['MESA-X', 'Mesa Works', 'Industrials', 6250, 24, 15, 12, 'range'],
  ['RAIL-X', 'Rail Finch', 'Industrials', 12125, 21, 14, 13, 'rise'],
  ['PORT-X', 'Port Crane', 'Industrials', 4800, 18, 16, 7, 'recover'],
  ['LIFT-X', 'Lift Motors', 'Industrials', 16840, 25, 17, 14, 'turn'],

  ['ORBI-X', 'Orbit Materials', 'Materials', 4400, 17, 15, 5, 'fall'],
  ['ORE-X', 'Ore Valley', 'Materials', 5745, 24, 14, 8, 'rise'],
  ['PINE-X', 'Pine Pulp', 'Materials', 9320, 20, 18, null, 'range'],
  ['MELT-X', 'Melt Alloy', 'Materials', 11800, 22, 16, 14, 'dip'],
  ['CLAY-X', 'Clay Stone', 'Materials', 2650, 27, 13, 11, 'recover'],

  ['COVE-X', 'Cove Bank', 'Financials', 10725, 24, 15, null, 'turn'],
  ['MINT-X', 'Mint Ledger', 'Financials', 7620, 22, 17, 18, 'rise'],
  ['BOND-X', 'Bond Quay', 'Financials', 3490, 21, 12, 11, 'range'],
  ['ELM-X', 'Elm Assurance', 'Financials', 15950, 25, 14, 14, 'recover'],
  ['FUND-X', 'Fund Ridge', 'Financials', 8540, 19, 13, 9, 'fall'],

  ['HEAL-X', 'Heal Harbor', 'Health Care', 12350, 26, 15, 10, 'rise'],
  ['GENE-X', 'Gene Bloom', 'Health Care', 3180, 16, 16, 18, 'recover'],
  ['LAB-X', 'Lab Spring', 'Health Care', 6480, 21, 14, null, 'dip'],
  ['CARE-X', 'Care Pines', 'Health Care', 9345, 24, 13, 6, 'range'],
  ['VITA-X', 'Vita Imaging', 'Health Care', 18420, 25, 17, 15, 'turn'],

  ['OAT-X', 'Oat Fields', 'Consumer Staples', 4210, 24, 15, 13, 'range'],
  ['PURE-X', 'Pure Orchard', 'Consumer Staples', 8330, 23, 16, null, 'rise'],
  ['GRAIN-X', 'Grain Harbor', 'Consumer Staples', 5900, 20, 14, 12, 'recover'],
  ['SOAP-X', 'Soap Meadow', 'Consumer Staples', 10780, 22, 17, 8, 'fall'],
  ['LEAF-X', 'Leaf Pantry', 'Consumer Staples', 13625, 25, 14, 17, 'turn'],

  ['TRIP-X', 'Trip Lantern', 'Consumer Discretionary', 6200, 20, 18, 17, 'turn'],
  ['WEAR-X', 'Wear Studio', 'Consumer Discretionary', 4750, 21, 15, 9, 'dip'],
  ['SHOE-X', 'Shoe Lane', 'Consumer Discretionary', 9215, 23, 14, 14, 'recover'],
  ['DINE-X', 'Dine Terrace', 'Consumer Discretionary', 13650, 22, 15, null, 'rise'],
  ['RIDE-X', 'Ride Peak', 'Consumer Discretionary', 18600, 19, 12, 4, 'fall'],

  ['WATT-X', 'Watt Valley', 'Utilities', 5650, 24, 14, 9, 'rise'],
  ['FLOW-X', 'Flow Water', 'Utilities', 7290, 21, 13, null, 'range'],
  ['VOLT-X', 'Volt District', 'Utilities', 10220, 23, 16, 13, 'turn'],
  ['HYDR-X', 'Hydro Bend', 'Utilities', 3840, 18, 15, 10, 'recover'],
  ['GRID-X', 'Grid Hill', 'Utilities', 11995, 25, 14, 6, 'dip'],

  ['BEAM-X', 'Beam Wireless', 'Communication Services', 3410, 21, 17, 15, 'rise'],
  ['WAVE-X', 'Wave Media', 'Communication Services', 6620, 24, 16, 19, 'turn'],
  ['ECHO-X', 'Echo Stream', 'Communication Services', 9980, 20, 13, null, 'range'],
  ['CAST-X', 'Cast Network', 'Communication Services', 14210, 23, 14, 8, 'recover'],
  ['DIAL-X', 'Dial Signal', 'Communication Services', 2240, 22, 15, 11, 'fall'],
];

const legacyVersion = 'fictional-50-v1';
export const dataVersion = 'catalog-200-v1';
export const calendar = [
  '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24',
  '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02',
  '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09',
  '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16',
  '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
];
export const sessionDates = calendar.slice(20);

// Daily changes from the starting price in basis points, including five settlements.
const paths = {
  rise: [0, 240, 340, 190, 460, 510],
  turn: [0, -260, -430, -650, -520, -320],
  range: [0, 50, -80, 130, -90, 40],
  recover: [0, 180, 470, 650, 520, 710],
  fall: [0, -220, -490, -320, -580, -610],
  dip: [0, 190, 380, 140, 290, 470],
};
const marketPoints = [7, 8, 6, 9, 7, 8];
const firstSession = {
  'NOVA-X': [20000, 21000], 'ARC-X': [10000, 9500],
  'LUMA-X': [5000, 5000], 'VALE-X': [8000, 8400],
};

function makeStock([symbol, name, sector, start, fundamental, technical, news, path], index, opening) {
  const bars = {};
  const quote = points => Math.round(start * (10000 + points) / 10000);
  const slope = { rise: 24, turn: 15, range: 0, recover: -18, fall: -25, dip: -12 }[path];
  for (const [i, date] of calendar.slice(0, 20).entries()) {
    const closeCents = quote((i - 20) * slope + ((index + i) % 5 - 2) * 8);
    bars[date] = { openCents: closeCents, closeCents };
  }
  let previous = start;
  for (const [day, date] of sessionDates.entries()) {
    const gap = ((index * 7 + day * 3) % 11 - 5) * 8;
    const open = Math.round(previous * (10000 + gap) / 10000);
    const [openCents, closeCents] = (day === 1 && opening)
      || [open, quote(paths[path][day] + (day ? (index % 7 - 3) * day * 9 : 0))];
    // Simulated component scores follow the dashboard schema and use today's inputs only.
    const trend = Math.max(0, Math.min(20, technical + Math.sign(closeCents - previous) * 2));
    const market = marketPoints[day];
    const base = fundamental + trend + market;
    bars[date] = {
      openCents, closeCents,
      score: {
        symbol, asOf: date, base_score: base,
        fundamental: { fundamental_score: fundamental }, technical: { technical_score: trend },
        market: { market_score: market }, news: { news_score: news },
        total_score: news == null ? base : base + news, max_score: news == null ? 60 : 80,
      },
    };
    previous = closeCents;
  }
  return { symbol, name, sector, bars };
}

// Keep the sample ledger and teaching examples reproducible. Other companies
// cycle through the same fictional scenarios with distinct price variations.
const examples = {
  AAPL: 'NOVA-X',
  MSFT: 'ARC-X',
  NVDA: 'CHIP-X',
  AMD: 'BYTE-X',
  AVGO: 'KITE-X',
  XOM: 'LUMA-X',
  CVX: 'SOLR-X',
  COP: 'TIDE-X',
  CAT: 'VALE-X',
  GE: 'MESA-X',
  LIN: 'ORBI-X',
  JPM: 'COVE-X',
  V: 'MINT-X',
  JNJ: 'HEAL-X',
};

export const stocks = catalog.map((company, index) => {
  const example = examples[company.symbol];
  const profile = example ? rows.findIndex(row => row[0] === example) : index % rows.length;
  const [, , , start, fundamental, technical, news, path] = rows[profile];
  const opening = example ? firstSession[example] : undefined;
  const price = example ? start : start + index * 23;
  const { bars } = makeStock(
    [company.symbol, company.name, company.sector, price, fundamental, technical, news, path],
    example ? profile : index, opening,
  );
  return { ...company, bars };
});
export const market = { dataVersion, calendar, bySymbol: Object.fromEntries(stocks.map(s => [s.symbol, s])) };

// Rebuild the old fictional market only when a visitor resumes a saved game.
let legacyMarket;
export function marketFor(version) {
  if (version === dataVersion) return market;
  if (version !== legacyVersion) throw new Error('Unknown simulation version');
  if (!legacyMarket) {
    const original = rows.map((row, index) => makeStock(row, index, firstSession[row[0]]));
    legacyMarket = { dataVersion: legacyVersion, calendar, bySymbol: Object.fromEntries(original.map(s => [s.symbol, s])) };
  }
  return legacyMarket;
}

// Map only the visitor's selection into the Step 01 engine. An empty watchlist
// position must be explicitly opted into the trading universe.
export function challengeSetup(cashCents, selections, fitLimits, scenario = market) {
  const holdings = selections.map(({ symbol, shares, buyCandidate }) => {
    const key = typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
    const stock = scenario.bySymbol[key];
    if (!stock) throw new Error('Unknown simulation stock: ' + key);
    return { symbol: key, shares, buyCandidate, sector: stock.sector, closeCents: stock.bars[sessionDates[0]].closeCents };
  });
  return { cashCents, stocks: holdings, dataVersion: scenario.dataVersion, sessionDates, ...(fitLimits !== undefined && { fitLimits }) };
}

// Pass only this settlement record to the engine after both decisions are locked.
export function nextSession(game) {
  const { snapshot, round } = game;
  const date = snapshot.sessionDates[round];
  const { dataVersion } = snapshot;
  const scenario = marketFor(dataVersion);
  if (!date || date !== sessionDates[round]) {
    throw new Error('Unavailable fictional session');
  }
  const openCents = {};
  const closeCents = {};
  for (const symbol of Object.keys(snapshot.closeCents)) {
    const bar = scenario.bySymbol[symbol].bars[date];
    openCents[symbol] = bar.openCents;
    closeCents[symbol] = bar.closeCents;
  }
  return { date, dataVersion, openCents, closeCents };
}

// Hand-authored teaching examples. This module has no access to the local API.
const companies = [
  ['NOVA-X', 'Nova Circuit', 142.25, 45, 23, 15, 10],
  ['ARC-X', 'Arc Systems', 86.5, 80, 20, 14, 10],
  ['LUMA-X', 'Luma Energy', 57.2, 60, 18, 12, 10],
  ['VALE-X', 'Vale Robotics', 102, 30, 19, 10, null],
  ['ORBI-X', 'Orbit Materials', 44, 0],
  ['MESA-X', 'Mesa Works', 62.5, 15],
];
const dates = ['2026-12-16', '2026-12-18', '2026-12-21'];
export const sampleDate = dates.at(-1);
const stamp = (date) => date + 'T17:45:00Z';

function sampleScore([symbol, , , , fundamental, technical, market], index) {
  const first = symbol === 'NOVA-X';
  const trend = first ? [9, 12, 15][index] : technical;
  const base = market == null ? null : fundamental + trend + market;
  const news = first ? { news_score: 10, headlines: ['Nova Circuit announces a simulated factory update'] }
    : { news_score: null, reason: 'No matching articles in this example.' };
  const previous = index && base != null ? (first ? base - 3 : base) : null;
  return {
    symbol, base_score: base, news, partial: market == null || news.news_score == null,
    total_score: fundamental + trend + (market ?? 0) + (news.news_score ?? 0),
    max_score: 50 + (market == null ? 0 : 10) + (news.news_score == null ? 0 : 20),
    fundamental: { fundamental_score: fundamental }, technical: { technical_score: trend },
    market: market == null ? null : { market_score: market },
    summary: first && index ? 'Technical points rose by 3. Fundamental and market points stayed the same.' : null,
    comparison: previous == null ? null : {
      run_id: index, session_date: dates[index - 1], base_score: previous, change: base - previous,
      components: { fundamental: 0, technical: trend - (previous - fundamental - market), market: 0 },
    },
    suggestion: {
      label: base == null ? 'Insufficient data' : 'Sample',
      reason: base == null ? 'Market inputs are missing for this example.'
        : 'These points illustrate a scoring rule. News is separate. The score is not a forecast or a probability of a gain.',
    },
  };
}

const runs = dates.map((date, index) => ({
  id: index + 1, session_date: date, status: 'success', trigger_source: 'simulation',
  started_at: stamp(date), finished_at: date + 'T17:45:22Z',
  symbols: companies.slice(0, 5).map(([symbol]) => symbol), scored_count: 4,
  scores: companies.slice(0, 4).map((company) => sampleScore(company, index)),
  skipped: { 'ORBI-X': 'Earnings per share unavailable in this sample.' },
  market_snapshot: { market_score: 10 },
})).reverse();

const rows = companies.map(([symbol, name, price, shares], i) => ({
  symbol, name, price, shares, quote_time: stamp(sampleDate), in_run: i < 5,
  base: runs[0].scores[i]?.base_score, change: runs[0].scores[i]?.comparison?.change,
  held: shares > 0, watched: i < 5, scored: i < 4,
}));

// A fixed synthetic series with a common endpoint for the two portfolio views.
export const samples = Array.from({ length: 90 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 11, 21 - (89 - i))).toISOString().slice(0, 10);
  return { session_date: date, captured_at: stamp(date), currency: 'USD',
    total_value: Math.round((21240 + i * 38 + 381 * Math.sin(i / 4) + 169 * Math.cos(i / 1.35)
      + 95 * Math.sin(i * 2.7)) * 100) / 100 };
}).filter(({ session_date }) => ![0, 6].includes(new Date(session_date).getUTCDay())
  && session_date !== '2026-11-26');
export const overview = {
  portfolio: { total_value: samples.at(-1).total_value, currency: 'USD' },
  rows, history: samples, warnings: [], as_of: stamp(sampleDate),
  session_date: sampleDate, analysis_status: 'success',
};

export function sampleResponse(path) {
  if (path === '/api/dashboard') return overview;
  if (path === '/api/analysis/today') return { session_date: sampleDate, run: runs[0] };
  if (path.startsWith('/api/runs?')) {
    const params = new URLSearchParams(path.split('?')[1]);
    const query = (params.get('q') || '').trim().toUpperCase();
    return { runs: runs.filter((run) =>
      Date.parse(sampleDate) - Date.parse(run.session_date) < Number(params.get('days')) * 86400000 &&
      [run.session_date, ...run.symbols].some((field) => field.includes(query))) };
  }
  const detail = runs.find((run) => path === '/api/runs/' + run.id);
  if (!detail) throw new Error('This sample is unavailable. Return to Run history to choose another example.');
  return detail;
}

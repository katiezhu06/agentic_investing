// Run locally with Node. Each example is an independent fictional portfolio.
import { startChallenge } from './engine.js';
import { decidePulse } from './decision.js';
import { challengeSetup, market, stocks } from './market.js';

console.log('Pulse · rules-based agent · fictional stocks · $4,000 simulated cash');
const requested = process.argv.slice(2);
if (requested[0] === '--list') {
  console.table(stocks.map(({ symbol, name, sector }) => ({ symbol, name, sector })));
} else {
  const portfolios = requested.length ? [requested] : [
    ['HEAL-X'], ['TIDE-X:0'], ['CHIP-X'], ['NOVA-X:10', 'ARC-X:20', 'LUMA-X:40'],
  ];
  for (const portfolio of portfolios) {
    const selections = portfolio.map(item => {
      const [symbol, quantity = '1'] = item.split(':');
      const shares = Number(quantity);
      return { symbol, shares, buyCandidate: shares === 0 };
    });
    const game = startChallenge(challengeSetup(400_000, selections));
    const { action, reason, candidates } = decidePulse(game, market);
    const label = [action.type.toUpperCase(), action.symbol].filter(Boolean).join(' ');
    console.log('\n' + portfolio.join(', ') + ' → ' + label);
    console.log(reason);
    if (portfolio.length > 1) {
      for (const row of candidates) console.log('  ' + row.symbol + ' · ' + row.reason);
    }
  }
}

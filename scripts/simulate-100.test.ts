import { describe, expect, it } from 'vitest';
import { BLOCK_SIZES, newGame } from '../src/sim/block';
import { endMonth } from '../src/sim/economy';
import { eligibleRooms, initialRent, offerLease } from '../src/sim/tenants';

interface Outcome {
  size: number;
  lost: boolean;
  month: number;
}

function simulate(seed: number, size: number): Outcome {
  let state = newGame(size, seed);
  while (!state.lost && state.month < 120) {
    for (const applicant of state.applicants) {
      const room = eligibleRooms(state, applicant.tenant)[0];
      if (!room) continue;
      const result = offerLease(state, applicant.id, room, initialRent(applicant.tenant));
      if (result.ok) state = result.state;
    }
    state = endMonth(state).state;
  }
  return { size, lost: state.lost, month: state.month };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

describe('100-game economy sample', () => {
  it('reports how often and how quickly games go broke', () => {
    const games = Array.from({ length: 100 }, (_, index) => simulate(index + 1, BLOCK_SIZES[index % BLOCK_SIZES.length]));
    const bankrupt = games.filter((game) => game.lost);
    const summary = {
      games: games.length,
      bankrupt: bankrupt.length,
      bankruptPercent: Math.round(bankrupt.length / games.length * 100),
      averageMonthToBankruptcy: bankrupt.length
        ? Math.round(bankrupt.reduce((sum, game) => sum + game.month, 0) / bankrupt.length * 10) / 10
        : null,
      medianMonthToBankruptcy: bankrupt.length ? median(bankrupt.map((game) => game.month)) : null,
      survivorsAtMonth120: games.filter((game) => !game.lost).length,
      byBlockSize: Object.fromEntries(BLOCK_SIZES.map((size) => {
        const subset = games.filter((game) => game.size === size);
        const losses = subset.filter((game) => game.lost);
        return [size, { games: subset.length, bankrupt: losses.length, survivors: subset.length - losses.length }];
      })),
      policy: 'Accept first eligible applicants at target rent; do not build new rooms.',
    };
    console.log('\n100-game economy sample:', JSON.stringify(summary, null, 2));
    expect(games).toHaveLength(100);
  });
});

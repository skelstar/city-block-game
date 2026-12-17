import { describe, expect, it } from 'vitest';
import { newGame } from '../src/sim/block';
import { availableMortgage, borrowMortgage, endMonth, monthlyInterest, repayMortgage, roomCost, runningCostPerRoom } from '../src/sim/economy';
import { placeProblem, placeRoom } from '../src/sim/commands';

describe('starting finances', () => {
  it('scales the mortgage with block ring size while keeping starting cash fixed', () => {
    expect(newGame(5).cash).toBe(100_000);
    expect(newGame(5).mortgage).toBe(200_000);
    expect(newGame(7).mortgage).toBe(500_000);
    expect(newGame(8).mortgage).toBe(600_000);
  });

  it('starts with half of the old rooms let', () => {
    const state = newGame(5);
    expect(state.leases).toHaveLength(5);
  });
});

describe('monthly money cycle', () => {
  it('collects rent, charges running costs and mortgage interest, and advances one month', () => {
    const before = newGame(5);
    const result = endMonth(before);
    const rent = before.leases.reduce((sum, lease) => sum + lease.rent, 0);
    const costs = before.rooms.length * runningCostPerRoom;
    const interest = monthlyInterest(before.mortgage);
    expect(result.report).toEqual({
      month: 1, rent, costs, interest, net: rent - costs - interest,
      cash: before.cash + rent - costs - interest, lost: false, applicants: 2, notices: [], movedOut: [],
    });
    expect(before.month).toBe(0);
    expect(before.cash).toBe(100_000);
  });

  it('loses when month end cash falls below the overdraft limit', () => {
    const state = { ...newGame(5), cash: -20_001, leases: [] };
    const result = endMonth(state);
    expect(result.state.lost).toBe(true);
    expect(result.report.lost).toBe(true);
  });

  it('does not lose at exactly the overdraft limit', () => {
    const base = newGame(5);
    const monthlyOutgoings = base.rooms.length * runningCostPerRoom + monthlyInterest(base.mortgage);
    const state = { ...base, cash: -20_000 + monthlyOutgoings, leases: [] };
    expect(endMonth(state).state.lost).toBe(false);
  });

  it('collects rent from any leases present in the state', () => {
    const state = {
      ...newGame(5),
      leases: [{ id: 'lease-1', tenant: 'cafe', x: 0, y: 0, floor: 0, rent: 2300, happiness: 70, lowHappinessMonths: 0, notice: false, reasons: [] }],
    };
    expect(endMonth(state).report.rent).toBe(2300);
  });

  it('repays mortgage principal up to the available cash and balance', () => {
    const state = { ...newGame(5), cash: 5000, mortgage: 3000 };
    expect(repayMortgage(state, 4000)).toMatchObject({ cash: 2000, mortgage: 0 });
    expect(state).toMatchObject({ cash: 5000, mortgage: 3000 });
    expect(repayMortgage(state, 0)).toBe(state);
  });

  it('limits new borrowing to a tunable multiple of monthly rent', () => {
    const state = {
      ...newGame(5), mortgage: 100_000,
      leases: [{ id: 'lease-1', tenant: 'cafe', x: 0, y: 0, floor: 0, rent: 2000, happiness: 70, lowHappinessMonths: 0, notice: false, reasons: [] }],
    };
    expect(availableMortgage(state)).toBe(140_000);
    expect(borrowMortgage(state, 150_000)).toMatchObject({ cash: 240_000, mortgage: 240_000 });
    const noRent = { ...newGame(5), leases: [] };
    expect(borrowMortgage(noRent, 100_000)).toBe(noRent);
  });
});

describe('room costs', () => {
  it('charges for new rooms and refuses to exceed the overdraft limit', () => {
    const state = newGame(5);
    const result = placeRoom(state, { x: 0, y: 1, floor: 0 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.cash).toBe(state.cash - roomCost);
    expect(placeProblem({ ...state, cash: -20_000 }, { x: 0, y: 1, floor: 0 })).toBe('Not enough money for a new room');
  });
});

import { describe, expect, it } from 'vitest';
import { newGame, type GameState, type Lease } from '../src/sim/block';
import { endMonth } from '../src/sim/economy';
import { happinessFor, offerLease, changeRent, eligibleForRoom, generateApplicants } from '../src/sim/tenants';
import { removeProblem } from '../src/sim/commands';

const quietState = (): GameState => {
  const state = newGame(5, 42);
  const neighbourhood = Object.fromEntries(Object.entries(state.neighbourhood).map(([side, frontage]) => [side, {
    ...frontage, street: 'lane', across: 'houses', busStop: false,
  }])) as GameState['neighbourhood'];
  return { ...state, neighbourhood, leases: [], applicants: [{ id: 'app-1', tenant: 'student' }] };
};

const lease = (values: Partial<Lease> & Pick<Lease, 'id' | 'tenant' | 'x' | 'y' | 'floor'>): Lease => ({
  rent: 1400, happiness: 70, lowHappinessMonths: 0, notice: false, reasons: [], ...values,
});

describe('tenant applicants', () => {
  it('generates the same applicants for the same seed and month', () => {
    const state = newGame(5, 42);
    expect(generateApplicants(42, 3, state)).toEqual(generateApplicants(42, 3, state));
    expect(newGame(5, 42).applicants).toEqual(state.applicants);
    expect(state.applicants).toHaveLength(2);
  });

  it('starts with a repeatable half-let old row', () => {
    const one = newGame(7, 42);
    expect(one.leases).toHaveLength(7);
    expect(one.leases).toEqual(newGame(7, 42).leases);
    expect(one.leases.every((lease) => one.rooms.some((room) => room.x === lease.x && room.y === lease.y && room.floor === lease.floor))).toBe(true);
  });

  it('offers rooms only to tenants who can use that floor', () => {
    const state = quietState();
    expect(eligibleForRoom(state, 'family', { x: 0, y: 0, floor: 0 })).toBe(false);
    expect(eligibleForRoom(state, 'family', { x: 0, y: 0, floor: 1 })).toBe(true);
    expect(eligibleForRoom(state, 'cafe', { x: 0, y: 0, floor: 1 })).toBe(false);
  });

  it('accepts a valid applicant and rent, then removes that applicant', () => {
    const state = quietState();
    const result = offerLease(state, 'app-1', { x: 0, y: 0, floor: 0 }, 1200);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.leases).toMatchObject([{ tenant: 'student', rent: 1200, happiness: 70 }]);
    expect(result.state.applicants).toEqual([]);
    expect(state.leases).toEqual([]);
  });

  it('does not allow a rented room to be removed', () => {
    const state = quietState();
    const result = offerLease(state, 'app-1', { x: 0, y: 0, floor: 0 }, 1200);
    if (!result.ok) throw new Error(result.reason);
    expect(removeProblem(result.state, { x: 0, y: 0, floor: 0 })).toBe('A tenant still rents this room');
  });

  it('rejects an invalid rent and a room that already has a tenant', () => {
    const state = quietState();
    expect(offerLease(state, 'app-1', { x: 0, y: 0, floor: 0 }, 500).ok).toBe(false);
    const occupied = { ...state, leases: [lease({ id: 'existing', tenant: 'student', x: 0, y: 0, floor: 0 })] };
    expect(offerLease(occupied, 'app-1', { x: 0, y: 0, floor: 0 }, 1200).ok).toBe(false);
  });

  it('changes rent within the tenant type range and recalculates happiness', () => {
    const state = { ...quietState(), leases: [lease({ id: 'existing', tenant: 'student', x: 0, y: 0, floor: 0 })] };
    const result = changeRent(state, 'existing', 1900);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.leases[0]).toMatchObject({ rent: 1900, happiness: 66 });
    expect(changeRent(state, 'existing', 3000).ok).toBe(false);
  });
});

describe('tenant happiness', () => {
  it('applies neighbour preferences to rooms sharing a wall', () => {
    const state = {
      ...quietState(),
      leases: [
        lease({ id: 'student', tenant: 'student', x: 0, y: 0, floor: 0 }),
        lease({ id: 'bar', tenant: 'bar', x: 1, y: 0, floor: 0 }),
      ],
    };
    expect(happinessFor(state, state.leases[0]).score).toBe(78);
  });

  it('applies neighbour preferences to rooms above or below', () => {
    const state = {
      ...quietState(),
      leases: [
        lease({ id: 'student', tenant: 'student', x: 0, y: 0, floor: 0 }),
        lease({ id: 'bar', tenant: 'bar', x: 0, y: 0, floor: 1 }),
      ],
    };
    expect(happinessFor(state, state.leases[0]).score).toBe(78);
  });

  it('applies likes and dislikes from the across-street property and its noise', () => {
    const state = quietState();
    const frontage = { street: 'main', name: 'High Street', across: 'pub', busStop: false } as const;
    const withPub = { ...state, neighbourhood: { ...state.neighbourhood, north: frontage } };
    const score = happinessFor(withPub, lease({ id: 'student', tenant: 'student', x: 2, y: 0, floor: 0 })).score;
    expect(score).toBe(76);
  });

  it('gives notice after two unhappy months, then moves the tenant out next month', () => {
    const state = quietState();
    const bad = { street: 'main', name: 'North Road', across: 'pub', busStop: false } as const;
    const badState: GameState = {
      ...state,
      neighbourhood: { ...state.neighbourhood, north: bad, west: { ...bad, name: 'West Road' } },
      leases: [lease({ id: 'family', tenant: 'family', x: 0, y: 0, floor: 1, rent: 1800 })],
      applicants: [],
    };
    const first = endMonth(badState).state;
    expect(first.leases[0].lowHappinessMonths).toBe(1);
    const second = endMonth(first);
    expect(second.state.leases[0].notice).toBe(true);
    expect(second.report.notices).toEqual(['Family']);
    const third = endMonth(second.state);
    expect(third.state.leases).toEqual([]);
    expect(third.report.movedOut).toEqual(['Family']);
  });
});

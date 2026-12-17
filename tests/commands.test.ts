import { describe, expect, it } from 'vitest';
import { BLOCK_SIZES, DEFAULT_SIZE, FLOORS, isCourtyard, isGateway, layoutFor, newGame, roomAt, type GameState } from '../src/sim/block';

import { nextFloor, placeProblem, placeRoom, removeRoom, type Result } from '../src/sim/commands';

const cellsOf = (size: number) => Array.from({ length: size * size }, (_, i) => ({ x: i % size, y: Math.floor(i / size) }));
const empty = (size = 5): GameState => ({ ...newGame(size), rooms: [], leases: [], applicants: [] });

function ok(result: Result): GameState {
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

describe('the block', () => {
  it('is 5 × 5 by default, with 7 × 7 and 8 × 8 to choose from', () => {
    expect(DEFAULT_SIZE).toBe(5);
    expect(BLOCK_SIZES).toEqual([5, 7, 8]);
    expect(() => layoutFor(6)).toThrow();
  });

  it.each([
    // size, courtyard cells, ring cells, gateway cells, old rooms
    [5, 9, 16, [{ x: 2, y: 4 }], 10],
    [7, 9, 40, [{ x: 3, y: 5 }, { x: 3, y: 6 }], 14],
    [8, 16, 48, [{ x: 3, y: 6 }, { x: 4, y: 6 }, { x: 3, y: 7 }, { x: 4, y: 7 }], 16],
  ])('a %i × %i block has its courtyard, ring, gateway and old row', (size, yard, ring, gateway, old) => {
    const { layout, rooms } = newGame(size);
    const cells = cellsOf(size);
    expect(cells.filter((c) => isCourtyard(layout, c))).toHaveLength(yard);
    expect(cells.filter((c) => !isCourtyard(layout, c))).toHaveLength(ring);
    expect(cells.filter((c) => isGateway(layout, c))).toEqual(gateway);
    expect(rooms).toHaveLength(old);
    expect(rooms.every((r) => r.old && r.y === 0 && r.floor < 2)).toBe(true);
  });
});

describe('placing rooms', () => {
  it('places a room on the ground without changing the old state', () => {
    const before = empty();
    const next = ok(placeRoom(before, { x: 0, y: 0, floor: 0 }));
    expect(next.rooms).toEqual([{ x: 0, y: 0, floor: 0, old: false }]);
    expect(next.layout).toBe(before.layout);
    expect(before.rooms).toHaveLength(0);
  });

  it.each([
    ['outside the block', { x: 5, y: 0, floor: 0 }],
    ['below ground', { x: 0, y: 0, floor: -1 }],
    ['in the courtyard', { x: 2, y: 2, floor: 0 }],
    ['on the gateway ground floor', { x: 2, y: 4, floor: 0 }],
    ['with nothing underneath', { x: 0, y: 0, floor: 1 }],
  ])('refuses a room %s', (_, at) => {
    expect(placeRoom(empty(), at).ok).toBe(false);
  });

  it('refuses a room where one already stands', () => {
    expect(placeRoom(newGame(), { x: 0, y: 0, floor: 0 }).ok).toBe(false);
  });

  it('allows four floors and no more', () => {
    let state = { ...empty(), cash: 200_000 };
    for (let floor = 0; floor < FLOORS; floor++) state = ok(placeRoom(state, { x: 0, y: 0, floor }));
    expect(placeProblem(state, { x: 0, y: 0, floor: FLOORS })).toBe('That is as high as you can build');
  });

  it('bridges the gateway on the first upstairs floor, then stacks normally', () => {
    expect(placeProblem(empty(), { x: 2, y: 4, floor: 2 })).not.toBeNull();
    const state = ok(placeRoom(empty(), { x: 2, y: 4, floor: 1 }));
    expect(placeRoom(state, { x: 2, y: 4, floor: 2 }).ok).toBe(true);
  });

  it('uses the chosen size', () => {
    expect(placeRoom(empty(8), { x: 6, y: 0, floor: 0 }).ok).toBe(true);
    expect(placeRoom(empty(8), { x: 3, y: 3, floor: 0 }).ok).toBe(false);
  });
});

describe('removing rooms', () => {
  it('refuses while there is a room above', () => {
    expect(removeRoom({ ...newGame(), leases: [], applicants: [] }, { x: 0, y: 0, floor: 0 })).toEqual({ ok: false, reason: 'Remove the room above first' });
  });

  it('removes the top room', () => {
    const state = ok(removeRoom({ ...newGame(), leases: [], applicants: [] }, { x: 0, y: 0, floor: 1 }));
    expect(roomAt(state, { x: 0, y: 0, floor: 1 })).toBeUndefined();
    expect(state.rooms).toHaveLength(9);
  });

  it('refuses where there is no room', () => {
    expect(removeRoom(empty(), { x: 0, y: 0, floor: 0 }).ok).toBe(false);
  });
});

describe('next floor', () => {
  it('is on top of the column, starting upstairs over the gateway', () => {
    expect(nextFloor(newGame(), { x: 0, y: 0 })).toBe(2);
    expect(nextFloor(empty(), { x: 0, y: 1 })).toBe(0);
    expect(nextFloor(empty(), { x: 2, y: 4 })).toBe(1);
  });
});

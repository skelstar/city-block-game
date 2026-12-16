import { describe, expect, it } from 'vitest';
import { newGame } from '../src/sim/block';
import { placeRoom } from '../src/sim/commands';
import { faceKind, SIDES } from '../src/render/faces';

const [south, east, north, west] = SIDES;

describe('3D wall faces', () => {
  it('knows what each wall of a room looks out on', () => {
    const start = newGame(5);
    const result = placeRoom(start, { x: 0, y: 1, floor: 0 });
    if (!result.ok) throw new Error(result.reason);
    const state = result.state;
    const room = state.rooms.at(-1)!;
    expect(faceKind(state, state, room, west)).toBe('street');
    expect(faceKind(state, state, room, east)).toBe('court');
    expect(faceKind(state, state, room, north)).toBe('hidden');
    expect(faceKind(state, state, room, south)).toBe('inner');
  });

  it('points every wall outward', () => {
    for (const side of SIDES) {
      expect(Math.round(Math.sin(side.angle))).toBe(side.dx);
      expect(Math.round(Math.cos(side.angle))).toBe(side.dy);
    }
  });
});

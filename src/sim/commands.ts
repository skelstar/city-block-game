import { FLOORS, inBlock, isCourtyard, isGateway, roomAt, type Cell, type GameState, type Position } from './block';

export type Result = { ok: true; state: GameState } | { ok: false; reason: string };

/** Why a room cannot go here, or null if it can. */
export function placeProblem(state: GameState, at: Position): string | null {
  const { layout } = state;
  if (!inBlock(layout, at) || at.floor < 0) return 'Outside the block';
  if (isCourtyard(layout, at)) return 'The courtyard stays open';
  if (at.floor >= FLOORS) return 'That is as high as you can build';
  if (isGateway(layout, at) && at.floor === 0) return 'The gateway stays open';
  if (roomAt(state, at)) return 'There is already a room there';
  // The bridge over the gateway is the one place that needs nothing underneath.
  const bridge = isGateway(layout, at) && at.floor === 1;
  if (at.floor > 0 && !bridge && !roomAt(state, { ...at, floor: at.floor - 1 })) {
    return 'A room needs a room or the ground under it';
  }
  return null;
}

export function removeProblem(state: GameState, at: Position): string | null {
  if (!roomAt(state, at)) return 'There is no room there';
  if (roomAt(state, { ...at, floor: at.floor + 1 })) return 'Remove the room above first';
  return null;
}

export function placeRoom(state: GameState, at: Position): Result {
  const reason = placeProblem(state, at);
  if (reason) return { ok: false, reason };
  const { x, y, floor } = at;
  return { ok: true, state: { ...state, rooms: [...state.rooms, { x, y, floor, old: false }] } };
}

export function removeRoom(state: GameState, at: Position): Result {
  const reason = removeProblem(state, at);
  if (reason) return { ok: false, reason };
  const target = roomAt(state, at);
  return { ok: true, state: { ...state, rooms: state.rooms.filter((r) => r !== target) } };
}

/** The floor the next room in this column would go on. */
export function nextFloor(state: GameState, cell: Cell): number {
  let floor = isGateway(state.layout, cell) ? 1 : 0;
  while (roomAt(state, { ...cell, floor })) floor++;
  return floor;
}

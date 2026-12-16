import { inBlock, isCourtyard, isGateway, roomAt, type GameState, type Room } from '../sim/block';

/** What a wall looks out on: the street, the courtyard, an empty plot, or a neighbouring room. */
export type Face = 'street' | 'court' | 'inner' | 'hidden';

export interface Side {
  dx: number;
  dy: number;
  /** Turn about the vertical axis that points a wall's front (+z) this way. */
  angle: number;
}

/** South, east, north and west; grid y runs south along the 3D z axis. */
export const SIDES: readonly Side[] = [
  { dx: 0, dy: 1, angle: 0 },
  { dx: 1, dy: 0, angle: Math.PI / 2 },
  { dx: 0, dy: -1, angle: Math.PI },
  { dx: -1, dy: 0, angle: -Math.PI / 2 },
];

export function faceKind(state: GameState, shown: Pick<GameState, 'rooms'>, room: Room, side: Side): Face {
  const next = { x: room.x + side.dx, y: room.y + side.dy };
  if (!inBlock(state.layout, next)) return 'street';
  if (roomAt(shown, { ...next, floor: room.floor })) return 'hidden';
  if (isCourtyard(state.layout, next) || (room.floor === 0 && isGateway(state.layout, next))) return 'court';
  return 'inner';
}

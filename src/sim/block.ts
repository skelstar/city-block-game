import config from '../data/block.json';
import economy from '../data/economy.json';
import { generateNeighbourhood, type Neighbourhood } from './neighbourhood';
import { createStartingLeases, generateApplicants } from './tenants';

export type Side = 'north' | 'south' | 'east' | 'west';

export interface Cell {
  x: number;
  y: number;
}

export interface Position extends Cell {
  floor: number; // 0 is the ground floor
}

export interface Room extends Position {
  old: boolean;
}

export interface Lease extends Position {
  id: string;
  tenant: string;
  rent: number;
  happiness: number;
  lowHappinessMonths: number;
  notice: boolean;
  reasons: readonly string[];
}

export interface Applicant {
  id: string;
  tenant: string;
}

/** The shape of the block, chosen when a game starts. */
export interface Layout {
  size: number;
  courtyard: number;
  gatewayWidth: number;
}

export interface GameState {
  /** Seeds the random generator, so a game can be replayed. */
  seed: number;
  layout: Layout;
  neighbourhood: Neighbourhood;
  rooms: readonly Room[];
  month: number;
  cash: number;
  mortgage: number;
  leases: readonly Lease[];
  applicants: readonly Applicant[];
  lost: boolean;
}

export const FLOORS: number = config.floors;
export const DEFAULT_SIZE: number = config.defaultSize;
export const BLOCK_SIZES: number[] = Object.keys(config.layouts).map(Number).sort((a, b) => a - b);

export function layoutFor(size: number): Layout {
  const preset = (config.layouts as Record<string, Omit<Layout, 'size'>>)[String(size)];
  if (!preset) throw new Error(`There is no ${size} × ${size} block`);
  return { size, ...preset };
}

/** Depth of the ring of rooms around the courtyard. */
export const ringDepth = ({ size, courtyard }: Layout): number => (size - courtyard) / 2;

export const inBlock = ({ size }: Layout, { x, y }: Cell): boolean =>
  x >= 0 && y >= 0 && x < size && y < size;

export function isCourtyard(layout: Layout, { x, y }: Cell): boolean {
  const ring = ringDepth(layout);
  const far = layout.size - ring;
  return x >= ring && y >= ring && x < far && y < far;
}

/** How far a cell is in from the given side, and how far along it. */
function fromSide({ size }: Layout, { x, y }: Cell, side: Side): { depth: number; along: number } {
  switch (side) {
    case 'north': return { depth: y, along: x };
    case 'south': return { depth: size - 1 - y, along: x };
    case 'west': return { depth: x, along: y };
    case 'east': return { depth: size - 1 - x, along: y };
  }
}

export function isGateway(layout: Layout, cell: Cell): boolean {
  if (!inBlock(layout, cell)) return false;
  const { depth, along } = fromSide(layout, cell, config.gatewaySide as Side);
  const start = (layout.size - layout.gatewayWidth) / 2;
  return depth < ringDepth(layout) && along >= start && along < start + layout.gatewayWidth;
}

export const roomAt = (state: Pick<GameState, 'rooms'>, { x, y, floor }: Position): Room | undefined =>
  state.rooms.find((r) => r.x === x && r.y === y && r.floor === floor);

export function newGame(size = DEFAULT_SIZE, seed = 1): GameState {
  const layout = layoutFor(size);
  const rooms: Room[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (fromSide(layout, { x, y }, config.oldRow.side as Side).depth !== 0) continue;
      for (let floor = 0; floor < config.oldRow.floors; floor++) {
        rooms.push({ x, y, floor, old: true });
      }
    }
  }
  const ringCells = size * size - layout.courtyard * layout.courtyard;
  const emptyState: GameState = {
    seed, layout, neighbourhood: generateNeighbourhood(seed, config.gatewaySide as Side), rooms,
    month: 0,
    cash: economy.startingCash,
    mortgage: Math.round(economy.startingMortgageAtEight * ringCells / economy.referenceRingCells),
    leases: [],
    applicants: [],
    lost: false,
  };
  const leases = createStartingLeases(seed, emptyState);
  const state = { ...emptyState, leases };
  return { ...state, applicants: generateApplicants(seed, 0, state) };
}

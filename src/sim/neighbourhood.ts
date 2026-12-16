import config from '../data/neighbourhood.json';
import type { Cell, Layout, Side } from './block';
import { random } from './random';

export type StreetKind = keyof typeof config.streets;
export type UseKind = keyof typeof config.uses;

/** One side of the block: its street, and what stands across it. The player can't change either. */
export interface Frontage {
  street: StreetKind;
  name: string;
  across: UseKind;
  busStop: boolean;
}

export type Neighbourhood = Record<Side, Frontage>;

export const SIDE_ORDER: readonly Side[] = ['north', 'east', 'south', 'west'];

export const streetInfo = (kind: StreetKind) => config.streets[kind];
export const useInfo = (kind: UseKind) => config.uses[kind];

function weighted<K extends string>(rand: () => number, options: Record<K, { weight: number }>, allowed: (k: K) => boolean): K {
  const keys = (Object.keys(options) as K[]).filter(allowed);
  const total = keys.reduce((sum, k) => sum + options[k].weight, 0);
  let roll = rand() * total;
  for (const k of keys) {
    roll -= options[k].weight;
    if (roll < 0) return k;
  }
  return keys[keys.length - 1];
}

export function generateNeighbourhood(seed: number, gatewaySide: Side): Neighbourhood {
  const rand = random(seed);
  const names = new Set<string>();
  const placed = new Set<UseKind>();
  const result = {} as Neighbourhood;
  for (const side of SIDE_ORDER) {
    const street = weighted(rand, config.streets, (k) => side !== gatewaySide || config.gatewayStreets.includes(k));
    const free = config.streets[street].names.filter((n) => !names.has(n));
    const name = free[Math.floor(rand() * free.length)];
    names.add(name);
    const across = weighted(rand, config.uses, (k) => !(config.uses[k].unique && placed.has(k)));
    placed.add(across);
    result[side] = { street, name, across, busStop: false };
  }
  if (rand() < config.busStop.chance) {
    const candidates = SIDE_ORDER.filter((s) => config.streets[result[s].street].buses);
    if (candidates.length) result[candidates[Math.floor(rand() * candidates.length)]].busStop = true;
  }
  return result;
}

/** The streets a cell's outer walls look onto: none in the middle, two at a corner. */
export function streetSides({ size }: Layout, { x, y }: Cell): Side[] {
  const sides: Side[] = [];
  if (y === 0) sides.push('north');
  if (x === size - 1) sides.push('east');
  if (y === size - 1) sides.push('south');
  if (x === 0) sides.push('west');
  return sides;
}

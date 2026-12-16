import { describe, expect, it } from 'vitest';
import config from '../src/data/neighbourhood.json';
import { layoutFor, newGame } from '../src/sim/block';
import { generateNeighbourhood, SIDE_ORDER, streetInfo, streetSides, useInfo } from '../src/sim/neighbourhood';

const seeds = Array.from({ length: 300 }, (_, i) => i * 7919 + 3);

describe('the neighbourhood', () => {
  it('is the same for the same seed', () => {
    expect(generateNeighbourhood(42, 'south')).toEqual(generateNeighbourhood(42, 'south'));
    expect(newGame(5, 42).neighbourhood).toEqual(newGame(5, 42).neighbourhood);
  });

  it('varies between seeds', () => {
    const looks = new Set(seeds.map((s) => JSON.stringify(generateNeighbourhood(s, 'south'))));
    expect(looks.size).toBeGreaterThan(250);
    const across = new Set(seeds.flatMap((s) => SIDE_ORDER.map((side) => generateNeighbourhood(s, 'south')[side].across)));
    expect(across).toEqual(new Set(Object.keys(config.uses)));
  });

  it('never puts a quiet lane on the gateway side', () => {
    for (const seed of seeds) expect(generateNeighbourhood(seed, 'south').south.street).not.toBe('lane');
  });

  it('gives every street its own name, from its kind of street', () => {
    for (const seed of seeds) {
      const hood = generateNeighbourhood(seed, 'south');
      const names = SIDE_ORDER.map((side) => hood[side].name);
      expect(new Set(names).size).toBe(4);
      for (const side of SIDE_ORDER) expect(streetInfo(hood[side].street).names).toContain(hood[side].name);
    }
  });

  it('has at most one park, pub, school or building site', () => {
    for (const seed of seeds) {
      const hood = generateNeighbourhood(seed, 'south');
      const uses = SIDE_ORDER.map((side) => hood[side].across).filter((u) => useInfo(u).unique);
      expect(new Set(uses).size).toBe(uses.length);
    }
  });

  it('has at most one bus stop, and only on a street with buses', () => {
    let withStop = 0;
    for (const seed of seeds) {
      const hood = generateNeighbourhood(seed, 'south');
      const stops = SIDE_ORDER.filter((side) => hood[side].busStop);
      expect(stops.length).toBeLessThanOrEqual(1);
      stops.forEach((side) => expect(streetInfo(hood[side].street).buses).toBe(true));
      withStop += stops.length;
    }
    expect(withStop).toBeGreaterThan(seeds.length * 0.4);
  });
});

describe('street sides', () => {
  const five = layoutFor(5);

  it('gives a corner room two streets and an edge room one', () => {
    expect(streetSides(five, { x: 0, y: 0 })).toEqual(['north', 'west']);
    expect(streetSides(five, { x: 4, y: 4 })).toEqual(['east', 'south']);
    expect(streetSides(five, { x: 2, y: 4 })).toEqual(['south']);
  });

  it('gives inner cells none', () => {
    expect(streetSides(layoutFor(8), { x: 1, y: 1 })).toEqual([]);
  });
});

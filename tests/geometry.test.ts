import { describe, expect, it } from 'vitest';
import { convexHull, overlaps } from '../src/render/geometry';

const square = (x: number, y: number, size = 2) =>
  [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }];

describe('overlaps', () => {
  it('finds overlapping shapes', () => {
    expect(overlaps(square(0, 0), square(1, 1))).toBe(true);
  });

  it('ignores shapes that only touch or lie apart', () => {
    expect(overlaps(square(0, 0), square(2, 0))).toBe(false);
    expect(overlaps(square(0, 0), square(5, 5))).toBe(false);
  });
});

describe('convex hull', () => {
  it('keeps the outside corners and drops the inside points', () => {
    const hull = convexHull([...square(0, 0), { x: 1, y: 1 }, { x: 1, y: 0 }]);
    expect(hull).toHaveLength(4);
    expect(hull).toEqual(expect.arrayContaining(square(0, 0)));
  });
});

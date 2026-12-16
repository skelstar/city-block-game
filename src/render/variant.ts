/** A stable pseudo-random number for a position, so details do not flicker on redraw. */
export const variant = (x: number, y: number, salt = 0): number =>
  Math.abs(Math.imul(x * 73856093 ^ y * 19349663 ^ salt * 83492791, 2654435761) >> 8);

export const pick = <T>(list: readonly T[], n: number): T => list[n % list.length];

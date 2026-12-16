import {
  CanvasTexture, Color, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, Matrix4, Shape, Sprite,
  SpriteMaterial, SRGBColorSpace, Vector2, Vector3,
} from 'three';
import look from '../data/look.json';
import type { Layout, Side } from '../sim/block';
import { SIDE_ORDER, streetInfo, type Frontage, type Neighbourhood, type StreetKind } from '../sim/neighbourhood';
import { H, Parts } from './buildings';
import type { Role } from './materials';
import { pick, variant } from './variant';

const ctx = look.context;

/** Bands outward from the block's edge, in cells: our pavement, the street, their pavement, their lot. */
export const PAVE = 0.6;
export const BAND = 2;
const KERB = 0.4;
const DEPTH = 2.4;

/** Turn about the vertical axis that points a side's local +z outward from the block. */
export const SIDE_ANGLE: Record<Side, number> = { south: 0, east: Math.PI / 2, north: Math.PI, west: -Math.PI / 2 };

/** How far the scenery reaches from the block's centre. */
export const reach = (layout: Layout): number => layout.size / 2 + PAVE + BAND + KERB + DEPTH + 0.2;

/** Distances from the block's centre, along a side's outward axis. */
export function bands(layout: Layout) {
  const half = layout.size / 2;
  const inner = half + PAVE;
  const outer = inner + BAND;
  return { half, inner, outer, lot: outer + KERB, end: reach(layout) };
}

/** Local (x along the side, z outward) to world, for a side. */
export function toWorld(side: Side, x: number, z: number): { x: number; z: number } {
  const a = SIDE_ANGLE[side];
  return { x: x * Math.cos(a) + z * Math.sin(a), z: -x * Math.sin(a) + z * Math.cos(a) };
}

/** Scenery is a little paler than the block, so the eye stays on what the player builds. */
const mute = (hex: string): string => `#${new Color(hex).lerp(new Color(ctx.haze), ctx.mute).getHexString()}`;

type Lot = { x0: number; x1: number; z0: number; z1: number };

/** One piece of scenery drawn twice: whole, and cut down to its ground floor. */
interface Cutaway {
  full: Group;
  cut: Group;
  /** Outward direction; it is cut away when this points towards the camera. */
  facing: Vector3;
  /** How directly it must face the camera before it is cut. */
  threshold: number;
}

/**
 * The streets and the property across them. Buildings on the streets nearest the camera are cut
 * down to their ground floor, like an architect's cutaway model, so they never hide the block.
 */
export class Scenery {
  readonly group = new Group();
  private readonly cutaways: Cutaway[] = [];

  constructor(layout: Layout, hood: Neighbourhood) {
    const b = bands(layout);
    const base = new Parts();
    // The diorama's base, under everything.
    base.box([b.end * 2, 0.3, b.end * 2], [0, -0.19, 0], ctx.base);
    for (const side of SIDE_ORDER) {
      const frontage = hood[side];
      const turn = new Matrix4().makeRotationY(SIDE_ANGLE[side]);
      base.within(turn, () => {
        street(base, b, frontage.street);
        // Their pavement and lot, between the cross streets, and the corner block to the right.
        base.box([b.inner * 2, 0.04, b.end - b.outer], [0, -0.02, (b.outer + b.end) / 2], look.ground.pavement);
        base.box([b.end - b.outer, 0.04, b.end - b.outer], [(b.outer + b.end) / 2, -0.02, (b.outer + b.end) / 2], look.ground.pavement);
        if (frontage.busStop) busStop(base, b);
        lamps(base, b);
      });
      const lot = { x0: -b.inner + KERB, x1: b.inner - KERB, z0: b.lot, z1: b.end - 0.1 };
      const out = toWorld(side, 0, 1);
      const right = toWorld(side, 1, 1);
      this.add((cut) => across(cut, frontage, lot, side), turn, new Vector3(out.x, 0, out.z), 0.35);
      this.add((cut) => cornerBlock(cut, b, side), turn, new Vector3(right.x, 0, right.z).normalize(), 0.75);
      this.group.add(label(frontage, side, b));
    }
    this.group.add(base.toGroup());
  }

  private add(draw: (p: Cutter) => void, turn: Matrix4, facing: Vector3, threshold: number): void {
    const [full, cut] = [false, true].map((isCut) => {
      const p = new Cutter(isCut);
      p.within(turn, () => draw(p));
      return p.toGroup();
    });
    cut.visible = false;
    this.group.add(full, cut);
    this.cutaways.push({ full, cut, facing, threshold });
  }

  /** Cuts away whatever stands between the camera and the block; towards is the camera's direction. */
  faceCamera(towards: Vector3): void {
    const flat = towards.clone().setY(0).normalize();
    for (const c of this.cutaways) {
      const cut = c.facing.dot(flat) > c.threshold;
      c.full.visible = !cut;
      c.cut.visible = cut;
    }
  }
}

/** Parts that know whether they are drawing the cut-away version. */
class Cutter extends Parts {
  constructor(readonly isCut: boolean) {
    super();
  }
}

function street(p: Parts, b: ReturnType<typeof bands>, kind: StreetKind): void {
  const mid = (b.inner + b.outer) / 2;
  p.box([b.end * 2, 0.02, BAND], [0, -0.03, mid], look.ground.road);
  // Markings stop at the crossroads.
  const runs: [number, number][] = [[-b.end, -b.outer], [-b.inner, b.inner], [b.outer, b.end]];
  for (const [a, c] of runs) {
    const length = c - a;
    const centre = (a + c) / 2;
    if (kind === 'lane') {
      p.box([length, 0.01, 1], [centre, -0.015, mid], ctx.cobbles);
      for (const z of [b.inner + 0.25, b.outer - 0.25]) p.box([length, 0.03, 0.5], [centre, -0.015, z], look.ground.pavement);
    } else if (kind === 'main') {
      for (const dz of [-0.04, 0.04]) p.box([length, 0.005, 0.03], [centre, -0.0175, mid + dz], ctx.yellowLine);
      for (const dz of [-0.5, 0.5]) dashes(p, a, c, mid + dz);
    } else {
      dashes(p, a, c, mid);
    }
  }
}

function dashes(p: Parts, a: number, c: number, z: number): void {
  for (let x = a + 0.2; x < c - 0.35; x += 0.8) p.box([0.35, 0.005, 0.05], [x + 0.17, -0.0175, z], look.ground.roadLine);
}

const lit = (seed: number): Role => (seed % 5 < 3 ? 'glassLit' : 'glassDark');

interface BuildingSpec {
  x0: number; x1: number; z0: number; depth: number; floors: number; wall: string; roof: string;
  gable?: boolean; band?: boolean; awning?: string; seed: number;
}

/** A plain building whose front faces the street (towards -z). */
function building(p: Cutter, s: BuildingSpec): void {
  const w = s.x1 - s.x0;
  const cx = (s.x0 + s.x1) / 2;
  const floors = p.isCut ? 1 : s.floors;
  const h = floors * H;
  const cz = s.z0 + s.depth / 2;
  const wall = mute(s.wall);
  p.box([w, h, s.depth], [cx, h / 2, cz], wall);
  for (let f = 0; f < floors; f++) {
    const v = f * H + H * 0.55;
    if (s.band) {
      p.box([w - 0.12, H * 0.38, 0.02], [cx, v, s.z0 - 0.01], look.glass, lit(variant(s.seed, f)));
      continue;
    }
    if (f === 0 && s.awning) continue;
    const count = Math.max(1, Math.round(w / 0.42));
    for (let i = 0; i < count; i++) {
      const u = s.x0 + ((i + 0.5) * w) / count;
      p.box([0.16, 0.24, 0.02], [u, v, s.z0 - 0.01], look.glass, lit(variant(s.seed, f * 9 + i)));
    }
  }
  if (s.awning) {
    p.box([w - 0.16, 0.3, 0.02], [cx, 0.28, s.z0 - 0.01], look.glass, 'shopGlass');
    p.box([w - 0.04, 0.02, 0.26], [cx, 0.58, s.z0 - 0.12], mute(s.awning), 'plain', [-0.45, 0, 0]);
  } else {
    p.box([0.16, 0.34, 0.02], [s.x0 + Math.min(0.22, w / 4), 0.17, s.z0 - 0.01], mute(look.door));
  }
  if (p.isCut) {
    p.box([w, 0.02, s.depth], [cx, h + 0.01, cz], ctx.section);
  } else if (s.gable) {
    const shape = new Shape([new Vector2(-s.depth / 2 - 0.04, 0), new Vector2(s.depth / 2 + 0.04, 0), new Vector2(0, 0.36)]);
    const roof = new ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2);
    p.add(roof, mute(s.roof), [cx, h, cz], [0, Math.PI / 2, 0]);
  } else {
    p.box([w + 0.02, 0.06, s.depth + 0.02], [cx, h + 0.03, cz], mute(look.trims[1]));
  }
}

function across(p: Cutter, f: Frontage, lot: Lot, side: Side): void {
  const seed = SIDE_ORDER.indexOf(side) * 1000 + 17;
  const n = (salt: number) => variant(seed, salt);
  const width = lot.x1 - lot.x0;
  switch (f.across) {
    case 'houses': {
      const count = Math.max(2, Math.round(width / 1));
      const w = width / count;
      for (let i = 0; i < count; i++) {
        const x0 = lot.x0 + i * w;
        building(p, { x0, x1: x0 + w, z0: lot.z0 + 0.35, depth: 1.3, floors: 2, wall: pick(ctx.walls, n(i)), roof: pick(ctx.roofs, n(i + 20)), gable: true, seed: n(i + 40) });
        p.box([w - 0.12, 0.12, 0.1], [x0 + w / 2, 0.06, lot.z0 + 0.12], ctx.grassDark);
      }
      break;
    }
    case 'shops': {
      const count = Math.max(2, Math.round(width / 1.2));
      const w = width / count;
      for (let i = 0; i < count; i++) {
        const x0 = lot.x0 + i * w;
        building(p, { x0, x1: x0 + w, z0: lot.z0, depth: 1.5, floors: 2 + (n(i) % 2), wall: pick(ctx.walls, n(i + 5)), roof: '', awning: pick(look.awnings, n(i + 9)), seed: n(i + 60) });
      }
      break;
    }
    case 'offices': {
      building(p, { x0: lot.x0 + 0.2, x1: lot.x1 - 0.2, z0: lot.z0 + 0.4, depth: 1.8, floors: 5, wall: '#9fb0bd', roof: '', band: true, seed: n(1) });
      p.box([0.9, 0.04, 0.4], [0, 0.5, lot.z0 + 0.2], mute(look.trims[0]));
      for (const x of [lot.x0 + 0.5, lot.x1 - 0.5]) {
        p.box([0.3, 0.12, 0.3], [x, 0.06, lot.z0 + 0.15], mute(look.planter));
        p.add(new IcosahedronGeometry(0.14, 0), mute(look.greens[0]), [x, 0.22, lot.z0 + 0.15]);
      }
      break;
    }
    case 'pub': {
      const pubW = 1.6;
      const px0 = -pubW / 2;
      building(p, { x0: px0, x1: px0 + pubW, z0: lot.z0 + 0.5, depth: 1.4, floors: 2, wall: ctx.pubWall, roof: pick(ctx.roofs, n(2)), gable: true, seed: n(3) });
      p.box([pubW - 0.2, 0.12, 0.03], [0, H * 0.8, lot.z0 + 0.48], ctx.gold);
      p.box([0.24, 0.3, 0.02], [0, 0.17, lot.z0 + 0.48], look.glass, 'shopGlass');
      // Beer garden on the forecourt.
      for (const x of [-0.5, 0.5]) {
        p.box([0.36, 0.03, 0.2], [x, 0.14, lot.z0 + 0.2], mute(look.door));
        p.add(new CylinderGeometry(0.01, 0.01, 0.45, 5), look.rail, [x, 0.22, lot.z0 + 0.2]);
        p.add(new CylinderGeometry(0.01, 0.24, 0.1, 8), mute(pick(ctx.umbrellas, n(x > 0 ? 4 : 5))), [x, 0.45, lot.z0 + 0.2]);
      }
      const rest = (lot.x1 - (px0 + pubW) - 0.1) / 2;
      for (let i = 0; i < 2; i++) {
        for (const sgn of [-1, 1]) {
          const x0 = sgn < 0 ? lot.x0 + i * rest : px0 + pubW + 0.1 + i * rest;
          building(p, { x0, x1: x0 + rest, z0: lot.z0 + 0.35, depth: 1.3, floors: 2, wall: pick(ctx.walls, n(i * 3 + sgn + 10)), roof: pick(ctx.roofs, n(i + 30)), gable: true, seed: n(i + sgn + 50) });
        }
      }
      break;
    }
    case 'school': {
      const split = lot.x0 + width * 0.55;
      building(p, { x0: lot.x0, x1: split, z0: lot.z0 + 0.5, depth: 1.5, floors: 2, wall: '#d9a07a', roof: pick(ctx.roofs, n(1)), gable: true, seed: n(2) });
      p.box([lot.x1 - split - 0.1, 0.01, lot.z1 - lot.z0 - 0.1], [(split + lot.x1) / 2 + 0.05, 0.005, (lot.z0 + lot.z1) / 2], ctx.playground);
      p.box([0.8, 0.004, 0.03], [(split + lot.x1) / 2, 0.012, (lot.z0 + lot.z1) / 2], '#ffffff');
      for (let x = split + 0.1; x <= lot.x1; x += 0.3) p.box([0.02, 0.26, 0.02], [x, 0.13, lot.z0 + 0.05], look.rail);
      p.box([lot.x1 - split - 0.1, 0.02, 0.02], [(split + lot.x1) / 2 + 0.05, 0.25, lot.z0 + 0.05], look.rail);
      p.add(new CylinderGeometry(0.012, 0.012, 1.1, 5), look.metal, [split - 0.15, 0.55, lot.z0 + 0.2]);
      p.box([0.22, 0.14, 0.01], [split - 0.04, 1.0, lot.z0 + 0.2], look.awnings[1]);
      break;
    }
    case 'park': {
      p.box([width, 0.02, lot.z1 - lot.z0], [0, 0.01, (lot.z0 + lot.z1) / 2], ctx.grass);
      p.box([0.3, 0.025, lot.z1 - lot.z0], [0, 0.012, (lot.z0 + lot.z1) / 2], ctx.path);
      p.box([width, 0.025, 0.3], [0, 0.012, lot.z0 + 1.2], ctx.path);
      p.add(new CylinderGeometry(0.45, 0.45, 0.03, 18), ctx.water, [lot.x1 - 1.0, 0.016, lot.z0 + 1.9]);
      for (let k = 0; k < 7; k++) {
        const x = lot.x0 + 0.4 + ((n(k) % 100) / 100) * (width - 0.8);
        const z = lot.z0 + 0.4 + ((n(k + 10) % 100) / 100) * (lot.z1 - lot.z0 - 0.6);
        if (Math.abs(x) < 0.3 || Math.abs(z - lot.z0 - 1.2) < 0.3) continue;
        p.add(new CylinderGeometry(0.03, 0.04, 0.3, 6), look.door, [x, 0.15, z]);
        p.add(new IcosahedronGeometry(0.22 + (n(k + 20) % 3) * 0.04, 0), pick(look.greens, n(k + 30)), [x, 0.45, z]);
      }
      for (const x of [-0.6, 0.6]) p.box([0.4, 0.05, 0.12], [x, 0.08, lot.z0 + 1.0], mute(look.door));
      for (const [a, c] of [[lot.x0, -0.25], [0.25, lot.x1]]) p.box([c - a, 0.14, 0.1], [(a + c) / 2, 0.07, lot.z0 + 0.05], ctx.grassDark);
      break;
    }
    case 'buildingSite': {
      p.box([width, 0.02, lot.z1 - lot.z0], [0, 0.01, (lot.z0 + lot.z1) / 2], ctx.dirt);
      // Hoarding along the street, with a gap for the gate.
      for (let x = lot.x0; x < lot.x1 - 0.1; x += 0.5) {
        if (Math.abs(x + 0.25) < 0.3) continue;
        p.box([0.48, 0.36, 0.03], [x + 0.25, 0.18, lot.z0 + 0.05], pick(ctx.hoarding, Math.round(x * 2)));
      }
      // A frame going up, and a crane.
      const fx = lot.x0 + 0.5;
      for (let f = 0; f < (p.isCut ? 1 : 3); f++) {
        p.box([1.8, 0.05, 1.2], [fx + 0.9, (f + 1) * H, lot.z0 + 1.2], ctx.concrete);
        for (const [dx, dz] of [[0, 0], [1.8, 0], [0, 1.2], [1.8, 1.2], [0.9, 0], [0.9, 1.2]]) {
          p.box([0.06, H, 0.06], [fx + dx, f * H + H / 2, lot.z0 + 0.6 + dz], ctx.concrete);
        }
      }
      const cx = lot.x1 - 0.7;
      const cz = lot.z0 + 1.4;
      if (p.isCut) {
        p.box([0.14, H, 0.14], [cx, H / 2, cz], ctx.crane);
        p.box([0.14, 0.02, 0.14], [cx, H + 0.01, cz], ctx.section);
        break;
      }
      p.box([0.14, 3.2, 0.14], [cx, 1.6, cz], ctx.crane);
      p.box([2.6, 0.1, 0.1], [cx - 0.9, 3.25, cz], ctx.crane);
      p.box([0.3, 0.2, 0.2], [cx + 0.45, 3.2, cz], ctx.concrete);
      p.box([0.16, 0.14, 0.16], [cx, 3.1, cz + 0.12], look.glass);
      for (const x of [-0.2, 0.25]) p.add(new CylinderGeometry(0.01, 0.04, 0.1, 6), look.awnings[3], [x, 0.05, lot.z0 - 0.15]);
      break;
    }
  }
}

function cornerBlock(p: Cutter, b: ReturnType<typeof bands>, side: Side): void {
  const seed = SIDE_ORDER.indexOf(side) * 77 + 5;
  const x0 = b.lot;
  building(p, { x0, x1: x0 + 1.4, z0: b.lot, depth: 1.4, floors: 2 + (variant(seed, 1) % 3), wall: pick(ctx.walls, variant(seed, 2)), roof: pick(ctx.roofs, variant(seed, 3)), gable: variant(seed, 4) % 2 === 0, seed });
  p.box([0.9, 0.02, 0.9], [x0 + 1.95, 0.01, b.lot + 0.5], ctx.grass);
  p.add(new IcosahedronGeometry(0.22, 0), look.greens[2], [x0 + 1.95, 0.4, b.lot + 0.5]);
  p.add(new CylinderGeometry(0.03, 0.04, 0.26, 6), look.door, [x0 + 1.95, 0.13, b.lot + 0.5]);
}

function busStop(p: Parts, b: ReturnType<typeof bands>): void {
  const x = b.half * 0.45;
  const z = b.half + 0.38;
  for (const dx of [-0.3, 0.3]) p.box([0.03, 0.42, 0.03], [x + dx, 0.21, z - 0.08], look.rail);
  p.box([0.7, 0.03, 0.26], [x, 0.43, z], look.rail);
  p.box([0.62, 0.3, 0.015], [x, 0.24, z - 0.09], look.glass);
  p.box([0.5, 0.03, 0.08], [x, 0.1, z - 0.04], look.door);
  p.add(new CylinderGeometry(0.012, 0.012, 0.6, 5), look.rail, [x + 0.5, 0.3, z + 0.08]);
  p.add(new CylinderGeometry(0.07, 0.07, 0.015, 12), look.awnings[0], [x + 0.5, 0.6, z + 0.08], [Math.PI / 2, 0, 0]);
  // Box marking on the road where the bus pulls in.
  const kerb = b.inner + 0.25;
  for (const dz of [-0.2, 0.2]) p.box([1.6, 0.004, 0.03], [x, -0.016, kerb + dz], ctx.yellowLine);
  for (const dx of [-0.8, 0.8]) p.box([0.03, 0.004, 0.43], [x + dx, -0.016, kerb], ctx.yellowLine);
}

function lamps(p: Parts, b: ReturnType<typeof bands>): void {
  for (const x of [-b.inner + 0.3, 0, b.inner - 0.3]) {
    const z = b.outer + 0.2;
    p.add(new CylinderGeometry(0.02, 0.03, 0.9, 6), look.lamp, [x, 0.45, z]);
    p.add(new CylinderGeometry(0.05, 0.07, 0.07, 8), look.glassLit, [x, 0.92, z], [0, 0, 0], 'lamp');
  }
}

/** A street-name sign floating over the street, always readable whichever way the camera faces. */
function label(f: Frontage, side: Side, b: ReturnType<typeof bands>): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const g = canvas.getContext('2d')!;
  const colour = f.street === 'main' ? ctx.signMain : f.street === 'local' ? ctx.signLocal : ctx.signLane;
  g.fillStyle = colour;
  g.beginPath();
  g.roundRect(4, 4, 504, 88, 18);
  g.fill();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(12, 12, 488, 72, 12);
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '600 46px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(f.name, 256, 50);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(1.9, 0.36, 1);
  sprite.renderOrder = 10;
  const at = toWorld(side, -b.half * 0.45, (b.inner + b.outer) / 2);
  sprite.position.set(at.x, 1.25, at.z);
  return sprite;
}

interface Vehicle {
  mesh: Group;
  side: Side;
  x: number;
  z: number;
  dir: 1 | -1;
  speed: number;
  bus: boolean;
  waited: boolean;
  pause: number;
}

function vehicle(bus: boolean, colour: string): Group {
  const p = new Parts();
  const [l, w] = bus ? [1.3, 0.3] : [0.5, 0.24];
  if (bus) {
    p.box([l, 0.32, w], [0, 0.22, 0], colour);
    p.box([l - 0.1, 0.1, w + 0.01], [0, 0.28, 0], look.glass, 'glassLit');
  } else {
    p.box([l, 0.12, w], [0, 0.11, 0], colour);
    p.box([0.28, 0.1, w - 0.02], [-0.03, 0.22, 0], look.glass);
  }
  for (const dx of [-l * 0.32, l * 0.32]) {
    for (const dz of [-w / 2, w / 2]) p.add(new CylinderGeometry(0.05, 0.05, 0.03, 10), ctx.tyre, [dx, 0.05, dz], [Math.PI / 2, 0, 0]);
  }
  for (const dz of [-w * 0.3, w * 0.3]) {
    p.box([0.02, 0.04, 0.05], [l / 2, 0.13, dz], look.glassLit, 'lamp');
    p.box([0.02, 0.04, 0.05], [-l / 2, 0.13, dz], ctx.tail);
  }
  const group = p.toGroup();
  group.traverse((o) => (o.receiveShadow = false));
  return group;
}

/** Cars on every street, and a bus that calls at the stop. Scenery only: the rules never see it. */
export class Traffic {
  readonly group = new Group();
  private vehicles: Vehicle[] = [];
  private timers = new Map<Side, number>();
  private busTimer = 4;
  private readonly b: ReturnType<typeof bands>;

  constructor(layout: Layout, private readonly hood: Neighbourhood) {
    this.b = bands(layout);
    for (const side of SIDE_ORDER) this.timers.set(side, Math.random() * 3);
    // Start with some cars already on the road.
    for (let i = 0; i < 40; i++) this.update(0.25);
  }

  private lanes(side: Side): { z: number; dir: 1 | -1 }[] {
    const mid = (this.b.inner + this.b.outer) / 2;
    if (this.hood[side].street === 'lane') return [{ z: mid, dir: Math.random() < 0.5 ? 1 : -1 }];
    // Traffic keeps left: the lane nearer the block heads towards +x.
    return [{ z: mid - 0.45, dir: 1 }, { z: mid + 0.45, dir: -1 }];
  }

  private spawn(side: Side, bus: boolean): void {
    const info = streetInfo(this.hood[side].street);
    const lane = bus ? { z: (this.b.inner + this.b.outer) / 2 - 0.45, dir: 1 as const } : pick(this.lanes(side), Math.floor(Math.random() * 2));
    const mesh = vehicle(bus, bus ? ctx.bus : pick(ctx.cars, Math.floor(Math.random() * ctx.cars.length)));
    this.group.add(mesh);
    this.vehicles.push({
      mesh, side, z: lane.z, dir: lane.dir, x: -lane.dir * this.b.end,
      speed: info.speed * (bus ? 0.8 : 0.85 + Math.random() * 0.3), bus, waited: false, pause: 0,
    });
  }

  update(seconds: number): void {
    for (const side of SIDE_ORDER) {
      const left = this.timers.get(side)! - seconds;
      const every = 60 / streetInfo(this.hood[side].street).carsPerMinute;
      this.timers.set(side, left > 0 ? left : every * (0.4 + Math.random() * 1.2));
      if (left <= 0) this.spawn(side, false);
    }
    const stop = SIDE_ORDER.find((s) => this.hood[s].busStop);
    if (stop) {
      this.busTimer -= seconds;
      if (this.busTimer <= 0) {
        this.busTimer = 18 + Math.random() * 10;
        this.spawn(stop, true);
      }
    }
    const stopX = this.b.half * 0.45;
    this.vehicles = this.vehicles.filter((v) => {
      if (v.pause > 0) v.pause -= seconds;
      else {
        const before = v.x;
        v.x += v.dir * v.speed * seconds;
        if (v.bus && !v.waited && before < stopX && v.x >= stopX) {
          v.x = stopX;
          v.waited = true;
          v.pause = 3;
        }
      }
      const at = toWorld(v.side, v.x, v.z);
      v.mesh.position.set(at.x, 0, at.z);
      v.mesh.rotation.y = SIDE_ANGLE[v.side] + (v.dir > 0 ? 0 : Math.PI);
      if (Math.abs(v.x) > this.b.end + 0.1) {
        v.mesh.traverse((o) => (o as { geometry?: { dispose(): void } }).geometry?.dispose());
        this.group.remove(v.mesh);
        return false;
      }
      return true;
    });
  }

  dispose(): void {
    this.group.traverse((o) => (o as { geometry?: { dispose(): void } }).geometry?.dispose());
    this.group.clear();
    this.vehicles = [];
  }
}

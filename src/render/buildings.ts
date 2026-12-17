import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Group, IcosahedronGeometry,
  Matrix4, Mesh, Quaternion, Shape, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import look from '../data/look.json';
import tenantsConfig from '../data/tenants.json';
import { pick, variant } from './variant';
import type { Room } from '../sim/block';
import { SIDES, type Face } from './faces';
import { material, type Role } from './materials';

export const H = look.floorHeight;
/** The front of a wall, half a cell out from the room's centre. */
const T = 0.5;

type Vec = [number, number, number];

/** Collects a room's pieces, then merges them into one mesh per material. */
export class Parts {
  private readonly items: { geo: BufferGeometry; color: string; role: Role }[] = [];
  private frame = new Matrix4();

  constructor(private readonly happiness?: number) {}

  add(geo: BufferGeometry, color: string, at: Vec = [0, 0, 0], turn: Vec = [0, 0, 0], role: Role = 'plain'): void {
    const local = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1));
    geo.applyMatrix4(local).applyMatrix4(this.frame);
    this.items.push({ geo, color, role });
  }

  box(size: Vec, at: Vec, color: string, role: Role = 'plain', turn: Vec = [0, 0, 0]): void {
    this.add(new BoxGeometry(...size), color, at, turn, role);
  }

  /** Draws in a moved or turned frame, such as the front of one wall. */
  within(matrix: Matrix4, draw: () => void): void {
    const previous = this.frame;
    this.frame = previous.clone().multiply(matrix);
    draw();
    this.frame = previous;
  }

  toGroup(): Group {
    const byMaterial = new Map<string, { color: string; role: Role; geos: BufferGeometry[] }>();
    for (const { geo, color, role } of this.items) {
      const tinted = this.tint(color, role);
      const key = `${tinted}|${role}`;
      if (!byMaterial.has(key)) byMaterial.set(key, { color: tinted, role, geos: [] });
      byMaterial.get(key)!.geos.push(geo.index ? geo.toNonIndexed() : geo);
    }
    const group = new Group();
    for (const { color, role, geos } of byMaterial.values()) {
      const mesh = new Mesh(mergeGeometries(geos), material(color, role));
      mesh.userData = { color, role };
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.items.forEach(({ geo }) => geo.dispose());
    return group;
  }

  private tint(color: string, role: Role): string {
    if (this.happiness === undefined || role !== 'plain') return color;
    const bucket = Math.round(this.happiness / 20) * 20;
    const deviation = Math.abs(bucket - 50) / 50;
    const toward = new Color(bucket < 50 ? '#d85b50' : '#4b9e68');
    return `#${new Color(color).lerp(toward, tenantsConfig.happinessTintStrength * deviation).getHexString()}`;
  }
}

/** The look of one column of rooms, fixed by its cell so it survives turning and rebuilding. */
interface Column {
  wall: string;
  shopWall: string;
  trim: string;
  accent: string;
  windows: 'pair' | 'tall' | 'wide' | 'triple';
  shop: 'awning' | 'canopy' | 'sign';
  roof: 'flat' | 'garden' | 'hip' | 'gable' | 'slate';
  roofColor: string;
  ridgeAlongX: boolean;
  awning: string;
  shutter: string;
  shutters: boolean;
  flowers: boolean;
}

function column({ x, y, old }: Room): Column {
  const n = (salt: number) => variant(x, y, salt);
  const wall = old ? pick(look.oldWalls, n(0)) : pick(look.walls, n(0));
  const accent = pick(look.accents, n(1));
  return {
    wall,
    shopWall: !old && n(12) % 3 === 0 ? accent : wall,
    trim: pick(look.trims, n(2)),
    accent,
    windows: old ? 'tall' : pick(['pair', 'tall', 'wide', 'triple'] as const, n(3)),
    shop: pick(['awning', 'canopy', 'sign'] as const, n(4)),
    roof: old ? 'slate' : pick(['flat', 'garden', 'hip', 'gable', 'hip', 'gable'] as const, n(5)),
    roofColor: old ? look.slate : pick(look.roofs, n(6)),
    ridgeAlongX: old || n(13) % 2 === 0,
    awning: pick(look.awnings, n(7)),
    shutter: pick(look.shutters, n(9)),
    shutters: n(10) % 3 === 0,
    flowers: n(11) % 3 === 1,
  };
}

export interface RoomPlan {
  room: Room;
  /** What each wall faces, in the order of SIDES. */
  faces: Face[];
  /** Whether nothing stands on this room, so it gets a roof. */
  roofed: boolean;
  happiness?: number;
}

export function buildRoom(plan: RoomPlan): Group {
  const p = new Parts(plan.happiness);
  const { room } = plan;
  const c = column(room);
  const shop = room.floor === 0;
  p.box([1, H, 1], [0, H / 2, 0], shop ? c.shopWall : c.wall);

  SIDES.forEach((side, i) => {
    const kind = plan.faces[i];
    if (kind === 'hidden') return;
    p.within(new Matrix4().makeRotationY(side.angle), () => {
      p.box([1.04, 0.05, 0.05], [0, H - 0.025, T + 0.02], c.trim);
      if (kind === 'inner') window(p, c, 0, H * 0.52, 0.16, 0.22, lit(room, i, 0), false);
      else if (shop) shopfront(p, c, room, i);
      else upperFace(p, c, room, i);
      if (room.old) cracks(p, room, i);
    });
  });

  if (plan.roofed) p.within(new Matrix4().makeTranslation(0, H, 0), () => roof(p, c, room));
  return p.toGroup();
}

const lit = (room: Room, side: number, i: number): Role =>
  variant(room.x, room.y, room.floor * 13 + side * 3 + i) % 5 < 3 ? 'glassLit' : 'glassDark';

/** A window of width w and height h centred at (u, v) on the wall in front. */
function window(p: Parts, c: Column, u: number, v: number, w: number, h: number, role: Role, dressed = true): void {
  const t = 0.03;
  p.box([w, h, 0.03], [u, v, T + 0.012], look.glass, role);
  p.box([w + 2 * t, t, 0.04], [u, v + h / 2 + t / 2, T + 0.015], c.trim);
  p.box([w + 2 * t, t, 0.04], [u, v - h / 2 - t / 2, T + 0.015], c.trim);
  p.box([t, h, 0.04], [u - w / 2 - t / 2, v, T + 0.015], c.trim);
  p.box([t, h, 0.04], [u + w / 2 + t / 2, v, T + 0.015], c.trim);
  if (!dressed) return;
  p.box([w + 0.1, 0.025, 0.07], [u, v - h / 2 - 0.04, T + 0.035], c.trim);
  if (c.windows === 'wide') p.box([0.025, h, 0.04], [u, v, T + 0.015], c.trim);
  if (c.windows === 'tall') p.box([w + 0.1, 0.04, 0.045], [u, v + h / 2 + 0.05, T + 0.02], c.accent);
  if (c.shutters && c.windows !== 'wide') {
    for (const s of [-1, 1]) p.box([0.07, h, 0.025], [u + s * (w / 2 + 0.075), v, T + 0.015], c.shutter);
  }
}

const windowLayouts: Record<Column['windows'], [number, number, number][]> = {
  pair: [[-0.22, 0.24, 0.32], [0.22, 0.24, 0.32]],
  tall: [[-0.2, 0.16, 0.44], [0.2, 0.16, 0.44]],
  wide: [[0, 0.6, 0.3]],
  triple: [[-0.3, 0.14, 0.38], [0, 0.14, 0.38], [0.3, 0.14, 0.38]],
};

function upperFace(p: Parts, c: Column, room: Room, side: number): void {
  const v = H * 0.52;
  windowLayouts[c.windows].forEach(([u, w, h], i) => {
    window(p, c, u, v, w, h, lit(room, side, i));
    if (c.flowers) {
      const bottom = v - h / 2 - 0.09;
      p.box([w + 0.02, 0.06, 0.08], [u, bottom, T + 0.05], look.planter);
      for (let k = -1; k <= 1; k++) {
        const flower = pick(look.flowers, variant(room.x, room.y, side * 31 + i * 7 + k + room.floor));
        p.add(new IcosahedronGeometry(0.03, 0), flower, [u + k * w * 0.32, bottom + 0.05, T + 0.06]);
      }
    }
  });
  // Some upper rooms get a balcony across the front.
  if (variant(room.x, room.y, room.floor * 5 + side + 40) % 4 === 0) {
    p.box([0.72, 0.04, 0.24], [0, 0.04, T + 0.12], c.trim);
    p.box([0.72, 0.16, 0.02], [0, 0.14, T + 0.23], look.rail);
    for (const s of [-1, 1]) p.box([0.02, 0.16, 0.22], [s * 0.36, 0.14, T + 0.12], look.rail);
  }
}

function shopfront(p: Parts, c: Column, room: Room, side: number): void {
  p.box([1.02, 0.06, 0.03], [0, 0.03, T + 0.01], c.accent);
  // Door with a frame.
  p.box([0.2, 0.42, 0.03], [-0.3, 0.24, T + 0.01], look.door);
  p.box([0.26, 0.03, 0.04], [-0.3, 0.465, T + 0.015], c.trim);
  // Shop window: always lit at night.
  window(p, c, 0.12, 0.31, 0.48, 0.3, 'shopGlass', false);
  const n = variant(room.x, room.y, side + 50);
  if (c.shop === 'awning') {
    const stripes = 6;
    const w = 1 / stripes;
    const tilt = 0.5;
    for (let i = 0; i < stripes; i++) {
      const color = i % 2 ? c.trim : c.awning;
      const u = -0.5 + w * (i + 0.5);
      p.box([w, 0.02, 0.3], [u, 0.64, T + 0.13], color, 'plain', [tilt, 0, 0]);
      p.box([w, 0.06, 0.015], [u, 0.64 - 0.15 * Math.sin(tilt) - 0.03, T + 0.13 + 0.15 * Math.cos(tilt)], color);
    }
  } else if (c.shop === 'canopy') {
    p.box([0.9, 0.03, 0.26], [0.05, 0.6, T + 0.12], c.accent, 'plain', [0.25, 0, 0]);
    p.box([0.62, 0.1, 0.03], [0.05, 0.71, T + 0.015], c.awning);
  } else {
    p.box([0.92, 0.13, 0.04], [0, 0.66, T + 0.02], c.accent);
    for (let k = 0; k < 4 + (n % 3); k++) p.box([0.07, 0.05, 0.01], [-0.28 + k * 0.11, 0.66, T + 0.045], c.trim);
  }
}

function cracks(p: Parts, room: Room, side: number): void {
  const n = variant(room.x, room.y, side + room.floor * 4 + 60);
  if (n % 2) return;
  const u = -0.35 + (n % 70) / 100;
  p.box([0.012, 0.16, 0.01], [u, H - 0.16, T + 0.006], look.crack, 'plain', [0, 0, 0.35]);
  p.box([0.012, 0.12, 0.01], [u + 0.04, H - 0.3, T + 0.006], look.crack, 'plain', [0, 0, -0.3]);
}

/** A ridge roof over a wall-coloured gable; the ridge runs along z unless turned. */
function gable(p: Parts, roofColor: string, wall: string, height: number): void {
  const shape = new Shape([new Vector2(-0.5, 0), new Vector2(0.5, 0), new Vector2(0, height)]);
  const end = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
  p.add(end, wall);
  const slope = Math.atan2(height, 0.5);
  const length = Math.hypot(height, 0.5) + 0.08;
  for (const s of [-1, 1]) {
    p.box([length, 0.04, 1.08], [s * -0.25, height / 2 + 0.02, 0], roofColor, 'plain', [0, 0, s * slope]);
  }
}

function parapet(p: Parts, c: Column): void {
  p.box([0.96, 0.02, 0.96], [0, 0.01, 0], look.roofFloor);
  for (const s of [-1, 1]) {
    p.box([1.02, 0.12, 0.06], [0, 0.06, s * 0.48], c.trim);
    p.box([0.06, 0.12, 1.02], [s * 0.48, 0.06, 0], c.trim);
  }
}

function roof(p: Parts, c: Column, room: Room): void {
  const n = (salt: number) => variant(room.x, room.y, salt);
  switch (c.roof) {
    case 'flat':
      parapet(p, c);
      if (n(70) % 2) {
        p.box([0.22, 0.14, 0.16], [-0.15, 0.09, 0.14], look.metal);
        p.add(new CylinderGeometry(0.05, 0.05, 0.01, 10), look.rail, [-0.15, 0.165, 0.14]);
      }
      if (n(71) % 2) {
        for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          p.box([0.02, 0.12, 0.02], [0.18 + dx * 0.08, 0.08, -0.16 + dz * 0.08], look.rail);
        }
        p.add(new CylinderGeometry(0.12, 0.12, 0.2, 12), c.accent, [0.18, 0.24, -0.16]);
      }
      break;
    case 'garden':
      parapet(p, c);
      p.box([0.72, 0.08, 0.18], [0, 0.06, -0.26], look.planter);
      p.box([0.18, 0.08, 0.5], [0.26, 0.06, 0.08], look.planter);
      for (let k = 0; k < 4; k++) {
        p.add(new IcosahedronGeometry(0.08 + (n(80 + k) % 4) * 0.01, 0), pick(look.greens, n(90 + k)), [-0.27 + k * 0.18, 0.14, -0.26]);
      }
      p.add(new CylinderGeometry(0.02, 0.025, 0.2, 6), look.door, [0.26, 0.2, 0.14]);
      p.add(new IcosahedronGeometry(0.14, 0), pick(look.greens, n(95)), [0.26, 0.36, 0.14]);
      p.box([0.3, 0.03, 0.12], [-0.12, 0.08, 0.2], look.door);
      break;
    case 'hip':
      p.box([1.08, 0.04, 1.08], [0, 0.02, 0], c.trim);
      p.add(new ConeGeometry(0.77, 0.42, 4, 1), c.roofColor, [0, 0.25, 0], [0, Math.PI / 4, 0]);
      break;
    case 'gable':
    case 'slate':
      p.within(new Matrix4().makeRotationY(c.ridgeAlongX ? Math.PI / 2 : 0), () => gable(p, c.roofColor, c.wall, c.roof === 'slate' ? 0.3 : 0.38));
      if (c.roof === 'slate' && n(72) % 2 === 0) {
        p.box([0.12, 0.34, 0.12], [0.28, 0.3, 0.18], c.wall);
        p.box([0.15, 0.03, 0.15], [0.28, 0.48, 0.18], c.trim);
      }
      break;
  }
}

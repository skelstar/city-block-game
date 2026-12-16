import {
  BufferGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, IcosahedronGeometry, Line,
  LineBasicMaterial, Mesh, PointLight, Scene, SphereGeometry, Vector2, Vector3,
} from 'three';
import look from '../data/look.json';
import { isCourtyard, isGateway, ringDepth, type Layout } from '../sim/block';
import { pick } from './variant';
import { H, Parts } from './buildings';
import { setNightMaterials } from './materials';

interface Walker {
  body: Group;
  at: Vector2;
  to: Vector2;
  step: number;
}

/** Everything around the rooms: ground, trees, lamps, lights and people. */
export class World {
  private readonly group = new Group();
  private readonly hemi = new HemisphereLight();
  private readonly sun = new DirectionalLight();
  private readonly glow = new PointLight(look.night.window, 0, 0, 2);
  private walkers: Walker[] = [];
  private layout: Layout | null = null;

  constructor(private readonly scene: Scene) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    scene.add(this.hemi, this.sun, this.sun.target, this.glow, this.group);
  }

  private yard(): { low: number; high: number } {
    const ring = ringDepth(this.layout!);
    const half = this.layout!.size / 2;
    return { low: ring - half, high: half - ring };
  }

  setLayout(layout: Layout): void {
    this.layout = layout;
    this.group.traverse((o) => (o as Mesh).geometry?.dispose());
    this.group.clear();
    this.walkers = [];
    const s = layout.size;
    const half = s / 2;

    const p = new Parts();
    // Road, its markings and the pavement.
    p.box([s + 5, 0.04, s + 5], [0, -0.06, 0], look.ground.road);
    const lane = half + 1.55;
    for (let a = -half - 2.2; a < half + 2.2; a += 0.8) {
      for (const sgn of [-1, 1]) {
        p.box([0.35, 0.01, 0.05], [a, -0.035, sgn * lane], look.ground.roadLine);
        p.box([0.05, 0.01, 0.35], [sgn * lane, -0.035, a], look.ground.roadLine);
      }
    }
    p.box([s + 1.2, 0.04, s + 1.2], [0, -0.02, 0], look.ground.pavement);

    // Plots, courtyard paving and the gateway.
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const cx = x - half + 0.5;
        const cz = y - half + 0.5;
        if (isCourtyard(layout, { x, y })) {
          p.box([1, 0.01, 1], [cx, 0.005, cz], look.ground.lotLine);
          for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const alt = (x * 2 + y * 2 + (dx + 1) / 2 + (dz + 1) / 2) % 2;
            p.box([0.47, 0.02, 0.47], [cx + dx * 0.25, 0.01, cz + dz * 0.25], alt ? look.ground.paving : look.ground.pavingAlt);
          }
        } else {
          p.box([0.97, 0.02, 0.97], [cx, 0.01, cz], isGateway(layout, { x, y }) ? look.ground.passage : look.ground.lot);
        }
      }
    }

    // Two trees and planters in the courtyard.
    const { low, high } = this.yard();
    for (const [x, z] of [[low + 0.6, low + 0.6], [high - 0.6, low + 0.9]]) {
      p.add(new CylinderGeometry(0.035, 0.05, 0.36, 6), look.door, [x, 0.18, z]);
      p.add(new IcosahedronGeometry(0.28, 0), look.greens[0], [x, 0.5, z]);
      p.add(new IcosahedronGeometry(0.18, 0), look.greens[1], [x + 0.1, 0.66, z - 0.06]);
    }
    p.box([0.5, 0.06, 0.16], [0, 0.05, high - 0.25], look.door);
    p.box([0.5, 0.04, 0.05], [0, 0.18, high - 0.18], look.door);

    // Street lamps at the corners of the pavement.
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = sx * (half + 0.4);
      const z = sz * (half + 0.4);
      p.add(new CylinderGeometry(0.02, 0.03, 0.9, 6), look.lamp, [x, 0.45, z]);
      p.add(new SphereGeometry(0.06, 10, 8), look.glassLit, [x, 0.93, z], [0, 0, 0], 'lamp');
    }
    this.group.add(p.toGroup());

    // String lights criss-crossing the courtyard, ready for the night market.
    const wire = new LineBasicMaterial({ color: look.lamp });
    const top = H * 1.7;
    const bulbs = new Parts();
    const corners = [new Vector3(low, top, low), new Vector3(high, top, high), new Vector3(high, top, low), new Vector3(low, top, high)];
    for (let k = 0; k < 2; k++) {
      const [a, b] = [corners[k * 2], corners[k * 2 + 1]];
      const points: Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const point = a.clone().lerp(b, t);
        point.y -= 0.35 * (1 - (2 * t - 1) ** 2);
        points.push(point);
        if (i % 3 === 0 && i > 0 && i < 24) {
          bulbs.add(new SphereGeometry(0.035, 8, 6), pick(look.bulbs, i / 3 + k), [point.x, point.y - 0.04, point.z], [0, 0, 0], 'bulb');
        }
      }
      this.group.add(new Line(new BufferGeometry().setFromPoints(points), wire));
    }
    const bulbGroup = bulbs.toGroup();
    bulbGroup.traverse((o) => (o.castShadow = false));
    this.group.add(bulbGroup);
    this.glow.position.set(0, top - 0.3, 0);

    // People wandering about the courtyard.
    const count = Math.round(layout.courtyard ** 2 * look.peoplePerCell);
    for (let i = 0; i < count; i++) {
      const person = new Parts();
      person.add(new CylinderGeometry(0.05, 0.065, 0.24, 8), look.awnings[i % look.awnings.length], [0, 0.12, 0]);
      person.add(new SphereGeometry(0.055, 10, 8), look.skin, [0, 0.3, 0]);
      const body = person.toGroup();
      this.group.add(body);
      this.walkers.push({ body, at: this.wander(), to: this.wander(), step: Math.random() * 10 });
    }

    const reach = half + 2.5;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 60 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.position.set(s * 0.7, s * 1.6, s * 1.1);
    this.sun.target.position.set(0, 0, 0);
    this.update(0);
  }

  private wander(): Vector2 {
    const { low, high } = this.yard();
    const span = high - low - 0.5;
    return new Vector2(low + 0.25 + Math.random() * span, low + 0.25 + Math.random() * span);
  }

  setNight(night: boolean): void {
    const mood = night ? look.night : look.day;
    (this.scene.background as Color | null) ?? (this.scene.background = new Color());
    (this.scene.background as Color).set(mood.sky);
    this.hemi.color.set(mood.hemiSky);
    this.hemi.groundColor.set(mood.hemiGround);
    this.hemi.intensity = mood.hemi;
    this.sun.color.set(mood.sun);
    this.sun.intensity = mood.sunIntensity;
    this.glow.intensity = mood.glow;
    setNightMaterials(night);
  }

  /** Moves the people; seconds is the time since the last frame. */
  update(seconds: number): void {
    for (const w of this.walkers) {
      const towards = w.to.clone().sub(w.at);
      const distance = towards.length();
      const step = seconds * look.walkSpeed;
      if (distance <= step) w.to = this.wander();
      else w.at.addScaledVector(towards, step / distance);
      w.step += seconds * 9;
      w.body.position.set(w.at.x, Math.abs(Math.sin(w.step)) * 0.015, w.at.y);
      if (distance > 0) w.body.rotation.y = Math.atan2(towards.x, towards.y);
    }
  }
}


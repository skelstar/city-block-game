import {
  BufferGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, IcosahedronGeometry, Line,
  LineBasicMaterial, Mesh, PointLight, Scene, SphereGeometry, Sprite, Vector2, Vector3,
} from 'three';
import look from '../data/look.json';
import { isCourtyard, isGateway, ringDepth, type Layout } from '../sim/block';
import type { Neighbourhood } from '../sim/neighbourhood';
import { reach, Scenery, Traffic } from './neighbourhood';
import { pick } from './variant';
import { H, Parts } from './buildings';
import { setNightMaterials } from './materials';

interface Walker {
  body: Group;
  at: Vector2;
  to: Vector2;
  step: number;
}

/** Everything around the rooms: ground, neighbourhood, traffic, trees, lamps, lights and people. */
export class World {
  private readonly group = new Group();
  private readonly hemi = new HemisphereLight();
  private readonly sun = new DirectionalLight();
  private readonly glow = new PointLight(look.night.window, 0, 0, 2);
  private walkers: Walker[] = [];
  private layout: Layout | null = null;
  private traffic: Traffic | null = null;
  private scenery: Scenery | null = null;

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

  setLayout(layout: Layout, hood: Neighbourhood): void {
    this.layout = layout;
    this.traffic?.dispose();
    this.group.traverse((o) => {
      (o as Mesh).geometry?.dispose();
      if (o instanceof Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.group.clear();
    this.scenery = new Scenery(layout, hood);
    this.group.add(this.scenery.group);
    this.traffic = new Traffic(layout, hood);
    this.group.add(this.traffic.group);
    this.walkers = [];
    const s = layout.size;
    const half = s / 2;

    const p = new Parts();
    // The block's own pavement.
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

    const far = reach(layout) + 0.5;
    Object.assign(this.sun.shadow.camera, { left: -far, right: far, top: far, bottom: -far, near: 0.5, far: 80 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.position.set(s * 1.4, s * 3.2, s * 2.2);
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

  /** Cuts away scenery between the camera and the block; towards points at the camera. */
  faceCamera(towards: Vector3): void {
    this.scenery?.faceCamera(towards);
  }

  /** Moves the people; seconds is the time since the last frame. */
  update(seconds: number): void {
    this.traffic?.update(seconds);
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


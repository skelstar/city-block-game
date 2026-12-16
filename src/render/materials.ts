import { MeshLambertMaterial } from 'three';
import look from '../data/look.json';

/** What a surface does at night: windows, shop glass, bulbs and lamps glow. */
export type Role = 'plain' | 'glassLit' | 'glassDark' | 'shopGlass' | 'bulb' | 'lamp';

const glowing: Role[] = ['glassLit', 'shopGlass', 'bulb', 'lamp'];
const all = new Map<string, MeshLambertMaterial>();
let night = false;

function apply(m: MeshLambertMaterial): void {
  const { color, role } = m.userData as { color: string; role: Role };
  const glow = night && glowing.includes(role);
  const lit = role === 'bulb' ? color : look.night.window;
  m.color.set(glow ? lit : night && role === 'glassDark' ? look.night.darkGlass : color);
  m.emissive.set(glow ? lit : '#000000');
  m.emissiveIntensity = glow ? 1 : 0;
}

/** Shared materials, one per colour, role and fade, so night can update them all at once. */
export function material(color: string, role: Role = 'plain', faded = false): MeshLambertMaterial {
  const key = `${color}|${role}|${faded}`;
  let m = all.get(key);
  if (!m) {
    m = new MeshLambertMaterial({ flatShading: true });
    m.userData = { color, role };
    if (faded) {
      m.transparent = true;
      m.opacity = look.fadeOpacity;
      m.depthWrite = false;
    }
    apply(m);
    all.set(key, m);
  }
  return m;
}

export function setNightMaterials(value: boolean): void {
  night = value;
  all.forEach(apply);
}

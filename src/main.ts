import {
  BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, MathUtils, Mesh, MeshBasicMaterial, MOUSE,
  OrthographicCamera, PCFSoftShadowMap, Plane, Raycaster, Scene, Spherical, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import look from './data/look.json';
import { convexHull, overlaps } from './render/geometry';
import {
  BLOCK_SIZES, DEFAULT_SIZE, FLOORS, inBlock, isCourtyard, isGateway, newGame, ringDepth, roomAt, type GameState, type Room,
} from './sim/block';
import { nextFloor, placeProblem, placeRoom, removeProblem, removeRoom } from './sim/commands';
import './ui/style.css';
import { buildRoom, H, setFaded } from './render/buildings';
import { faceKind, SIDES } from './render/faces';
import { World } from './render/world';

type Tool = 'build' | 'remove';

const element = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

const stage = element('#stage');
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
stage.appendChild(renderer.domElement);

const scene = new Scene();
const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
controls.enableDamping = true;
controls.screenSpacePanning = false;
controls.minPolarAngle = MathUtils.degToRad(90 - look.maxElevation);
controls.maxPolarAngle = MathUtils.degToRad(90 - look.minElevation);
controls.minZoom = 0.5;
controls.maxZoom = 5;
controls.listenToKeyEvents(window);

const world = new World(scene);
const rooms = new Group();
scene.add(rooms);

let state: GameState = newGame(DEFAULT_SIZE);
let tool: Tool = 'build';
let night = false;
let visibleFloors = FLOORS;
let pointer: Vector2 | null = null;

const size = () => state.layout.size;
const cellCentre = (x: number, y: number) => new Vector3(x - size() / 2 + 0.5, 0, y - size() / 2 + 0.5);

/** Sizes the view so the block and its roads fit the window. */
function resize(): void {
  const aspect = innerWidth / innerHeight;
  const span = size() + 4;
  const height = Math.max((span * 1.45 * 1.3) / aspect, span * 1.05);
  Object.assign(camera, { left: (-height * aspect) / 2, right: (height * aspect) / 2, top: height / 2, bottom: -height / 2 });
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}

function startCamera(): void {
  controls.target.set(0, H, 0);
  const offset = new Vector3().setFromSpherical(new Spherical(
    40, MathUtils.degToRad(90 - look.startElevation), MathUtils.degToRad(look.startAzimuth)));
  camera.position.copy(controls.target).add(offset);
  camera.zoom = 1;
  resize();
  controls.update();
}

// Rooms ---------------------------------------------------------------------------------------

function rebuildRooms(): void {
  rooms.traverse((o) => (o as Mesh).geometry?.dispose());
  rooms.clear();
  const shown = { rooms: state.rooms.filter((r) => r.floor < visibleFloors) };
  for (const room of shown.rooms) {
    const group = buildRoom({
      room,
      faces: SIDES.map((side) => faceKind(state, shown, room, side)),
      roofed: !roomAt(state, { ...room, floor: room.floor + 1 }),
    });
    group.position.copy(cellCentre(room.x, room.y)).setY(room.floor * H);
    group.userData.room = room;
    group.children.forEach((mesh) => (mesh.userData.room = room));
    rooms.add(group);
  }
  updateFades();
}

/** Fades rooms on the camera's side of the courtyard where they cover it on screen. */
function updateFades(): void {
  const half = size() / 2 - ringDepth(state.layout);
  const screen = (x: number, y: number, z: number) => {
    const p = new Vector3(x, y, z).project(camera);
    return { x: p.x, y: p.y };
  };
  const yard = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, z]) => screen(x, 0, z));
  const toCamera = camera.position.clone().sub(controls.target).setY(0).normalize();
  for (const child of rooms.children) {
    const group = child as Group;
    const { x, y: base, z } = group.position;
    let fade = false;
    if (x * toCamera.x + z * toCamera.z > half * 0.5) {
      const corners = [];
      for (const dx of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) for (const dy of [0, H]) corners.push(screen(x + dx, base + dy, z + dz));
      fade = overlaps(convexHull(corners), yard);
    }
    setFaded(group, fade);
  }
}

// Picking and building ------------------------------------------------------------------------

const raycaster = new Raycaster();
const ground = new Plane(new Vector3(0, 1, 0), 0);
const ghost = new Group();
const ghostFill = new MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false });
const ghostLine = new LineBasicMaterial();
const ghostBox = new BoxGeometry(1.04, H * 1.02, 1.04);
ghost.add(new Mesh(ghostBox, ghostFill), new LineSegments(new EdgesGeometry(ghostBox), ghostLine));
scene.add(ghost);

interface Target {
  at: { x: number; y: number; floor: number };
  room?: Room;
  problem: string | null;
}

function target(): Target | null {
  if (!pointer) return null;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(rooms.children, true)[0];
  const room = hit?.object.userData.room as Room | undefined;
  if (tool === 'remove') {
    if (!room) return null;
    return { at: room, room, problem: removeProblem(state, room) };
  }
  let cell: { x: number; y: number } | undefined = room;
  if (!cell) {
    const point = raycaster.ray.intersectPlane(ground, new Vector3());
    if (!point) return null;
    cell = { x: Math.floor(point.x + size() / 2), y: Math.floor(point.z + size() / 2) };
    if (!inBlock(state.layout, cell)) return null;
  }
  const floor = isCourtyard(state.layout, cell) ? 0 : nextFloor(state, cell);
  const at = { x: cell.x, y: cell.y, floor };
  let problem = placeProblem(state, at);
  if (!problem && floor >= visibleFloors) problem = 'Show more floors to build there';
  return { at: { ...at, floor: Math.min(floor, FLOORS - 1) }, room, problem };
}

function describe(found: Target | null): string {
  if (!found) return 'Point at the block.';
  const { layout } = state;
  const { x, y, floor } = found.at;
  if (isCourtyard(layout, found.at)) return 'Courtyard';
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
  const lines = [floor === 0 ? 'Ground floor' : `Floor ${floor + 1}`];
  if (sides.some((c) => !inBlock(layout, c))) lines.push('Faces the street');
  if (sides.some((c) => isCourtyard(layout, c))) lines.push('Faces the courtyard');
  if (isGateway(layout, found.at)) lines.push('Over the gateway');
  if (tool === 'remove' && found.room?.old) lines.push('Old building, earthquake-prone');
  return lines.join('\n');
}

function hover(): void {
  const found = target();
  ghost.visible = !!found;
  if (found) {
    const color = found.problem ? 0xe5383b : 0x2fbf71;
    ghostFill.color.set(color);
    ghostLine.color.set(color);
    ghost.position.copy(cellCentre(found.at.x, found.at.y)).setY(found.at.floor * H + H / 2);
  }
  element('#details').textContent = describe(found);
  element('#problem').textContent = found?.problem ?? '';
}

function act(): void {
  const found = target();
  if (!found || found.problem) return;
  const result = tool === 'build' ? placeRoom(state, found.at) : removeRoom(state, found.room!);
  if (result.ok) state = result.state;
  rebuildRooms();
  hover();
}

// Controls ------------------------------------------------------------------------------------

/** Turns the camera a quarter at a time with Q, E and the buttons; right-drag turns freely. */
let turning: { from: number; to: number; t: number } | null = null;

function orbit(): Spherical {
  return new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
}

function setOrbit(change: (s: Spherical) => void): void {
  const s = orbit();
  change(s);
  s.makeSafe();
  camera.position.copy(controls.target).add(new Vector3().setFromSpherical(s));
  camera.lookAt(controls.target);
  updateFades();
  syncTilt();
}

function turn(step: number): void {
  const from = orbit().theta;
  turning = { from, to: (turning?.to ?? from) + (step * Math.PI) / 2, t: 0 };
}

function syncTilt(): void {
  element<HTMLInputElement>('#tilt').value = String(Math.round(90 - MathUtils.radToDeg(orbit().phi)));
}

function setTool(next: Tool): void {
  tool = next;
  for (const button of document.querySelectorAll<HTMLElement>('[data-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  }
  hover();
}

let press: { x: number; y: number; button: number } | null = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => (press = { x: e.clientX, y: e.clientY, button: e.button }));
canvas.addEventListener('pointermove', (e) => {
  pointer = new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (!press) hover();
});
canvas.addEventListener('pointerup', (e) => {
  const click = press?.button === 0 && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5;
  press = null;
  if (click) act();
  else hover();
});
canvas.addEventListener('pointerleave', () => {
  pointer = null;
  hover();
});
controls.addEventListener('change', () => {
  updateFades();
  syncTilt();
});

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const key = e.key.toLowerCase();
  if (key === 'q') turn(-1);
  else if (key === 'e') turn(1);
  else if (key === '1') setTool('build');
  else if (key === '2') setTool('remove');
});

element('#rotate-left').addEventListener('click', () => turn(-1));
element('#rotate-right').addEventListener('click', () => turn(1));
element('#night').addEventListener('click', (e) => {
  night = !night;
  (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(night));
  world.setNight(night);
});
for (const button of document.querySelectorAll<HTMLElement>('[data-tool]')) {
  button.addEventListener('click', () => setTool(button.dataset.tool as Tool));
}

const floors = element<HTMLInputElement>('#floors');
floors.max = String(FLOORS);
floors.value = String(FLOORS);
element('#floors-value').textContent = 'All';
floors.addEventListener('input', () => {
  visibleFloors = Number(floors.value);
  element('#floors-value').textContent = visibleFloors === FLOORS ? 'All' : String(visibleFloors);
  rebuildRooms();
});

const tilt = element<HTMLInputElement>('#tilt');
tilt.min = String(look.minElevation);
tilt.max = String(look.maxElevation);
tilt.addEventListener('input', () => setOrbit((s) => (s.phi = MathUtils.degToRad(90 - Number(tilt.value)))));

const sizeMenu = element<HTMLSelectElement>('#size');
for (const n of BLOCK_SIZES) sizeMenu.add(new Option(`${n} × ${n}`, String(n), n === DEFAULT_SIZE, n === DEFAULT_SIZE));
element('#new-game').addEventListener('click', () => {
  state = newGame(Number(sizeMenu.value));
  world.setLayout(state.layout);
  startCamera();
  rebuildRooms();
});

addEventListener('resize', resize);

// Start ---------------------------------------------------------------------------------------

world.setLayout(state.layout);
world.setNight(night);
startCamera();
rebuildRooms();
setTool('build');
syncTilt();

// Only in the dev server: lets browser tests place rooms and find a cell on screen.
if (import.meta.env.DEV) {
  Object.assign(window, {
    cityBlock: {
      place(list: [number, number, number][]) {
        for (const [x, y, floor] of list) {
          const result = placeRoom(state, { x, y, floor });
          if (result.ok) state = result.state;
        }
        rebuildRooms();
      },
      screenOf(x: number, y: number, floor: number) {
        const p = cellCentre(x, y).setY(floor * H).project(camera);
        return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
      },
    },
  });
}

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const seconds = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (turning) {
    turning.t = Math.min(1, turning.t + seconds / look.turnSeconds);
    const eased = turning.t < 0.5 ? 2 * turning.t ** 2 : 1 - (-2 * turning.t + 2) ** 2 / 2;
    const theta = turning.from + (turning.to - turning.from) * eased;
    setOrbit((s) => (s.theta = theta));
    if (turning.t === 1) turning = null;
  }
  controls.update();
  world.update(seconds);
  renderer.render(scene, camera);
});

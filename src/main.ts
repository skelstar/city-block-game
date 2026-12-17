import {
  BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, MathUtils, Mesh, MeshBasicMaterial, MOUSE,
  OrthographicCamera, PCFSoftShadowMap, Plane, Raycaster, Scene, Spherical, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import look from './data/look.json';
import {
  BLOCK_SIZES, DEFAULT_SIZE, FLOORS, inBlock, isCourtyard, isGateway, newGame, roomAt, type GameState, type Position, type Room,
} from './sim/block';
import { nextFloor, placeProblem, placeRoom, removeProblem, removeRoom } from './sim/commands';
import { availableMortgage, borrowMortgage, endMonth, repayMortgage, roomCost, runningCostPerRoom } from './sim/economy';
import { streetInfo, streetSides, useInfo, type Frontage } from './sim/neighbourhood';
import { newSeed } from './sim/random';
import { changeRent, eligibleRooms, initialRent, leaseAt, offerLease, tenantLabel } from './sim/tenants';
import { bands } from './render/neighbourhood';
import './ui/style.css';
import { buildRoom, H } from './render/buildings';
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
// Up and down pan; left and right turn the block instead (see the keydown handler).
controls.keys = { LEFT: '', UP: 'ArrowUp', RIGHT: '', BOTTOM: 'ArrowDown' };
controls.keyPanSpeed = 150;
controls.listenToKeyEvents(window);

const world = new World(scene);
const rooms = new Group();
scene.add(rooms);

let state: GameState = newGame(DEFAULT_SIZE, newSeed());
let tool: Tool = 'build';
let night = false;
let visibleFloors = FLOORS;
let pointer: Vector2 | null = null;

const size = () => state.layout.size;
const cellCentre = (x: number, y: number) => new Vector3(x - size() / 2 + 0.5, 0, y - size() / 2 + 0.5);

/** Sizes the view so the block and its roads fit the window. */
function resize(): void {
  const aspect = innerWidth / innerHeight;
  const span = size() + look.viewSpan;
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
      happiness: leaseAt(state, room)?.happiness,
    });
    group.position.copy(cellCentre(room.x, room.y)).setY(room.floor * H);
    group.userData.room = room;
    group.children.forEach((mesh) => (mesh.userData.room = room));
    rooms.add(group);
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
  for (const side of streetSides(layout, found.at)) lines.push(`Faces ${across(state.neighbourhood[side])}`);
  if (sides.some((c) => isCourtyard(layout, c))) lines.push('Faces the courtyard');
  if (isGateway(layout, found.at)) lines.push('Over the gateway');
  if (tool === 'remove' && found.room?.old) lines.push('Old building, earthquake-prone');
  if (found.room) {
    const lease = leaseAt(state, found.room);
    if (lease) {
      lines.push(`${tenantLabel(lease.tenant)} · ${money(lease.rent)}/month · Happiness ${lease.happiness}`);
      if (lease.notice) lines.push('Has given notice and will leave at the end of this month');
      lines.push(...lease.reasons);
    }
  }
  return lines.join('\n');
}

/** A street and what's across it, such as "Mill Lane, across from a park, by the bus stop". */
function across(f: Frontage): string {
  return `${f.name}, across from ${useInfo(f.across).name}${f.busStop ? ', by the bus stop' : ''}`;
}

/** What's under the pointer outside the block: a street, the property across it, or another block. */
function outside(): string | null {
  if (!pointer) return null;
  raycaster.setFromCamera(pointer, camera);
  const point = raycaster.ray.intersectPlane(ground, new Vector3());
  if (!point) return null;
  const b = bands(state.layout);
  const dx = Math.abs(point.x) - b.half;
  const dz = Math.abs(point.z) - b.half;
  if (dx <= 0 && dz <= 0) return null;
  if (Math.max(dx, dz) > b.end - b.half) return null;
  if (dx > b.outer - b.half && dz > b.outer - b.half) return 'Another block\nNot yours: you can only build on your own block.';
  const side = dz >= dx ? (point.z > 0 ? 'south' : 'north') : point.x > 0 ? 'east' : 'west';
  const f = state.neighbourhood[side];
  const street = `${f.name}\nA ${streetInfo(f.street).label}${f.busStop ? ', with a bus stop' : ''}`;
  const distance = Math.max(dx, dz);
  if (distance <= b.outer - b.half) return `${street}\nAcross the road: ${useInfo(f.across).name}`;
  return `Across ${f.name}: ${useInfo(f.across).name}\nNot yours: you can't build or change anything here.`;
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
  element('#details').textContent = found ? describe(found) : outside() ?? describe(null);
  element('#problem').textContent = found?.problem ?? '';
}

function act(): void {
  const found = target();
  if (!found || found.problem) return;
  const result = tool === 'build' ? placeRoom(state, found.at) : removeRoom(state, found.room!);
  if (result.ok) {
    state = result.state;
    updateEconomy();
    updateTenantPanel();
  }
  rebuildRooms();
  hover();
}

const money = (amount: number): string => new Intl.NumberFormat('en-NZ', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0,
}).format(amount);

function updateEconomy(): void {
  element('#month').textContent = String(state.month);
  element('#cash').textContent = money(state.cash);
  element('#mortgage').textContent = money(state.mortgage);
  const end = element<HTMLButtonElement>('#end-month');
  end.disabled = state.lost;
  end.textContent = state.lost ? 'Game over' : 'End month';
  element<HTMLButtonElement>('#repay').disabled = state.lost;
  element<HTMLButtonElement>('#borrow').disabled = state.lost || availableMortgage(state) === 0;
  element('#costs').textContent = `New room ${money(roomCost)} · Upkeep ${money(runningCostPerRoom)} per room/month`;
  element('#credit-limit').textContent = `Additional mortgage available: ${money(availableMortgage(state))}`;
}

function positionLabel(room: Position): string {
  return `(${room.x + 1}, ${room.y + 1}) · ${room.floor === 0 ? 'Ground floor' : `Floor ${room.floor + 1}`}`;
}

function updateTenantPanel(): void {
  const applicants = element<HTMLSelectElement>('#applicant-select');
  const oldApplicant = applicants.value;
  applicants.replaceChildren();
  state.applicants.forEach((applicant, index) => {
    applicants.add(new Option(`${tenantLabel(applicant.tenant)} · Applicant ${index + 1}`, applicant.id));
  });
  applicants.disabled = !state.applicants.length || state.lost;
  if (state.applicants.some((applicant) => applicant.id === oldApplicant)) applicants.value = oldApplicant;

  const applicant = state.applicants.find((item) => item.id === applicants.value);
  const roomsMenu = element<HTMLSelectElement>('#vacant-room');
  const oldRoom = roomsMenu.value;
  roomsMenu.replaceChildren();
  const candidates = applicant ? eligibleRooms(state, applicant.tenant) : [];
  candidates.forEach((room) => roomsMenu.add(new Option(positionLabel(room), `${room.x},${room.y},${room.floor}`)));
  roomsMenu.disabled = !candidates.length || state.lost;
  if (candidates.some((room) => `${room.x},${room.y},${room.floor}` === oldRoom)) roomsMenu.value = oldRoom;
  element<HTMLInputElement>('#lease-rent').value = applicant ? String(initialRent(applicant.tenant)) : '';
  element<HTMLButtonElement>('#offer-lease').disabled = !applicant || !candidates.length || state.lost;

  const leaseMenu = element<HTMLSelectElement>('#tenant-select');
  const oldLease = leaseMenu.value;
  leaseMenu.replaceChildren();
  state.leases.forEach((lease) => leaseMenu.add(new Option(`${tenantLabel(lease.tenant)} · ${positionLabel(lease)} · ${money(lease.rent)}`, lease.id)));
  leaseMenu.disabled = !state.leases.length || state.lost;
  if (state.leases.some((lease) => lease.id === oldLease)) leaseMenu.value = oldLease;
  const selectedLease = state.leases.find((lease) => lease.id === leaseMenu.value);
  element<HTMLInputElement>('#new-rent').value = selectedLease ? String(selectedLease.rent) : '';
  element<HTMLButtonElement>('#change-rent').disabled = !selectedLease || state.lost;

  const list = element<HTMLUListElement>('#tenant-list');
  list.replaceChildren();
  for (const lease of state.leases) {
    const item = document.createElement('li');
    item.textContent = `${tenantLabel(lease.tenant)} at ${positionLabel(lease)} · ${lease.happiness} happiness${lease.notice ? ' · notice given' : ''}`;
    item.title = lease.reasons.join('\n') || 'No current happiness changes';
    list.append(item);
  }
  if (!state.leases.length) {
    const emptyItem = document.createElement('li');
    emptyItem.textContent = 'No tenants yet';
    list.append(emptyItem);
  }
}

element('#applicant-select').addEventListener('change', updateTenantPanel);
element('#tenant-select').addEventListener('change', updateTenantPanel);
element('#offer-lease').addEventListener('click', () => {
  const applicantId = element<HTMLSelectElement>('#applicant-select').value;
  const [x, y, floor] = element<HTMLSelectElement>('#vacant-room').value.split(',').map(Number);
  const result = offerLease(state, applicantId, { x, y, floor }, Number(element<HTMLInputElement>('#lease-rent').value));
  if (!result.ok) {
    element('#tenant-action-result').textContent = result.reason;
    return;
  }
  state = result.state;
  element('#tenant-action-result').textContent = `Lease started with ${tenantLabel(state.leases.find((lease) => lease.id === applicantId)?.tenant ?? '')}.`;
  updateEconomy();
  updateTenantPanel();
  rebuildRooms();
});

element('#change-rent').addEventListener('click', () => {
  const result = changeRent(state, element<HTMLSelectElement>('#tenant-select').value, Number(element<HTMLInputElement>('#new-rent').value));
  if (!result.ok) {
    element('#tenant-action-result').textContent = result.reason;
    return;
  }
  state = result.state;
  element('#tenant-action-result').textContent = 'Rent updated.';
  updateEconomy();
  updateTenantPanel();
  rebuildRooms();
});

element('#end-month').addEventListener('click', () => {
  if (state.lost) return;
  const result = endMonth(state);
  state = result.state;
  const { report } = result;
  const tenantUpdates = [
    ...report.notices.map((tenant) => `${tenant} gave notice`),
    ...report.movedOut.map((tenant) => `${tenant} moved out`),
  ];
  element('#month-result').textContent = `Rent ${money(report.rent)} · Costs ${money(report.costs)} · Interest ${money(report.interest)} · Net ${money(report.net)} · ${report.applicants} new applicants${tenantUpdates.length ? ` · ${tenantUpdates.join(', ')}` : ''}${report.lost ? ' · You ran out of money.' : ''}`;
  updateEconomy();
  updateTenantPanel();
  rebuildRooms();
});

element('#repay').addEventListener('click', () => {
  const amount = Number(element<HTMLInputElement>('#repay-amount').value);
  const before = state.mortgage;
  state = repayMortgage(state, amount);
  element('#month-result').textContent = state.mortgage < before
    ? `Repaid ${money(before - state.mortgage)} of mortgage principal.`
    : 'No mortgage payment made.';
  updateEconomy();
});

element('#borrow').addEventListener('click', () => {
  const amount = Number(element<HTMLInputElement>('#borrow-amount').value);
  const before = state.mortgage;
  state = borrowMortgage(state, amount);
  element('#month-result').textContent = state.mortgage > before
    ? `Borrowed ${money(state.mortgage - before)} against rental income.`
    : 'No additional mortgage is available at the current rent.';
  updateEconomy();
});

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
  syncTilt();
}

const QUARTER = Math.PI / 2;
const START_AZIMUTH = MathUtils.degToRad(look.startAzimuth);

/**
 * Turns a quarter, easing in and out, and lands on one of the four corner views even after
 * free turning. Presses during a turn add up.
 */
function turn(step: number): void {
  const from = orbit().theta;
  const base = turning?.to ?? START_AZIMUTH + Math.round((from - START_AZIMUTH) / QUARTER) * QUARTER;
  turning = { from, to: base + step * QUARTER, t: 0 };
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
controls.addEventListener('change', syncTilt);

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const key = e.key.toLowerCase();
  if ((key === 'q' || key === 'arrowleft') && !e.repeat) turn(-1);
  else if ((key === 'e' || key === 'arrowright') && !e.repeat) turn(1);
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
  state = newGame(Number(sizeMenu.value), newSeed());
  world.setLayout(state.layout, state.neighbourhood);
  startCamera();
  rebuildRooms();
  element('#month-result').textContent = '';
  element('#tenant-action-result').textContent = '';
  updateEconomy();
  updateTenantPanel();
});

addEventListener('resize', resize);

// Start ---------------------------------------------------------------------------------------

world.setLayout(state.layout, state.neighbourhood);
world.setNight(night);
startCamera();
rebuildRooms();
setTool('build');
syncTilt();
updateEconomy();
updateTenantPanel();

// Only in the dev server: lets browser tests place rooms and find a cell on screen.
if (import.meta.env.DEV) {
  Object.assign(window, {
    cityBlock: {
      newGame(seed: number, blockSize = DEFAULT_SIZE) {
        state = newGame(blockSize, seed);
        world.setLayout(state.layout, state.neighbourhood);
        startCamera();
        rebuildRooms();
        updateEconomy();
        updateTenantPanel();
        return state.neighbourhood;
      },
      place(list: [number, number, number][]) {
        for (const [x, y, floor] of list) {
          const result = placeRoom(state, { x, y, floor });
          if (result.ok) state = result.state;
        }
        rebuildRooms();
        updateEconomy();
        updateTenantPanel();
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
  world.faceCamera(camera.position.clone().sub(controls.target));
  world.update(seconds);
  renderer.render(scene, camera);
});

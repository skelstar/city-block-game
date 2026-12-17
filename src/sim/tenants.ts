import config from '../data/tenants.json';
import type { Applicant, GameState, Lease, Position } from './block';
import { streetInfo, streetSides, useInfo } from './neighbourhood';
import { randomForMonth } from './random';
import neighbourhoodConfig from '../data/neighbourhood.json';

export type TenantType = keyof typeof config.tenants;
export interface TenantDefinition {
  label: string;
  kind: 'resident' | 'shop' | 'office';
  minFloor: number;
  maxFloor: number;
  rentMin: number;
  rentMax: number;
  rentTarget: number;
  applicantWeight: number;
  startingWeight: number;
  likesNeighbours: TenantType[];
  dislikesNeighbours: TenantType[];
  likesResidentNeighbours: boolean;
  likesAcross?: string[];
  likesFootTraffic?: boolean;
  noiseTolerance: number;
  likesHighFloor: boolean;
}

const definitions = config.tenants as Record<TenantType, TenantDefinition>;
const busStopLikedBy = neighbourhoodConfig.busStop.likedBy as string[];
export const tenantTypes = Object.keys(definitions) as TenantType[];
export const tenantInfo = (type: string): TenantDefinition | undefined => definitions[type as TenantType];
export const tenantLabel = (type: string): string => tenantInfo(type)?.label ?? type;

export function leaseAt(state: Pick<GameState, 'leases'>, at: Position): Lease | undefined {
  return state.leases.find((lease) => lease.x === at.x && lease.y === at.y && lease.floor === at.floor);
}

export function eligibleForRoom(state: Pick<GameState, 'rooms' | 'leases'>, type: string, at: Position): boolean {
  const definition = tenantInfo(type);
  const exists = state.rooms.some((room) => room.x === at.x && room.y === at.y && room.floor === at.floor);
  return !!definition && exists && !leaseAt(state, at) &&
    at.floor >= definition.minFloor && at.floor <= definition.maxFloor;
}

export function eligibleRooms(state: Pick<GameState, 'rooms' | 'leases'>, type: string): Position[] {
  return state.rooms.filter((room) => eligibleForRoom(state, type, room));
}

function isAdjacent(a: Position, b: Position): boolean {
  const sameFloor = a.floor === b.floor && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
  const sameColumn = a.x === b.x && a.y === b.y && Math.abs(a.floor - b.floor) === 1;
  return sameFloor || sameColumn;
}

export interface Happiness {
  score: number;
  reasons: string[];
}

export function happinessFor(state: GameState, tenant: Pick<Lease, 'tenant' | 'rent' | 'x' | 'y' | 'floor'>): Happiness {
  const definition = definitions[tenant.tenant as TenantType];
  if (!definition) return { score: config.baseHappiness, reasons: [] };
  const effects = config.effects;
  let score = config.baseHappiness;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(`${reason} (${points > 0 ? '+' : ''}${points})`);
  };

  for (const side of streetSides(state.layout, tenant)) {
    const frontage = state.neighbourhood[side];
    const across = useInfo(frontage.across);
    const liked = (across.likedBy as string[]).includes(tenant.tenant) || definition.likesAcross?.includes(frontage.across);
    const disliked = (across.dislikedBy as string[]).includes(tenant.tenant);
    if (liked) add(effects.likesAcross, `Likes ${across.name} across ${frontage.name}`);
    if (disliked) add(effects.dislikesAcross, `Dislikes ${across.name} across ${frontage.name}`);
    if (frontage.busStop && configBusLiked(frontage, tenant.tenant)) add(effects.busStopLiked, 'Likes the nearby bus stop');
    const street = streetInfo(frontage.street);
    if (definition.likesFootTraffic) {
      const traffic = street.footTraffic + across.footTraffic;
      if (traffic > 0) add(traffic * effects.footTrafficPerPoint, `Foot traffic on ${frontage.name}`);
    }
    const noise = street.noise + across.noise;
    if (noise > definition.noiseTolerance) {
      add((noise - definition.noiseTolerance) * effects.noisePerPoint, `Noise from ${frontage.name}`);
    }
    if (frontage.across && across.nightNoise > 0 && tenant.tenant === 'retiree') {
      add(across.nightNoise * effects.nightNoisePerPoint, `Night noise from ${frontage.name}`);
    }
    if (across.outlook > 1) add(effects.goodOutlook, 'Good outlook');
    if (across.outlook < 0) add(effects.poorOutlook, 'Poor outlook');
  }

  const nearby = state.leases.filter((other) => other.id !== ('id' in tenant ? tenant.id : '') && isAdjacent(tenant, other));
  for (const other of nearby) {
    if (definition.likesNeighbours.includes(other.tenant as TenantType)) {
      add(effects.likesNeighbour, `${tenantLabel(tenant.tenant)} nearby`);
    }
    if (definition.dislikesNeighbours.includes(other.tenant as TenantType)) {
      add(effects.dislikesNeighbour, `${tenantLabel(other.tenant)} nearby`);
    }
    if (definition.likesResidentNeighbours && tenantInfo(other.tenant)?.kind === 'resident') {
      add(effects.likesResidentNeighbour, 'Residents nearby');
    }
  }
  if (definition.likesHighFloor && tenant.floor >= 2) add(effects.highFloor, 'High floor');
  if (tenant.rent > definition.rentTarget) {
    const steps = Math.floor((tenant.rent - definition.rentTarget) / 500);
    if (steps > 0) add(steps * effects.highRentPer500, 'Rent is above target');
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}

function configBusLiked(frontage: GameState['neighbourhood']['north'], type: string): boolean {
  return frontage.busStop && busStopLikedBy.includes(type);
}

export function initialRent(type: string): number {
  const definition = tenantInfo(type);
  return definition ? definition.rentTarget : 0;
}

export type TenantResult = { ok: true; state: GameState } | { ok: false; reason: string };

export function offerLease(state: GameState, applicantId: string, at: Position, rent: number): TenantResult {
  if (state.lost) return { ok: false, reason: 'The game is over' };
  const applicant = state.applicants.find((item) => item.id === applicantId);
  if (!applicant) return { ok: false, reason: 'That applicant is no longer available' };
  if (!eligibleForRoom(state, applicant.tenant, at)) return { ok: false, reason: 'That tenant cannot take this room' };
  const definition = definitions[applicant.tenant as TenantType];
  if (!Number.isFinite(rent) || rent < definition.rentMin || rent > definition.rentMax) {
    return { ok: false, reason: `Rent must be between $${definition.rentMin} and $${definition.rentMax}` };
  }
  const bare = {
    id: applicant.id, tenant: applicant.tenant, ...at, rent: Math.floor(rent),
    happiness: config.baseHappiness, lowHappinessMonths: 0, notice: false, reasons: [] as string[],
  };
  const happiness = happinessFor(state, bare);
  const lease: Lease = { ...bare, happiness: happiness.score, reasons: happiness.reasons };
  return {
    ok: true,
    state: {
      ...state,
      leases: [...state.leases, lease],
      applicants: state.applicants.filter((item) => item.id !== applicantId),
    },
  };
}

export function changeRent(state: GameState, leaseId: string, rent: number): TenantResult {
  if (state.lost) return { ok: false, reason: 'The game is over' };
  const lease = state.leases.find((item) => item.id === leaseId);
  if (!lease) return { ok: false, reason: 'There is no lease selected' };
  const definition = definitions[lease.tenant as TenantType];
  if (!Number.isFinite(rent) || rent < definition.rentMin || rent > definition.rentMax) {
    return { ok: false, reason: `Rent must be between $${definition.rentMin} and $${definition.rentMax}` };
  }
  const changed = { ...lease, rent: Math.floor(rent) };
  const happiness = happinessFor({ ...state, leases: state.leases.map((item) => item.id === leaseId ? changed : item) }, changed);
  return {
    ok: true,
    state: {
      ...state,
      leases: state.leases.map((item) => item.id === leaseId
        ? { ...changed, happiness: happiness.score, reasons: happiness.reasons }
        : item),
    },
  };
}

/** Create the partly let old row described by the game setup. */
export function createStartingLeases(seed: number, state: GameState): Lease[] {
  const oldRooms = state.rooms.filter((room) => room.old);
  const rand = randomForMonth(seed, -1);
  const shuffled = [...oldRooms];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const occupiedCount = Math.floor(oldRooms.length * config.startingLeaseFraction);
  const leases: Lease[] = [];
  for (const [index, room] of shuffled.slice(0, occupiedCount).entries()) {
    const pool = tenantTypes.filter((type) => definitions[type].startingWeight > 0 &&
      room.floor >= definitions[type].minFloor && room.floor <= definitions[type].maxFloor);
    const weighted = pool.flatMap((type) => Array.from({ length: definitions[type].startingWeight }, () => type));
    const tenant = weighted[Math.floor(rand() * weighted.length)];
    const bare = {
      id: `initial-${index}`, tenant, x: room.x, y: room.y, floor: room.floor,
      rent: initialRent(tenant), happiness: config.baseHappiness, lowHappinessMonths: 0,
      notice: false, reasons: [] as string[],
    };
    const happiness = happinessFor({ ...state, leases }, bare);
    leases.push({ ...bare, happiness: happiness.score, reasons: happiness.reasons });
  }
  const fullState = { ...state, leases };
  return leases.map((lease) => {
    const happiness = happinessFor(fullState, lease);
    return { ...lease, happiness: happiness.score, reasons: happiness.reasons };
  });
}

export function generateApplicants(seed: number, month: number, state: Pick<GameState, 'layout' | 'neighbourhood' | 'rooms' | 'leases'>): Applicant[] {
  const vacancies = state.rooms.filter((room) => !leaseAt(state, room));
  if (!vacancies.length) return [];
  const pool = tenantTypes.filter((type) => definitions[type].applicantWeight > 0 &&
    vacancies.some((room) => room.floor >= definitions[type].minFloor && room.floor <= definitions[type].maxFloor));
  if (!pool.length) return [];
  const rand = randomForMonth(seed, month);
  const applicants: Applicant[] = [];
  for (let index = 0; index < config.applicantsPerMonth; index++) {
    const weighted = pool.flatMap((type) => Array.from({ length: definitions[type].applicantWeight }, () => type));
    const tenant = weighted[Math.floor(rand() * weighted.length)];
    applicants.push({ id: `${month}-${index}-${Math.floor(rand() * 1_000_000)}`, tenant });
  }
  return applicants;
}

export interface TenantChanges {
  leases: Lease[];
  movedOut: string[];
  notices: string[];
}

export function advanceTenants(state: GameState): TenantChanges {
  const remaining = state.leases.filter((lease) => !lease.notice);
  const movedOut = state.leases.filter((lease) => lease.notice).map((lease) => lease.id);
  const updated = remaining.map((lease) => {
    const happiness = happinessFor(state, lease);
    const lowHappinessMonths = happiness.score < config.unhappyBelow ? lease.lowHappinessMonths + 1 : 0;
    const notice = lowHappinessMonths >= config.noticeAfterMonths;
    return { ...lease, happiness: happiness.score, reasons: happiness.reasons, lowHappinessMonths, notice };
  });
  return {
    leases: updated,
    movedOut,
    notices: updated.filter((lease) => lease.notice && !state.leases.find((old) => old.id === lease.id)?.notice)
      .map((lease) => lease.id),
  };
}

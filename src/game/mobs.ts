import { BlockId, isBlockLiquid, isBlockSolid } from './blocks';
import { CHUNK_HEIGHT, WATER_LEVEL, worldToChunkCoord, type VoxelWorld } from './voxelWorld';

export type MobKind = 'sheep' | 'pig' | 'slime';

export interface MobSpec {
  kind: MobKind;
  name: string;
  halfWidth: number;
  height: number;
  walkSpeed: number;
  fleeSpeed: number;
  jumpVelocity: number;
  maxHp: number;
  particleColor: number;
  hostile: boolean;
}

export const MOB_SPECS: Record<MobKind, MobSpec> = {
  sheep: {
    kind: 'sheep',
    name: 'Овца',
    halfWidth: 0.42,
    height: 1.15,
    walkSpeed: 1.45,
    fleeSpeed: 3.3,
    jumpVelocity: 6.4,
    maxHp: 3,
    particleColor: 0xf0ece0,
    hostile: false,
  },
  pig: {
    kind: 'pig',
    name: 'Поросёнок',
    halfWidth: 0.4,
    height: 0.92,
    walkSpeed: 1.6,
    fleeSpeed: 3.5,
    jumpVelocity: 6.4,
    maxHp: 3,
    particleColor: 0xf0a6a6,
    hostile: false,
  },
  slime: {
    kind: 'slime',
    name: 'Слизень',
    halfWidth: 0.44,
    height: 0.88,
    walkSpeed: 2.1,
    fleeSpeed: 2.6,
    jumpVelocity: 6.9,
    maxHp: 3,
    particleColor: 0x62d94e,
    hostile: true,
  },
};

export const MOB_KINDS: readonly MobKind[] = ['sheep', 'pig', 'slime'];

export interface MobState {
  id: number;
  kind: MobKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  targetYaw: number;
  onGround: boolean;
  inWater: boolean;
  hp: number;
  maxHp: number;
  walkPhase: number;
  decisionTimer: number;
  hopTimer: number;
  moving: boolean;
  hurtTimer: number;
  fleeTimer: number;
  squash: number;
  bumpCooldown: number;
}

export interface MobHit {
  mob: MobState;
  distance: number;
}

export interface MobUpdateResult {
  despawnedIds: number[];
  playerBumpX: number;
  playerBumpY: number;
  playerBumpZ: number;
  bumped: boolean;
}

const MOB_GRAVITY = 22.0;
const MOB_MAX_FALL = 22.0;
export const MAX_ACTIVE_MOBS = 14;
export const MOB_DESPAWN_RADIUS = 50;

let nextMobId = 1;

function createRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createMobState(kind: MobKind, x: number, y: number, z: number, yaw = 0): MobState {
  const spec = MOB_SPECS[kind];
  return {
    id: nextMobId++,
    kind,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    targetYaw: yaw,
    onGround: false,
    inWater: false,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    walkPhase: Math.random() * Math.PI * 2,
    decisionTimer: 1.0 + Math.random() * 2.5,
    hopTimer: 0.4 + Math.random() * 0.9,
    moving: Math.random() > 0.35,
    hurtTimer: 0,
    fleeTimer: 0,
    squash: 1,
    bumpCooldown: 0,
  };
}

function mobCollidesSolid(world: VoxelWorld, cx: number, cy: number, cz: number, spec: MobSpec): boolean {
  const eps = 1e-3;
  const minX = Math.floor(cx - spec.halfWidth + eps);
  const maxX = Math.floor(cx + spec.halfWidth - eps);
  const minY = Math.floor(cy + eps);
  const maxY = Math.floor(cy + spec.height - eps);
  const minZ = Math.floor(cz - spec.halfWidth + eps);
  const maxZ = Math.floor(cz + spec.halfWidth - eps);

  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        if (isBlockSolid(world.getBlock(x, y, z))) {
          return true;
        }
      }
    }
  }
  return false;
}

function findSpawnSpot(
  world: VoxelWorld,
  centerX: number,
  centerZ: number,
  minRadius: number,
  maxRadius: number,
  rng: () => number,
): { x: number; y: number; z: number } | null {
  for (let attempt = 0; attempt < 24; attempt++) {
    const angle = rng() * Math.PI * 2;
    const dist = minRadius + rng() * (maxRadius - minRadius);
    const tx = Math.floor(centerX + Math.cos(angle) * dist);
    const tz = Math.floor(centerZ + Math.sin(angle) * dist);

    // Only spawn inside already-loaded chunks so ambient spawning never forces off-screen chunk generation
    if (!world.hasChunk(worldToChunkCoord(tx), worldToChunkCoord(tz))) continue;
    const surfaceY = world.getSurfaceYAt(tx, tz);
    if (surfaceY < WATER_LEVEL + 1 || surfaceY >= CHUNK_HEIGHT - 4) continue;

    const ground = world.getBlock(tx, surfaceY, tz);
    if (ground !== BlockId.GRASS && ground !== BlockId.SAND) continue;
    if (isBlockSolid(world.getBlock(tx, surfaceY + 1, tz))) continue;
    if (isBlockSolid(world.getBlock(tx, surfaceY + 2, tz))) continue;
    if (isBlockLiquid(world.getBlock(tx, surfaceY + 1, tz))) continue;

    return {
      x: tx + 0.5,
      y: surfaceY + 1.01,
      z: tz + 0.5,
    };
  }
  return null;
}

export function spawnInitialMobs(
  world: VoxelWorld,
  playerX: number,
  playerZ: number,
  focusX: number,
  focusZ: number,
  seed = 4242,
): MobState[] {
  const rng = createRng(seed);
  const mobs: MobState[] = [];

  // Seed scenic mobs near the title focus & spawn clearing so they are immediately visible
  const guaranteed: Array<{ kind: MobKind; cx: number; cz: number; minR: number; maxR: number }> = [
    { kind: 'sheep', cx: playerX, cz: playerZ, minR: 5, maxR: 11 },
    { kind: 'pig', cx: playerX, cz: playerZ, minR: 6, maxR: 13 },
    { kind: 'slime', cx: playerX, cz: playerZ, minR: 8, maxR: 15 },
    { kind: 'sheep', cx: focusX, cz: focusZ, minR: 2, maxR: 10 },
    { kind: 'sheep', cx: focusX, cz: focusZ, minR: 3, maxR: 12 },
    { kind: 'pig', cx: focusX, cz: focusZ, minR: 3, maxR: 11 },
    { kind: 'slime', cx: focusX, cz: focusZ, minR: 4, maxR: 13 },
  ];

  for (const item of guaranteed) {
    const spot = findSpawnSpot(world, item.cx, item.cz, item.minR, item.maxR, rng);
    if (spot) {
      mobs.push(createMobState(item.kind, spot.x, spot.y, spot.z, rng() * Math.PI * 2));
    }
  }

  // Fill remaining ambient wildlife around player
  while (mobs.length < MAX_ACTIVE_MOBS) {
    const pick = rng();
    const kind: MobKind = pick < 0.42 ? 'sheep' : pick < 0.78 ? 'pig' : 'slime';
    const spot = findSpawnSpot(world, playerX, playerZ, 8, 32, rng);
    if (!spot) break;
    mobs.push(createMobState(kind, spot.x, spot.y, spot.z, rng() * Math.PI * 2));
  }

  return mobs;
}

export function trySpawnAmbientMob(
  world: VoxelWorld,
  existing: readonly MobState[],
  playerX: number,
  playerZ: number,
  rng: () => number = Math.random,
): MobState | null {
  if (existing.length >= MAX_ACTIVE_MOBS) return null;
  const pick = rng();
  const kind: MobKind = pick < 0.42 ? 'sheep' : pick < 0.78 ? 'pig' : 'slime';
  const spot = findSpawnSpot(world, playerX, playerZ, 12, 34, rng);
  if (!spot) return null;
  return createMobState(kind, spot.x, spot.y, spot.z, rng() * Math.PI * 2);
}

function normalizeAngleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function isDropUnsafe(world: VoxelWorld, nx: number, y: number, nz: number): boolean {
  const bx = Math.floor(nx);
  const bz = Math.floor(nz);
  const base = Math.floor(y - 0.1);
  for (let drop = 0; drop <= 3; drop++) {
    const by = base - drop;
    if (by < 0) return true;
    const b = world.getBlock(bx, by, bz);
    if (isBlockLiquid(b)) return true;
    if (isBlockSolid(b)) return false;
  }
  return true;
}

export function stepMobs(
  mobs: MobState[],
  world: VoxelWorld,
  playerX: number,
  playerY: number,
  playerZ: number,
  rawDt: number,
  activeGameplay: boolean,
): MobUpdateResult {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const result: MobUpdateResult = {
    despawnedIds: [],
    playerBumpX: 0,
    playerBumpY: 0,
    playerBumpZ: 0,
    bumped: false,
  };
  if (dt <= 0) return result;

  for (let i = mobs.length - 1; i >= 0; i--) {
    const m = mobs[i];
    const spec = MOB_SPECS[m.kind];

    const dxP = playerX - m.x;
    const dzP = playerZ - m.z;
    const horizDistSq = dxP * dxP + dzP * dzP;
    if (activeGameplay && horizDistSq > MOB_DESPAWN_RADIUS * MOB_DESPAWN_RADIUS) {
      result.despawnedIds.push(m.id);
      mobs.splice(i, 1);
      continue;
    }

    if (m.hurtTimer > 0) m.hurtTimer = Math.max(0, m.hurtTimer - dt);
    if (m.fleeTimer > 0) m.fleeTimer = Math.max(0, m.fleeTimer - dt);
    if (m.bumpCooldown > 0) m.bumpCooldown = Math.max(0, m.bumpCooldown - dt);
    m.squash += (1 - m.squash) * Math.min(1, dt * 10);

    // Immersion check
    const blockAtFeet = world.getBlock(Math.floor(m.x), Math.floor(m.y + 0.2), Math.floor(m.z));
    m.inWater = isBlockLiquid(blockAtFeet);

    // Decide heading & movement intent
    const horizDist = Math.sqrt(horizDistSq);
    let desiredSpeed = spec.walkSpeed;
    let shouldWanderMove = m.moving;

    if (m.fleeTimer > 0 && !spec.hostile) {
      // Passive mobs flee briefly away from player after being hit
      m.targetYaw = Math.atan2(m.x - playerX, m.z - playerZ);
      desiredSpeed = spec.fleeSpeed;
      shouldWanderMove = true;
    } else if (spec.hostile && activeGameplay && horizDist < 13 && horizDist > 0.35) {
      // Slimes playfully hop toward the player
      m.targetYaw = Math.atan2(dxP, dzP);
      desiredSpeed = spec.walkSpeed;
      shouldWanderMove = true;
    } else if (!spec.hostile && horizDist < 4.5 && horizDist > 0.8 && !m.moving) {
      // Curious sheep/pigs look toward a nearby player while paused
      m.targetYaw = Math.atan2(dxP, dzP);
    } else {
      m.decisionTimer -= dt;
      if (m.decisionTimer <= 0) {
        if (Math.random() < 0.34) {
          m.moving = false;
          m.decisionTimer = 1.2 + Math.random() * 2.4;
        } else {
          m.moving = true;
          m.targetYaw = m.yaw + (Math.random() - 0.5) * Math.PI * 1.4;
          m.decisionTimer = 1.8 + Math.random() * 3.0;
        }
      }
      shouldWanderMove = m.moving;
    }

    // Smooth yaw turn
    const turnRate = m.fleeTimer > 0 ? 9.5 : 4.2;
    const diff = normalizeAngleDiff(m.yaw, m.targetYaw);
    m.yaw += diff * Math.min(1, turnRate * dt);

    const dirX = Math.sin(m.yaw);
    const dirZ = Math.cos(m.yaw);

    // Avoid walking straight off cliffs or deep into water when wandering peacefully
    if (shouldWanderMove && m.onGround && m.fleeTimer <= 0 && !spec.hostile) {
      const lookX = m.x + dirX * 1.1;
      const lookZ = m.z + dirZ * 1.1;
      if (isDropUnsafe(world, lookX, m.y, lookZ)) {
        m.targetYaw = m.yaw + Math.PI * (0.65 + Math.random() * 0.6);
        shouldWanderMove = false;
      }
    }

    // Horizontal acceleration (slimes only push noticeably while hopping or sliding)
    const targetVx = shouldWanderMove ? dirX * desiredSpeed : 0;
    const targetVz = shouldWanderMove ? dirZ * desiredSpeed : 0;
    const accel = m.kind === 'slime' ? (m.onGround ? 4.5 : 2.8) : m.onGround ? 8.5 : 3.2;
    const blend = 1 - Math.exp(-accel * dt);
    m.vx += (targetVx - m.vx) * blend;
    m.vz += (targetVz - m.vz) * blend;

    // Slime hops periodically
    if (m.kind === 'slime' && m.onGround && !m.inWater) {
      m.hopTimer -= dt;
      if (m.hopTimer <= 0) {
        m.vy = spec.jumpVelocity;
        m.onGround = false;
        m.squash = 1.38;
        m.hopTimer = activeGameplay && horizDist < 13 ? 0.65 + Math.random() * 0.45 : 1.1 + Math.random() * 0.9;
        if (shouldWanderMove) {
          m.vx = dirX * (desiredSpeed * 1.45);
          m.vz = dirZ * (desiredSpeed * 1.45);
        }
      }
    }

    // Water buoyancy vs gravity
    if (m.inWater) {
      m.vy = Math.min(2.6, m.vy + 11.5 * dt);
      m.vy *= Math.exp(-3.0 * dt);
    } else {
      m.vy = Math.max(-MOB_MAX_FALL, m.vy - MOB_GRAVITY * dt);
    }

    // Axis-separated voxel collision + auto step-jump over 1-block ledges
    const prevX = m.x;
    const prevZ = m.z;
    let blockedHoriz = false;

    const nextX = m.x + m.vx * dt;
    if (!mobCollidesSolid(world, nextX, m.y, m.z, spec)) {
      m.x = nextX;
    } else {
      m.vx = 0;
      blockedHoriz = true;
    }

    const nextZ = m.z + m.vz * dt;
    if (!mobCollidesSolid(world, m.x, m.y, nextZ, spec)) {
      m.z = nextZ;
    } else {
      m.vz = 0;
      blockedHoriz = true;
    }

    if (blockedHoriz && shouldWanderMove && m.onGround) {
      // Hop onto 1-block obstacles; otherwise pick a fresh heading
      if (!mobCollidesSolid(world, m.x + dirX * 0.65, m.y + 1.05, m.z + dirZ * 0.65, spec)) {
        m.vy = spec.jumpVelocity;
        m.onGround = false;
        if (m.kind === 'slime') m.squash = 1.32;
      } else {
        m.targetYaw = m.yaw + Math.PI * (0.55 + Math.random() * 0.7);
      }
    }

    const wasOnGround = m.onGround;
    const nextY = m.y + m.vy * dt;
    if (!mobCollidesSolid(world, m.x, nextY, m.z, spec)) {
      m.y = nextY;
      m.onGround = false;
    } else {
      if (m.vy < 0) {
        m.y = Math.floor(nextY) + 1;
        m.onGround = true;
        if (!wasOnGround && m.kind === 'slime') {
          m.squash = 0.68;
        }
      }
      m.vy = 0;
    }

    // Safety floor guard
    if (m.y < 1) {
      m.y = 2;
      m.vy = 0;
      m.onGround = true;
    }

    // Advance walk cycle proportional to actual speed
    const moved = Math.hypot(m.x - prevX, m.z - prevZ);
    if (moved > 1e-4 && m.onGround) {
      m.walkPhase += moved * (m.kind === 'pig' ? 9.5 : 7.8);
    }

    // Playful slime bump against player during active play
    if (spec.hostile && activeGameplay && m.bumpCooldown <= 0 && horizDist < spec.halfWidth + 0.42) {
      const yDiff = Math.abs(playerY - m.y);
      if (yDiff < 1.5 && horizDist > 0.01) {
        const nx = dxP / horizDist;
        const nz = dzP / horizDist;
        result.playerBumpX += nx * 5.2;
        result.playerBumpY = Math.max(result.playerBumpY, 3.6);
        result.playerBumpZ += nz * 5.2;
        result.bumped = true;
        m.bumpCooldown = 1.1;
        m.vx -= nx * 2.2;
        m.vz -= nz * 2.2;
        m.squash = 0.62;
      }
    }
  }

  return result;
}

export function applyHitToMob(
  mob: MobState,
  dirX: number,
  dirZ: number,
): { defeated: boolean } {
  mob.hp -= 1;
  mob.hurtTimer = 0.24;
  mob.fleeTimer = 2.6;
  const len = Math.hypot(dirX, dirZ) || 1;
  const kx = dirX / len;
  const kz = dirZ / len;
  mob.vx = kx * 5.4;
  mob.vz = kz * 5.4;
  mob.vy = Math.max(mob.vy, 4.4);
  mob.onGround = false;
  if (mob.kind === 'slime') {
    mob.squash = 0.58;
  }
  return { defeated: mob.hp <= 0 };
}

/**
 * Exact slab ray-AABB intersection against active mobs.
 * Returns the closest intersected mob within maxDist.
 */
export function raycastMobs(
  mobs: readonly MobState[],
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDist = 5.5,
): MobHit | null {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-8) return null;
  const dx = dirX / len;
  const dy = dirY / len;
  const dz = dirZ / len;

  let closest: MobHit | null = null;
  let bestT = maxDist;

  for (const mob of mobs) {
    const spec = MOB_SPECS[mob.kind];
    const minX = mob.x - spec.halfWidth;
    const maxX = mob.x + spec.halfWidth;
    const minY = mob.y;
    const maxY = mob.y + spec.height;
    const minZ = mob.z - spec.halfWidth;
    const maxZ = mob.z + spec.halfWidth;

    let tMin = 0;
    let tMax = bestT;

    const axes: Array<[number, number, number, number]> = [
      [originX, dx, minX, maxX],
      [originY, dy, minY, maxY],
      [originZ, dz, minZ, maxZ],
    ];
    let hit = true;
    for (const [o, d, lo, hi] of axes) {
      if (Math.abs(d) < 1e-8) {
        if (o < lo || o > hi) {
          hit = false;
          break;
        }
      } else {
        const inv = 1 / d;
        let t1 = (lo - o) * inv;
        let t2 = (hi - o) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) {
          hit = false;
          break;
        }
      }
    }

    if (hit && tMin >= 0 && tMin < bestT) {
      bestT = tMin;
      closest = { mob, distance: tMin };
    }
  }

  return closest;
}

import { BlockId, isBlockLiquid, isBlockSolid } from './blocks';
import { CHUNK_HEIGHT, type VoxelWorld } from './voxelWorld';

export const PLAYER_HALF_WIDTH = 0.30;
export const PLAYER_HEIGHT = 1.72;
export const EYE_HEIGHT = 1.54;

export const WALK_SPEED = 4.9;
export const SPRINT_SPEED = 7.6;
export const WATER_SPEED = 3.2;
export const GRAVITY = 25.5;
export const JUMP_VELOCITY = 8.6;
export const MAX_FALL_SPEED = 28.0;

export const COYOTE_TIME = 0.10;
export const JUMP_BUFFER_TIME = 0.12;

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  inWater: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  walkDistance: number;
  isSprinting: boolean;
}

export interface PlayerInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  sprint: boolean;
}

export interface VoxelHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  block: BlockId;
  distance: number;
}

export interface PhysicsStepEvents {
  jumped: boolean;
  landed: boolean;
  stepped: boolean;
  waterSplash: boolean;
}

export function createInitialPlayerState(x: number, y: number, z: number, yaw = 0): PlayerState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: -0.08,
    onGround: false,
    inWater: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    walkDistance: 0,
    isSprinting: false,
  };
}

export function doesBlockOverlapPlayer(
  bx: number,
  by: number,
  bz: number,
  player: Pick<PlayerState, 'x' | 'y' | 'z'>,
): boolean {
  const minX = player.x - PLAYER_HALF_WIDTH;
  const maxX = player.x + PLAYER_HALF_WIDTH;
  const minY = player.y;
  const maxY = player.y + PLAYER_HEIGHT;
  const minZ = player.z - PLAYER_HALF_WIDTH;
  const maxZ = player.z + PLAYER_HALF_WIDTH;

  return (
    bx + 1 > minX &&
    bx < maxX &&
    by + 1 > minY &&
    by < maxY &&
    bz + 1 > minZ &&
    bz < maxZ
  );
}

function collidesSolid(
  world: VoxelWorld,
  cx: number,
  cy: number,
  cz: number,
): boolean {
  const eps = 1e-4;
  const minX = Math.floor(cx - PLAYER_HALF_WIDTH + eps);
  const maxX = Math.floor(cx + PLAYER_HALF_WIDTH - eps);
  const minY = Math.floor(cy + eps);
  const maxY = Math.floor(cy + PLAYER_HEIGHT - eps);
  const minZ = Math.floor(cz - PLAYER_HALF_WIDTH + eps);
  const maxZ = Math.floor(cz + PLAYER_HALF_WIDTH - eps);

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

export function stepPlayerPhysics(
  player: PlayerState,
  input: PlayerInput,
  world: VoxelWorld,
  rawDt: number,
): PhysicsStepEvents {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const events: PhysicsStepEvents = {
    jumped: false,
    landed: false,
    stepped: false,
    waterSplash: false,
  };

  if (dt <= 0) return events;

  const wasOnGround = player.onGround;
  const wasInWater = player.inWater;

  // Check liquid immersion at feet and torso
  const feetBlock = world.getBlock(Math.floor(player.x), Math.floor(player.y + 0.2), Math.floor(player.z));
  const waistBlock = world.getBlock(Math.floor(player.x), Math.floor(player.y + 0.9), Math.floor(player.z));
  player.inWater = isBlockLiquid(feetBlock) || isBlockLiquid(waistBlock);
  if (player.inWater && !wasInWater) {
    events.waterSplash = true;
  }

  // Update coyote & jump buffer timers
  if (player.onGround) {
    player.coyoteTimer = COYOTE_TIME;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  if (input.jumpJustPressed) {
    player.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  // Desired horizontal direction from yaw (Three.js camera looks down -Z when yaw=0)
  const forwardAxis = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const strafeAxis = (input.right ? 1 : 0) - (input.left ? 1 : 0);

  let wishX = 0;
  let wishZ = 0;
  if (forwardAxis !== 0 || strafeAxis !== 0) {
    const sinY = Math.sin(player.yaw);
    const cosY = Math.cos(player.yaw);
    const fx = -sinY;
    const fz = -cosY;
    const rx = cosY;
    const rz = -sinY;

    wishX = fx * forwardAxis + rx * strafeAxis;
    wishZ = fz * forwardAxis + rz * strafeAxis;
    const len = Math.hypot(wishX, wishZ);
    if (len > 1e-5) {
      wishX /= len;
      wishZ /= len;
    }
  }

  const sprinting = input.sprint && forwardAxis > 0 && !player.inWater;
  player.isSprinting = sprinting;
  const targetSpeed = player.inWater ? WATER_SPEED : sprinting ? SPRINT_SPEED : WALK_SPEED;

  const accel = player.onGround ? 18 : player.inWater ? 9 : 6.5;
  const blend = 1 - Math.exp(-accel * dt);
  player.vx += (wishX * targetSpeed - player.vx) * blend;
  player.vz += (wishZ * targetSpeed - player.vz) * blend;

  // Vertical motion: water buoyancy vs normal gravity
  if (player.inWater) {
    if (input.jumpHeld) {
      player.vy = Math.min(4.2, player.vy + 14 * dt);
    } else {
      player.vy = Math.max(-2.6, player.vy - 6.0 * dt);
    }
    player.vy *= Math.exp(-2.8 * dt);
  } else {
    // Jump trigger with coyote time and input buffering
    if (player.jumpBufferTimer > 0 && player.coyoteTimer > 0) {
      player.vy = JUMP_VELOCITY;
      player.onGround = false;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      events.jumped = true;
    }

    // Variable jump height if space released while rising
    if (!input.jumpHeld && player.vy > 3.2) {
      player.vy *= 0.86;
    }

    player.vy = Math.max(-MAX_FALL_SPEED, player.vy - GRAVITY * dt);
  }

  // Axis-separated collision resolution (X -> Z -> Y)
  const prevX = player.x;
  const prevZ = player.z;

  const nextX = player.x + player.vx * dt;
  if (!collidesSolid(world, nextX, player.y, player.z)) {
    player.x = nextX;
  } else {
    player.vx = 0;
  }

  const nextZ = player.z + player.vz * dt;
  if (!collidesSolid(world, player.x, player.y, nextZ)) {
    player.z = nextZ;
  } else {
    player.vz = 0;
  }

  const nextY = player.y + player.vy * dt;
  if (!collidesSolid(world, player.x, nextY, player.z)) {
    player.y = nextY;
    player.onGround = false;
  } else {
    if (player.vy < 0) {
      player.y = Math.floor(nextY) + 1;
      player.onGround = true;
      if (!wasOnGround && player.vy < -3.5) {
        events.landed = true;
      }
    } else if (player.vy > 0) {
      player.y = Math.ceil(nextY + PLAYER_HEIGHT) - 1 - PLAYER_HEIGHT - 1e-4;
    }
    player.vy = 0;
  }

  // Safety floor guard
  if (player.y < 1) {
    player.y = 2;
    player.vy = 0;
    player.onGround = true;
  }

  // Distance-synced footstep cadence
  const movedHoriz = Math.hypot(player.x - prevX, player.z - prevZ);
  if (player.onGround && movedHoriz > 1e-4) {
    const prevCycle = Math.floor(player.walkDistance / 1.9);
    player.walkDistance += movedHoriz;
    if (Math.floor(player.walkDistance / 1.9) > prevCycle) {
      events.stepped = true;
    }
  }

  return events;
}

/**
 * Exact Amanatides & Woo 3D DDA voxel raycast.
 * Returns the first targetable non-air block along the ray within maxDist.
 */
export function raycastVoxel(
  world: VoxelWorld,
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDist = 6.5,
  includeLiquid = false,
): VoxelHit | null {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-8) return null;
  const dx = dirX / len;
  const dy = dirY / len;
  const dz = dirZ / len;

  let x = Math.floor(originX);
  let y = Math.floor(originY);
  let z = Math.floor(originZ);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    dx > 0
      ? (Math.floor(originX) + 1 - originX) * tDeltaX
      : dx < 0
        ? (originX - Math.floor(originX)) * tDeltaX
        : Infinity;
  let tMaxY =
    dy > 0
      ? (Math.floor(originY) + 1 - originY) * tDeltaY
      : dy < 0
        ? (originY - Math.floor(originY)) * tDeltaY
        : Infinity;
  let tMaxZ =
    dz > 0
      ? (Math.floor(originZ) + 1 - originZ) * tDeltaZ
      : dz < 0
        ? (originZ - Math.floor(originZ)) * tDeltaZ
        : Infinity;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let dist = 0;

  const maxSteps = Math.ceil(maxDist * 3) + 4;
  for (let i = 0; i < maxSteps; i++) {
    if (y >= 0 && y < CHUNK_HEIGHT && i > 0) {
      const b = world.getBlock(x, y, z);
      if (b !== BlockId.AIR && (includeLiquid || !isBlockLiquid(b))) {
        return { x, y, z, nx, ny, nz, block: b, distance: dist };
      }
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        dist = tMaxX;
        if (dist > maxDist) break;
        x += stepX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else {
        dist = tMaxZ;
        if (dist > maxDist) break;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        dist = tMaxY;
        if (dist > maxDist) break;
        y += stepY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        dist = tMaxZ;
        if (dist > maxDist) break;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
  }

  return null;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId, isBlockSolid } from './blocks';
import { createNoise2D, fbm2D } from './noise';
import { WATER_LEVEL, VoxelWorld } from './voxelWorld';
import {
  createInitialPlayerState,
  doesBlockOverlapPlayer,
  EYE_HEIGHT,
  raycastVoxel,
  stepPlayerPhysics,
  type PlayerInput,
} from './voxelPhysics';
import {
  applyHitToMob,
  createMobState,
  MAX_ACTIVE_MOBS,
  raycastMobs,
  spawnInitialMobs,
  stepMobs,
} from './mobs';

const IDLE_INPUT: PlayerInput = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  jumpHeld: false,
  jumpJustPressed: false,
  sprint: false,
};

test('seeded 2D noise and fBm are deterministic and bounded', () => {
  const n1 = createNoise2D(1337);
  const n2 = createNoise2D(1337);
  for (let i = -20; i <= 20; i++) {
    const a = fbm2D(n1, i * 0.13, i * -0.09, 4);
    const b = fbm2D(n2, i * 0.13, i * -0.09, 4);
    assert.equal(a, b);
    assert.ok(a >= -1.1 && a <= 1.1, `noise value out of bounds: ${a}`);
  }
});

test('world generates valid terrain strata, water level, and safe open spawn', () => {
  const world = new VoxelWorld(1337);
  const spawn = world.findSafeSpawn(0, 0);

  const groundY = Math.floor(spawn.y) - 1;
  assert.ok(groundY >= WATER_LEVEL + 1, 'spawn must be above water level');
  assert.equal(isBlockSolid(world.getBlock(Math.floor(spawn.x), groundY, Math.floor(spawn.z))), true);
  assert.equal(isBlockSolid(world.getBlock(Math.floor(spawn.x), groundY + 1, Math.floor(spawn.z))), false);
  assert.equal(isBlockSolid(world.getBlock(Math.floor(spawn.x), groundY + 2, Math.floor(spawn.z))), false);
});

test('3D DDA raycast hits placed target block with exact face normal', () => {
  const world = new VoxelWorld(1337);
  const spawn = world.findSafeSpawn(0, 0);
  const tx = Math.floor(spawn.x);
  const ty = Math.floor(spawn.y) + 1;
  const tz = Math.floor(spawn.z) - 3;

  world.setBlock(tx, ty, tz, BlockId.BRICK);

  const hit = raycastVoxel(
    world,
    tx + 0.5,
    ty + 0.5,
    tz + 3.5,
    0,
    0,
    -1,
    6.5,
  );

  assert.ok(hit !== null, 'expected raycast to hit placed brick block');
  assert.equal(hit.x, tx);
  assert.equal(hit.y, ty);
  assert.equal(hit.z, tz);
  assert.equal(hit.nx, 0);
  assert.equal(hit.ny, 0);
  assert.equal(hit.nz, 1);
  assert.equal(hit.block, BlockId.BRICK);
});

test('AABB physics lands player cleanly on ground, blocks walls, and supports jumping', () => {
  const world = new VoxelWorld(1337);
  const spawn = world.findSafeSpawn(0, 0);
  const player = createInitialPlayerState(spawn.x, spawn.y + 1.2, spawn.z, 0);

  // Drop player onto ground
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(player, IDLE_INPUT, world, 0.025);
  }
  assert.equal(player.onGround, true, 'player should land on ground');
  const restedY = player.y;

  // Trigger jump
  const jumpEvent = stepPlayerPhysics(
    player,
    { ...IDLE_INPUT, jumpHeld: true, jumpJustPressed: true },
    world,
    0.02,
  );
  assert.equal(jumpEvent.jumped, true);
  assert.ok(player.y > restedY, 'player should ascend on jump');

  // Block overlap check prevents placing block inside player hitbox
  assert.equal(
    doesBlockOverlapPlayer(Math.floor(player.x), Math.floor(player.y + EYE_HEIGHT * 0.5), Math.floor(player.z), player),
    true,
  );
  assert.equal(
    doesBlockOverlapPlayer(Math.floor(player.x) + 3, Math.floor(player.y), Math.floor(player.z), player),
    false,
  );
});

test('world edits serialize and deserialize cleanly for localStorage persistence', () => {
  const worldA = new VoxelWorld(1337);
  const spawn = worldA.findSafeSpawn(0, 0);
  const bx = Math.floor(spawn.x) + 2;
  const by = Math.floor(spawn.y) + 1;
  const bz = Math.floor(spawn.z);

  worldA.setBlock(bx, by, bz, BlockId.PLANKS);
  worldA.setBlock(bx, by + 1, bz, BlockId.BRICK);

  const json = worldA.serializeSave({
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: 0.5,
    pitch: -0.1,
    selectedSlot: 7,
  });

  const worldB = new VoxelWorld(1337);
  const loaded = worldB.applySaveData(json);
  assert.ok(loaded !== null);
  assert.equal(loaded.player.selectedSlot, 7);
  assert.equal(worldB.modifiedBlockCount, 2);
  assert.equal(worldB.getBlock(bx, by, bz), BlockId.PLANKS);
  assert.equal(worldB.getBlock(bx, by + 1, bz), BlockId.BRICK);
});

test('mobs spawn safely on terrain, land with gravity, respond to hits and raycast', () => {
  const world = new VoxelWorld(1337);
  const spawn = world.findSafeSpawn(0, 0);
  const mobs = spawnInitialMobs(world, spawn.x, spawn.z, 8, -10, 4242);

  assert.ok(mobs.length >= 6 && mobs.length <= MAX_ACTIVE_MOBS, `unexpected mob count: ${mobs.length}`);
  for (const mob of mobs) {
    assert.ok(mob.y > WATER_LEVEL, `mob spawned at or below water level: ${mob.y}`);
    assert.equal(isBlockSolid(world.getBlock(Math.floor(mob.x), Math.floor(mob.y - 0.1), Math.floor(mob.z))), true);
  }

  // Physics drop & landing
  const sheep = createMobState('sheep', spawn.x, spawn.y + 1.5, spawn.z, 0);
  for (let i = 0; i < 45; i++) {
    stepMobs([sheep], world, spawn.x + 10, spawn.y, spawn.z, 0.025, true);
  }
  assert.equal(sheep.onGround, true, 'sheep should land on terrain');

  // Raycast hits mob
  const hit = raycastMobs([sheep], sheep.x, sheep.y + 0.6, sheep.z + 3, 0, 0, -1, 5.5);
  assert.ok(hit !== null && hit.mob.id === sheep.id, 'expected raycastMobs to hit sheep');

  // Knockback & defeat after 3 hits
  assert.equal(applyHitToMob(sheep, 0, -1).defeated, false);
  assert.ok(sheep.hp === 2 && sheep.fleeTimer > 0 && sheep.vz < 0);
  assert.equal(applyHitToMob(sheep, 0, -1).defeated, false);
  assert.equal(applyHitToMob(sheep, 0, -1).defeated, true);
});

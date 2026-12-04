import { BlockId, isBlockSolid } from './blocks';
import { createNoise2D, fbm2D, hash2D, type Noise2DFn } from './noise';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 48;
export const WATER_LEVEL = 12;
export const DEFAULT_WORLD_SEED = 1337;
export const STORAGE_KEY = 'voxel_craft_world_v1';

export interface SavedPlayerSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  selectedSlot: number;
}

export interface WorldSaveData {
  version: 1;
  seed: number;
  savedAt: number;
  player: SavedPlayerSnapshot;
  edits: Array<[number, number, number, number]>;
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunkCoord(coord: number): number {
  return Math.floor(coord / CHUNK_SIZE);
}

export function worldToLocalCoord(coord: number): number {
  const m = coord % CHUNK_SIZE;
  return m < 0 ? m + CHUNK_SIZE : m;
}

export function blockIndex(lx: number, y: number, lz: number): number {
  return (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
}

export function editKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export class VoxelWorld {
  public readonly seed: number;
  private readonly terrainNoise: Noise2DFn;
  private readonly ridgeNoise: Noise2DFn;
  private readonly biomeNoise: Noise2DFn;
  private readonly chunks = new Map<string, Uint8Array>();
  private readonly edits = new Map<string, BlockId>();

  constructor(seed = DEFAULT_WORLD_SEED) {
    this.seed = seed;
    this.terrainNoise = createNoise2D(seed);
    this.ridgeNoise = createNoise2D(seed + 7919);
    this.biomeNoise = createNoise2D(seed + 31337);
  }

  public get loadedChunkCount(): number {
    return this.chunks.size;
  }

  public get modifiedBlockCount(): number {
    return this.edits.size;
  }

  public getTerrainHeight(wx: number, wz: number): number {
    const continent = fbm2D(this.terrainNoise, wx * 0.014, wz * 0.014, 4, 2.05, 0.5);
    const detail = fbm2D(this.ridgeNoise, wx * 0.045, wz * 0.045, 2, 2.0, 0.45);
    const ridge = Math.max(0, 1 - Math.abs(this.ridgeNoise(wx * 0.018 + 11.4, wz * 0.018 - 7.2))) ** 2;

    // Keep an inviting sunlit valley/shoreline around origin so first vista shows hills, lake & trees
    const distFromOrigin = Math.hypot(wx, wz);
    const spawnBlend = Math.max(0, 1 - distFromOrigin / 14);
    const lakeDist = Math.hypot(wx - 13, wz + 15);
    const lakeBasin = Math.max(0, 1 - lakeDist / 13) ** 2 * 7.8;

    const rawHeight = 14.2 + continent * 11.5 + detail * 2.6 + ridge * 6.5 - lakeBasin;
    const blended = rawHeight * (1 - spawnBlend * 0.45) + 15.0 * (spawnBlend * 0.45);

    return Math.max(4, Math.min(CHUNK_HEIGHT - 9, Math.round(blended)));
  }

  public getMoisture(wx: number, wz: number): number {
    return this.biomeNoise(wx * 0.022, wz * 0.022);
  }

  public hasTreeAt(wx: number, wz: number): boolean {
    // Keep spawn clearing open so player never spawns inside wood or leaves
    if (Math.hypot(wx, wz) < 5.5) return false;
    const h = this.getTerrainHeight(wx, wz);
    if (h <= WATER_LEVEL + 1 || h >= 25) return false;

    const moisture = this.getMoisture(wx, wz);
    const density = moisture > -0.15 ? 0.022 : 0.008;
    const roll = hash2D(wx, wz, this.seed + 503);
    if (roll >= density) return false;

    // Spacing guard so trunks do not touch orthogonally or diagonally
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (dx === 0 && dz === 0) continue;
        const other = hash2D(wx + dx, wz + dz, this.seed + 503);
        if (other < roll) return false;
      }
    }
    return true;
  }

  public getTreeHeight(wx: number, wz: number): number {
    return 4 + Math.floor(hash2D(wx, wz, this.seed + 911) * 3); // 4..6 blocks tall
  }

  public hasChunk(cx: number, cz: number): boolean {
    return this.chunks.has(chunkKey(cx, cz));
  }

  public getOrCreateChunk(cx: number, cz: number): Uint8Array {
    const key = chunkKey(cx, cz);
    const existing = this.chunks.get(key);
    if (existing) return existing;

    const data = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;

    // Pass 1: Terrain strata & water
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = originX + lx;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wz = originZ + lz;
        const surfaceY = this.getTerrainHeight(wx, wz);
        const nearShore = surfaceY <= WATER_LEVEL + 1;
        const rockyPeak = surfaceY >= 25;

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let block = BlockId.AIR;
          if (y === 0) {
            block = BlockId.STONE;
          } else if (y < surfaceY - 3) {
            block = BlockId.STONE;
          } else if (y < surfaceY) {
            block = nearShore ? BlockId.SAND : rockyPeak ? BlockId.STONE : BlockId.DIRT;
          } else if (y === surfaceY) {
            if (nearShore) {
              block = BlockId.SAND;
            } else if (rockyPeak) {
              block = BlockId.STONE;
            } else {
              block = BlockId.GRASS;
            }
          } else if (y <= WATER_LEVEL) {
            block = BlockId.WATER;
          }

          if (block !== BlockId.AIR) {
            data[blockIndex(lx, y, lz)] = block;
          }
        }
      }
    }

    // Pass 2: Deterministic trees (scan +-2 beyond chunk boundary so leaves stitch seamlessly)
    for (let tx = originX - 2; tx < originX + CHUNK_SIZE + 2; tx++) {
      for (let tz = originZ - 2; tz < originZ + CHUNK_SIZE + 2; tz++) {
        if (!this.hasTreeAt(tx, tz)) continue;
        const baseY = this.getTerrainHeight(tx, tz);
        const trunkH = this.getTreeHeight(tx, tz);

        // Trunk
        for (let ty = 1; ty <= trunkH; ty++) {
          const y = baseY + ty;
          if (y >= CHUNK_HEIGHT) continue;
          const lx = tx - originX;
          const lz = tz - originZ;
          if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
            data[blockIndex(lx, y, lz)] = BlockId.WOOD;
          }
        }

        // Layered rounded voxel canopy
        const crownStart = baseY + trunkH - 1;
        const crownTop = baseY + trunkH + 2;
        for (let y = crownStart; y <= crownTop; y++) {
          if (y < 0 || y >= CHUNK_HEIGHT) continue;
          const layer = y - crownStart;
          const radius = layer === 0 || layer === 1 ? 2 : 1;
          for (let dx = -radius; dx <= radius; dx++) {
            for (let dz = -radius; dz <= radius; dz++) {
              // Trim outer corners for organic blocky canopy silhouette
              if (radius === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) {
                if (layer === 1 || hash2D(tx + dx, tz + dz, this.seed + y) > 0.35) {
                  continue;
                }
              }
              if (layer === 3 && Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;

              const wx = tx + dx;
              const wz = tz + dz;
              const lx = wx - originX;
              const lz = wz - originZ;
              if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;

              const idx = blockIndex(lx, y, lz);
              if (data[idx] === BlockId.AIR) {
                data[idx] = BlockId.LEAVES;
              }
            }
          }
        }
      }
    }

    // Pass 3: Re-apply any saved player edits that fall inside this chunk
    for (const [k, blockId] of this.edits.entries()) {
      const [xs, ys, zs] = k.split(',');
      const wx = Number(xs);
      const wy = Number(ys);
      const wz = Number(zs);
      if (
        worldToChunkCoord(wx) === cx &&
        worldToChunkCoord(wz) === cz &&
        wy >= 0 &&
        wy < CHUNK_HEIGHT
      ) {
        data[blockIndex(worldToLocalCoord(wx), wy, worldToLocalCoord(wz))] = blockId;
      }
    }

    this.chunks.set(key, data);
    return data;
  }

  public unloadChunk(cx: number, cz: number): void {
    this.chunks.delete(chunkKey(cx, cz));
  }

  public getLoadedChunkCoords(): Array<[number, number]> {
    const coords: Array<[number, number]> = [];
    for (const key of this.chunks.keys()) {
      const [cx, cz] = key.split(',').map(Number);
      coords.push([cx, cz]);
    }
    return coords;
  }

  public getBlock(wx: number, wy: number, wz: number): BlockId {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y < 0) return BlockId.STONE;
    if (y >= CHUNK_HEIGHT) return BlockId.AIR;

    const cx = worldToChunkCoord(x);
    const cz = worldToChunkCoord(z);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) {
      const edited = this.edits.get(editKey(x, y, z));
      if (edited !== undefined) return edited;
      const h = this.getTerrainHeight(x, z);
      if (y === 0) return BlockId.STONE;
      if (y < h - 3) return BlockId.STONE;
      if (y < h) return h <= WATER_LEVEL + 1 ? BlockId.SAND : BlockId.DIRT;
      if (y === h) return h <= WATER_LEVEL + 1 ? BlockId.SAND : BlockId.GRASS;
      return y <= WATER_LEVEL ? BlockId.WATER : BlockId.AIR;
    }

    return chunk[blockIndex(worldToLocalCoord(x), y, worldToLocalCoord(z))] as BlockId;
  }

  public setBlock(wx: number, wy: number, wz: number, blockId: BlockId, recordEdit = true): boolean {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y <= 0 || y >= CHUNK_HEIGHT) return false;

    const cx = worldToChunkCoord(x);
    const cz = worldToChunkCoord(z);
    const chunk = this.getOrCreateChunk(cx, cz);
    const idx = blockIndex(worldToLocalCoord(x), y, worldToLocalCoord(z));
    if (chunk[idx] === blockId) return false;

    chunk[idx] = blockId;
    if (recordEdit) {
      this.edits.set(editKey(x, y, z), blockId);
    }
    return true;
  }

  public getSurfaceYAt(wx: number, wz: number): number {
    const x = Math.floor(wx);
    const z = Math.floor(wz);
    this.getOrCreateChunk(worldToChunkCoord(x), worldToChunkCoord(z));
    for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
      if (isBlockSolid(this.getBlock(x, y, z))) {
        return y;
      }
    }
    return WATER_LEVEL;
  }

  public findSafeSpawn(preferredX = 0, preferredZ = 0): { x: number; y: number; z: number; yaw: number } {
    // Ensure spawn chunks exist
    for (let cx = -1; cx <= 1; cx++) {
      for (let cz = -1; cz <= 1; cz++) {
        this.getOrCreateChunk(cx, cz);
      }
    }

    let bestX = preferredX;
    let bestZ = preferredZ;
    let bestY = this.getSurfaceYAt(preferredX, preferredZ);

    outer: for (let r = 0; r <= 12; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const tx = preferredX + dx;
          const tz = preferredZ + dz;
          const surfaceY = this.getSurfaceYAt(tx, tz);
          const groundBlock = this.getBlock(tx, surfaceY, tz);
          if (
            surfaceY >= WATER_LEVEL + 1 &&
            (groundBlock === BlockId.GRASS || groundBlock === BlockId.SAND) &&
            !isBlockSolid(this.getBlock(tx, surfaceY + 1, tz)) &&
            !isBlockSolid(this.getBlock(tx, surfaceY + 2, tz)) &&
            !isBlockSolid(this.getBlock(tx, surfaceY + 3, tz))
          ) {
            bestX = tx;
            bestZ = tz;
            bestY = surfaceY;
            break outer;
          }
        }
      }
    }

    // Choose a yaw pointing toward the clearest scenic horizon (avoid facing a cliff or trunk)
    let bestYaw = -0.65;
    let bestOpenScore = -Infinity;
    for (let i = 0; i < 8; i++) {
      const yaw = (i / 8) * Math.PI * 2;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      let openScore = 0;
      for (let step = 2; step <= 10; step++) {
        const sx = Math.floor(bestX + fx * step);
        const sz = Math.floor(bestZ + fz * step);
        const h = this.getSurfaceYAt(sx, sz);
        if (h <= bestY + 1) openScore += 1.5;
        else openScore -= (h - bestY) * 1.2;
      }
      if (openScore > bestOpenScore) {
        bestOpenScore = openScore;
        bestYaw = yaw;
      }
    }

    return {
      x: bestX + 0.5,
      y: bestY + 1.01,
      z: bestZ + 0.5,
      yaw: bestYaw,
    };
  }

  public clearAllEdits(): void {
    this.edits.clear();
    this.chunks.clear();
  }

  public serializeSave(player: SavedPlayerSnapshot): string {
    const editsList: Array<[number, number, number, number]> = [];
    for (const [k, blockId] of this.edits.entries()) {
      const [x, y, z] = k.split(',').map(Number);
      editsList.push([x, y, z, blockId]);
    }

    const payload: WorldSaveData = {
      version: 1,
      seed: this.seed,
      savedAt: Date.now(),
      player,
      edits: editsList,
    };
    return JSON.stringify(payload);
  }

  public applySaveData(rawJson: string): WorldSaveData | null {
    try {
      const parsed = JSON.parse(rawJson) as Partial<WorldSaveData>;
      if (
        !parsed ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.edits) ||
        !parsed.player ||
        typeof parsed.player.x !== 'number' ||
        typeof parsed.player.y !== 'number' ||
        typeof parsed.player.z !== 'number'
      ) {
        return null;
      }

      this.edits.clear();
      this.chunks.clear();

      for (const entry of parsed.edits) {
        if (!Array.isArray(entry) || entry.length !== 4) continue;
        const [x, y, z, b] = entry;
        if (
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          Number.isFinite(z) &&
          Number.isFinite(b) &&
          y > 0 &&
          y < CHUNK_HEIGHT
        ) {
          this.edits.set(editKey(Math.floor(x), Math.floor(y), Math.floor(z)), b as BlockId);
        }
      }

      return {
        version: 1,
        seed: typeof parsed.seed === 'number' ? parsed.seed : this.seed,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        player: {
          x: parsed.player.x,
          y: parsed.player.y,
          z: parsed.player.z,
          yaw: typeof parsed.player.yaw === 'number' ? parsed.player.yaw : 0,
          pitch: typeof parsed.player.pitch === 'number' ? parsed.player.pitch : 0,
          selectedSlot:
            typeof parsed.player.selectedSlot === 'number'
              ? Math.max(0, Math.min(8, Math.floor(parsed.player.selectedSlot)))
              : 0,
        },
        edits: parsed.edits,
      };
    } catch {
      return null;
    }
  }
}

import * as THREE from 'three';
import { ATLAS_GRID, BLOCK_DEFS, BlockId, isBlockLiquid, isBlockSolid } from './blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, type VoxelWorld } from './voxelWorld';

interface FaceDef {
  dir: [number, number, number];
  faceKey: 'top' | 'bottom' | 'side';
  shade: number;
  corners: Array<{
    pos: [number, number, number];
    uv: [number, number];
    aoA: [number, number, number];
    aoB: [number, number, number];
    aoC: [number, number, number];
  }>;
}

// Counter-clockwise front-facing quads with exact neighbor offsets for smooth corner AO
const FACES: FaceDef[] = [
  {
    // +Y Top
    dir: [0, 1, 0],
    faceKey: 'top',
    shade: 1.0,
    corners: [
      { pos: [0, 1, 1], uv: [0, 1], aoA: [-1, 1, 0], aoB: [0, 1, 1], aoC: [-1, 1, 1] },
      { pos: [1, 1, 1], uv: [1, 1], aoA: [1, 1, 0], aoB: [0, 1, 1], aoC: [1, 1, 1] },
      { pos: [1, 1, 0], uv: [1, 0], aoA: [1, 1, 0], aoB: [0, 1, -1], aoC: [1, 1, -1] },
      { pos: [0, 1, 0], uv: [0, 0], aoA: [-1, 1, 0], aoB: [0, 1, -1], aoC: [-1, 1, -1] },
    ],
  },
  {
    // -Y Bottom
    dir: [0, -1, 0],
    faceKey: 'bottom',
    shade: 0.62,
    corners: [
      { pos: [0, 0, 0], uv: [0, 1], aoA: [-1, -1, 0], aoB: [0, -1, -1], aoC: [-1, -1, -1] },
      { pos: [1, 0, 0], uv: [1, 1], aoA: [1, -1, 0], aoB: [0, -1, -1], aoC: [1, -1, -1] },
      { pos: [1, 0, 1], uv: [1, 0], aoA: [1, -1, 0], aoB: [0, -1, 1], aoC: [1, -1, 1] },
      { pos: [0, 0, 1], uv: [0, 0], aoA: [-1, -1, 0], aoB: [0, -1, 1], aoC: [-1, -1, 1] },
    ],
  },
  {
    // +X East
    dir: [1, 0, 0],
    faceKey: 'side',
    shade: 0.86,
    corners: [
      { pos: [1, 0, 1], uv: [0, 0], aoA: [1, -1, 0], aoB: [1, 0, 1], aoC: [1, -1, 1] },
      { pos: [1, 0, 0], uv: [1, 0], aoA: [1, -1, 0], aoB: [1, 0, -1], aoC: [1, -1, -1] },
      { pos: [1, 1, 0], uv: [1, 1], aoA: [1, 1, 0], aoB: [1, 0, -1], aoC: [1, 1, -1] },
      { pos: [1, 1, 1], uv: [0, 1], aoA: [1, 1, 0], aoB: [1, 0, 1], aoC: [1, 1, 1] },
    ],
  },
  {
    // -X West
    dir: [-1, 0, 0],
    faceKey: 'side',
    shade: 0.82,
    corners: [
      { pos: [0, 0, 0], uv: [0, 0], aoA: [-1, -1, 0], aoB: [-1, 0, -1], aoC: [-1, -1, -1] },
      { pos: [0, 0, 1], uv: [1, 0], aoA: [-1, -1, 0], aoB: [-1, 0, 1], aoC: [-1, -1, 1] },
      { pos: [0, 1, 1], uv: [1, 1], aoA: [-1, 1, 0], aoB: [-1, 0, 1], aoC: [-1, 1, 1] },
      { pos: [0, 1, 0], uv: [0, 1], aoA: [-1, 1, 0], aoB: [-1, 0, -1], aoC: [-1, 1, -1] },
    ],
  },
  {
    // +Z South
    dir: [0, 0, 1],
    faceKey: 'side',
    shade: 0.91,
    corners: [
      { pos: [0, 0, 1], uv: [0, 0], aoA: [-1, 0, 1], aoB: [0, -1, 1], aoC: [-1, -1, 1] },
      { pos: [1, 0, 1], uv: [1, 0], aoA: [1, 0, 1], aoB: [0, -1, 1], aoC: [1, -1, 1] },
      { pos: [1, 1, 1], uv: [1, 1], aoA: [1, 0, 1], aoB: [0, 1, 1], aoC: [1, 1, 1] },
      { pos: [0, 1, 1], uv: [0, 1], aoA: [-1, 0, 1], aoB: [0, 1, 1], aoC: [-1, 1, 1] },
    ],
  },
  {
    // -Z North
    dir: [0, 0, -1],
    faceKey: 'side',
    shade: 0.78,
    corners: [
      { pos: [1, 0, 0], uv: [0, 0], aoA: [1, 0, -1], aoB: [0, -1, -1], aoC: [1, -1, -1] },
      { pos: [0, 0, 0], uv: [1, 0], aoA: [-1, 0, -1], aoB: [0, -1, -1], aoC: [-1, -1, -1] },
      { pos: [0, 1, 0], uv: [1, 1], aoA: [-1, 0, -1], aoB: [0, 1, -1], aoC: [-1, 1, -1] },
      { pos: [1, 1, 0], uv: [0, 1], aoA: [1, 0, -1], aoB: [0, 1, -1], aoC: [1, 1, -1] },
    ],
  },
];

const AO_TABLE = [1.0, 0.84, 0.70, 0.56];

interface MeshBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

function createBuffers(): MeshBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    indices: [],
  };
}

function finalizeGeometry(buf: MeshBuffers): THREE.BufferGeometry | null {
  if (buf.positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

export interface ChunkGeometryPair {
  opaque: THREE.BufferGeometry | null;
  water: THREE.BufferGeometry | null;
}

export function buildChunkGeometry(world: VoxelWorld, cx: number, cz: number): ChunkGeometryPair {
  const chunk = world.getOrCreateChunk(cx, cz);
  const opaqueBuf = createBuffers();
  const waterBuf = createBuffers();

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const tileStep = 1 / ATLAS_GRID;
  const pad = 0.002; // slight UV inset prevents atlas bleeding

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = originZ + lz;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const block = chunk[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
        if (block === BlockId.AIR) continue;

        const wx = originX + lx;
        const isWater = isBlockLiquid(block);
        const def = BLOCK_DEFS[block];
        const target = isWater ? waterBuf : opaqueBuf;

        for (let f = 0; f < FACES.length; f++) {
          const face = FACES[f];
          const nx = wx + face.dir[0];
          const ny = y + face.dir[1];
          const nz = wz + face.dir[2];

          const neighbor = world.getBlock(nx, ny, nz);

          // Skip culled internal faces
          if (isWater) {
            if (neighbor === BlockId.WATER || isBlockSolid(neighbor)) continue;
          } else {
            if (isBlockSolid(neighbor)) continue;
          }

          const tileIdx = def.tiles[face.faceKey];
          const col = tileIdx % ATLAS_GRID;
          const row = Math.floor(tileIdx / ATLAS_GRID);
          const u0 = col * tileStep + pad;
          const u1 = (col + 1) * tileStep - pad;
          // Canvas Y=0 is top of image, Three.js UV V=1 is top of image
          const vTop = 1 - row * tileStep - pad;
          const vBot = 1 - (row + 1) * tileStep + pad;

          const baseVertex = target.positions.length / 3;
          const aoVals: [number, number, number, number] = [1, 1, 1, 1];

          for (let c = 0; c < 4; c++) {
            const corner = face.corners[c];
            let py = y + corner.pos[1];
            if (isWater && corner.pos[1] === 1 && world.getBlock(wx, y + 1, wz) !== BlockId.WATER) {
              py -= 0.12;
            }
            target.positions.push(wx + corner.pos[0], py, wz + corner.pos[2]);
            target.normals.push(face.dir[0], face.dir[1], face.dir[2]);

            const u = corner.uv[0] === 0 ? u0 : u1;
            const v = corner.uv[1] === 0 ? vBot : vTop;
            target.uvs.push(u, v);

            let ao = 1.0;
            if (!isWater) {
              const s1 = isBlockSolid(world.getBlock(wx + corner.aoA[0], y + corner.aoA[1], wz + corner.aoA[2])) ? 1 : 0;
              const s2 = isBlockSolid(world.getBlock(wx + corner.aoB[0], y + corner.aoB[1], wz + corner.aoB[2])) ? 1 : 0;
              const cr = isBlockSolid(world.getBlock(wx + corner.aoC[0], y + corner.aoC[1], wz + corner.aoC[2])) ? 1 : 0;
              const occ = s1 && s2 ? 3 : s1 + s2 + cr;
              ao = AO_TABLE[occ];
            }
            aoVals[c] = ao;

            const light = face.shade * ao;
            target.colors.push(light, light, light);
          }

          // Flip quad diagonal when opposite AO values prevent diagonal banding
          if (aoVals[0] + aoVals[2] > aoVals[1] + aoVals[3]) {
            target.indices.push(
              baseVertex,
              baseVertex + 1,
              baseVertex + 2,
              baseVertex,
              baseVertex + 2,
              baseVertex + 3,
            );
          } else {
            target.indices.push(
              baseVertex + 1,
              baseVertex + 2,
              baseVertex + 3,
              baseVertex + 1,
              baseVertex + 3,
              baseVertex,
            );
          }
        }
      }
    }
  }

  return {
    opaque: finalizeGeometry(opaqueBuf),
    water: finalizeGeometry(waterBuf),
  };
}

import * as THREE from 'three';
import {
  ATLAS_GRID,
  TILE_BRICK,
  TILE_DIRT,
  TILE_GRASS_SIDE,
  TILE_GRASS_TOP,
  TILE_LEAVES,
  TILE_PLANKS,
  TILE_SAND,
  TILE_STONE,
  TILE_WATER,
  TILE_WOOD_SIDE,
  TILE_WOOD_TOP,
} from './blocks';

const TILE_PX = 64;
const PIXELS = 16;
const CELL = TILE_PX / PIXELS;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function drawTilePixels(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  tileIndex: number,
  painter: (px: number, py: number, rand: () => number) => { r: number; g: number; b: number; h: number },
  seedOffset: number,
): void {
  const col = tileIndex % ATLAS_GRID;
  const row = Math.floor(tileIndex / ATLAS_GRID);
  const ox = col * TILE_PX;
  const oy = row * TILE_PX;
  const rand = seededRand(1009 + tileIndex * 97 + seedOffset);

  for (let py = 0; py < PIXELS; py++) {
    for (let px = 0; px < PIXELS; px++) {
      const { r, g, b, h } = painter(px, py, rand);
      ctx.fillStyle = `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`;
      ctx.fillRect(ox + px * CELL, oy + py * CELL, CELL, CELL);

      const bv = clampByte(h);
      bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bumpCtx.fillRect(ox + px * CELL, oy + py * CELL, CELL, CELL);
    }
  }
}

export interface VoxelTextureBundle {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createVoxelTextureAtlas(maxAnisotropy = 4): VoxelTextureBundle {
  const size = ATLAS_GRID * TILE_PX;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d')!;

  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, size, size);

  // 0: Grass Top
  drawTilePixels(ctx, bumpCtx, TILE_GRASS_TOP, (_px, _py, rand) => {
    const n = (rand() - 0.5) * 24;
    const tuft = rand() > 0.80 ? -14 : rand() > 0.88 ? 12 : 0;
    return { r: 80 + n + tuft * 0.4, g: 146 + n + tuft, b: 54 + n * 0.5, h: 128 + n * 1.4 + tuft };
  }, 1);

  // 1: Grass Side (overhanging turf + rich dirt)
  const grassDrop = [4, 5, 4, 6, 5, 4, 5, 7, 5, 4, 6, 5, 4, 5, 6, 4];
  drawTilePixels(ctx, bumpCtx, TILE_GRASS_SIDE, (px, py, rand) => {
    const n = (rand() - 0.5) * 22;
    if (py < grassDrop[px]) {
      const edge = py === grassDrop[px] - 1 ? -18 : 0;
      return { r: 78 + n + edge, g: 142 + n + edge, b: 52 + n * 0.6, h: 158 + n };
    }
    const pebble = rand() > 0.88 ? -20 : rand() > 0.92 ? 14 : 0;
    return { r: 128 + n + pebble, g: 88 + n * 0.8 + pebble, b: 56 + n * 0.6 + pebble, h: 112 + n + pebble };
  }, 2);

  // 2: Dirt
  drawTilePixels(ctx, bumpCtx, TILE_DIRT, (_px, _py, rand) => {
    const n = (rand() - 0.5) * 28;
    const speck = rand() > 0.87 ? -22 : rand() > 0.91 ? 18 : 0;
    return { r: 138 + n + speck, g: 97 + n * 0.8 + speck, b: 63 + n * 0.6 + speck, h: 120 + n * 1.3 + speck };
  }, 3);

  // 3: Stone
  drawTilePixels(ctx, bumpCtx, TILE_STONE, (px, py, rand) => {
    const n = (rand() - 0.5) * 24;
    const crack = (py === 5 && px > 2 && px < 11) || (py === 11 && px > 6 && px < 15) ? -28 : 0;
    const strata = Math.sin(py * 0.8 + px * 0.25) * 8;
    const v = 136 + n + strata + crack;
    return { r: v - 2, g: v, b: v + 4, h: 130 + n * 1.4 + crack * 1.5 };
  }, 4);

  // 4: Wood Top (concentric rings)
  drawTilePixels(ctx, bumpCtx, TILE_WOOD_TOP, (px, py, rand) => {
    const dx = px - 7.5;
    const dy = py - 7.5;
    const dist = Math.hypot(dx, dy);
    const n = (rand() - 0.5) * 14;
    if (px === 0 || px === 15 || py === 0 || py === 15) {
      return { r: 96 + n, g: 68 + n, b: 42 + n, h: 155 + n };
    }
    const ring = Math.sin(dist * 2.15) > 0.25 ? -18 : 8;
    return { r: 184 + ring + n, g: 148 + ring + n, b: 100 + ring + n * 0.8, h: 125 + ring };
  }, 5);

  // 5: Wood Side (vertical bark grooves)
  drawTilePixels(ctx, bumpCtx, TILE_WOOD_SIDE, (px, py, rand) => {
    const groove = px % 3 === 0 ? -18 : px % 3 === 1 ? 8 : -4;
    const knot = px >= 9 && px <= 11 && py >= 6 && py <= 9 ? -22 : 0;
    const n = (rand() - 0.5) * 16;
    return { r: 112 + groove + knot + n, g: 79 + groove * 0.8 + knot + n, b: 48 + groove * 0.6 + n, h: 128 + groove * 2 + n };
  }, 6);

  // 6: Leaves (dappled sunlit canopy)
  drawTilePixels(ctx, bumpCtx, TILE_LEAVES, (px, py, rand) => {
    const cluster = ((px + py * 2) % 4 === 0 ? 18 : 0) + (rand() > 0.72 ? -24 : 12);
    const n = (rand() - 0.5) * 20;
    return { r: 64 + cluster * 0.5 + n, g: 138 + cluster + n, b: 50 + cluster * 0.4 + n, h: 132 + cluster * 1.3 };
  }, 7);

  // 7: Sand (warm coastal dunes)
  drawTilePixels(ctx, bumpCtx, TILE_SAND, (px, py, rand) => {
    const ripple = Math.sin((px + py * 0.5) * 0.75) * 7;
    const n = (rand() - 0.5) * 18;
    return { r: 226 + ripple + n, g: 210 + ripple + n, b: 156 + ripple * 0.8 + n, h: 126 + ripple * 2 + n };
  }, 8);

  // 8: Water (azure ripples)
  drawTilePixels(ctx, bumpCtx, TILE_WATER, (px, py, rand) => {
    const wave = Math.sin(px * 0.85 + Math.cos(py * 0.6) * 2) * 14;
    const foam = wave > 11 && rand() > 0.45 ? 24 : 0;
    const n = (rand() - 0.5) * 10;
    return { r: 58 + foam + n, g: 148 + wave + foam + n, b: 214 + wave * 0.6 + n, h: 128 + wave * 1.8 };
  }, 9);

  // 9: Planks (horizontal boards with seam lines)
  drawTilePixels(ctx, bumpCtx, TILE_PLANKS, (px, py, rand) => {
    const rowSeam = py % 4 === 0;
    const boardIdx = Math.floor(py / 4);
    const colSeam = (px + boardIdx * 7) % 16 === 0;
    const n = (rand() - 0.5) * 14;
    if (rowSeam || colSeam) {
      return { r: 128 + n, g: 92 + n, b: 54 + n, h: 72 };
    }
    const tone = (boardIdx % 2 === 0 ? 8 : -6) + Math.sin(px * 0.55) * 5;
    return { r: 196 + tone + n, g: 151 + tone + n, b: 94 + tone * 0.8 + n, h: 138 + tone };
  }, 10);

  // 10: Brick (staggered terracotta masonry)
  drawTilePixels(ctx, bumpCtx, TILE_BRICK, (px, py, rand) => {
    const row = Math.floor(py / 4);
    const mortarY = py % 4 === 0;
    const offset = row % 2 === 0 ? 0 : 4;
    const mortarX = (px + offset) % 8 === 0;
    const n = (rand() - 0.5) * 16;
    if (mortarY || mortarX) {
      return { r: 204 + n * 0.6, g: 196 + n * 0.6, b: 184 + n * 0.6, h: 86 };
    }
    const brickVar = ((row * 5 + Math.floor((px + offset) / 8) * 3) % 3 - 1) * 12;
    return { r: 170 + brickVar + n, g: 82 + brickVar * 0.5 + n * 0.7, b: 64 + brickVar * 0.4 + n * 0.6, h: 152 + n };
  }, 11);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.magFilter = THREE.NearestFilter;
  colorMap.minFilter = THREE.NearestMipmapLinearFilter;
  colorMap.generateMipmaps = true;
  colorMap.anisotropy = Math.min(8, maxAnisotropy);
  colorMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.magFilter = THREE.NearestFilter;
  bumpMap.minFilter = THREE.NearestMipmapLinearFilter;
  bumpMap.generateMipmaps = true;
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);
  bumpMap.needsUpdate = true;

  return {
    colorMap,
    bumpMap,
    dispose: () => {
      colorMap.dispose();
      bumpMap.dispose();
    },
  };
}

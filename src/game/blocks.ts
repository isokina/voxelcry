export enum BlockId {
  AIR = 0,
  GRASS = 1,
  DIRT = 2,
  STONE = 3,
  WOOD = 4,
  LEAVES = 5,
  SAND = 6,
  WATER = 7,
  PLANKS = 8,
  BRICK = 9,
}

export interface BlockFaceTiles {
  top: number;
  bottom: number;
  side: number;
}

export interface BlockDefinition {
  id: BlockId;
  name: string;
  shortRole: string;
  solid: boolean;
  transparent: boolean;
  liquid: boolean;
  breakable: boolean;
  particleColor: number;
  topColor: string;
  sideColor: string;
  darkColor: string;
  tiles: BlockFaceTiles;
}

// 4x4 texture atlas tile indices (0..15)
export const ATLAS_GRID = 4;
export const TILE_GRASS_TOP = 0;
export const TILE_GRASS_SIDE = 1;
export const TILE_DIRT = 2;
export const TILE_STONE = 3;
export const TILE_WOOD_TOP = 4;
export const TILE_WOOD_SIDE = 5;
export const TILE_LEAVES = 6;
export const TILE_SAND = 7;
export const TILE_WATER = 8;
export const TILE_PLANKS = 9;
export const TILE_BRICK = 10;
export const TILE_BEDROCK = 11;

export const BLOCK_DEFS: Record<BlockId, BlockDefinition> = {
  [BlockId.AIR]: {
    id: BlockId.AIR,
    name: 'Воздух',
    shortRole: 'Пустота',
    solid: false,
    transparent: true,
    liquid: false,
    breakable: false,
    particleColor: 0xffffff,
    topColor: '#000000',
    sideColor: '#000000',
    darkColor: '#000000',
    tiles: { top: 0, bottom: 0, side: 0 },
  },
  [BlockId.GRASS]: {
    id: BlockId.GRASS,
    name: 'Трава',
    shortRole: 'Дёрн и луга',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0x62a844,
    topColor: '#67b145',
    sideColor: '#8d6442',
    darkColor: '#6e4c31',
    tiles: { top: TILE_GRASS_TOP, bottom: TILE_DIRT, side: TILE_GRASS_SIDE },
  },
  [BlockId.DIRT]: {
    id: BlockId.DIRT,
    name: 'Земля',
    shortRole: 'Почва и насыпь',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0x8b603e,
    topColor: '#926745',
    sideColor: '#835a3b',
    darkColor: '#67462d',
    tiles: { top: TILE_DIRT, bottom: TILE_DIRT, side: TILE_DIRT },
  },
  [BlockId.STONE]: {
    id: BlockId.STONE,
    name: 'Камень',
    shortRole: 'Скала и фундамент',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0x878d91,
    topColor: '#949a9e',
    sideColor: '#7e8488',
    darkColor: '#63696d',
    tiles: { top: TILE_STONE, bottom: TILE_STONE, side: TILE_STONE },
  },
  [BlockId.WOOD]: {
    id: BlockId.WOOD,
    name: 'Дерево',
    shortRole: 'Дубовый ствол',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0x735232,
    topColor: '#b59264',
    sideColor: '#6d4c2f',
    darkColor: '#523721',
    tiles: { top: TILE_WOOD_TOP, bottom: TILE_WOOD_TOP, side: TILE_WOOD_SIDE },
  },
  [BlockId.LEAVES]: {
    id: BlockId.LEAVES,
    name: 'Листва',
    shortRole: 'Крона деревьев',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0x458b35,
    topColor: '#549f41',
    sideColor: '#3f8330',
    darkColor: '#2d6322',
    tiles: { top: TILE_LEAVES, bottom: TILE_LEAVES, side: TILE_LEAVES },
  },
  [BlockId.SAND]: {
    id: BlockId.SAND,
    name: 'Песок',
    shortRole: 'Берег и отмель',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0xdfd099,
    topColor: '#e9dba5',
    sideColor: '#d9c88c',
    darkColor: '#baa76c',
    tiles: { top: TILE_SAND, bottom: TILE_SAND, side: TILE_SAND },
  },
  [BlockId.WATER]: {
    id: BlockId.WATER,
    name: 'Вода',
    shortRole: 'Озёра и ручьи',
    solid: false,
    transparent: true,
    liquid: true,
    breakable: true,
    particleColor: 0x3b93d6,
    topColor: '#4da8eb',
    sideColor: '#2f82c4',
    darkColor: '#22659b',
    tiles: { top: TILE_WATER, bottom: TILE_WATER, side: TILE_WATER },
  },
  [BlockId.PLANKS]: {
    id: BlockId.PLANKS,
    name: 'Доски',
    shortRole: 'Тёплый брус',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0xc29357,
    topColor: '#cca064',
    sideColor: '#b6874d',
    darkColor: '#916938',
    tiles: { top: TILE_PLANKS, bottom: TILE_PLANKS, side: TILE_PLANKS },
  },
  [BlockId.BRICK]: {
    id: BlockId.BRICK,
    name: 'Кирпич',
    shortRole: 'Кладка и стены',
    solid: true,
    transparent: false,
    liquid: false,
    breakable: true,
    particleColor: 0xa64e3e,
    topColor: '#b65a48',
    sideColor: '#9c4838',
    darkColor: '#7a3529',
    tiles: { top: TILE_BRICK, bottom: TILE_BRICK, side: TILE_BRICK },
  },
};

export const HOTBAR_BLOCKS: BlockId[] = [
  BlockId.GRASS,
  BlockId.DIRT,
  BlockId.STONE,
  BlockId.WOOD,
  BlockId.LEAVES,
  BlockId.SAND,
  BlockId.WATER,
  BlockId.PLANKS,
  BlockId.BRICK,
];

export function isBlockSolid(id: BlockId): boolean {
  return BLOCK_DEFS[id]?.solid ?? false;
}

export function isBlockTransparent(id: BlockId): boolean {
  return BLOCK_DEFS[id]?.transparent ?? true;
}

export function isBlockLiquid(id: BlockId): boolean {
  return BLOCK_DEFS[id]?.liquid ?? false;
}

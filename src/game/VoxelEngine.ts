import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ATLAS_GRID, BLOCK_DEFS, BlockId, HOTBAR_BLOCKS } from './blocks';
import { buildChunkGeometry } from './chunkMesher';
import { createVoxelTextureAtlas, type VoxelTextureBundle } from './textures';
import { VoxelAudio } from './audio';
import { MobMeshFactory, type MobMeshHandle } from './mobMeshes';
import {
  applyHitToMob,
  MOB_SPECS,
  raycastMobs,
  spawnInitialMobs,
  stepMobs,
  trySpawnAmbientMob,
  type MobHit,
  type MobState,
} from './mobs';
import {
  createInitialPlayerState,
  doesBlockOverlapPlayer,
  EYE_HEIGHT,
  raycastVoxel,
  stepPlayerPhysics,
  type PlayerInput,
  type PlayerState,
  type VoxelHit,
} from './voxelPhysics';
import {
  CHUNK_SIZE,
  chunkKey,
  DEFAULT_WORLD_SEED,
  STORAGE_KEY,
  VoxelWorld,
  worldToChunkCoord,
  worldToLocalCoord,
} from './voxelWorld';

export type GamePhase = 'title' | 'playing' | 'paused';

export interface HudSnapshot {
  fps: number;
  x: number;
  y: number;
  z: number;
  selectedSlot: number;
  pointerLocked: boolean;
  inWater: boolean;
  isSprinting: boolean;
  modifiedBlocks: number;
  loadedChunks: number;
  targetBlockName: string | null;
  hasSavedWorld: boolean;
}

interface ChunkMeshEntry {
  cx: number;
  cz: number;
  opaqueMesh: THREE.Mesh | null;
  waterMesh: THREE.Mesh | null;
}

interface DebrisParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  vRot: number;
  life: number;
  maxLife: number;
  scale: number;
}

const RENDER_RADIUS = 3; // 7x7 = 49 chunks (~112x112 blocks visible simultaneously)
const DEBRIS_POOL_SIZE = 48;

// Reusable scratch math objects (zero per-frame GC)
const _lookDir = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface VoxelEngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onToast: (message: string) => void;
}

export class VoxelEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: VoxelEngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textureBundle: VoxelTextureBundle;
  private readonly opaqueMaterial: THREE.MeshStandardMaterial;
  private readonly waterMaterial: THREE.MeshStandardMaterial;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly highlightBox: THREE.LineSegments;
  private readonly heldBlockGroup: THREE.Group;
  private readonly heldBlockMesh: THREE.Mesh;
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly debrisPool: DebrisParticle[] = [];
  private readonly audio = new VoxelAudio();

  private readonly world = new VoxelWorld(DEFAULT_WORLD_SEED);
  private readonly chunkMeshes = new Map<string, ChunkMeshEntry>();
  private readonly dirtyChunks = new Set<string>();
  private readonly chunkGroup = new THREE.Group();
  private readonly mobFactory: MobMeshFactory;
  private readonly mobGroup = new THREE.Group();
  private readonly mobHandles = new Map<number, MobMeshHandle>();
  private mobs: MobState[] = [];
  private currentMobHit: MobHit | null = null;
  private mobSpawnTimer = 2.5;

  private player: PlayerState;
  private phase: GamePhase = 'title';
  private selectedSlot = 0;
  private pointerLocked = false;
  private currentHit: VoxelHit | null = null;

  // Input state
  private readonly keysHeld = new Set<string>();
  private jumpQueued = false;
  private leftMouseHeld = false;
  private rightMouseHeld = false;
  private mineCooldown = 0;
  private placeCooldown = 0;
  private swingProgress = 0;
  private trauma = 0;
  private hitstopTimer = 0;

  // Animation & telemetry timing
  private frameId = 0;
  private disposed = false;
  private lastTimestamp = 0;
  private titleTime = 0;
  private cloudOffset = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private measuredFps = 60;
  private hudEmitTimer = 0;
  private lastPlayerChunkX = Number.NaN;
  private lastPlayerChunkZ = Number.NaN;
  private resizeObserver: ResizeObserver | null = null;
  private envTexture: THREE.Texture | null = null;

  constructor(container: HTMLElement, callbacks: VoxelEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.dataset.testid = 'voxel-canvas';
    container.appendChild(this.renderer.domElement);

    // Scene & Daytime Horizon Atmosphere
    this.scene = new THREE.Scene();
    const horizonColor = new THREE.Color(0x9dd2f6);
    this.scene.background = horizonColor;
    this.scene.fog = new THREE.Fog(horizonColor, 26, 66);

    // Procedural RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(72, width / height, 0.08, 180);
    this.scene.add(this.camera);

    // Sky dome + voxel sun disc
    this.createSkyBackdrop();

    // Warm/cool outdoor daylight rig (1 shadow-casting sun + HemisphereLight fill)
    const hemi = new THREE.HemisphereLight(0xaad9ff, 0x5c4c3a, 0.72);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1d0, 1.38);
    this.sunLight.position.set(32, 54, 24);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 130;
    const shadowSpan = 34;
    this.sunLight.shadow.camera.left = -shadowSpan;
    this.sunLight.shadow.camera.right = shadowSpan;
    this.sunLight.shadow.camera.top = shadowSpan;
    this.sunLight.shadow.camera.bottom = -shadowSpan;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Procedural voxel texture atlas & materials
    this.textureBundle = createVoxelTextureAtlas(this.renderer.capabilities.getMaxAnisotropy());
    this.opaqueMaterial = new THREE.MeshStandardMaterial({
      map: this.textureBundle.colorMap,
      bumpMap: this.textureBundle.bumpMap,
      bumpScale: 0.035,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.28,
    });
    this.waterMaterial = new THREE.MeshStandardMaterial({
      map: this.textureBundle.colorMap,
      vertexColors: true,
      transparent: true,
      opacity: 0.76,
      roughness: 0.16,
      metalness: 0.08,
      envMapIntensity: 0.75,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.scene.add(this.chunkGroup);
    this.mobFactory = new MobMeshFactory(this.isSoftwareGl);
    this.scene.add(this.mobGroup);

    // Drifting 3D voxel cloud bank
    this.cloudMesh = this.createVoxelClouds();
    this.scene.add(this.cloudMesh);

    // Crisp target block outline wireframe
    const edgeGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01));
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x161c22,
      transparent: true,
      opacity: 0.82,
    });
    this.highlightBox = new THREE.LineSegments(edgeGeom, edgeMat);
    this.highlightBox.visible = false;
    this.scene.add(this.highlightBox);

    // First-person held block viewmodel attached to camera
    this.heldBlockGroup = new THREE.Group();
    this.heldBlockMesh = new THREE.Mesh(
      this.createSingleBlockGeometry(HOTBAR_BLOCKS[0]),
      new THREE.MeshStandardMaterial({
        map: this.textureBundle.colorMap,
        bumpMap: this.textureBundle.bumpMap,
        bumpScale: 0.02,
        roughness: 0.82,
        metalness: 0.04,
      }),
    );
    this.heldBlockGroup.add(this.heldBlockMesh);
    this.heldBlockGroup.position.set(0.42, -0.36, -0.62);
    this.heldBlockGroup.rotation.set(0.22, -0.58, 0.08);
    this.heldBlockGroup.visible = false;
    this.camera.add(this.heldBlockGroup);

    // Pooled InstancedMesh for block-break debris particles (zero GC)
    const debrisGeom = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.0,
    });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeom, debrisMat, DEBRIS_POOL_SIZE);
    this.debrisMesh.frustumCulled = false;
    for (let i = 0; i < DEBRIS_POOL_SIZE; i++) {
      this.debrisPool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        vRot: 0,
        life: 0,
        maxLife: 0.5,
        scale: 1,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, _dummy.matrix);
      this.debrisMesh.setColorAt(i, _color.setHex(0xffffff));
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.debrisMesh);

    // Spawn player & pre-generate initial world vista
    const spawn = this.world.findSafeSpawn(0, 0);
    this.player = createInitialPlayerState(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.ensureChunksAround(this.player.x, this.player.z, true);
    this.respawnMobs(8, -10);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  private createSkyBackdrop(): void {
    // Daylight sky dome gradient
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 128;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, '#4d98e8');
    grad.addColorStop(0.45, '#78beee');
    grad.addColorStop(0.68, '#a6d7f7');
    grad.addColorStop(0.85, '#cde8fa');
    grad.addColorStop(1.0, '#9dd2f6');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 4, 128);

    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(125, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    skyDome.renderOrder = -10;
    this.scene.add(skyDome);

    // Blocky warm voxel sun in the sky
    const sunGroup = new THREE.Group();
    const sunCore = new THREE.Mesh(
      new THREE.BoxGeometry(10, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff7c8, fog: false }),
    );
    const sunHalo = new THREE.Mesh(
      new THREE.BoxGeometry(14, 14, 2),
      new THREE.MeshBasicMaterial({ color: 0xffe49e, transparent: true, opacity: 0.34, fog: false, depthWrite: false }),
    );
    sunGroup.add(sunCore, sunHalo);
    sunGroup.position.set(55, 76, 38);
    sunGroup.lookAt(0, 15, 0);
    this.scene.add(sunGroup);
  }

  private createVoxelClouds(): THREE.InstancedMesh {
    const cloudBlocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    const centers: Array<[number, number]> = [
      [-32, -26],
      [14, -34],
      [42, -8],
      [-44, 18],
      [-6, 12],
      [26, 30],
      [-20, 44],
      [50, -40],
      [-52, -46],
      [4, -8],
    ];
    for (const [cx, cz] of centers) {
      cloudBlocks.push({ x: cx, y: 38, z: cz, sx: 8, sy: 1.4, sz: 5 });
      cloudBlocks.push({ x: cx + 2.5, y: 39.2, z: cz - 1, sx: 5, sy: 1.2, sz: 4 });
      cloudBlocks.push({ x: cx - 3, y: 37.8, z: cz + 1.5, sx: 4, sy: 1.1, sz: 3.5 });
    }

    const geom = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
    });
    const inst = new THREE.InstancedMesh(geom, mat, cloudBlocks.length);
    inst.frustumCulled = false;
    cloudBlocks.forEach((b, i) => {
      _dummy.position.set(b.x, b.y, b.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(b.sx, b.sy, b.sz);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    return inst;
  }

  private createSingleBlockGeometry(blockId: BlockId): THREE.BufferGeometry {
    const geom = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const def = BLOCK_DEFS[blockId] ?? BLOCK_DEFS[BlockId.GRASS];
    const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
    const step = 1 / ATLAS_GRID;
    const pad = 0.004;

    // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 vertices per face)
    const faceTiles = [
      def.tiles.side,
      def.tiles.side,
      def.tiles.top,
      def.tiles.bottom,
      def.tiles.side,
      def.tiles.side,
    ];

    for (let f = 0; f < 6; f++) {
      const tile = faceTiles[f];
      const col = tile % ATLAS_GRID;
      const row = Math.floor(tile / ATLAS_GRID);
      const u0 = col * step + pad;
      const u1 = (col + 1) * step - pad;
      const vTop = 1 - row * step - pad;
      const vBot = 1 - (row + 1) * step + pad;

      const base = f * 4;
      uvAttr.setXY(base + 0, u0, vTop);
      uvAttr.setXY(base + 1, u1, vTop);
      uvAttr.setXY(base + 2, u0, vBot);
      uvAttr.setXY(base + 3, u1, vBot);
    }
    uvAttr.needsUpdate = true;
    return geom;
  }

  private updateHeldBlockVisual(): void {
    const blockId = HOTBAR_BLOCKS[this.selectedSlot] ?? BlockId.GRASS;
    const oldGeom = this.heldBlockMesh.geometry;
    this.heldBlockMesh.geometry = this.createSingleBlockGeometry(blockId);
    oldGeom.dispose();
  }

  private ensureChunksAround(worldX: number, worldZ: number, synchronous = false): void {
    const centerCx = worldToChunkCoord(Math.floor(worldX));
    const centerCz = worldToChunkCoord(Math.floor(worldZ));
    if (!synchronous && centerCx === this.lastPlayerChunkX && centerCz === this.lastPlayerChunkZ) {
      return;
    }
    this.lastPlayerChunkX = centerCx;
    this.lastPlayerChunkZ = centerCz;

    const needed = new Set<string>();
    for (let dx = -RENDER_RADIUS; dx <= RENDER_RADIUS; dx++) {
      for (let dz = -RENDER_RADIUS; dz <= RENDER_RADIUS; dz++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = chunkKey(cx, cz);
        needed.add(key);
        if (!this.chunkMeshes.has(key)) {
          this.world.getOrCreateChunk(cx, cz);
          this.dirtyChunks.add(key);
        }
      }
    }

    // Unload far chunks
    for (const [key, entry] of this.chunkMeshes.entries()) {
      if (!needed.has(key)) {
        this.disposeChunkEntry(entry);
        this.chunkMeshes.delete(key);
        this.dirtyChunks.delete(key);
        this.world.unloadChunk(entry.cx, entry.cz);
      }
    }

    if (synchronous) {
      this.flushDirtyChunks(999);
    }
  }

  private disposeChunkEntry(entry: ChunkMeshEntry): void {
    if (entry.opaqueMesh) {
      this.chunkGroup.remove(entry.opaqueMesh);
      entry.opaqueMesh.geometry.dispose();
    }
    if (entry.waterMesh) {
      this.chunkGroup.remove(entry.waterMesh);
      entry.waterMesh.geometry.dispose();
    }
  }

  private flushDirtyChunks(budget: number): void {
    if (this.dirtyChunks.size === 0) return;
    let built = 0;
    const playerCx = worldToChunkCoord(Math.floor(this.player.x));
    const playerCz = worldToChunkCoord(Math.floor(this.player.z));

    // Prioritize chunks nearest to the player
    const sorted = Array.from(this.dirtyChunks).sort((a, b) => {
      const [ax, az] = a.split(',').map(Number);
      const [bx, bz] = b.split(',').map(Number);
      const da = (ax - playerCx) ** 2 + (az - playerCz) ** 2;
      const db = (bx - playerCx) ** 2 + (bz - playerCz) ** 2;
      return da - db;
    });

    for (const key of sorted) {
      if (built >= budget) break;
      this.dirtyChunks.delete(key);
      const [cx, cz] = key.split(',').map(Number);
      this.rebuildChunkMesh(cx, cz);
      built++;
    }
  }

  private rebuildChunkMesh(cx: number, cz: number): void {
    const key = chunkKey(cx, cz);
    const prev = this.chunkMeshes.get(key);
    if (prev) {
      this.disposeChunkEntry(prev);
    }

    const { opaque, water } = buildChunkGeometry(this.world, cx, cz);

    let opaqueMesh: THREE.Mesh | null = null;
    if (opaque) {
      opaqueMesh = new THREE.Mesh(opaque, this.opaqueMaterial);
      opaqueMesh.castShadow = !this.isSoftwareGl;
      opaqueMesh.receiveShadow = !this.isSoftwareGl;
      this.chunkGroup.add(opaqueMesh);
    }

    let waterMesh: THREE.Mesh | null = null;
    if (water) {
      waterMesh = new THREE.Mesh(water, this.waterMaterial);
      waterMesh.renderOrder = 2;
      this.chunkGroup.add(waterMesh);
    }

    this.chunkMeshes.set(key, { cx, cz, opaqueMesh, waterMesh });
  }

  private markVoxelNeighborhoodDirty(wx: number, wz: number): void {
    const cx = worldToChunkCoord(wx);
    const cz = worldToChunkCoord(wz);
    const lx = worldToLocalCoord(wx);
    const lz = worldToLocalCoord(wz);

    this.dirtyChunks.add(chunkKey(cx, cz));
    if (lx === 0) this.dirtyChunks.add(chunkKey(cx - 1, cz));
    if (lx === CHUNK_SIZE - 1) this.dirtyChunks.add(chunkKey(cx + 1, cz));
    if (lz === 0) this.dirtyChunks.add(chunkKey(cx, cz - 1));
    if (lz === CHUNK_SIZE - 1) this.dirtyChunks.add(chunkKey(cx, cz + 1));
  }

  private clearMobs(): void {
    for (const handle of this.mobHandles.values()) {
      this.mobGroup.remove(handle.group);
      this.mobFactory.disposeHandle(handle);
    }
    this.mobHandles.clear();
    this.mobs = [];
    this.currentMobHit = null;
  }

  private addMobMesh(mob: MobState): void {
    const handle = this.mobFactory.create(mob.kind);
    this.mobFactory.sync(handle, mob, performance.now() * 0.001);
    this.mobGroup.add(handle.group);
    this.mobHandles.set(mob.id, handle);
  }

  private removeMobMesh(mobId: number): void {
    const handle = this.mobHandles.get(mobId);
    if (!handle) return;
    this.mobGroup.remove(handle.group);
    this.mobFactory.disposeHandle(handle);
    this.mobHandles.delete(mobId);
  }

  private respawnMobs(focusX: number, focusZ: number): void {
    this.clearMobs();
    this.mobs = spawnInitialMobs(this.world, this.player.x, this.player.z, focusX, focusZ);
    for (const mob of this.mobs) {
      this.addMobMesh(mob);
    }
    this.mobSpawnTimer = 3.0;
  }

  private spawnColorParticles(wx: number, wy: number, wz: number, colorHex: number, count = 12): void {
    _color.setHex(colorHex);
    let spawned = 0;

    for (let i = 0; i < DEBRIS_POOL_SIZE && spawned < count; i++) {
      const p = this.debrisPool[i];
      if (p.active) continue;
      p.active = true;
      p.x = wx + 0.2 + Math.random() * 0.6;
      p.y = wy + 0.2 + Math.random() * 0.6;
      p.z = wz + 0.2 + Math.random() * 0.6;
      p.vx = (Math.random() - 0.5) * 4.4;
      p.vy = 2.0 + Math.random() * 3.4;
      p.vz = (Math.random() - 0.5) * 4.4;
      p.rotX = Math.random() * Math.PI;
      p.rotY = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 9;
      p.life = 0;
      p.maxLife = 0.34 + Math.random() * 0.22;
      p.scale = 0.75 + Math.random() * 0.65;
      this.debrisMesh.setColorAt(i, _color);
      spawned++;
    }
    if (this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnBlockParticles(wx: number, wy: number, wz: number, blockId: BlockId, count = 12): void {
    const def = BLOCK_DEFS[blockId] ?? BLOCK_DEFS[BlockId.DIRT];
    this.spawnColorParticles(wx, wy, wz, def.particleColor, count);
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < DEBRIS_POOL_SIZE; i++) {
      const p = this.debrisPool[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      p.vy -= 14.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rotX += p.vRot * dt;
      p.rotY += p.vRot * 0.7 * dt;

      const fade = 1 - p.life / p.maxLife;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.rotX, p.rotY, 0);
      _dummy.scale.setScalar(p.scale * fade);
      _dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, _dummy.matrix);
    }

    if (anyChanged) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private performBreakBlock(): void {
    if (this.currentMobHit) {
      const mob = this.currentMobHit.mob;
      const spec = MOB_SPECS[mob.kind];
      _lookDir.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      const { defeated } = applyHitToMob(mob, _lookDir.x, _lookDir.z);
      this.spawnColorParticles(mob.x - 0.5, mob.y + 0.3, mob.z - 0.5, spec.particleColor, defeated ? 16 : 7);
      this.swingProgress = 1.0;
      this.trauma = Math.min(1, this.trauma + 0.14);
      this.hitstopTimer = 0.028;

      if (defeated) {
        this.audio.playMobPop();
        this.removeMobMesh(mob.id);
        this.mobs = this.mobs.filter((m) => m.id !== mob.id);
        this.currentMobHit = null;
        this.callbacks.onToast(`${spec.name} побеждён`);
      } else {
        this.audio.playMobHit(mob.kind);
      }
      this.emitHud();
      return;
    }

    if (!this.currentHit) return;
    const { x, y, z, block } = this.currentHit;
    if (y <= 0 || !BLOCK_DEFS[block]?.breakable) return;

    if (this.world.setBlock(x, y, z, BlockId.AIR, true)) {
      this.markVoxelNeighborhoodDirty(x, z);
      this.flushDirtyChunks(5);
      this.spawnBlockParticles(x, y, z, block, 14);
      this.audio.playBreak(block);
      this.swingProgress = 1.0;
      this.trauma = Math.min(1, this.trauma + 0.18);
      this.hitstopTimer = 0.032;
      this.emitHud();
    }
  }

  private performPlaceBlock(): void {
    if (!this.currentHit) return;
    const px = this.currentHit.x + this.currentHit.nx;
    const py = this.currentHit.y + this.currentHit.ny;
    const pz = this.currentHit.z + this.currentHit.nz;
    const blockToPlace = HOTBAR_BLOCKS[this.selectedSlot] ?? BlockId.GRASS;

    if (BLOCK_DEFS[blockToPlace].solid && doesBlockOverlapPlayer(px, py, pz, this.player)) {
      return;
    }

    if (this.world.setBlock(px, py, pz, blockToPlace, true)) {
      this.markVoxelNeighborhoodDirty(px, pz);
      this.flushDirtyChunks(5);
      this.spawnBlockParticles(px, py, pz, blockToPlace, 6);
      this.audio.playPlace(blockToPlace);
      this.swingProgress = 0.85;
      this.emitHud();
    }
  }

  public startGame(): void {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.keysHeld.clear();
    this.jumpQueued = false;
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
    this.setPhase('playing');
    this.requestPointerLock();
    this.emitHud();
  }

  public resumeGame(): void {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.keysHeld.clear();
    this.jumpQueued = false;
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
    this.setPhase('playing');
    this.requestPointerLock();
    this.emitHud();
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.keysHeld.clear();
    this.jumpQueued = false;
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
    this.exitPointerLock();
    this.setPhase('paused');
    this.emitHud();
  }

  public returnToTitle(): void {
    this.keysHeld.clear();
    this.jumpQueued = false;
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
    this.exitPointerLock();
    this.setPhase('title');
    this.emitHud();
  }

  public selectSlot(index: number): void {
    const clamped = ((index % HOTBAR_BLOCKS.length) + HOTBAR_BLOCKS.length) % HOTBAR_BLOCKS.length;
    if (clamped === this.selectedSlot) return;
    this.selectedSlot = clamped;
    this.updateHeldBlockVisual();
    this.emitHud();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public requestPointerLock(): void {
    try {
      const el = this.renderer.domElement;
      if (document.pointerLockElement !== el && el.requestPointerLock) {
        const maybePromise = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {});
        }
      }
    } catch {
      // Headless or sandboxed iframes may decline pointer lock; keyboard look remains available
    }
  }

  private exitPointerLock(): void {
    try {
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      // ignore
    }
  }

  public hasSavedWorld(): boolean {
    try {
      return Boolean(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return false;
    }
  }

  public saveWorld(): boolean {
    try {
      const payload = this.world.serializeSave({
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        selectedSlot: this.selectedSlot,
      });
      window.localStorage.setItem(STORAGE_KEY, payload);
      this.callbacks.onToast(`Мир сохранён (${this.world.modifiedBlockCount} изм.)`);
      this.emitHud();
      return true;
    } catch {
      this.callbacks.onToast('Не удалось сохранить в localStorage');
      return false;
    }
  }

  public loadWorld(): boolean {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.callbacks.onToast('Сохранённый мир не найден');
        return false;
      }
      const loaded = this.world.applySaveData(raw);
      if (!loaded) {
        this.callbacks.onToast('Файл сохранения повреждён');
        return false;
      }

      // Rebuild visible chunk meshes cleanly
      for (const entry of this.chunkMeshes.values()) {
        this.disposeChunkEntry(entry);
      }
      this.chunkMeshes.clear();
      this.dirtyChunks.clear();
      this.lastPlayerChunkX = Number.NaN;
      this.lastPlayerChunkZ = Number.NaN;

      this.player = createInitialPlayerState(
        loaded.player.x,
        loaded.player.y,
        loaded.player.z,
        loaded.player.yaw,
      );
      this.player.pitch = loaded.player.pitch;
      this.selectedSlot = loaded.player.selectedSlot;
      this.updateHeldBlockVisual();
      this.ensureChunksAround(this.player.x, this.player.z, true);
      this.respawnMobs(this.player.x, this.player.z);

      this.callbacks.onToast(`Мир загружен (${this.world.modifiedBlockCount} изм.)`);
      this.emitHud();
      return true;
    } catch {
      this.callbacks.onToast('Ошибка чтения localStorage');
      return false;
    }
  }

  public resetWorld(): void {
    this.world.clearAllEdits();
    for (const entry of this.chunkMeshes.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunkMeshes.clear();
    this.dirtyChunks.clear();
    this.lastPlayerChunkX = Number.NaN;
    this.lastPlayerChunkZ = Number.NaN;

    const spawn = this.world.findSafeSpawn(0, 0);
    this.player = createInitialPlayerState(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.ensureChunksAround(this.player.x, this.player.z, true);
    this.respawnMobs(8, -10);
    this.callbacks.onToast('Мир пересоздан');
    this.emitHud();
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    document.body.dataset.state = next;
    this.heldBlockGroup.visible = next === 'playing';
    this.highlightBox.visible = false;
    this.callbacks.onPhaseChange(next);
  }

  private emitHud(): void {
    let targetLabel: string | null = null;
    if (this.currentMobHit) {
      const m = this.currentMobHit.mob;
      const spec = MOB_SPECS[m.kind];
      targetLabel = m.hp < m.maxHp ? `${spec.name} (${m.hp}/${m.maxHp})` : spec.name;
    } else if (this.currentHit) {
      targetLabel = BLOCK_DEFS[this.currentHit.block]?.name ?? null;
    }

    this.callbacks.onHudUpdate({
      fps: Math.round(this.measuredFps),
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      z: Math.round(this.player.z),
      selectedSlot: this.selectedSlot,
      pointerLocked: this.pointerLocked,
      inWater: this.player.inWater,
      isSprinting: this.player.isSprinting,
      modifiedBlocks: this.world.modifiedBlockCount,
      loadedChunks: this.chunkMeshes.size,
      targetBlockName: targetLabel,
      hasSavedWorld: this.hasSavedWorld(),
    });
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (this.phase === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.startGame();
      }
      return;
    }

    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (this.phase === 'playing') {
        this.pauseGame();
      } else if (this.phase === 'paused') {
        this.resumeGame();
      }
      return;
    }

    if (this.phase !== 'playing') return;

    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      this.jumpQueued = true;
    }

    if (e.code.startsWith('Digit')) {
      const n = Number(e.code.slice(5));
      if (n >= 1 && n <= 9) {
        this.selectSlot(n - 1);
      }
    }

    if (e.code === 'F5') {
      e.preventDefault();
      this.saveWorld();
      return;
    }

    this.keysHeld.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private readonly handleMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    if (!this.pointerLocked) return;

    // Guard against browser pointer-lock acquisition jump spikes
    if (Math.abs(e.movementX) > 260 || Math.abs(e.movementY) > 260) return;
    const dx = THREE.MathUtils.clamp(e.movementX, -110, 110);
    const dy = THREE.MathUtils.clamp(e.movementY, -110, 110);

    const sensitivity = 0.0022;
    this.player.yaw -= dx * sensitivity;
    this.player.pitch = THREE.MathUtils.clamp(
      this.player.pitch - dy * sensitivity,
      -Math.PI / 2 + 0.04,
      Math.PI / 2 - 0.04,
    );
  };

  private readonly handleMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;

    if (!this.pointerLocked) {
      this.requestPointerLock();
    }

    if (e.button === 0) {
      this.leftMouseHeld = true;
      this.performBreakBlock();
      this.mineCooldown = 0.24;
    } else if (e.button === 2) {
      this.rightMouseHeld = true;
      this.performPlaceBlock();
      this.placeCooldown = 0.22;
    }
  };

  private readonly handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.leftMouseHeld = false;
    if (e.button === 2) this.rightMouseHeld = false;
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing' && e.target === this.renderer.domElement) {
      e.preventDefault();
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing') return;
    if (Math.abs(e.deltaY) < 1) return;
    const step = e.deltaY > 0 ? 1 : -1;
    this.selectSlot(this.selectedSlot + step);
  };

  private readonly handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private readonly handleBlur = (): void => {
    this.keysHeld.clear();
    this.jumpQueued = false;
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
  };

  private readonly handleResize = (): void => {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    window.addEventListener('resize', this.handleResize);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(this.container);
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = window.requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick(): void {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // FPS tracker
    this.fpsFrames++;
    this.fpsAccum += Math.max(rawDt, 0.001);
    if (this.fpsAccum >= 0.45) {
      this.measuredFps = Math.min(240, this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    // Drift overhead clouds gently
    this.cloudOffset = (this.cloudOffset + dt * 0.45) % 120;
    this.cloudMesh.position.x = this.player.x + Math.sin(this.cloudOffset * 0.05) * 14;
    this.cloudMesh.position.z = this.player.z;

    if (this.phase === 'title') {
      this.titleTime += dt;
      const angle = this.titleTime * 0.12 - 0.65;
      const radius = 20;
      const focusX = 8;
      const focusZ = -10;
      const camX = focusX + Math.cos(angle) * radius;
      const camZ = focusZ + Math.sin(angle) * radius;
      const groundAtCam = this.world.getSurfaceYAt(camX, camZ);
      const camY = Math.max(groundAtCam + 5.2, 20.5);
      this.camera.position.set(camX, camY, camZ);
      // Look gently toward the horizon so upper 35-40% is calm daylight sky behind the title lockup
      this.camera.lookAt(focusX, 18.8, focusZ);
      stepMobs(this.mobs, this.world, this.player.x, this.player.y, this.player.z, dt, false);
      const timeSec = now * 0.001;
      for (const mob of this.mobs) {
        const handle = this.mobHandles.get(mob.id);
        if (handle) this.mobFactory.sync(handle, mob, timeSec);
      }
    } else if (this.phase === 'playing') {
      // Optional keyboard look fallback (Arrow keys) for effortless testing without pointer lock
      const lookSpeed = 1.9;
      if (this.keysHeld.has('ArrowLeft')) this.player.yaw += lookSpeed * dt;
      if (this.keysHeld.has('ArrowRight')) this.player.yaw -= lookSpeed * dt;
      if (this.keysHeld.has('ArrowUp')) {
        this.player.pitch = THREE.MathUtils.clamp(this.player.pitch + lookSpeed * 0.75 * dt, -1.5, 1.5);
      }
      if (this.keysHeld.has('ArrowDown')) {
        this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - lookSpeed * 0.75 * dt, -1.5, 1.5);
      }

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        const input: PlayerInput = {
          forward: this.keysHeld.has('KeyW'),
          backward: this.keysHeld.has('KeyS'),
          left: this.keysHeld.has('KeyA'),
          right: this.keysHeld.has('KeyD'),
          jumpHeld: this.keysHeld.has('Space'),
          jumpJustPressed: this.jumpQueued,
          sprint: this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight'),
        };
        this.jumpQueued = false;

        const ev = stepPlayerPhysics(this.player, input, this.world, dt);
        if (ev.jumped) this.audio.playJump();
        if (ev.landed) this.audio.playLand();
        if (ev.stepped) this.audio.playStep();
        if (ev.waterSplash) this.audio.playSplash();
      }

      // Stream chunks seamlessly as player explores
      this.ensureChunksAround(this.player.x, this.player.z, false);
      this.flushDirtyChunks(3);

      // Update mobs, handle despawns, playful slime bumps, and ambient respawns
      const mobRes = stepMobs(this.mobs, this.world, this.player.x, this.player.y, this.player.z, dt, true);
      for (const id of mobRes.despawnedIds) {
        this.removeMobMesh(id);
      }
      if (mobRes.bumped) {
        this.player.vx += mobRes.playerBumpX;
        this.player.vz += mobRes.playerBumpZ;
        this.player.vy = Math.max(this.player.vy, mobRes.playerBumpY);
        this.player.onGround = false;
        this.trauma = Math.min(1, this.trauma + 0.16);
        this.audio.playMobHit('slime');
      }
      this.mobSpawnTimer -= dt;
      if (this.mobSpawnTimer <= 0) {
        this.mobSpawnTimer = 3.5;
        const spawned = trySpawnAmbientMob(this.world, this.mobs, this.player.x, this.player.z);
        if (spawned) {
          this.mobs.push(spawned);
          this.addMobMesh(spawned);
        }
      }
      const timeSec = now * 0.001;
      for (const mob of this.mobs) {
        const handle = this.mobHandles.get(mob.id);
        if (handle) this.mobFactory.sync(handle, mob, timeSec);
      }

      // Update camera with smooth sprint FOV & micro recoil shake
      const targetFov = this.player.isSprinting ? 79 : this.player.inWater ? 66 : 72;
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10, dt);
        this.camera.updateProjectionMatrix();
      }

      this.trauma = Math.max(0, this.trauma - dt * 2.2);
      const shake = this.trauma * this.trauma * 0.018;
      const shakeX = (Math.random() - 0.5) * shake;
      const shakeY = (Math.random() - 0.5) * shake;

      const walkBobY = this.player.onGround ? Math.sin(this.player.walkDistance * 3.3) * 0.045 : 0;
      const walkBobX = this.player.onGround ? Math.cos(this.player.walkDistance * 1.65) * 0.025 : 0;

      this.camera.position.set(
        this.player.x + walkBobX,
        this.player.y + EYE_HEIGHT + walkBobY,
        this.player.z,
      );
      _euler.set(this.player.pitch + shakeY, this.player.yaw + shakeX, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);

      // Keep shadow frustum centered around player
      this.sunLight.position.set(this.player.x + 28, this.player.y + 48, this.player.z + 22);
      this.sunLight.target.position.set(this.player.x, this.player.y, this.player.z);
      this.sunLight.target.updateMatrixWorld();

      // Exact 3D DDA raycast from camera eye
      _lookDir.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      this.currentHit = raycastVoxel(
        this.world,
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
        _lookDir.x,
        _lookDir.y,
        _lookDir.z,
        6.5,
      );

      const mobHit = raycastMobs(
        this.mobs,
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
        _lookDir.x,
        _lookDir.y,
        _lookDir.z,
        5.5,
      );
      if (mobHit && (!this.currentHit || mobHit.distance < this.currentHit.distance)) {
        this.currentMobHit = mobHit;
        this.highlightBox.visible = false;
      } else {
        this.currentMobHit = null;
        if (this.currentHit) {
          this.highlightBox.visible = true;
          this.highlightBox.position.set(
            this.currentHit.x + 0.5,
            this.currentHit.y + 0.5,
            this.currentHit.z + 0.5,
          );
        } else {
          this.highlightBox.visible = false;
        }
      }

      // Repeat mine / place when mouse button held
      if (this.leftMouseHeld) {
        this.mineCooldown -= dt;
        if (this.mineCooldown <= 0) {
          this.performBreakBlock();
          this.mineCooldown = 0.24;
        }
      }
      if (this.rightMouseHeld) {
        this.placeCooldown -= dt;
        if (this.placeCooldown <= 0) {
          this.performPlaceBlock();
          this.placeCooldown = 0.22;
        }
      }

      // Animate held block viewmodel swing & bob
      if (this.swingProgress > 0) {
        this.swingProgress = Math.max(0, this.swingProgress - dt * 5.2);
      }
      const swingCurve = Math.sin(this.swingProgress * Math.PI);
      this.heldBlockGroup.position.set(
        0.43 - swingCurve * 0.08 + walkBobX * 0.45,
        -0.31 - swingCurve * 0.09 + walkBobY * 0.5,
        -0.58 - swingCurve * 0.14,
      );
      this.heldBlockGroup.rotation.set(
        0.22 - swingCurve * 0.72,
        -0.58 + swingCurve * 0.26,
        0.08 + swingCurve * 0.18,
      );
    }

    this.updateParticles(dt);

    // Emit HUD at <= 8 Hz so React never bottlenecks the 60fps loop
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.14) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  public dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.exitPointerLock();

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();

    for (const entry of this.chunkMeshes.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunkMeshes.clear();

    this.clearMobs();
    this.mobFactory.dispose();
    this.opaqueMaterial.dispose();
    this.waterMaterial.dispose();
    this.textureBundle.dispose();
    this.envTexture?.dispose();
    this.cloudMesh.geometry.dispose();
    (this.cloudMesh.material as THREE.Material).dispose();
    this.highlightBox.geometry.dispose();
    (this.highlightBox.material as THREE.Material).dispose();
    this.heldBlockMesh.geometry.dispose();
    (this.heldBlockMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.audio.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

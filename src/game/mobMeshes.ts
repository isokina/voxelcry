import * as THREE from 'three';
import type { MobKind, MobState } from './mobs';

export interface MobMeshHandle {
  group: THREE.Group;
  kind: MobKind;
  bodyGroup: THREE.Group;
  head: THREE.Object3D | null;
  legs: THREE.Object3D[];
  tintedMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseColor: number }>;
}

export class MobMeshFactory {
  private readonly sharedGeoms = new Map<string, THREE.BoxGeometry>();
  private readonly isSoftwareGl: boolean;

  constructor(isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
  }

  private trackBox(w: number, h: number, d: number): THREE.BoxGeometry {
    const key = `${w}x${h}x${d}`;
    const existing = this.sharedGeoms.get(key);
    if (existing) return existing;
    const g = new THREE.BoxGeometry(w, h, d);
    this.sharedGeoms.set(key, g);
    return g;
  }

  private makeMat(hex: number, opts?: Partial<THREE.MeshStandardMaterialParameters>): {
    mat: THREE.MeshStandardMaterial;
    baseColor: number;
  } {
    const mat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.88,
      metalness: 0.0,
      ...opts,
    });
    return { mat, baseColor: hex };
  }

  public create(kind: MobKind): MobMeshHandle {
    const group = new THREE.Group();
    const bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    const tintedMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseColor: number }> = [];
    const legs: THREE.Object3D[] = [];
    let head: THREE.Object3D | null = null;

    const addPart = (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      color: number,
      opts?: Partial<THREE.MeshStandardMaterialParameters>,
    ): THREE.Mesh => {
      const mInfo = this.makeMat(color, opts);
      tintedMaterials.push(mInfo);
      const mesh = new THREE.Mesh(this.trackBox(w, h, d), mInfo.mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = !this.isSoftwareGl;
      parent.add(mesh);
      return mesh;
    };

    if (kind === 'sheep') {
      // Fluffy cream wool body
      addPart(bodyGroup, 0.72, 0.56, 0.96, 0, 0.68, 0, 0xf2eee4);
      // Darker snout/head pivot at front (+Z)
      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.86, 0.46);
      addPart(headPivot, 0.42, 0.38, 0.46, 0, 0.0, 0.14, 0xd8c3aa);
      // Wool cap
      addPart(headPivot, 0.46, 0.14, 0.36, 0, 0.2, 0.04, 0xf2eee4);
      // Eyes
      addPart(headPivot, 0.07, 0.07, 0.04, -0.12, 0.06, 0.37, 0x1b1d1c);
      addPart(headPivot, 0.07, 0.07, 0.04, 0.12, 0.06, 0.37, 0x1b1d1c);
      bodyGroup.add(headPivot);
      head = headPivot;

      // 4 legs pivoting at hip height
      const legCoords: Array<[number, number]> = [
        [-0.22, 0.28],
        [0.22, 0.28],
        [-0.22, -0.28],
        [0.22, -0.28],
      ];
      for (const [lx, lz] of legCoords) {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 0.44, lz);
        addPart(pivot, 0.18, 0.44, 0.18, 0, -0.22, 0, 0x8f7a66);
        bodyGroup.add(pivot);
        legs.push(pivot);
      }
    } else if (kind === 'pig') {
      // Pink blocky pig body
      addPart(bodyGroup, 0.64, 0.48, 0.9, 0, 0.56, 0, 0xf2a3a7);
      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.68, 0.42);
      addPart(headPivot, 0.46, 0.42, 0.42, 0, 0.02, 0.16, 0xf5adb0);
      // Snout
      addPart(headPivot, 0.22, 0.16, 0.1, 0, -0.04, 0.39, 0xe8838a);
      addPart(headPivot, 0.05, 0.05, 0.03, -0.06, -0.04, 0.445, 0x5c2e33);
      addPart(headPivot, 0.05, 0.05, 0.03, 0.06, -0.04, 0.445, 0x5c2e33);
      // Eyes
      addPart(headPivot, 0.07, 0.07, 0.04, -0.14, 0.08, 0.37, 0x1b1d1c);
      addPart(headPivot, 0.07, 0.07, 0.04, 0.14, 0.08, 0.37, 0x1b1d1c);
      bodyGroup.add(headPivot);
      head = headPivot;

      const legCoords: Array<[number, number]> = [
        [-0.2, 0.28],
        [0.2, 0.28],
        [-0.2, -0.28],
        [0.2, -0.28],
      ];
      for (const [lx, lz] of legCoords) {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 0.34, lz);
        addPart(pivot, 0.17, 0.34, 0.17, 0, -0.17, 0, 0xe69297);
        bodyGroup.add(pivot);
        legs.push(pivot);
      }
    } else {
      // Translucent bouncy green voxel slime with darker core and eyes
      addPart(bodyGroup, 0.56, 0.56, 0.56, 0, 0.42, 0, 0x45a332, {
        roughness: 0.5,
      });
      addPart(bodyGroup, 0.84, 0.84, 0.84, 0, 0.42, 0, 0x6de058, {
        transparent: true,
        opacity: 0.72,
        roughness: 0.22,
        depthWrite: false,
      });
      // Eyes & mouth on front face (+Z)
      addPart(bodyGroup, 0.14, 0.14, 0.06, -0.18, 0.52, 0.41, 0x183812);
      addPart(bodyGroup, 0.14, 0.14, 0.06, 0.18, 0.52, 0.41, 0x183812);
      addPart(bodyGroup, 0.12, 0.08, 0.06, 0, 0.3, 0.41, 0x183812);
    }

    return { group, kind, bodyGroup, head, legs, tintedMaterials };
  }

  public sync(handle: MobMeshHandle, mob: MobState, timeSec: number): void {
    handle.group.position.set(mob.x, mob.y, mob.z);
    handle.group.rotation.y = mob.yaw;

    if (mob.kind === 'slime') {
      const sy = mob.squash;
      const sxz = 1 / Math.sqrt(Math.max(0.4, sy));
      handle.bodyGroup.scale.set(sxz, sy, sxz);
    } else {
      const swing = Math.sin(mob.walkPhase) * 0.55;
      if (handle.legs.length === 4) {
        handle.legs[0].rotation.x = swing;
        handle.legs[1].rotation.x = -swing;
        handle.legs[2].rotation.x = -swing;
        handle.legs[3].rotation.x = swing;
      }
      if (handle.head) {
        handle.head.rotation.x = Math.sin(timeSec * 2.2 + mob.id) * 0.05;
      }
    }

    // Hurt flash feedback
    const hurtFlash = mob.hurtTimer > 0;
    for (const entry of handle.tintedMaterials) {
      if (hurtFlash) {
        entry.mat.emissive.setHex(0xc9302c);
        entry.mat.emissiveIntensity = 0.72;
      } else if (entry.mat.emissiveIntensity !== 0) {
        entry.mat.emissiveIntensity = 0;
      }
    }
  }

  public disposeHandle(handle: MobMeshHandle): void {
    for (const entry of handle.tintedMaterials) {
      entry.mat.dispose();
    }
  }

  public dispose(): void {
    for (const g of this.sharedGeoms.values()) {
      g.dispose();
    }
    this.sharedGeoms.clear();
  }
}

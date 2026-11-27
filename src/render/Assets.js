import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import stickmanUrl from '../assets/models/stickman.glb?url';
import gunsUrl from '../assets/models/guns.glb?url';

// Loads the Blender-made models once and hands out clones.
class AssetStore {
  constructor() {
    this.stickman = null;
    this.guns = {};
  }

  async load() {
    const loader = new GLTFLoader();
    const [s, g] = await Promise.all([loader.loadAsync(stickmanUrl), loader.loadAsync(gunsUrl)]);
    this.stickman = s.scene.getObjectByName('stickman') || s.scene;
    g.scene.children.forEach((node) => {
      if (!node.name.startsWith('gun_')) return;
      const id = node.name.slice(4);
      node.position.set(0, 0, 0);
      node.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
      this.guns[id] = node;
    });
  }

  cloneStickman() {
    const root = this.stickman.clone(true);
    // one material per instance so it can be recolored
    const body = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.45, metalness: 0.0 });
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = false;
      if (o.material?.name === 'Body') o.material = body;
    });
    root.userData.bodyMat = body;
    return root;
  }

  cloneGun(id) {
    const src = this.guns[id];
    if (!src) return new THREE.Group();
    const g = src.clone(true);
    g.userData.muzzle = g.getObjectByName(`muzzle_${id}`) || null;
    return g;
  }
}

export const Assets = new AssetStore();

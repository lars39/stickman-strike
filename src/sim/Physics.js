import RAPIER from '@dimforge/rapier3d-compat';

// Collision groups: (membership << 16) | filter
export const G_MAP = 0x0001;
export const G_CHAR = 0x0002;
export const G_DEBRIS = 0x0004;
export const G_QUERY = 0x0008;
const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
export const GROUPS = {
  map: groups(G_MAP, 0xffff),
  char: groups(G_CHAR, G_MAP | G_CHAR | G_QUERY),
  debris: groups(G_DEBRIS, G_MAP | G_DEBRIS),
  bullet: groups(G_QUERY, G_MAP | G_CHAR),
  mapOnly: groups(G_QUERY, G_MAP),
  move: groups(G_CHAR, G_MAP | G_CHAR),
};

let ready = null;
export function initPhysics() {
  if (!ready) ready = RAPIER.init();
  return ready;
}

export class Physics {
  constructor(gravity = -20) {
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: gravity, z: 0 });
    this.world.timestep = 1 / 60;
    this.owners = new Map(); // collider handle -> owner object
  }

  fixedBody(x, y, z, rotY = 0) {
    const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z);
    if (rotY) desc.setRotation(quatY(rotY));
    return this.world.createRigidBody(desc);
  }

  addBox(cx, cy, cz, hx, hy, hz, rot = null) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz).setRotation(rot || { x: 0, y: 0, z: 0, w: 1 }),
    );
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setCollisionGroups(GROUPS.map), body);
  }

  addCylinder(cx, cy, cz, r, hh) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz));
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(hh, r).setCollisionGroups(GROUPS.map), body);
  }

  addBall(cx, cy, cz, r) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz));
    return this.world.createCollider(RAPIER.ColliderDesc.ball(r).setCollisionGroups(GROUPS.map), body);
  }

  /** Raycast. Returns {point, normal, dist, collider, owner} or null. */
  ray(origin, dir, maxDist, groupsMask = GROUPS.bullet, exclude = null, predicate = undefined) {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, groupsMask, exclude || undefined, undefined, predicate);
    if (!hit) return null;
    const t = hit.timeOfImpact ?? hit.toi;
    return {
      dist: t,
      point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t },
      normal: hit.normal,
      collider: hit.collider,
      owner: this.owners.get(hit.collider.handle) || null,
    };
  }

  step() {
    this.world.step();
  }

  dispose() {
    this.world.free();
  }
}

export function quatY(a) {
  return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
}

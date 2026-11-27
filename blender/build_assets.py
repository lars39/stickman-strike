"""
Blender asset builder for Stickman Strike.

Builds the stickman character (as a jointed rigid-part rig) and every gun model,
then exports them as glTF binaries into public/models/.

Run with Blender:      blender -b -P blender/build_assets.py
or the bpy module:     python blender/build_assets.py

Conventions (after glTF export, i.e. in Three.js space):
  * Y is up, the character faces -Z (same as the camera).
  * Joint nodes are named j_<name>; the game rotates them to animate.
  * All body meshes use the material "Body" so the game can recolor it
    (white in menus, blue or red in a match).
  * Each gun is a node named gun_<weaponId>, grip at its origin, barrel along -Z.
    A child empty "muzzle" marks where bullets/flash come out.
"""
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "src", "assets", "models"))
os.makedirs(OUT, exist_ok=True)

# Blender space: Z up, character forward = +Y (exports to -Z in glTF).


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, rgba, metallic=0.0, roughness=0.6, emissive=None):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emissive:
        bsdf.inputs["Emission Color"].default_value = emissive
        bsdf.inputs["Emission Strength"].default_value = 2.0
    return m


def empty(name, loc, parent=None):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    import mathutils
    if parent:
        o.parent = parent
        bpy.context.view_layer.update()
    # loc is a WORLD position; keep it regardless of parent transform
    o.matrix_world = mathutils.Matrix.Translation(loc)
    return o


def finish(obj, name, mat, parent, smooth=True):
    obj.name = name
    obj.data.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    if parent:
        # keep world transform while parenting
        mw = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = mw
    return obj


def capsule(name, start, end, radius, mat, parent, segments=12):
    """A capsule-ish limb from start to end (world coords)."""
    sx, sy, sz = start
    ex, ey, ez = end
    dx, dy, dz = ex - sx, ey - sy, ez - sz
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    mid = ((sx + ex) / 2, (sy + ey) / 2, (sz + ez) / 2)
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=length, location=mid)
    cyl = bpy.context.active_object
    # orient along direction
    import mathutils
    direction = mathutils.Vector((dx, dy, dz)).normalized()
    cyl.rotation_mode = "QUATERNION"
    cyl.rotation_quaternion = mathutils.Vector((0, 0, 1)).rotation_difference(direction)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    # round caps
    caps = []
    for p in (start, end):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=8, radius=radius, location=p)
        caps.append(bpy.context.active_object)
    for c in caps:
        c.select_set(True)
    cyl.select_set(True)
    bpy.context.view_layer.objects.active = cyl
    bpy.ops.object.join()
    return finish(cyl, name, mat, parent)


def sphere(name, loc, radius, mat, parent, seg=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=radius, location=loc)
    return finish(bpy.context.active_object, name, mat, parent)


def box(name, loc, size, mat, parent, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return finish(o, name, mat, parent, smooth=False)


def cyl_y(name, loc, radius, length, mat, parent, seg=12):
    """Cylinder whose axis runs along +Y (gun forward)."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=seg, radius=radius, depth=length, location=loc,
                                        rotation=(math.pi / 2, 0, 0))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return finish(bpy.context.active_object, name, mat, parent)


def export(path, objects_root_names=None):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_extras=False,
        export_animations=False,
    )
    print("wrote", path)


# --------------------------------------------------------------------------- stickman
def build_stickman():
    reset()
    body = material("Body", (0.95, 0.95, 0.95, 1), roughness=0.45)
    eyes = material("Eyes", (0.03, 0.03, 0.05, 1), roughness=0.3)

    root = empty("stickman", (0, 0, 0))
    hips = empty("j_hips", (0, 0, 0.95), root)
    spine = empty("j_spine", (0, 0, 0.95), hips)
    capsule("torso", (0, 0, 0.97), (0, 0, 1.42), 0.075, body, spine)
    sphere("pelvis", (0, 0, 0.95), 0.09, body, spine)

    neck = empty("j_neck", (0, 0, 1.45), spine)
    capsule("neckmesh", (0, 0, 1.44), (0, 0, 1.52), 0.045, body, neck)
    head = empty("j_head", (0, 0, 1.52), neck)
    sphere("headmesh", (0, 0, 1.66), 0.165, body, head, seg=28)
    # eyes so you can tell which way someone is facing
    sphere("eyeL", (-0.06, 0.145, 1.69), 0.025, eyes, head, seg=10)
    sphere("eyeR", (0.06, 0.145, 1.69), 0.025, eyes, head, seg=10)

    # shoulders bar
    capsule("shoulders", (-0.2, 0, 1.4), (0.2, 0, 1.4), 0.06, body, spine)

    for side, sx in (("L", -1), ("R", 1)):
        sh = empty(f"j_shoulder_{side}", (0.21 * sx, 0, 1.4), spine)
        capsule(f"upperarm_{side}", (0.21 * sx, 0, 1.4), (0.21 * sx, 0, 1.12), 0.05, body, sh)
        el = empty(f"j_elbow_{side}", (0.21 * sx, 0, 1.12), sh)
        capsule(f"forearm_{side}", (0.21 * sx, 0, 1.12), (0.21 * sx, 0, 0.87), 0.045, body, el)
        hand = empty(f"j_hand_{side}", (0.21 * sx, 0, 0.85), el)
        sphere(f"handmesh_{side}", (0.21 * sx, 0, 0.84), 0.06, body, hand)

        hp = empty(f"j_hip_{side}", (0.1 * sx, 0, 0.93), hips)
        capsule(f"thigh_{side}", (0.1 * sx, 0, 0.93), (0.1 * sx, 0, 0.5), 0.06, body, hp)
        kn = empty(f"j_knee_{side}", (0.1 * sx, 0, 0.5), hp)
        capsule(f"shin_{side}", (0.1 * sx, 0, 0.5), (0.1 * sx, 0, 0.09), 0.055, body, kn)
        ft = empty(f"j_foot_{side}", (0.1 * sx, 0, 0.07), kn)
        capsule(f"footmesh_{side}", (0.1 * sx, -0.03, 0.05), (0.1 * sx, 0.12, 0.05), 0.05, body, ft)

    export(os.path.join(OUT, "stickman.glb"))


# --------------------------------------------------------------------------- guns
# id, body(len, h, w), barrel(len, r), extras
GUNS = [
    dict(id="pistol", body=(0.2, 0.07, 0.04), barrel=(0.06, 0.012), grip=0.1, accent=(0.2, 0.2, 0.22, 1)),
    dict(id="revolver", body=(0.16, 0.08, 0.045), barrel=(0.18, 0.018), grip=0.11, drum=0.035, accent=(0.55, 0.4, 0.25, 1)),
    dict(id="smg", body=(0.32, 0.09, 0.05), barrel=(0.12, 0.016), grip=0.1, mag=(0.03, 0.18), stock=0.12, accent=(0.15, 0.6, 0.35, 1)),
    dict(id="rifle", body=(0.48, 0.1, 0.05), barrel=(0.25, 0.017), grip=0.1, mag=(0.04, 0.16), stock=0.22, sight=True, accent=(0.75, 0.55, 0.2, 1)),
    dict(id="burst", body=(0.46, 0.11, 0.055), barrel=(0.2, 0.02), grip=0.1, mag=(0.045, 0.14), stock=0.2, sight=True, accent=(0.3, 0.45, 0.85, 1)),
    dict(id="shotgun", body=(0.42, 0.1, 0.055), barrel=(0.38, 0.028), grip=0.1, pump=True, stock=0.24, accent=(0.5, 0.3, 0.15, 1)),
    dict(id="autoshotgun", body=(0.44, 0.13, 0.065), barrel=(0.3, 0.03), grip=0.1, drum=0.09, stock=0.18, accent=(0.8, 0.25, 0.2, 1)),
    dict(id="sniper", body=(0.55, 0.09, 0.05), barrel=(0.55, 0.016), grip=0.1, mag=(0.04, 0.08), stock=0.28, scope=True, accent=(0.35, 0.4, 0.25, 1)),
    dict(id="dmr", body=(0.5, 0.1, 0.05), barrel=(0.38, 0.018), grip=0.1, mag=(0.04, 0.11), stock=0.24, scope=True, accent=(0.6, 0.6, 0.65, 1)),
    dict(id="lmg", body=(0.6, 0.15, 0.08), barrel=(0.35, 0.024), grip=0.1, box=True, stock=0.22, bipod=True, accent=(0.3, 0.3, 0.2, 1)),
    dict(id="minigun", body=(0.4, 0.18, 0.16), barrel=(0.6, 0.016), grip=0.1, gatling=True, accent=(0.85, 0.75, 0.2, 1)),
    dict(id="rocket", body=(0.3, 0.12, 0.08), barrel=(0.95, 0.07), grip=0.1, tube=True, scope=True, accent=(0.25, 0.4, 0.2, 1)),
    dict(id="grenade", body=(0.3, 0.12, 0.07), barrel=(0.3, 0.05), grip=0.1, drum=0.1, stock=0.16, accent=(0.55, 0.5, 0.2, 1)),
    dict(id="railgun", body=(0.55, 0.12, 0.07), barrel=(0.5, 0.03), grip=0.1, rails=True, stock=0.2, accent=(0.2, 0.85, 1.0, 1), glow=True),
]


def build_guns():
    reset()
    dark = material("GunDark", (0.08, 0.08, 0.09, 1), metallic=0.4, roughness=0.5)
    metal = material("GunMetal", (0.45, 0.46, 0.5, 1), metallic=0.9, roughness=0.3)
    for i, g in enumerate(GUNS):
        accent = material(f"Accent_{g['id']}", g["accent"], metallic=0.2, roughness=0.5,
                          emissive=g["accent"] if g.get("glow") else None)
        root = empty(f"gun_{g['id']}", (i * 2.0, 0, 0))  # spread out, game reads local transforms
        ox = i * 2.0
        L, H, W = g["body"]
        bl, br = g["barrel"]
        # grip at origin, body sits above/forward of hand
        body_y0 = -0.05
        body_cy = body_y0 + L / 2
        body_cz = 0.06
        box(f"{g['id']}_body", (ox, body_cy, body_cz), (W, L, H), dark, root, bevel=0.006)
        box(f"{g['id']}_grip", (ox, 0.0, body_cz - H / 2 - g["grip"] / 2 + 0.01), (W * 0.8, 0.045, g["grip"]), accent, root, bevel=0.004)
        barrel_start = body_y0 + L
        if g.get("gatling"):
            for k in range(6):
                a = k / 6 * math.tau
                cyl_y(f"{g['id']}_barrel{k}", (ox + math.cos(a) * 0.045, barrel_start + bl / 2, body_cz + math.sin(a) * 0.045), br, bl, metal, root, seg=8)
            cyl_y(f"{g['id']}_hub", (ox, barrel_start + 0.03, body_cz), 0.07, 0.06, accent, root, seg=14)
            cyl_y(f"{g['id']}_hub2", (ox, barrel_start + bl - 0.03, body_cz), 0.065, 0.04, dark, root, seg=14)
        elif g.get("tube"):
            cyl_y(f"{g['id']}_tube", (ox, body_y0 + bl / 2 - 0.25, body_cz + H / 2 + br), br, bl, accent, root, seg=16)
            cyl_y(f"{g['id']}_tubemouth", (ox, body_y0 + bl - 0.25, body_cz + H / 2 + br), br * 1.2, 0.06, dark, root, seg=16)
        else:
            cyl_y(f"{g['id']}_barrel", (ox, barrel_start + bl / 2, body_cz + H * 0.15), br, bl, metal, root)
        if g.get("rails"):
            for s in (-1, 1):
                box(f"{g['id']}_rail{s}", (ox + s * 0.035, barrel_start + bl / 2, body_cz + H * 0.15), (0.012, bl, 0.05), accent, root)
        if g.get("drum"):
            r = g["drum"]
            bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=W * 1.1, location=(ox, body_y0 + L * 0.55, body_cz - H / 2 - r * 0.6), rotation=(0, math.pi / 2, 0))
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
            finish(bpy.context.active_object, f"{g['id']}_drum", accent, root)
        if g.get("mag"):
            mw, mh = g["mag"]
            box(f"{g['id']}_mag", (ox, body_y0 + L * 0.62, body_cz - H / 2 - mh / 2), (W * 0.7, mw, mh), metal, root, bevel=0.003)
        if g.get("box"):
            box(f"{g['id']}_ammobox", (ox - W, body_y0 + L * 0.5, body_cz - H / 2 - 0.05), (0.09, 0.12, 0.1), accent, root, bevel=0.005)
        if g.get("stock"):
            s = g["stock"]
            box(f"{g['id']}_stock", (ox, body_y0 - s / 2, body_cz - 0.01), (W * 0.9, s, H * 0.9), accent, root, bevel=0.006)
        if g.get("pump"):
            box(f"{g['id']}_pump", (ox, barrel_start + bl * 0.35, body_cz + H * 0.15 - br - 0.02), (W * 1.1, 0.12, 0.05), accent, root, bevel=0.006)
        if g.get("scope"):
            cyl_y(f"{g['id']}_scope", (ox, body_y0 + L * 0.5, body_cz + H / 2 + 0.045), 0.03, 0.22, dark, root, seg=14)
            cyl_y(f"{g['id']}_lens", (ox, body_y0 + L * 0.5 + 0.11, body_cz + H / 2 + 0.045), 0.033, 0.02, metal, root, seg=14)
        if g.get("sight"):
            box(f"{g['id']}_sight", (ox, body_y0 + L * 0.45, body_cz + H / 2 + 0.02), (0.02, 0.06, 0.04), metal, root)
        if g.get("bipod"):
            for s in (-1, 1):
                box(f"{g['id']}_bipod{s}", (ox + s * 0.03, barrel_start + bl * 0.6, body_cz - 0.08), (0.01, 0.01, 0.14), metal, root)
        muzzle_y = (body_y0 + bl - 0.25) if g.get("tube") else (barrel_start + bl)
        muzzle_z = (body_cz + H / 2 + br) if g.get("tube") else (body_cz + (0 if g.get("gatling") else H * 0.15))
        empty("muzzle", (ox, muzzle_y + 0.02, muzzle_z), root).name = f"muzzle_{g['id']}"
    export(os.path.join(OUT, "guns.glb"))


if __name__ == "__main__":
    build_stickman()
    build_guns()
    print("done")

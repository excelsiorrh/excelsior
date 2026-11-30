# Original toy robot for the robo-site hero. Run: blender -b -P robot.py -- <out.glb>
# Named parts (the web scene animates them): Robot (root), Head (pivot at the neck), Bezel (gradient ring, UVs = front projection),
# Screen (UV 0..1, the web draws eyes / quote on it), Body, ArmL, ArmR, LegL, LegR, Pedestal.
import bpy, bmesh, sys, math
from mathutils import Vector

out = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "robot.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def mat(name, rgb, rough=0.55, metal=0.0, emit=None, es=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = es
    return m

PLASTIC = mat("Plastic", (0.42, 0.39, 0.37), 0.5)
DARK = mat("Dark", (0.035, 0.035, 0.04), 0.45)
JOINT = mat("Joint", (0.09, 0.09, 0.1), 0.6)
BEZEL = mat("Bezel", (1, 1, 1), 0.35, emit=(1, 1, 1), es=1.0)
SCREEN = mat("Screen", (0.01, 0.01, 0.012), 0.15)
LED = mat("Led", (1, 1, 1), 0.3, emit=(1, 1, 1), es=2.0)
PED = mat("Pedestal", (0.03, 0.03, 0.035), 0.7)

def box(name, size, loc, m, bevel=0.06, seg=4, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL"); bv.width = bevel; bv.segments = seg; bv.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier="b")
    o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def cyl(name, r, depth, loc, rot, m, parent=None, verts=40, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.object; o.name = name; o.data.materials.append(m)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL"); bv.width = bevel; bv.segments = 3; bpy.ops.object.modifier_apply(modifier="b")
    for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def sphere(name, r, loc, m, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=32, ring_count=16)
    o = bpy.context.object; o.name = name; o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def empty(name, loc, parent=None):
    o = bpy.data.objects.new(name, None); scn.collection.objects.link(o); o.location = loc
    if parent: o.parent = parent
    return o

def front_uv(o):
    """UVs from a front (XZ) projection, 0..1 over the object's own bounds."""
    me = o.data; bm = bmesh.new(); bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    xs = [v.co.x for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    for f in bm.faces:
        for l in f.loops: l[uv].uv = ((l.vert.co.x - x0) / (x1 - x0), (l.vert.co.z - z0) / (z1 - z0))
    bm.to_mesh(me); bm.free()

# ---------- hierarchy: Robot / Head pivot at the neck (z = 2.05) ----------
root = empty("Robot", (0, 0, 0))
headp = empty("Head", (0, 0, 2.05), root)

# head shell: rounded box, a bit wider than tall, deep
HZ = 2.62   # head centre height
head = box("HeadShell", (1.36, 1.12, 1.18), (0, 0.04, HZ), PLASTIC, bevel=0.16, seg=6, parent=headp)
# back cap (darker band behind the face, gives the toy its two-tone look)
box("HeadBack", (1.22, 0.36, 1.04), (0, 0.5, HZ), DARK, bevel=0.12, seg=5, parent=headp)
# ear pucks + antenna
for s in (-1, 1):
    cyl("Ear" + ("L" if s < 0 else "R"), 0.2, 0.14, (s * 0.72, 0.1, HZ), (0, math.pi / 2, 0), PLASTIC, headp, bevel=0.03)
    cyl("EarCap" + ("L" if s < 0 else "R"), 0.11, 0.05, (s * 0.8, 0.1, HZ), (0, math.pi / 2, 0), DARK, headp)
cyl("AntennaStem", 0.035, 0.32, (0.38, 0.2, HZ + 0.72), (0, 0, 0), JOINT, headp)
sphere("AntennaTip", 0.075, (0.38, 0.2, HZ + 0.9), LED, headp)

# bezel: rounded square frame sitting proud of the face, cut with a boolean
bez = box("Bezel", (1.12, 0.14, 0.96), (0, -0.55, HZ), BEZEL, bevel=0.14, seg=6, parent=headp)
cut = box("BezelCut", (0.82, 0.6, 0.68), (0, -0.55, HZ), DARK, bevel=0.1, seg=5)
bo = bez.modifiers.new("cut", "BOOLEAN"); bo.object = cut; bo.operation = "DIFFERENCE"
bpy.context.view_layer.objects.active = bez; bpy.ops.object.modifier_apply(modifier="cut")
bpy.data.objects.remove(cut)
bez.data.materials.clear(); bez.data.materials.append(BEZEL)
front_uv(bez)

# inner frame (grey lip between bezel and glass)
lip = box("Lip", (0.86, 0.1, 0.72), (0, -0.53, HZ), PLASTIC, bevel=0.1, seg=5, parent=headp)
cut = box("LipCut", (0.7, 0.6, 0.56), (0, -0.53, HZ), DARK, bevel=0.06, seg=4)
bo = lip.modifiers.new("cut", "BOOLEAN"); bo.object = cut; bo.operation = "DIFFERENCE"
bpy.context.view_layer.objects.active = lip; bpy.ops.object.modifier_apply(modifier="cut")
bpy.data.objects.remove(cut); lip.data.materials.clear(); lip.data.materials.append(PLASTIC)

# screen: a flat rounded plate with clean 0..1 UVs
scr = box("Screen", (0.72, 0.02, 0.58), (0, -0.51, HZ), SCREEN, bevel=0.06, seg=4, parent=headp)
front_uv(scr)

# neck
cyl("Neck", 0.17, 0.3, (0, 0.02, 2.02), (0, 0, 0), JOINT, root)

# ---------- body ----------
body = box("Body", (1.0, 0.8, 0.92), (0, 0.04, 1.5), PLASTIC, bevel=0.2, seg=6, parent=root)
box("Collar", (0.74, 0.6, 0.12), (0, 0.04, 1.97), PLASTIC, bevel=0.05, seg=3, parent=root)
for i, x in enumerate((-0.11, 0, 0.11)):
    sphere("Led%d" % i, 0.038, (x, -0.37, 1.8), LED, root)
# chest grooves (two U-shaped slots)
for s in (-1, 1):
    box("Slot" + ("L" if s < 0 else "R"), (0.12, 0.06, 0.34), (s * 0.18, -0.36, 1.4), DARK, bevel=0.05, seg=3, parent=root)

# arms: shoulder ball, upper, forearm, mitt
def arm(side):
    s = -1 if side == "L" else 1
    piv = empty("Arm" + side, (s * 0.58, 0.04, 1.78), root)
    sphere("Shoulder" + side, 0.15, (s * 0.6, 0.04, 1.78), JOINT, piv)
    box("Upper" + side, (0.22, 0.26, 0.42), (s * 0.66, 0.04, 1.5), PLASTIC, bevel=0.08, seg=4, parent=piv)
    sphere("Elbow" + side, 0.1, (s * 0.67, 0.04, 1.26), JOINT, piv)
    box("Fore" + side, (0.24, 0.28, 0.36), (s * 0.68, 0.0, 1.06), PLASTIC, bevel=0.09, seg=4, parent=piv)
    box("Mitt" + side, (0.2, 0.22, 0.16), (s * 0.69, -0.02, 0.84), DARK, bevel=0.06, seg=3, parent=piv)
arm("L"); arm("R")

# legs: short and blocky
for side in ("L", "R"):
    s = -1 if side == "L" else 1
    piv = empty("Leg" + side, (s * 0.24, 0.04, 1.06), root)
    cyl("Hip" + side, 0.1, 0.16, (s * 0.24, 0.04, 1.02), (0, 0, 0), JOINT, piv)
    box("Shin" + side, (0.26, 0.3, 0.42), (s * 0.24, 0.04, 0.74), PLASTIC, bevel=0.08, seg=4, parent=piv)
    box("Foot" + side, (0.32, 0.46, 0.16), (s * 0.24, -0.04, 0.46), PLASTIC, bevel=0.07, seg=4, parent=piv)

# pedestal
box("Pedestal", (1.6, 1.6, 0.76), (0, 0.04, 0.0), PED, bevel=0.02, seg=2)

# export
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False, export_apply=True, export_yup=True,
                          export_materials="EXPORT", export_texcoords=True, export_normals=True)
print("WROTE", out)

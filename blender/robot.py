# Original toy robot for the Excelsior landing, v2 (more detail + Cycles-baked ambient occlusion in vertex colours).
# Run: blender -b -P robot.py -- <out.glb>
# Named nodes the web animates: Robot (root), Head (neck pivot), Bezel (front-projected UVs), Screen (UV 0..1), ArmL/ArmR, LegL/LegR.
import bpy, bmesh, sys, math

out = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "robot.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
MESHES = []        # every mesh that gets baked AO
NO_AO = set()      # glowing parts keep plain white vertex colour

def mat(name, rgb, rough=0.55, emit=None, es=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough
    if emit: b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = es
    return m

PLASTIC = mat("Plastic", (0.36, 0.33, 0.31), 0.5)
DARK = mat("Dark", (0.03, 0.03, 0.032), 0.45)
JOINT = mat("Joint", (0.06, 0.06, 0.065), 0.5)
BEZEL = mat("Bezel", (1, 1, 1), 0.3)
SCREEN = mat("Screen", (0.01, 0.01, 0.012), 0.2)
LED = mat("Led", (1, 1, 1), 0.3, emit=(1, 1, 1), es=2.0)
PED = mat("Pedestal", (0.02, 0.02, 0.024), 0.75)

def finish(o, m, parent, subd, ao=True):
    o.data.materials.clear(); o.data.materials.append(m)
    if subd:                                     # SIMPLE subdivision: same shape, denser mesh, so baked AO has somewhere to live
        s = o.modifiers.new("s", "SUBSURF"); s.subdivision_type = "SIMPLE"; s.levels = s.render_levels = subd
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="s")
    for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    MESHES.append(o)
    if not ao: NO_AO.add(o.name)
    return o

def bevel(o, w, seg):
    bv = o.modifiers.new("b", "BEVEL"); bv.width = w; bv.segments = seg; bv.limit_method = "ANGLE"; bv.harden_normals = False
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="b")

def box(name, size, loc, m, bev=0.06, seg=5, parent=None, subd=1, ao=True, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bev: bevel(o, bev, seg)
    return finish(o, m, parent, subd, ao)

def cyl(name, r, depth, loc, rot, m, parent=None, verts=48, bev=0.0, subd=0, ao=True):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.object; o.name = name
    if bev: bevel(o, bev, 3)
    return finish(o, m, parent, subd, ao)

def torus(name, R, r, loc, rot, m, parent=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=64, minor_segments=16)
    o = bpy.context.object; o.name = name
    return finish(o, m, parent, 0)

def sphere(name, r, loc, m, parent=None, ao=True):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=48, ring_count=24)
    o = bpy.context.object; o.name = name
    return finish(o, m, parent, 0, ao)

def empty(name, loc, parent=None):
    o = bpy.data.objects.new(name, None); scn.collection.objects.link(o); o.location = loc
    if parent: o.parent = parent
    return o

def cut(target, size, loc, bev=0.05, seg=4, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    c = bpy.context.object; c.scale = size; bpy.ops.object.transform_apply(scale=True)
    if bev: bevel(c, bev, seg)
    m = target.modifiers.new("cut", "BOOLEAN"); m.object = c; m.operation = "DIFFERENCE"; m.solver = "EXACT"
    bpy.context.view_layer.objects.active = target; bpy.ops.object.modifier_apply(modifier="cut")
    bpy.data.objects.remove(c)

def front_uv(o):
    me = o.data; bm = bmesh.new(); bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    xs = [v.co.x for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    for f in bm.faces:
        for l in f.loops: l[uv].uv = ((l.vert.co.x - x0) / (x1 - x0), (l.vert.co.z - z0) / (z1 - z0))
    bm.to_mesh(me); bm.free()

# ================================================================ hierarchy
root = empty("Robot", (0, 0, 0))
head = empty("Head", (0, 0, 2.06), root)
HZ = 2.66

# ---- head: light front shell + dark back cap, a seam between them, vent slots in the back ----
shell = box("HeadShell", (1.42, 0.86, 1.2), (0, -0.12, HZ), PLASTIC, bev=0.2, seg=8, parent=None, subd=1)
cut(shell, (1.2, 0.5, 1.0), (0, -0.6, HZ), bev=0.16, seg=6)                    # pocket the face sits in
shell.parent = head; shell.matrix_parent_inverse = head.matrix_world.inverted()
back = box("HeadBack", (1.36, 0.5, 1.14), (0, 0.42, HZ), DARK, bev=0.18, seg=8, parent=head, subd=1)
box("HeadSeam", (1.38, 0.05, 1.16), (0, 0.17, HZ), JOINT, bev=0.04, seg=3, parent=head, subd=0)
for i in range(5):                                                               # vent slots on the back
    box("Vent%d" % i, (0.62, 0.05, 0.045), (0, 0.68, HZ + 0.26 - i * 0.12), JOINT, bev=0.02, seg=2, parent=head, subd=0)
# ear pucks: big headphone-like discs with a dark ring and a light cap
for s, side in ((-1, "L"), (1, "R")):
    cyl("Ear" + side, 0.3, 0.16, (s * 0.74, 0.05, HZ), (0, math.pi / 2, 0), DARK, head, bev=0.04)
    cyl("EarCap" + side, 0.22, 0.08, (s * 0.83, 0.05, HZ), (0, math.pi / 2, 0), PLASTIC, head, bev=0.03)
    torus("EarRing" + side, 0.16, 0.018, (s * 0.875, 0.05, HZ), (0, math.pi / 2, 0), JOINT, head)
    cyl("EarBolt" + side, 0.05, 0.04, (s * 0.88, 0.05, HZ), (0, math.pi / 2, 0), JOINT, head)
# antenna
cyl("AntennaBase", 0.08, 0.06, (0.4, 0.1, HZ + 0.6), (0, 0, 0), JOINT, head, bev=0.02)
cyl("AntennaStem", 0.028, 0.34, (0.4, 0.1, HZ + 0.78), (0, 0, 0), JOINT, head)
sphere("AntennaTip", 0.065, (0.4, 0.1, HZ + 0.97), LED, head, ao=False)

# ---- face: gradient bezel (thick rounded frame), grey lip, glass screen ----
bez = box("Bezel", (1.16, 0.2, 0.98), (0, -0.52, HZ), BEZEL, bev=0.17, seg=8, subd=0, ao=False)
cut(bez, (0.84, 0.8, 0.68), (0, -0.52, HZ), bev=0.12, seg=6)
bez.parent = head; bez.matrix_parent_inverse = head.matrix_world.inverted()
front_uv(bez)
lip = box("Lip", (0.88, 0.14, 0.72), (0, -0.5, HZ), PLASTIC, bev=0.12, seg=6, subd=0)
cut(lip, (0.7, 0.8, 0.54), (0, -0.5, HZ), bev=0.08, seg=5)
lip.parent = head; lip.matrix_parent_inverse = head.matrix_world.inverted()
scr = box("Screen", (0.74, 0.03, 0.58), (0, -0.47, HZ), SCREEN, bev=0.07, seg=5, parent=head, subd=0, ao=False)
front_uv(scr)

# ---- neck ----
cyl("Neck", 0.16, 0.26, (0, 0.02, 2.02), (0, 0, 0), JOINT, root, bev=0.02)
for i in range(3): torus("NeckRing%d" % i, 0.165, 0.018, (0, 0.02, 1.95 + i * 0.07), (0, 0, 0), JOINT, root)

# ---- body: rounded block, collar, LEDs, two cable-handle slots ----
body = box("Body", (1.02, 0.82, 0.96), (0, 0.04, 1.48), PLASTIC, bev=0.24, seg=8, parent=None, subd=1)
for s in (-1, 1): cut(body, (0.16, 0.4, 0.42), (s * 0.19, -0.42, 1.36), bev=0.06, seg=4)
body.parent = root; body.matrix_parent_inverse = root.matrix_world.inverted()
box("Collar", (0.78, 0.62, 0.1), (0, 0.04, 1.96), PLASTIC, bev=0.045, seg=4, parent=root, subd=0)
for s, side in ((-1, "L"), (1, "R")):
    box("SlotIn" + side, (0.15, 0.1, 0.4), (s * 0.19, -0.3, 1.36), DARK, bev=0.05, seg=3, parent=root, subd=0)
    # a bent cable inside each slot (U shape)
    bpy.ops.curve.primitive_bezier_curve_add(location=(0, 0, 0))
    cv = bpy.context.object; cv.name = "Cable" + side
    sp = cv.data.splines[0]; sp.bezier_points.add(1)
    pts = [(s * 0.17, -0.34, 1.52), (s * 0.19, -0.37, 1.36), (s * 0.21, -0.34, 1.2)]
    for bp, co in zip(sp.bezier_points, pts): bp.co = co; bp.handle_left_type = bp.handle_right_type = "AUTO"
    cv.data.bevel_depth = 0.022; cv.data.bevel_resolution = 4; cv.data.resolution_u = 16
    bpy.context.view_layer.objects.active = cv; bpy.ops.object.convert(target="MESH")
    finish(cv, JOINT, root, 0)
for i, x in enumerate((-0.1, 0, 0.1)):
    cyl("LedRim%d" % i, 0.045, 0.03, (x, -0.375, 1.78), (math.pi / 2, 0, 0), JOINT, root)
    sphere("Led%d" % i, 0.032, (x, -0.39, 1.78), LED, root, ao=False)

# ---- arms ----
def arm(side):
    s = -1 if side == "L" else 1
    piv = empty("Arm" + side, (s * 0.6, 0.04, 1.8), root)
    sphere("Shoulder" + side, 0.16, (s * 0.6, 0.04, 1.8), JOINT, piv)
    box("Upper" + side, (0.24, 0.28, 0.4), (s * 0.68, 0.04, 1.54), PLASTIC, bev=0.1, seg=6, parent=piv)
    torus("ElbowRing" + side, 0.1, 0.03, (s * 0.69, 0.04, 1.31), (0, 0, 0), JOINT, piv)
    sphere("Elbow" + side, 0.1, (s * 0.69, 0.04, 1.3), JOINT, piv)
    box("Fore" + side, (0.27, 0.3, 0.36), (s * 0.7, 0.0, 1.08), PLASTIC, bev=0.11, seg=6, parent=piv)
    box("Mitt" + side, (0.22, 0.24, 0.18), (s * 0.71, -0.02, 0.84), PLASTIC, bev=0.08, seg=5, parent=piv)
    box("Thumb" + side, (0.08, 0.12, 0.12), (s * 0.6, -0.08, 0.88), JOINT, bev=0.035, seg=3, parent=piv, subd=0)
arm("L"); arm("R")

# ---- legs ----
for side in ("L", "R"):
    s = -1 if side == "L" else 1
    piv = empty("Leg" + side, (s * 0.24, 0.04, 1.04), root)
    cyl("Hip" + side, 0.11, 0.14, (s * 0.24, 0.04, 1.0), (0, 0, 0), JOINT, piv, bev=0.02)
    box("Thigh" + side, (0.26, 0.28, 0.2), (s * 0.24, 0.04, 0.86), PLASTIC, bev=0.08, seg=5, parent=piv)
    torus("Knee" + side, 0.1, 0.028, (s * 0.24, 0.04, 0.74), (0, 0, 0), JOINT, piv)
    box("Shin" + side, (0.28, 0.32, 0.22), (s * 0.24, 0.04, 0.62), PLASTIC, bev=0.09, seg=5, parent=piv)
    box("Foot" + side, (0.34, 0.5, 0.16), (s * 0.24, -0.05, 0.46), PLASTIC, bev=0.07, seg=5, parent=piv)
    box("Sole" + side, (0.32, 0.48, 0.04), (s * 0.24, -0.05, 0.39), JOINT, bev=0.015, seg=2, parent=piv, subd=0)

# ---- pedestal ----
box("Pedestal", (1.7, 1.7, 0.74), (0, 0.04, 0.0), PED, bev=0.025, seg=3, subd=2)

# ================================================================ bake AO into a colour attribute (Cycles, GPU when there is one)
scn.render.engine = "CYCLES"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for t in ("OPTIX", "CUDA"):
        try: prefs.compute_device_type = t; prefs.get_devices(); break
        except Exception: pass
    for d in prefs.devices: d.use = True
    scn.cycles.device = "GPU"
except Exception: pass
scn.cycles.samples = 128
scn.world = bpy.data.worlds.new("W"); scn.world.color = (1, 1, 1)
for o in MESHES:
    ca = o.data.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    o.data.color_attributes.active_color = ca
    for d in ca.data: d.color = (1, 1, 1, 1)
bake = [o for o in MESHES if o.name not in NO_AO]
bpy.ops.object.select_all(action="DESELECT")
for o in bake: o.select_set(True)
bpy.context.view_layer.objects.active = bake[0]
scn.render.bake.target = "VERTEX_COLORS"
scn.world.light_settings.distance = 0.6
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
print("AO baked on", len(bake), "meshes")

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=True, export_yup=True, export_materials="EXPORT",
                          export_texcoords=True, export_normals=True, export_vertex_color="ACTIVE",
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
print("WROTE", out)

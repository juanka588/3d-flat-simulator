"""Tiny primitives kit for LLM-written Blender models (see .claude/skills/model-product/SKILL.md). Frame: X = width, Y = depth (front = -Y), Z = height, metres.
Exports to glTF with front = +Z (repo convention)."""
import bpy, bmesh, math
from mathutils import Vector, Matrix

def mat(name, rgb, rough=0.5, metal=0.0, coat=0.0, alpha=1.0, emit=None, spec=0.5):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb[:3], 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if 'Specular IOR Level' in b.inputs: b.inputs['Specular IOR Level'].default_value = spec
    if 'Coat Weight' in b.inputs: b.inputs['Coat Weight'].default_value = coat
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
    if emit:
        b.inputs['Emission Color'].default_value = (*emit[:3], 1); b.inputs['Emission Strength'].default_value = emit[3] if len(emit) > 3 else 1.0
    return m

def _obj(name, bm, material=None, smooth_deg=35):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    if material: ob.data.materials.append(material)
    for p in me.polygons: p.use_smooth = True
    if hasattr(ob.data, 'set_sharp_from_angle'): ob.data.set_sharp_from_angle(angle=math.radians(smooth_deg))
    return ob

def rbox(name, size, center=(0, 0, 0), r=0.0, seg=3, material=None, bottom=None):
    """Box size=(w,d,h) at centre, all edges bevelled by r."""
    w, d, h = size
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co.x *= w; v.co.y *= d; v.co.z *= h
    if r > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=seg, affect='EDGES', profile=0.5)
    for v in bm.verts: v.co += Vector(center)
    return _obj(name, bm, material)

def plan_prism(name, pts2d, z0, z1, material=None, top_r=0.0, bot_r=0.0, seg=3):
    """Extrude a 2D polygon (x,y list, CCW) from z0 to z1; optional bevel on top/bottom rim edges."""
    bm = bmesh.new()
    vb = [bm.verts.new((x, y, z0)) for x, y in pts2d]; vt = [bm.verts.new((x, y, z1)) for x, y in pts2d]
    n = len(pts2d)
    bm.faces.new(vb[::-1]); bm.faces.new(vt)
    for i in range(n): bm.faces.new((vb[i], vb[(i + 1) % n], vt[(i + 1) % n], vt[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.edges.ensure_lookup_table()
    def rim(z): return [e for e in bm.edges if all(abs(v.co.z - z) < 1e-9 for v in e.verts)]
    if top_r > 0: bmesh.ops.bevel(bm, geom=rim(z1), offset=top_r, segments=seg, affect='EDGES', profile=0.5)
    bm.edges.ensure_lookup_table()
    if bot_r > 0: bmesh.ops.bevel(bm, geom=rim(z0), offset=bot_r, segments=seg, affect='EDGES', profile=0.5)
    return _obj(name, bm, material)

def rrect(w, d, r, n=6, cx=0, cy=0):
    """Rounded-rectangle outline points, CCW."""
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (d / 2 - r) + r * math.sin(a)))
    return pts

def ellipse(rx, ry, n=48, cx=0, cy=0):
    return [(cx + rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n)) for i in range(n)]

def lathe(name, profile, seg=48, center=(0, 0, 0), axis='Z', material=None, smooth_deg=40):
    """Revolve profile [(radius, z), ...] about Z (axis='X'/'Y' rotates afterwards)."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    for v in bm.verts: v.co += Vector(center)
    return _obj(name, bm, material, smooth_deg)

def cyl(name, r, h, center=(0, 0, 0), axis='Z', seg=32, material=None, bevel=0.0, r2=None):
    """Capped cylinder with optional edge bevel (via profile)."""
    r2 = r if r2 is None else r2
    b = min(bevel, r, r2, h / 2 - 1e-6) if bevel else 0
    prof = [(0, -h / 2)]
    if b:
        for i in range(4): a = math.pi / 2 * i / 3; prof.append(((r - b) + b * math.sin(a), -h / 2 + b * (1 - math.cos(a))))
        for i in range(4): a = math.pi / 2 * i / 3; prof.append((r2 - b + b * math.cos(a), h / 2 - b + b * math.sin(a)))
    else:
        prof += [(r, -h / 2), (r2, h / 2)]
    prof.append((0, h / 2))
    return lathe(name, prof, seg, center, axis, material)

def uv_sphere(name, r, center=(0, 0, 0), scale=(1, 1, 1), seg=24, material=None):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
    for v in bm.verts: v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + Vector(center)
    return _obj(name, bm, material, 60)

def boolean(target, cutter, op='DIFFERENCE', delete=True):
    m = target.modifiers.new('b', 'BOOLEAN'); m.operation = op; m.object = cutter; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=m.name)
    if delete: bpy.data.objects.remove(cutter, do_unlink=True)

def text_decal(name, text, size, center, material, rot=(math.pi / 2, 0, 0), depth=0.0003):
    c = bpy.data.curves.new(name, 'FONT'); c.body = text; c.size = size; c.extrude = depth; c.align_x = 'CENTER'; c.align_y = 'CENTER'
    ob = bpy.data.objects.new(name, c); bpy.context.collection.objects.link(ob)
    ob.location = center; ob.rotation_euler = rot; ob.data.materials.append(material)
    return ob
mesh_obj = _obj

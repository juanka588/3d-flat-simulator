"""Harness: blender -b --python run_model.py -- <model.py> <outdir> [--params '{"w":0.34}'] [--views front34,top] [--engine EEVEE|CYCLES]
[--res 920] [--samples 48] [--denoise 1] [--world 0.3] [--ev -2.2] [--device AUTO|CPU|GPU] [--save 1] [--tag _v2]   (normally driven by `node scripts/models/blender/model.mjs render`)
model.py defines PARAMS (dict, dims in metres), optional SPEC (target w, d, h in metres), VIEWS (dict name->dict(az,el,lens)) and build(P)
(creates objects in the active collection; `from kit import *` works because this folder is on sys.path).
Writes <outdir>/render_<view>.png, model.glb, stats.json (STATS line on stdout)."""
import sys, os, json, math, importlib.util, time
import bpy, bmesh
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
argv = sys.argv[sys.argv.index('--') + 1:]
model_path, outdir = argv[0], argv[1]
opt = {'ev': '-2.2', 'params': '{}', 'views': '', 'engine': 'EEVEE', 'res': '920', 'samples': '48', 'tag': '', 'device': 'AUTO', 'world': '0.3', 'denoise': '1'}
for i in range(2, len(argv), 2): opt[argv[i].lstrip('-')] = argv[i + 1]
os.makedirs(outdir, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.unit_settings.system = 'METRIC'
spec = importlib.util.spec_from_file_location('model', model_path); M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
P = dict(M.PARAMS); P.update(json.loads(opt['params']))
t0 = time.time(); M.build(P); t_build = time.time() - t0
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in meshes:
    o.select_set(True)
dg = bpy.context.evaluated_depsgraph_get()
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3); tris = 0
for o in meshes:
    e = o.evaluated_get(dg); me = e.to_mesh()
    tris += sum(len(p.vertices) - 2 for p in me.polygons)
    for v in me.vertices:
        w = o.matrix_world @ v.co
        mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    e.to_mesh_clear()
dims = mx - mn
stats = {'dims_mm': [round(x * 1000, 1) for x in dims], 'bbox_min_mm': [round(x * 1000, 1) for x in mn], 'tris': tris, 'objects': len(meshes),
         'materials': sorted({m.name for o in meshes for m in o.data.materials if m}), 'build_s': round(t_build, 2)}
# QA: spec dims check (PARAMS may define SPEC=(w,d,h) metres in M.SPEC) + floating-part audit by bbox adjacency
def _bb(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]; return Vector(map(min, *pts)), Vector(map(max, *pts))
bbs = [_bb(o) for o in meshes]; par = list(range(len(bbs)))
def _f(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i
for i in range(len(bbs)):
    for j in range(i + 1, len(bbs)):
        if all(bbs[i][0][k] <= bbs[j][1][k] + 0.0005 and bbs[j][0][k] <= bbs[i][1][k] + 0.0005 for k in range(3)): par[_f(i)] = _f(j)
roots = {}
for i in range(len(bbs)): roots.setdefault(_f(i), []).append(meshes[i].name)
stats['floating_groups'] = [v for v in roots.values()][1:] if len(roots) > 1 else []
if hasattr(M, 'SPEC'):
    sp = M.SPEC; stats['spec_mm'] = [round(x * 1000, 1) for x in sp]; stats['spec_err_mm'] = [round(abs(a - b * 1000), 1) for a, b in zip(stats['dims_mm'], sp)]
# scene: white world, 3-point area lights, soft floor shadow catcher omitted (pure white bg)
sc = bpy.context.scene
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = float(opt['world'])
bgw = nt.nodes.new('ShaderNodeBackground'); bgw.inputs[0].default_value = (1, 1, 1, 1); bgw.inputs[1].default_value = 1.0
lp = nt.nodes.new('ShaderNodeLightPath'); mx_ = nt.nodes.new('ShaderNodeMixShader'); out_ = nt.nodes['World Output']
nt.links.new(lp.outputs['Is Camera Ray'], mx_.inputs[0]); nt.links.new(bg.outputs[0], mx_.inputs[1]); nt.links.new(bgw.outputs[0], mx_.inputs[2]); nt.links.new(mx_.outputs[0], out_.inputs[0])
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.view_settings.exposure = float(opt.get('ev', 0))
res = int(opt['res']); sc.render.resolution_x = sc.render.resolution_y = res
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.film_transparent = True
if opt['engine'].upper() == 'CYCLES':
    sc.render.engine = 'CYCLES'; sc.cycles.samples = int(opt['samples']); sc.cycles.use_denoising = opt['denoise'] != '0'
    sc.cycles.device = 'CPU'
    if opt['device'].upper() in ('AUTO', 'GPU'):
        # first GPU backend that lists a device wins (OPTIX/CUDA on NVIDIA, METAL on macOS, HIP, ONEAPI); otherwise stay on CPU
        try:
            pr = bpy.context.preferences.addons['cycles'].preferences
            for kind in ('OPTIX', 'CUDA', 'METAL', 'HIP', 'ONEAPI'):
                try: pr.compute_device_type = kind; pr.get_devices()
                except Exception: continue
                gpus = [d for d in pr.devices if d.type != 'CPU']
                if gpus:
                    for d in pr.devices: d.use = d.type != 'CPU'
                    sc.cycles.device = 'GPU'; stats['cycles_device'] = kind; break
        except Exception as ex: print('gpu probe failed, using CPU:', ex)
    stats.setdefault('cycles_device', 'CPU')
else:
    sc.render.engine = 'BLENDER_EEVEE'
ctr = (mn + mx) / 2; R = dims.length
def light(name, loc, energy, size):
    L = bpy.data.lights.new(name, 'AREA'); L.energy = energy; L.size = size
    o = bpy.data.objects.new(name, L); sc.collection.objects.link(o); o.location = ctr + Vector(loc) * R
    d = ctr - o.location; o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
light('key', (-1.2, -1.5, 1.6), 60 * R * R * 4, R * 1.5); light('fill', (1.8, -1.0, 0.6), 25 * R * R * 4, R * 2); light('rim', (0.3, 1.8, 1.2), 40 * R * R * 4, R * 1.5)
light('top', (0, 0, 2.5), 20 * R * R * 4, R * 2)
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
views = M.VIEWS if hasattr(M, 'VIEWS') else {'front34': dict(az=30, el=20, lens=85)}
want = [v for v in opt['views'].split(',') if v] or list(views)
corners = [Vector((x, y, z)) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
def place(az, el, dist, lens, shift=(0, 0)):
    a, e = math.radians(az), math.radians(el)  # az 0 = looking at the front (camera at -Y), positive az moves camera to +X
    d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    co.location = ctr + d * dist; co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.lens = lens; cam.sensor_width = 36; cam.shift_x, cam.shift_y = shift; bpy.context.view_layer.update()
def extent(shift=(0, 0)):
    pts = [world_to_camera_view(sc, co, c) for c in corners]
    return min(p.x for p in pts), max(p.x for p in pts), min(p.y for p in pts), max(p.y for p in pts)
for name in want:
    v = views[name]; lo, hi = 0.05, 100.0
    for _ in range(40):  # fit distance so the bbox fills 82% of the frame
        mid = (lo + hi) / 2; place(v['az'], v['el'], mid, v['lens'])
        x0, x1, y0, y1 = extent(); fill = max(x1 - x0, y1 - y0)
        if fill > v.get('fill', 0.82): lo = mid
        else: hi = mid
    x0, x1, y0, y1 = extent(); sx = ((x0 + x1) / 2 - 0.5); sy = ((y0 + y1) / 2 - 0.5)
    cam.shift_x = sx * 36 / cam.lens * 0 + sx; cam.shift_y = sy  # shift is in frame-size units
    cam.shift_x, cam.shift_y = sx, sy
    sc.render.filepath = os.path.join(outdir, f'render_{name}{opt["tag"]}.png')
    t1 = time.time(); bpy.ops.render.render(write_still=True); stats[f'render_{name}_s'] = round(time.time() - t1, 1)
stats['engine'] = sc.render.engine; stats['blender'] = bpy.app.version_string
# optional .blend
if opt.get('save'): bpy.ops.wm.save_as_mainfile(filepath=os.path.join(outdir, 'model.blend'))
# GLB
for o in sc.objects:
    if o.type != 'MESH': o.select_set(False)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(outdir, 'model.glb'), export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_materials='EXPORT')
stats['glb_bytes'] = os.path.getsize(os.path.join(outdir, 'model.glb'))
json.dump(stats, open(os.path.join(outdir, 'stats.json'), 'w'), indent=1); print('STATS', json.dumps(stats))

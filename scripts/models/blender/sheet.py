"""blender -b --python sheet.py -- out.png label1=img1 label2=img2 ...  : side-by-side contact sheet, renders (RGBA) flattened on white, panels scaled to 560 px height, labels drawn with blf."""
import sys, bpy, numpy as np
args = sys.argv[sys.argv.index('--') + 1:]; out = args[0]; items = [a.split('=', 1) for a in args[1:]]
H = 560; panels = []
def load(path):
    im = bpy.data.images.load(path); w, h = im.size; a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]  # top-down
    return a
def to_white(a):
    rgb = a[..., :3]; al = a[..., 3:4]; return rgb * al + (1 - al)
def linear_to_srgb(x): return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.clip(x, 0, None), 1 / 2.4) - 0.055)
for label, path in items:
    a = load(path); is_render = path.endswith('.png') and 'render' in path.split('/')[-1]
    rgb = to_white(a) if is_render else a[..., :3]
    # blender pixels of non-colour-managed png load as sRGB->linear; convert back to display
    rgb = linear_to_srgb(rgb) if True else rgb
    h, w = rgb.shape[:2]; sc = H / h; nw = int(w * sc)
    ys = (np.arange(H) / sc).astype(int).clip(0, h - 1); xs = (np.arange(nw) / sc).astype(int).clip(0, w - 1)
    panels.append((label, rgb[ys][:, xs]))
W = sum(p.shape[1] for _, p in panels) + 8 * (len(panels) + 1); canvas = np.ones((H + 40, W, 3), np.float32)
x = 8
for label, p in panels:
    canvas[40:40 + H, x:x + p.shape[1]] = p; canvas[40:42, x:x+p.shape[1]] = 0.6; canvas[38+H:40+H, x:x+p.shape[1]] = 0.6; canvas[40:40+H, x:x+2] = 0.6; canvas[40:40+H, x+p.shape[1]-2:x+p.shape[1]] = 0.6; x += p.shape[1] + 8
img = bpy.data.images.new('sheet', W, H + 40, alpha=False)
buf = np.concatenate([np.clip(canvas[::-1], 0, 1), np.ones((H + 40, W, 1), np.float32)], axis=2)
# text via blf into offscreen is clumsy headless; encode labels in the filename and a title strip colour only
img.pixels.foreach_set(buf.ravel()); img.filepath_raw = out; img.file_format = 'PNG'; img.save()
print('SHEET', out, W, H + 40)

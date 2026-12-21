"""Generic 60 cm built-in oven (dims only, NO brand marks, no photo traced): the template for `.claude/skills/model-product`.
Public niche-standard dimensions 595 W x 594 H x 548 D mm (handle included). Black glass door, stainless bar handle, two knobs, segment display.
Frame: X width, Y depth (front = -Y), Z up, metres, origin at footprint centre on the floor. Publishable: it carries no logo and copies no manufacturer design.
Run:  node scripts/models/blender/model.mjs render scripts/models/blender/examples/generic_oven_60.py .tmp/oven/v1 --views front34,front,side,top,back34"""
from kit import *
PARAMS = dict(w=0.595, h=0.594, d=0.548, panel_h=0.092, door_gap=0.004, handle_len=0.46, knobs=2, display=True)
VIEWS = dict(front34=dict(az=28, el=8, lens=90), front=dict(az=0, el=0, lens=120), side=dict(az=90, el=8, lens=120), top=dict(az=0, el=80, lens=110), back34=dict(az=-145, el=25, lens=90))

def build(P):
    W, H, D = P['w'], P['h'], P['d']; ph = P['panel_h']; gap = P['door_gap']
    glass = mat('glass_black', (0.002, 0.002, 0.003), 0.08, 0.0, 0.0, spec=0.25)
    panel = mat('panel_black', (0.012, 0.012, 0.014), 0.18, 0.0, 0.3, spec=0.5)
    steel = mat('steel_brushed', (0.72, 0.73, 0.75), 0.32, 1.0)
    steel_dark = mat('steel_dark', (0.30, 0.31, 0.33), 0.4, 1.0)
    body = mat('metal_body', (0.15, 0.15, 0.16), 0.6, 0.6)
    disp = mat('display_white', (0.9, 0.95, 1.0), 0.4, emit=(0.8, 0.9, 1.0, 6))
    y0 = -D / 2 + 0.0455  # handle sticks out in front; total depth = D
    # carcass behind the front (the visible bit when mounted in a niche is just the front)
    rbox('carcass', (W - 0.04, D - 0.0655, H - 0.02), (0, y0 + 0.02 + (D - 0.0655) / 2, H / 2), 0.004, 2, body)
    # front frame: control strip glass + door glass
    rbox('panel', (W, 0.026, ph), (0, y0 + 0.013, H - ph / 2), 0.0025, 2, panel)
    dh = H - ph - gap
    rbox('door', (W, 0.032, dh), (0, y0 + 0.016, dh / 2), 0.003, 2, glass)
    rbox('door_rim_l', (0.003, 0.0334, dh - 0.006), (-W / 2 + 0.0035, y0 + 0.016, dh / 2), 0.0008, 1, steel)
    rbox('door_rim_r', (0.003, 0.0334, dh - 0.006), (W / 2 - 0.0035, y0 + 0.016, dh / 2), 0.0008, 1, steel)
    rbox('door_bottom', (W - 0.01, 0.0334, 0.003), (0, y0 + 0.016, 0.0035), 0.0008, 1, steel)
    # handle: bar + 2 posts, sits on the door top
    hz = dh - 0.055; hy = y0 - 0.036
    cyl('handle', 0.0095, P['handle_len'], (0, hy, hz), 'X', 24, steel, bevel=0.003)
    for sx in (-1, 1):
        cyl('post', 0.006, 0.040, (sx * (P['handle_len'] / 2 - 0.035), y0 - 0.014, hz), 'Y', 16, steel_dark)
    # control strip: knobs + display
    kz = H - ph / 2
    n = P['knobs']
    xs = [-W * 0.34, W * 0.34] if n == 2 else [-W * 0.40, -W * 0.30, W * 0.30, W * 0.40][:n]
    for i, x in enumerate(xs):
        cyl(f'knob{i}', 0.0205, 0.020, (x, y0 - 0.006, kz), 'Y', 40, steel, bevel=0.0025)
        cyl(f'knob_cap{i}', 0.0135, 0.004, (x, y0 - 0.0165, kz), 'Y', 32, steel_dark, bevel=0.001)
        rbox(f'knob_mark{i}', (0.0016, 0.001, 0.009), (x, y0 - 0.0185, kz + 0.0095), 0.0003, 1, disp)
    if P['display']:
        rbox('display_win', (0.155, 0.002, 0.036), (0, y0 - 0.0005, kz), 0.003, 2, glass)
        for i, c in enumerate('0:00'):  # four simple segment blocks (no font): digit bars
            x = -0.045 + i * 0.03
            if c == ':':
                for dz in (-0.006, 0.006): rbox('colon', (0.003, 0.001, 0.003), (-0.045 + 1.45 * 0.03, y0 - 0.0016, kz + dz), 0.0005, 1, disp)
            else:
                rbox('digit', (0.014, 0.001, 0.020), (x + (0.0 if i < 2 else 0.01), y0 - 0.0016, kz), 0.001, 1, disp)
SPEC = (0.595, 0.548, 0.594)

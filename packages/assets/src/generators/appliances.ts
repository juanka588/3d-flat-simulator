import { z } from 'zod';
import type { Generator } from '@flat/scene';
import { ITEM_MATERIALS } from '../materials/item-materials';
import { cabinet } from './cabinets';
import { Kit, boxAnchors, count, metres } from './kit';

/** Kitchen appliances that stand on the floor: cooking block and fridge. Item frame as in `kit.ts` (front +z). */

/** Enamelled appliance body, dark plinth, glass hob plate and oven window. */
const W = ITEM_MATERIALS.enamel;
const DARK = ITEM_MATERIALS.dark;
const GLASS = ITEM_MATERIALS.glass;
const METAL = ITEM_MATERIALS.metal;

// ---------------------------------------------------------------------------------------------
// Cooking block (hob over an oven)
// ---------------------------------------------------------------------------------------------

const cooktopParams = z.strictObject({
  w: metres('Width of the cooking block.', 0.6, 0.4, 1),
  d: metres('Depth of the cooking block (front to back).', 0.6, 0.5, 0.7),
  h: metres('Height of the hob surface; level it with the neighbouring worktop (0.9).', 0.9, 0.8, 0.95),
  burners: count('Number of hob burners.', 4, 1, 4),
  style: z.enum(['block', 'induction']).default('block').describe('"block" is a hob over an oven; "induction" is a black-glass induction hob set in a concrete worktop over three drawers with black bar handles (the flat\'s kitchen). Defaults to "block".'),
});
type CooktopParams = z.infer<typeof cooktopParams>;

export const cooktop: Generator<CooktopParams> = {
  id: 'cooktop',
  label: 'Cooking block: hob over an oven, sits in a worktop run (French "bloc cuisson")',
  category: 'appliance',
  params: cooktopParams,
  describeParams: ({ w, d, h }) => ({ dims: { w, d, h }, anchors: boxAnchors(w, d, h), clearance: { front: 0.9, back: 0 } }),
  generate({ w, d, h, burners, style }) {
    const kit = new Kit();
    if (style === 'induction') {
      // Drawer base under a light concrete worktop; the black glass plate stands 6 mm proud of it and sets the overall height.
      const plate = 0.006;
      cabinet(kit, { w, d, h: h - plate, base: 'plinth', baseH: 0.1, baseMat: DARK, bodyMat: ITEM_MATERIALS.concreteDark, frontMat: ITEM_MATERIALS.concreteDark, doors: 0, drawers: 3, topT: 0.04, topMat: ITEM_MATERIALS.concreteLight });
      const px = w / 2 - 0.04;
      const pz0 = -d / 2 + 0.06;
      const pz1 = d / 2 - 0.08;
      kit.box(GLASS, -px, h - plate, pz0, px, h, pz1, 0.001);
      const rx = Math.min(0.09, (px * 2) / 2 / 2.4);
      const rz = Math.min(rx, (pz1 - pz0) / 2 / 2.4);
      const cz = (pz0 + pz1) / 2;
      const spots: [number, number][] = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
      for (const [sx, sz] of spots.slice(0, burners)) {
        const cx = burners === 1 ? 0 : sx * (px / 2);
        const zz = burners === 1 ? cz : cz + sz * ((pz1 - pz0) / 4);
        kit.prism(DARK, cx, h - 0.0005, zz, rx, rz, h + 0.0004);
      }
      return kit.build();
    }
    const front = d / 2 - 0.03;
    kit.box(DARK, -w / 2 + 0.02, 0, -d / 2 + 0.02, w / 2 - 0.02, 0.07, front); // plinth
    kit.box(W, -w / 2, 0.07, -d / 2, w / 2, h - 0.03, front); // body
    kit.box(GLASS, -w / 2, h - 0.03, -d / 2, w / 2, h - 0.012, d / 2); // hob plate
    // control strip with knobs
    kit.box(W, -w / 2, h - 0.12, front, w / 2, h - 0.03, d / 2 - 0.012);
    const knobs = Math.min(4, Math.max(2, Math.floor(w / 0.14)));
    for (let i = 0; i < knobs; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / knobs;
      kit.box(METAL, x - 0.015, h - 0.085, d / 2 - 0.012, x + 0.015, h - 0.055, d / 2);
    }
    // oven door: white frame, dark window, handle bar
    kit.box(W, -w / 2 + 0.02, 0.12, front, w / 2 - 0.02, h - 0.14, d / 2 - 0.012);
    kit.box(GLASS, -w / 2 + 0.07, 0.2, d / 2 - 0.012, w / 2 - 0.07, h - 0.24, d / 2 - 0.006, 0.001);
    kit.handle(METAL, 0, h - 0.19, w - 0.12, false, d / 2 - 0.006, 0.006);
    // burners
    const spots: [number, number][] = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
    const r = Math.min(w, d) * 0.16;
    for (const [sx, sz] of spots.slice(0, burners)) {
      const cx = burners === 1 ? 0 : sx * Math.min(w, d) * 0.22;
      const cz = burners === 1 ? 0 : sz * Math.min(w, d) * 0.22;
      kit.prism(METAL, cx, h - 0.012, cz, r, r, h);
    }
    return kit.build();
  },
};

// ---------------------------------------------------------------------------------------------
// Fridge
// ---------------------------------------------------------------------------------------------

const fridgeParams = z.strictObject({
  w: metres('Width of the fridge.', 0.6, 0.5, 0.9),
  d: metres('Depth of the fridge (front to back) including the handle.', 0.65, 0.55, 0.8),
  h: metres('Height of the fridge; a tall fridge-freezer is about 1.85.', 1.85, 0.8, 2.1),
  freezer: z.enum(['none', 'bottom', 'top']).default('bottom').describe('Where the separate freezer door is: "bottom", "top" or "none" for a single door. Defaults to "bottom".'),
  finish: z.enum(['white', 'steel']).default('white').describe('Door finish: "white" (enamel) or "steel" (brushed stainless steel, with a horizontal handle on a bottom freezer drawer). Defaults to "white".'),
});
type FridgeParams = z.infer<typeof fridgeParams>;

export const fridge: Generator<FridgeParams> = {
  id: 'fridge',
  label: 'Fridge or fridge-freezer (door opens to the front)',
  category: 'appliance',
  params: fridgeParams,
  describeParams: ({ w, d, h }) => ({ dims: { w, d, h }, anchors: boxAnchors(w, d, h), clearance: { front: 0.65, back: 0.05 } }),
  generate({ w, d, h, freezer, finish }) {
    const kit = new Kit();
    const steel = finish === 'steel';
    const base = 0.05;
    const doorBack = d / 2 - 0.035;
    const doorFace = d / 2 - 0.012;
    kit.box(DARK, -w / 2 + 0.02, 0, -d / 2 + 0.02, w / 2 - 0.02, base, doorBack);
    kit.box(W, -w / 2, base, -d / 2, w / 2, h, doorBack);
    const doors: [number, number][] = [];
    const gap = 0.004;
    const fz = Math.min(0.7, Math.max(0.3, h * 0.33)); // height of the freezer door
    if (freezer === 'none') doors.push([base + gap, h - gap]);
    else if (freezer === 'bottom') doors.push([base + gap, base + fz - gap / 2], [base + fz + gap / 2, h - gap]);
    else doors.push([base + gap, h - fz - gap / 2], [h - fz + gap / 2, h - gap]);
    for (const [i, [y0, y1]] of doors.entries()) {
      kit.box(steel ? METAL : W, -w / 2 + gap, y0, doorBack, w / 2 - gap, y1, doorFace);
      if (steel && freezer === 'bottom' && i === 0) {
        // freezer drawer: a horizontal bar along the top of the drawer
        kit.handle(DARK, 0, y1 - 0.05, Math.min(0.5, w - 0.12), false, doorFace, d / 2 - doorFace);
        continue;
      }
      const bar = Math.min(0.5, (y1 - y0) * 0.6);
      const ym = freezer === 'none' ? y1 - 0.4 : (y0 + y1) / 2;
      const ya = Math.max(y0 + 0.03, ym - bar / 2);
      kit.handle(METAL, w / 2 - 0.0525, (ya + Math.min(y1 - 0.03, ya + bar)) / 2, Math.min(y1 - 0.03, ya + bar) - ya, true, doorFace, d / 2 - doorFace);
    }
    return kit.build();
  },
};

// ---------------------------------------------------------------------------------------------
// Tall oven column (built-in oven and microwave between concrete-effect fronts)
// ---------------------------------------------------------------------------------------------

const ovenColumnParams = z.strictObject({
  w: metres('Width of the column.', 0.6, 0.4, 0.8),
  d: metres('Depth of the column (front to back).', 0.6, 0.5, 0.7),
  h: metres('Overall height of the column.', 2.1, 1.8, 2.5),
  kind: z.enum(['oven', 'larder']).default('oven').describe('"oven" holds a drawer, a built-in oven, a microwave and a lift-up cabinet; "larder" is a pantry column with a tall upper door and a lower door, each with a vertical black bar handle. Defaults to "oven".'),
});
type OvenColumnParams = z.infer<typeof ovenColumnParams>;

export const ovenColumn: Generator<OvenColumnParams> = {
  id: 'ovenColumn',
  label: 'Tall kitchen column with built-in oven and microwave (concrete-effect fronts)',
  category: 'appliance_housing',
  params: ovenColumnParams,
  describeParams: ({ w, d, h }) => ({ dims: { w, d, h }, anchors: boxAnchors(w, d, h), clearance: { front: 0.9, back: 0 } }),
  generate({ w, d, h, kind }) {
    const kit = new Kit();
    const FRONT_M = ITEM_MATERIALS.concreteDark;
    const baseH = 0.1;
    const zFace = d / 2 - 0.008;
    kit.box(DARK, -w / 2 + 0.02, 0, -d / 2 + 0.02, w / 2 - 0.02, baseH, zFace - 0.05); // plinth
    kit.box(FRONT_M, -w / 2, baseH, -d / 2, w / 2, h, zFace - 0.018); // carcass
    if (kind === 'larder') {
      // lower door up to 0.9 m, tall upper door above it; the handles sit on the oven-column side (the hinges are by the wall)
      const split = baseH + 0.8;
      for (const [a, b] of [[baseH, split], [split, h]] as const) {
        kit.box(FRONT_M, -w / 2 + 0.0015, a + 0.0015, zFace - 0.018, w / 2 - 0.0015, b - 0.0015, zFace);
        const len = Math.min(0.5, (b - a) * 0.5);
        kit.handle(DARK, -w / 2 + 0.04, a === baseH ? b - 0.05 - len / 2 : a + 0.1 + len / 2, len, true, zFace);
      }
      return kit.build();
    }
    // stacked fronts: drawer, oven, microwave, upper door. y positions scale with the height
    const y1 = baseH + 0.4; // drawer top
    const ovenTop = y1 + 0.6;
    const mwTop = ovenTop + 0.36;
    const door = (y0: number, y1_: number) => {
      kit.box(FRONT_M, -w / 2 + 0.0015, y0 + 0.0015, zFace - 0.018, w / 2 - 0.0015, y1_ - 0.0015, zFace);
      kit.handle(DARK, 0, y0 + 0.07, w - 0.12, false, zFace);
    };
    door(baseH, y1);
    // oven and microwave: steel surround, black glass, handle bar
    for (const [a, b] of [[y1, ovenTop], [ovenTop, mwTop]] as const) {
      kit.box(METAL, -w / 2 + 0.01, a + 0.004, zFace - 0.018, w / 2 - 0.01, b - 0.004, zFace - 0.004, 0.002);
      kit.box(GLASS, -w / 2 + 0.05, a + 0.06, zFace - 0.004, w / 2 - 0.05, b - 0.05, zFace, 0.001);
    }
    kit.handle(METAL, 0, ovenTop - 0.035, w - 0.14, false, zFace - 0.004, 0.012);
    door(mwTop, h);
    return kit.build();
  },
};

// ---------------------------------------------------------------------------------------------
// Washing machine (front loader)
// ---------------------------------------------------------------------------------------------

const washingMachineParams = z.strictObject({
  w: metres('Width of the machine.', 0.6, 0.5, 0.7),
  d: metres('Depth of the machine (front to back).', 0.6, 0.4, 0.7),
  h: metres('Height of the machine.', 0.85, 0.8, 0.95),
});
type WashingMachineParams = z.infer<typeof washingMachineParams>;

export const washingMachine: Generator<WashingMachineParams> = {
  id: 'washingMachine',
  label: 'Front-loading washing machine: porthole door, control strip with dial, display and detergent drawer',
  category: 'appliance',
  params: washingMachineParams,
  describeParams: ({ w, d, h }) => ({ dims: { w, d, h }, anchors: boxAnchors(w, d, h), clearance: { front: 0.7, back: 0 } }),
  generate({ w, d, h }) {
    const kit = new Kit();
    const RING = ITEM_MATERIALS.aluminium;
    const foot = 0.012;
    const zf = d / 2 - 0.006; // the plain front; the door, dial and drawer stand up to d/2
    kit.box(DARK, -w / 2 + 0.03, 0, -d / 2 + 0.03, w / 2 - 0.03, foot, zf - 0.02); // feet / plinth
    kit.box(W, -w / 2, foot, -d / 2, w / 2, h, zf);
    // control strip across the top of the front: panel, detergent drawer (left), display and dial (right)
    const stripY0 = h - 0.11;
    kit.box(DARK, -w / 2, stripY0 - 0.003, zf, w / 2, stripY0, d / 2 - 0.003, 0); // shadow gap above the door
    kit.box(W, -w / 2 + 0.008, stripY0, zf, w / 2 - 0.008, h - 0.008, d / 2 - 0.003, 0.002);
    const dx0 = -w / 2 + 0.03;
    kit.box(DARK, dx0 - 0.004, stripY0 + 0.016, zf, dx0 + 0.164, h - 0.02, d / 2 - 0.002, 0); // drawer opening
    kit.box(W, dx0, stripY0 + 0.02, zf, dx0 + 0.16, h - 0.024, d / 2, 0.002); // detergent drawer front
    kit.box(ITEM_MATERIALS.glassSmoked, 0, stripY0 + 0.032, zf, 0.09, stripY0 + 0.07, d / 2 - 0.002, 0); // display
    const dialX = w / 2 - 0.085;
    const dialY = stripY0 + 0.055;
    kit.discZ(RING, dialX, dialY, zf, d / 2, 0.036, 24); // dial
    kit.box(DARK, dialX - 0.002, dialY + 0.012, d / 2 - 0.0005, dialX + 0.002, dialY + 0.034, d / 2, 0); // pointer
    // round porthole door: white door, grey / chrome ring, dark tinted glass slightly proud
    const cy = (foot + stripY0) / 2 + 0.005;
    kit.discZ(W, 0, cy, zf, d / 2 - 0.004, Math.min(0.235, (w - 0.1) / 2), 32);
    kit.discZ(RING, 0, cy, zf, d / 2 - 0.002, 0.2, 32);
    kit.discZ(ITEM_MATERIALS.glassSmoked, 0, cy, zf, d / 2, 0.165, 32);
    kit.discZ(DARK, 0, cy, zf, d / 2 - 0.001, 0.07, 24); // drum seen through the glass
    return kit.build();
  },
};

// ---------------------------------------------------------------------------------------------
// Robot vacuum with its station (Ecovacs Deebot T80 OMNI)
// ---------------------------------------------------------------------------------------------

/** Ecovacs spec sheet (DEEBOT T80 OMNI): robot 353 x 351.5 x 98 mm; OMNI station 338 wide x 459 deep (ramp included) x 500 high. */
const OMNI = { w: 0.338, d: 0.459, h: 0.5, ramp: 0.008 } as const;
/** A bare charging dock: a small block behind the parked robot. */
const DOCK = { w: 0.12, d: 0.075, h: 0.085 } as const;

const robotVacuumParams = z.strictObject({
  station: z.enum(['omni', 'dock', 'none']).default('omni').describe('"omni": tall self-emptying station with ramp; "dock": small charging block; "none": robot only. Defaults to "omni".'),
  docked: z.boolean().default(true).describe('Robot parked on the station. Defaults to true.'),
  finish: z.enum(['black', 'white']).default('black').describe('Colour. Defaults to "black".'),
  robotDiameter: metres('Robot diameter.', 0.353, 0.25, 0.4),
  robotHeight: metres('Robot height.', 0.098, 0.07, 0.12),
});
type RobotVacuumParams = z.infer<typeof robotVacuumParams>;

/** Overall footprint of the robot and its station, so the item dims follow the params exactly. */
function robotVacuumDims({ station, docked, robotDiameter: D, robotHeight: rh }: RobotVacuumParams) {
  const robot = station === 'none' || docked;
  const st = station === 'omni' ? OMNI : station === 'dock' ? DOCK : { w: 0, d: 0, h: 0 };
  const ramp = station === 'omni' ? OMNI.ramp : 0;
  return {
    robot,
    w: Math.max(st.w, robot ? D : 0),
    d: station === 'omni' ? OMNI.d : st.d + (robot ? D : 0),
    h: Math.max(st.h, robot ? ramp + rh : 0),
  };
}

export const robotVacuum: Generator<RobotVacuumParams> = {
  id: 'robotVacuum',
  label: 'Robot vacuum (Ecovacs Deebot T80 OMNI) docked on its station, back to the wall',
  category: 'appliance',
  params: robotVacuumParams,
  describeParams: (p) => {
    const { w, d, h } = robotVacuumDims(p);
    return { dims: { w, d, h }, anchors: boxAnchors(w, d, h), clearance: { front: 0.5, back: 0 } };
  },
  generate(p) {
    const kit = new Kit();
    const { station, finish, robotDiameter: D, robotHeight: rh } = p;
    const { robot, d } = robotVacuumDims(p);
    const white = finish === 'white';
    const BODY = white ? ITEM_MATERIALS.whiteMatte : ITEM_MATERIALS.compositeBlack;
    const SKIRT = white ? ITEM_MATERIALS.greyMatte : DARK;
    const STATION = white ? ITEM_MATERIALS.whiteMatte : ITEM_MATERIALS.anthracite;
    const RAMP = ITEM_MATERIALS.anthracite;
    const SMOKED = GLASS;
    const ALU = ITEM_MATERIALS.aluminium;
    const back = -d / 2;
    const ramp = station === 'omni' ? OMNI.ramp : 0;
    if (station === 'omni') {
      const sw = OMNI.w / 2;
      const bayTop = Math.min(OMNI.h - 0.1, ramp + rh + 0.02);
      const column = Math.max(0.04, d - D - 0.005); // the robot's tail stops at the tower's lower column
      const topDepth = 0.24;
      kit.box(RAMP, -sw, 0, back, sw, ramp, d / 2, 0.002); // ramp / mop mat
      kit.box(STATION, -sw, ramp, back, sw, OMNI.h, back + column); // lower column behind the robot
      kit.box(STATION, -sw, bayTop, back, sw, OMNI.h, back + topDepth); // dust and water tank block over the robot
      kit.box(DARK, -sw, OMNI.h * 0.78, back + topDepth - 0.002, sw, OMNI.h * 0.78 + 0.002, back + topDepth + 0.0005, 0); // lid seam
      kit.box(ALU, -0.026, OMNI.h * 0.55, back + topDepth - 0.0005, 0.026, OMNI.h * 0.55 + 0.008, back + topDepth + 0.0005, 0); // brand plate
      kit.box(SMOKED, -0.012, OMNI.h * 0.78 + 0.03, back + topDepth - 0.0005, 0.012, OMNI.h * 0.78 + 0.035, back + topDepth + 0.0005, 0); // status light
    } else if (station === 'dock') {
      const dw = DOCK.w / 2;
      kit.box(STATION, -dw, 0, back, dw, DOCK.h, back + DOCK.d);
      kit.box(SMOKED, -0.03, DOCK.h * 0.55, back + DOCK.d - 0.0005, 0.03, DOCK.h * 0.8, back + DOCK.d + 0.0005, 0); // light bar
    }
    if (robot) {
      const R = D / 2;
      const zc = d / 2 - R;
      const y0 = ramp;
      const top = y0 + rh;
      kit.prism(SKIRT, 0, y0, zc, R - 0.003, R - 0.003, y0 + rh * 0.34, 24); // dark skirt under the bumper ring
      kit.prism(BODY, 0, y0 + rh * 0.34, zc, R, R, top - 0.002, 24); // bumper ring and shell
      kit.prism(BODY, 0, top - 0.002, zc, R - 0.004, R - 0.004, top - 0.001, 24); // top plate
      kit.box(SMOKED, -0.075, top - 0.001, zc - 0.095, 0.075, top - 0.0005, zc + 0.065, 0); // glossy lid panel
      // brand "Y" on the lid: stem towards the front, two arms back
      const jz = zc - 0.012;
      kit.yawBox(ALU, 0, jz, 0, -0.003, top - 0.0005, 0, 0.003, top, 0.03);
      kit.yawBox(ALU, 0, jz, (3 * Math.PI) / 4, -0.003, top - 0.0005, 0, 0.003, top, 0.03);
      kit.yawBox(ALU, 0, jz, (-3 * Math.PI) / 4, -0.003, top - 0.0005, 0, 0.003, top, 0.03);
      kit.box(SMOKED, -0.055, y0 + rh * 0.36, zc + R - 0.03, 0.055, y0 + rh * 0.8, zc + R - 0.007, 0); // front sensor panel
    }
    return kit.build();
  },
};

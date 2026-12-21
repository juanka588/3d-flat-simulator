import type { AnyGenerator } from '@flat/scene';
import { cooktop, fridge, ovenColumn, robotVacuum, washingMachine } from './appliances';
import { bathScreen, bathtub, handBasin, toilet, washbasin } from './bathroom';
import { island, kitchenBase, kitchenWall, nightstand, sideboard, tvUnit, wardrobe } from './cabinets';
import { catTree, catWall } from './cat';
import { bed, bookshelf, chair, desk, officeChair, sofa, table } from './living';
import { mirror, tv } from './misc';
import { RUG_THICKNESS, rug } from './rug';
import { curtains, pendant } from './soft';
import { basket, slatPanel, wallFitting, wallTiles } from './fittings';
import { radiator } from './heating';
import { pipeRun } from './pipes';
import { cushion, frame, lamp, plant, throwBlanket, vase } from './standins';

export { GENERATOR_OWNER_ID } from './kit';
export { MIRROR_DEPTH } from './misc';
export { RUG_THICKNESS };

/** Every parametric generator, in id order (D6: 15 furniture generators plus the TV, then the fixed bathroom and kitchen ware). */
export const ALL_GENERATORS: readonly AnyGenerator[] = [basket, bathScreen, bathtub, bed, bookshelf, catTree, catWall, chair, cooktop, curtains, cushion, desk, frame, fridge, handBasin, island, kitchenBase, kitchenWall, lamp, mirror, nightstand, officeChair, ovenColumn, pendant, pipeRun, plant, radiator, robotVacuum, rug, sideboard, slatPanel, sofa, table, throwBlanket, toilet, tv, tvUnit, vase, wallFitting, wallTiles, wardrobe, washbasin, washingMachine];

import { z } from 'zod';

/**
 * Live state and bindings (docs/architecture/modules.md section 8). Runtime device state is NOT part of the Scene file: a
 * consumer feeds a `LiveState` keyed by SCENE ids, and keeps a separate `Bindings` file that links its own opaque external
 * ids to those scene ids. Nothing here knows where the states come from.
 */

const unit = z.number().min(0).max(1);
const Id = z.string().min(1).max(64);

export const LiveLight = z.strictObject({
  on: z.boolean(),
  /** 0..1 of the light's own lumens. */
  brightness: unit.optional(),
  /** Colour temperature, 1000..12000 K (a warm 2700, daylight 6500). */
  kelvin: z.number().min(1000).max(12000).optional(),
  /** Free colour, each channel 0..255. The photometry pipeline works in kelvin, so the viewer ignores it today; it is carried in the overlay. */
  rgb: z.tuple([z.number().min(0).max(255), z.number().min(0).max(255), z.number().min(0).max(255)]).optional(),
});
export type LiveLight = z.infer<typeof LiveLight>;

export const LiveOpening = z.strictObject({
  /** `true`/`false`, or how far it is open, 0 (closed) to 1 (wide open). */
  open: z.union([z.boolean(), unit]),
});
export type LiveOpening = z.infer<typeof LiveOpening>;

export const LIVE_TONES = ['ok', 'info', 'warn', 'alert'] as const;
export const LiveTone = z.enum(LIVE_TONES);
export type LiveTone = z.infer<typeof LiveTone>;

const roomFields = {
  /** Degrees Celsius. */
  temperature: z.number().min(-90).max(150).optional(),
  /** Relative humidity, percent. */
  humidity: z.number().min(0).max(100).optional(),
  occupancy: z.boolean().optional(),
  alerts: z.array(z.string().max(80)).max(16).optional(),
};

/** The readings of one floor zone of a room (an open-plan kitchen inside a living room). */
export const LiveZone = z.strictObject(roomFields);
export type LiveZone = z.infer<typeof LiveZone>;

export const LiveRoom = z.strictObject({
  ...roomFields,
  /**
   * Readings of floor zones of this room (`Room.floorZones[].id`), for areas that cover only part of it. A zone is drawn over
   * the room's own tint, so the room entry describes the whole room and a zone entry overrides it where it applies.
   */
  zones: z.record(Id, LiveZone).optional(),
});
export type LiveRoom = z.infer<typeof LiveRoom>;

export const LiveItem = z.strictObject({
  active: z.boolean().optional(),
  /** A few characters drawn next to the item ("ON", "21.5 C"). */
  badge: z.string().max(12).optional(),
  tone: LiveTone.optional(),
});
export type LiveItem = z.infer<typeof LiveItem>;

export const LiveElectrical = z.strictObject({
  active: z.boolean().optional(),
  /** Watts drawn through the point. */
  power: z.number().nonnegative().optional(),
});
export type LiveElectrical = z.infer<typeof LiveElectrical>;

/** Runtime state keyed by scene ids. Every section and field is optional; ids the scene does not have are ignored when drawing. */
export const LiveState = z.strictObject({
  lights: z.record(Id, LiveLight).optional(),
  openings: z.record(Id, LiveOpening).optional(),
  rooms: z.record(Id, LiveRoom).optional(),
  items: z.record(Id, LiveItem).optional(),
  electrical: z.record(Id, LiveElectrical).optional(),
});
export type LiveState = z.infer<typeof LiveState>;

export const BINDING_KINDS = ['light', 'opening', 'room', 'item', 'electrical'] as const;
export const BindingKind = z.enum(BINDING_KINDS);
export type BindingKind = z.infer<typeof BindingKind>;

export const BINDING_ROLES = ['switch', 'brightness', 'colour', 'contact', 'temperature', 'humidity', 'occupancy', 'power', 'state', 'alert'] as const;
export const BindingRole = z.enum(BINDING_ROLES);
export type BindingRole = z.infer<typeof BindingRole>;

/** Which roles make sense for which kind of scene entity. */
export const ROLES_BY_KIND: Readonly<Record<BindingKind, readonly BindingRole[]>> = {
  light: ['switch', 'brightness', 'colour'],
  opening: ['contact'],
  room: ['temperature', 'humidity', 'occupancy', 'alert'],
  item: ['state', 'alert'],
  electrical: ['power', 'state'],
};

/** One link: an opaque external id (the consumer's entity id) feeding one role of one scene entity. */
export const BindingLink = z.strictObject({
  source: z.string().min(1).max(200),
  target: z.strictObject({ kind: BindingKind, id: Id, /** Only for `room`: a floor zone id of that room, for a source that covers just that part of it. */ zone: Id.optional() }),
  role: BindingRole,
});
export type BindingLink = z.infer<typeof BindingLink>;

/** The consumer-owned link file (`bindings.json`). It only links ids; it holds no geometry and no state. */
export const Bindings = z.strictObject({
  version: z.literal(1),
  /** Name of the scene the links were made for (a hint for tools, not enforced). */
  sceneName: z.string().max(120).optional(),
  links: z.array(BindingLink).max(5000),
});
export type Bindings = z.infer<typeof Bindings>;

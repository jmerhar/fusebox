/**
 * Records as the API takes them back. A PUT replaces the whole record, so a change is sent as
 * the record's stored fields with the change on top, never its derived values.
 */

import type { Device, DeviceIn, NodeIn, Panel, PanelIn, Row, RowIn, SupplyNode } from "./api";

/** What a device or node is fed from, and how its phases are crossed on the way. */
export interface SupplyIn {
  supply_device_id: number | null;
  supply_node_id: number | null;
  supply_phase_map: Record<string, string> | null;
}

/** The kinds that take an RCD's fields: sensitivity, RCD type and their group's colour. */
export const RESIDUAL_KINDS: readonly Device["kind"][] = ["rcd", "rcbo"];

/** A device's stored fields, as its PUT body. */
export function deviceBody(device: Device): DeviceIn {
  return {
    row_id: device.row_id,
    position: device.position,
    span: device.span,
    kind: device.kind,
    poles: device.poles,
    rating: device.rating,
    sensitivity_ma: device.sensitivity_ma,
    rcd_type: device.rcd_type,
    make_model: device.make_model,
    label: device.label,
    name: device.name,
    details: device.details,
    phase: device.phase,
    colour: device.colour,
    spd_type: device.spd_type,
    spd_config: device.spd_config,
    spd_signalling: device.spd_signalling,
    supply_device_id: device.supply_device_id,
    supply_node_id: device.supply_node_id,
    supply_phase_map: device.supply_phase_map,
  };
}

/**
 * `body` without the fields its kind does not take, which the API would refuse with
 * `field_not_for_kind`: the RCD fields off anything but an RCD or RCBO, the surge protector's off
 * anything but one.
 */
export function forKind(body: DeviceIn): DeviceIn {
  const residual = RESIDUAL_KINDS.includes(body.kind);
  const surge = body.kind === "spd";
  return {
    ...body,
    sensitivity_ma: residual ? body.sensitivity_ma : null,
    rcd_type: residual ? body.rcd_type : null,
    colour: residual ? body.colour : null,
    spd_type: surge ? body.spd_type : null,
    spd_config: surge ? body.spd_config : null,
    spd_signalling: surge ? body.spd_signalling : false,
  };
}

/** A node's stored fields, as its PUT body. */
export function nodeBody(node: SupplyNode): NodeIn {
  return {
    kind: node.kind,
    name: node.name,
    details: node.details,
    supply_device_id: node.supply_device_id,
    supply_node_id: node.supply_node_id,
    supply_phase_map: node.supply_phase_map,
  };
}

/** A panel's stored fields, as its PUT body, left where it is among the site's panels. */
export function panelBody(panel: Panel): PanelIn {
  return { name: panel.name, position: null, module_width_mm: panel.module_width_mm, numbering: panel.numbering, cupboard: panel.cupboard };
}

/** A row's stored fields, as its PUT body, left where it is in its panel. */
export function rowBody(row: Row): RowIn {
  return { position: null, modules: row.modules, label_height_mm: row.label_height_mm, print: row.print };
}

/** A new device's body: `fields` on top of the API's defaults. */
export function newDevice(fields: Pick<DeviceIn, "row_id" | "position" | "kind"> & Partial<DeviceIn>): DeviceIn {
  return forKind({
    span: 1,
    poles: 1,
    rating: "",
    sensitivity_ma: null,
    rcd_type: null,
    make_model: "",
    label: null,
    name: "",
    details: "",
    phase: null,
    colour: null,
    spd_type: null,
    spd_config: null,
    spd_signalling: false,
    supply_device_id: null,
    supply_node_id: null,
    supply_phase_map: null,
    ...fields,
  });
}

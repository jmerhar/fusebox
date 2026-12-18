/** The words the interface uses for the API's codes for kinds of device and supply equipment. */

import type { Device, SupplyNode } from "./api";

/** What each kind of device is called. */
export const DEVICE_KINDS: Record<Device["kind"], string> = {
  breaker: "Breaker",
  rcd: "RCD",
  rcbo: "RCBO",
  spd: "Surge protector",
  isolator: "Isolator",
  meter: "Meter",
  terminal: "Terminal block",
  other: "Other",
};

/** What each kind of supply equipment is called. */
export const NODE_KINDS: Record<SupplyNode["kind"], string> = {
  grid: "Grid connection",
  meter: "Meter",
  backup_unit: "Backup unit",
  inverter: "Inverter",
  microinverters: "Microinverters",
  battery: "Battery",
  generator: "Generator",
  switch: "Switch",
  other: "Other",
};

/** How a device is named in a list or a control: its label, then its name when that differs. */
export function deviceTitle(device: Device): string {
  const name = device.name !== device.display_label ? device.name : "";
  return [device.display_label, name].filter(Boolean).join(" ") || DEVICE_KINDS[device.kind];
}

/** The kinds of supply equipment that generate or store power, connected into the supply graph. */
export const SOURCE_KINDS: readonly SupplyNode["kind"][] = ["inverter", "microinverters", "battery", "generator"];

/** How a node is named: its name, else what kind it is. */
export const nodeTitle = (node: SupplyNode): string => node.name || NODE_KINDS[node.kind];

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

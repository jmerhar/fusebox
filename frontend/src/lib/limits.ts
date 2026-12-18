/**
 * The limits and defaults of the API's request models that the interface's controls and new
 * records use, so a field refuses what the API would refuse before it is sent. limits.test.ts
 * holds each of them to the API's schema (openapi.json).
 */
export const LIMITS = {
  site: { name: 200, phase: 20, instructions: 4000, nudge: 20 },
  panel: { name: 100, moduleWidth: 100, cupboard: 100 },
  row: { modules: 200, labelHeight: 300 },
  device: { name: 200, details: 2000, label: 20, rating: 20, makeModel: 100, poles: 4, span: 200, sensitivity: 10000 },
  node: { name: 200, details: 2000 },
  account: { name: 100 },
  template: { name: 100, length: 2000, labels: 50 },
} as const;

/** The API's defaults for a new panel's module width and a new row's label height, in mm. */
export const DEFAULTS = { moduleWidth: 17.5, labelHeight: 57 } as const;

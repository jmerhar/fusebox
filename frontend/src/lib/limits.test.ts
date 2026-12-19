import { describe, expect, it } from "vitest";
import schema from "../../openapi.json";
import { DEFAULTS, DOCUMENT_VERSION, LIMITS } from "./limits";

type Property = Record<string, unknown> & { anyOf?: Record<string, unknown>[]; items?: Record<string, unknown> };

/** A constraint of a field of a request model in the API's schema, looked for in its alternatives and items too. */
function constraint(model: string, field: string, key: string): unknown {
  const schemas = schema.components.schemas as unknown as Record<string, { properties: Record<string, Property> }>;
  const property = schemas[model]!.properties[field]!;
  const places = [property, ...(property.anyOf ?? []), ...(property.items ? [property.items] : [])];
  return places.find((place) => key in place)?.[key];
}

describe("LIMITS", () => {
  it("holds the limits and defaults the API's schema sets", () => {
    const checks: [unknown, string, string, string][] = [
      [LIMITS.site.name, "SiteUpdate", "name", "maxLength"],
      [LIMITS.site.phase, "SiteUpdate", "phase_names", "maxLength"],
      [LIMITS.site.nudge, "SiteUpdate", "nudge_x_mm", "maximum"],
      [-LIMITS.site.nudge, "SiteUpdate", "nudge_y_mm", "minimum"],
      [LIMITS.site.name, "PrototypeIn", "name", "maxLength"],
      [LIMITS.panel.name, "PanelIn", "name", "maxLength"],
      [LIMITS.panel.moduleWidth, "PanelIn", "module_width_mm", "maximum"],
      [DOCUMENT_VERSION, "SiteDocument", "version", "const"],
      [LIMITS.cupboard.name, "CupboardIn", "name", "maxLength"],
      [LIMITS.cupboard.stickers, "CupboardDocument", "stickers", "maxItems"],
      [LIMITS.sticker.title, "StickerIn", "title", "maxLength"],
      [LIMITS.sticker.text, "StickerIn", "text", "maxLength"],
      [DEFAULTS.moduleWidth, "PanelIn", "module_width_mm", "default"],
      [LIMITS.row.modules, "RowIn", "modules", "maximum"],
      [LIMITS.row.labelHeight, "RowIn", "label_height_mm", "maximum"],
      [DEFAULTS.labelHeight, "RowIn", "label_height_mm", "default"],
      [LIMITS.device.name, "DeviceIn", "name", "maxLength"],
      [LIMITS.device.details, "DeviceIn", "details", "maxLength"],
      [LIMITS.device.label, "DeviceIn", "label", "maxLength"],
      [LIMITS.device.rating, "DeviceIn", "rating", "maxLength"],
      [LIMITS.device.makeModel, "DeviceIn", "make_model", "maxLength"],
      [LIMITS.device.poles, "DeviceIn", "poles", "maximum"],
      [LIMITS.device.span, "DeviceIn", "span", "maximum"],
      [LIMITS.device.sensitivity, "DeviceIn", "sensitivity_ma", "maximum"],
      [LIMITS.node.name, "NodeIn", "name", "maxLength"],
      [LIMITS.node.details, "NodeIn", "details", "maxLength"],
      [LIMITS.account.name, "MeUpdate", "name", "maxLength"],
      [LIMITS.template.name, "TemplateIn", "name", "maxLength"],
      [LIMITS.template.length, "TemplateIn", "page_width_mm", "maximum"],
      [LIMITS.template.length, "TemplateIn", "gap_y_mm", "maximum"],
      [LIMITS.template.labels, "TemplateIn", "columns", "maximum"],
      [LIMITS.template.labels, "TemplateIn", "rows", "maximum"],
    ];
    for (const [value, model, field, key] of checks) expect(value, `${model}.${field} ${key}`).toBe(constraint(model, field, key));
  });
});

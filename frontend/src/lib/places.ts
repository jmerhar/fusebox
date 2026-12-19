/**
 * Places named by a refusal, in words a person can find: in a field of the page, in an exported
 * document by its cupboards, panels, rows and devices, or in the prototype's data file by its own
 * terms.
 */

import type { Path, SiteDocument } from "./api";

/** A field's name in words: "label_height_mm" as "label height mm". */
const words = (key: string | number) => String(key).replaceAll("_", " ");

/** A place in a request's body: the field it names, or nothing for the body as a whole. */
export function fieldPlace(path: Path): string {
  const field = path.filter((key) => typeof key === "string").at(-1);
  return field === undefined ? "" : words(field);
}

/** A record's name in brackets after its place, when it has one. */
const named = (name: unknown) => (typeof name === "string" && name.trim() !== "" ? ` (${name.trim()})` : "");

/**
 * A place in an exported document, by the cupboards, panels, rows, devices and supply equipment
 * the person knows from the editor: ["cupboards", 0, "panels", 0, "rows", 1, "devices", 0,
 * "supply"] as "panel Hall, row 2, device 1 (Kitchen), supply".
 */
export function documentPlace(document: SiteDocument, path: Path): string {
  const parts: string[] = [];
  let rest = [...path];
  const [top, index] = rest;
  const cupboard = top === "cupboards" && typeof index === "number" ? document.cupboards?.[index] : undefined;
  const [, , inner, place] = rest;
  if (top === "cupboards" && typeof index === "number" && inner === "panels" && typeof place === "number") {
    const panel = cupboard?.panels?.[place];
    parts.push(panel?.name ? `panel ${panel.name}` : `panel ${place + 1} of ${cupboard?.name || `cupboard ${index + 1}`}`);
    rest = rest.slice(4);
    if (rest[0] === "rows" && typeof rest[1] === "number") {
      const row = rest[1];
      parts.push(`row ${row + 1}`);
      rest = rest.slice(2);
      if (rest[0] === "devices" && typeof rest[1] === "number") {
        const device = panel?.rows?.[row]?.devices?.[rest[1]];
        parts.push(`device ${rest[1] + 1}${named(device?.name)}`);
        rest = rest.slice(2);
      }
    }
  } else if (top === "cupboards" && typeof index === "number") {
    parts.push(cupboard?.name ? `cupboard ${cupboard.name}` : `cupboard ${index + 1}`);
    rest = rest.slice(2);
    if (rest[0] === "stickers" && typeof rest[1] === "number") {
      parts.push(`warning sticker ${rest[1] + 1}`);
      rest = rest.slice(2);
    }
  } else if (top === "nodes" && typeof index === "number") {
    parts.push(`supply equipment ${index + 1}${named(document.nodes?.[index]?.name)}`);
    rest = rest.slice(2);
  } else if (top === "site") {
    parts.push("the site's settings");
    rest = rest.slice(1);
  } else if (top === "cupboards" || top === "nodes") {
    parts.push(top === "cupboards" ? "its cupboards" : "its supply equipment");
    rest = rest.slice(1);
  }
  const field = fieldPlace(rest);
  if (field) parts.push(field);
  return parts.join(", ") || "the file as a whole";
}

/**
 * A place in the prototype's data file, as the API names it in the file's own terms: a line, a
 * row and the circuit in it, a panel, or a path into its data ("circuits", 3, "name" as
 * "circuits, item 4, name").
 */
export function prototypePlace(at: Path): string {
  const [first, second, third, fourth] = at;
  if (first === "line") return `line ${second}`;
  if (first === "panel") return `panel ${second}`;
  if (first === "row" && third === "circuit") return `row ${second}, circuit ${fourth}`;
  if (first === "row") return `row ${second}`;
  return at.map((key) => (typeof key === "number" ? `item ${key + 1}` : words(key))).join(", ") || "the file as a whole";
}

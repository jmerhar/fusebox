/**
 * The words of the second-power-source warning, for each cupboard the API says needs one. The
 * warning belongs to the cupboard, beside its main switch or on its door, so a cupboard of several
 * panels has one, naming every source on any of its panels' paths, from the cupboard's derived
 * values in the site's `cupboards`. Isolation instructions are the owner's, printed as written;
 * nothing here makes up a procedure.
 */

import type { CupboardDetail, SiteDetail, SupplyNode } from "../api";
import { sentenceList } from "../format";
import { type Cupboard, cupboards } from "../labels";
import { NODE_KINDS } from "../words";

/** One cupboard's warning. */
export interface Warning {
  cupboard: Cupboard;
  /** "Second power source: battery and solar panels". */
  title: string;
  /** What that means for the cupboard, as a fact. */
  body: string;
  /** The site's isolation instructions, or "" when none are written. */
  instructions: string;
}

/** A source as a warning names it: its own name, else what kind of source it is. */
const nameOf = (node: SupplyNode) => node.name.trim() || NODE_KINDS[node.kind].toLowerCase();

/** The sources with these ids, named, in the order given; the same name is said once. */
export function sourceNames(site: SiteDetail, ids: number[]): string {
  const names = ids.flatMap((id) => {
    const node = site.nodes.find((each) => each.id === id);
    return node ? [nameOf(node)] : [];
  });
  return sentenceList([...new Set(names)]);
}

/** What a warning calls a cupboard: "cupboard" for a named one, "panel" for a panel of its own. */
export const placeWord = (cupboard: Cupboard): string => (cupboard.panels[0]!.cupboard ? "cupboard" : "panel");

/** The values the API derives for a cupboard: its entry in the site's cupboards, found by its first panel. */
export function cupboardDetail(site: SiteDetail, cupboard: Cupboard): CupboardDetail | undefined {
  const first = cupboard.panels[0]!.id;
  return site.cupboards.find((each) => each.panel_ids.includes(first));
}

/** What a cupboard's warning means for it, as a fact. */
export function warningBody(cupboard: Cupboard, detail: CupboardDetail): string {
  const place = placeWord(cupboard);
  const sources = detail.warning_sources.length > 1 ? "them" : "it";
  return detail.backup_sourced
    ? `Switching off the grid supply does not make this ${place} dead: the backup unit keeps it live.`
    : `This ${place} can be live from ${sources} with its supply switched off.`;
}

/** The warning of a cupboard, or undefined when it needs none. */
export function warningFor(site: SiteDetail, cupboard: Cupboard): Warning | undefined {
  const detail = cupboardDetail(site, cupboard);
  if (!detail?.needs_warning) return undefined;
  const plural = detail.warning_sources.length > 1 ? "sources" : "source";
  return {
    cupboard,
    title: `Second power ${plural}: ${sourceNames(site, detail.warning_sources)}`,
    body: warningBody(cupboard, detail),
    instructions: site.isolation_instructions,
  };
}

/** The warning of every cupboard that needs one, in the order of the cupboards' first panels. */
export function warnings(site: SiteDetail): Warning[] {
  return cupboards(site).flatMap((cupboard) => warningFor(site, cupboard) ?? []);
}

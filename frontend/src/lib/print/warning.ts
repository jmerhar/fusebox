/**
 * The second-power-source warning stickers. Each cupboard carries its own stickers, one for each
 * text its owner writes (one per language, say), titled and worded as written; nothing here makes
 * up a procedure. Whether a cupboard needs a warning at all is the API's (`needs_warning` on the
 * site's `cupboards`): a cupboard that needs one and has no sticker yet is said to be missing it.
 */

import type { SiteDetail, Sticker, SupplyNode } from "../api";
import { sentenceList } from "../format";
import { type Cupboard, cupboards } from "../labels";
import { NODE_KINDS } from "../words";

/** One warning sticker to print: a cupboard's sticker, as its owner wrote it. */
export interface Warning {
  cupboard: Cupboard;
  sticker: Sticker;
}

/** A source as the print view names it: its own name, else what kind of source it is. */
const nameOf = (node: SupplyNode) => node.name.trim() || NODE_KINDS[node.kind].toLowerCase();

/** The sources with these ids, named, in the order given; the same name is said once. */
export function sourceNames(site: SiteDetail, ids: number[]): string {
  const names = ids.flatMap((id) => {
    const node = site.nodes.find((each) => each.id === id);
    return node ? [nameOf(node)] : [];
  });
  return sentenceList([...new Set(names)]);
}

/** The title a new sticker starts with, for its owner to change. */
export const DEFAULT_TITLE = "Second power source";

/** The text a new sticker of `cupboard` starts with, for its owner to change: what its warning means for it. */
export function defaultText(cupboard: Cupboard): string {
  return cupboard.detail.backup_sourced
    ? "Switching off the grid supply does not make this cupboard dead: the backup unit keeps it live."
    : "This cupboard can be live from a second power source with its supply switched off.";
}

/** Every cupboard's warning stickers, cupboard by cupboard and in order within each. */
export function warnings(site: SiteDetail): Warning[] {
  return cupboards(site).flatMap((cupboard) => cupboard.detail.stickers.map((sticker) => ({ cupboard, sticker })));
}

/** The cupboards that need a warning and have no sticker for it yet. */
export function missing(site: SiteDetail): Cupboard[] {
  return cupboards(site).filter((cupboard) => cupboard.detail.needs_warning && cupboard.detail.stickers.length === 0);
}

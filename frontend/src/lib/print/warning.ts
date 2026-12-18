/**
 * The words of the second-power-source warning, for each panel the API says needs one: which
 * sources are behind it, named from the site's supply nodes, and whether a backup unit with a
 * source keeps it live, from the panel's own derived values. Isolation instructions are the
 * owner's, printed as written; nothing here makes up a procedure.
 */

import type { Panel, SiteDetail, SupplyNode } from "../api";
import { NODE_KINDS } from "../words";

/** One panel's warning. */
export interface Warning {
  panel: Panel;
  /** "Second power source: battery and solar panels". */
  title: string;
  /** What that means for the panel, as a fact. */
  body: string;
  /** The site's isolation instructions, or "" when none are written. */
  instructions: string;
}

/** A source as a warning names it: its own name, else what kind of source it is. */
const nameOf = (node: SupplyNode) => node.name.trim() || NODE_KINDS[node.kind].toLowerCase();

/** Words as a list in a sentence: "a", "a and b", "a, b and c". */
export function sentenceList(words: string[]): string {
  if (words.length < 2) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The sources with these ids, named, in the order given; the same name is said once. */
export function sourceNames(site: SiteDetail, ids: number[]): string {
  const names = ids.flatMap((id) => {
    const node = site.nodes.find((each) => each.id === id);
    return node ? [nameOf(node)] : [];
  });
  return sentenceList([...new Set(names)]);
}

/**
 * What a panel's warning means for it, as a fact; said of `panels` panels at once where the door
 * map gives several panels with the same warning one tip.
 */
export function warningBody(panel: Panel, panels = 1): string {
  const [these, them] = panels > 1 ? ["these panels", "them"] : ["this panel", "it"];
  const sources = panel.warning_sources.length > 1 ? "them" : "it";
  return panel.backup_sourced
    ? `Switching off the grid supply does not make ${these} dead: the backup unit keeps ${them} live.`
    : `${these[0]!.toUpperCase()}${these.slice(1)} can be live from ${sources} with ${panels > 1 ? "their" : "its"} supply switched off.`;
}

/** The warning of a panel that needs one. */
export function warningFor(site: SiteDetail, panel: Panel): Warning {
  const plural = panel.warning_sources.length > 1 ? "sources" : "source";
  return {
    panel,
    title: `Second power ${plural}: ${sourceNames(site, panel.warning_sources)}`,
    body: warningBody(panel),
    instructions: site.isolation_instructions,
  };
}

/** The warning of every panel that needs one, in the site's order of panels. */
export function warnings(site: SiteDetail): Warning[] {
  return site.panels.filter((panel) => panel.needs_warning).map((panel) => warningFor(site, panel));
}

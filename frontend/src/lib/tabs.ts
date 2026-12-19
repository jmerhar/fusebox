/** The pages of a site, which the app's navigation lists as its tabs while a site is shown. */

/** A page of a site. */
export type SiteTab = "panels" | "devices" | "equipment" | "stickers" | "map" | "diagram" | "settings";

/**
 * Each tab's words, the address it goes to under `#/sites/<id>`, and whether it keeps a place on
 * a phone's tab bar; the others are listed under its "More".
 */
export const TABS: { tab: SiteTab; label: string; path: string; bar: boolean }[] = [
  { tab: "panels", label: "Panels", path: "", bar: true },
  { tab: "devices", label: "Devices", path: "/devices", bar: true },
  { tab: "equipment", label: "Equipment", path: "/equipment", bar: true },
  { tab: "stickers", label: "Stickers", path: "/stickers", bar: true },
  { tab: "map", label: "Door map", path: "/map", bar: false },
  { tab: "diagram", label: "Diagram", path: "/diagram", bar: false },
  { tab: "settings", label: "Settings", path: "/settings", bar: false },
];

/** The address of a site's tab. */
export const tabHref = (siteId: number, tab: SiteTab): string => `#/sites/${siteId}${TABS.find((each) => each.tab === tab)!.path}`;

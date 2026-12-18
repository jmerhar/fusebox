/** A site's settings as the API takes them back. */

import type { Site, SiteIn, SiteUpdate } from "./api";

/** Every setting of `site`, as a site is made or its settings changed. */
export function settingsIn(site: Site): SiteIn {
  const {
    name,
    phase_names,
    show_details,
    show_phase,
    show_rating,
    default_template_id,
    isolation_instructions,
    nudge_x_mm,
    nudge_y_mm,
  } = site;
  return {
    name,
    phase_names: [...phase_names],
    show_details,
    show_phase,
    show_rating,
    default_template_id,
    isolation_instructions,
    nudge_x_mm,
    nudge_y_mm,
  };
}

/**
 * Every setting of `site`, from the revision read, with `changes` on top: the body of a PUT,
 * which replaces the whole record, so a setting left out would fall back to its default.
 */
export function settings(site: Site, changes: Partial<SiteUpdate> = {}): SiteUpdate {
  return { ...settingsIn(site), revision: site.revision, ...changes };
}

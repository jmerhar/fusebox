/** What to tell a person when a request fails. */

import { ApiError, Refusal, type Path } from "./api";
import { fieldPlace } from "./places";

/**
 * The most devices, pieces of supply equipment, cupboards and panels a site holds, warning
 * stickers a cupboard carries and rows a panel holds: the backend's `validation.MAX_DEVICES`,
 * `MAX_NODES`, `MAX_CUPBOARDS`, `MAX_PANELS`, `MAX_STICKERS` and `MAX_ROWS`, which its
 * test_refusals.py holds these to.
 */
export const MAX_DEVICES = 2000;
export const MAX_NODES = 200;
export const MAX_CUPBOARDS = 100;
export const MAX_PANELS = 100;
export const MAX_STICKERS = 5;
export const MAX_ROWS = 50;

/**
 * The sentence for each of the API's refusal codes; the backend's test_refusals.py checks that
 * every code it can answer with is here.
 */
const BY_CODE: Record<string, string> = {
  not_authenticated: "You are not logged in; log in again.",
  missing_write_header: "The app refused a request that did not come from its own page; reload the page.",
  foreign_origin: "The app refused a request that did not come from its own page; reload the page.",
  invalid_login: "That username and password do not match.",
  too_many_attempts: "Too many attempts; wait a minute and try again.",
  already_set_up: "The app is already set up; log in instead.",
  password_too_short: "The password needs at least 10 characters.",
  wrong_password: "The current password is not right.",
  passkey_rejected: "The passkey's answer could not be verified.",
  passkey_unknown: "That passkey is not on any account here.",
  passkey_expired: "That took too long; try again.",
  passkey_exists: "This device already has a passkey here.",
  not_found: "That is no longer here.",
  method_not_allowed: "The app does not take that request; reload the page.",
  site_changed: "Someone else changed this site meanwhile; it has been reloaded, so check it and try again.",
  nothing_to_undo: "There is nothing left to undo.",
  nothing_to_redo: "There is nothing to redo: nothing was undone, or something was changed since.",
  template_in_use: "A site uses this sticker template; give it another one first.",
  template_not_found: "That sticker template is no longer here.",
  template_does_not_fit: "Those labels, with their margins and gaps, do not fit on the page.",
  bad_phase_names: "A site needs three different phase names, and none of them can be \"3-phase\".",
  bad_phase: "That phase is not one of the site's phases.",
  phase_poles: "A 3-phase device has 3 or 4 poles, and one on a single phase 1 or 2.",
  supply_phase_mismatch: "That phase is not the one its supply is on; leave it unset to take the supply's, or map the phases on the supply link.",
  bad_phase_map: "A phase map needs a supply, and has to match each of the site's phases to a different one.",
  supply_both: "A supply is one device or one piece of supply equipment, not both.",
  supply_other_site: "That supply is not part of this site.",
  supply_cycle: "That supply would end up feeding itself.",
  supply_is_spd: "A surge protector feeds nothing; choose another supply.",
  row_other_site: "That row is not part of this site.",
  bad_order: "The panels or rows changed meanwhile; they have been reloaded, so try again.",
  device_overlap: "That would overlap another device on the row.",
  device_outside_row: "That would put a device past the end of its row.",
  field_not_for_kind: "That kind of device does not take some of those details.",
  too_many_devices: `A site holds at most ${MAX_DEVICES} devices.`,
  too_many_nodes: `A site holds at most ${MAX_NODES} pieces of supply equipment.`,
  too_many_panels: `A site holds at most ${MAX_PANELS} panels.`,
  too_many_rows: `A panel holds at most ${MAX_ROWS} rows.`,
  too_many_cupboards: `A site holds at most ${MAX_CUPBOARDS} cupboards.`,
  too_many_stickers: `A cupboard carries at most ${MAX_STICKERS} warning stickers.`,
  unknown_cupboard: "That cupboard is not in this site any more.",
  cupboard_not_empty: "A cupboard can be deleted once it holds no panel.",
  duplicate_key: "Two things in the file have the same key.",
  unknown_key: "Something in the file is fed from a key that nothing in the file has.",
  prototype_unreadable: "That is neither a fusebox export nor a data.js from the earlier single-page label maker, or it is damaged.",
  invalid: "Some of that is not valid.",
  unreadable_body: "The app could not read what this page sent; reload the page and try again.",
  body_too_large: "That is too large for the app to take; a file to import has to be smaller.",
  database_busy: "The app was busy saving other changes; try again.",
  unknown_host: "The app only answers at its own address; open it there.",
};

/**
 * A failure as a sentence: the API's code explained, an unreachable server, or the raw reason.
 * A refusal that names where the rule is broken, or which fields could not be validated, says
 * where, in words `where` gives a place in what was sent (by default, the field it names).
 */
export function errorMessage(failure: unknown, where: (path: Path) => string = fieldPlace): string {
  if (failure instanceof Refusal && failure.fields.length > 0) {
    const problems = failure.fields.map(({ path, message }) => [where(path), message].filter(Boolean).join(": "));
    return `Some of that is not valid: ${problems.join("; ")}.`;
  }
  if (failure instanceof ApiError) {
    if (failure.status === 0) return "The app cannot be reached; check the connection.";
    if (Object.hasOwn(BY_CODE, failure.message)) {
      const place = failure instanceof Refusal && failure.at !== null ? where(failure.at) : "";
      return place ? `${BY_CODE[failure.message]!} It is at ${place}.` : BY_CODE[failure.message]!;
    }
  }
  // A DOMException, which is not an Error in every browser.
  const name = failure !== null && typeof failure === "object" ? (failure as { name?: unknown }).name : undefined;
  if (typeof name === "string" && Object.hasOwn(BY_BROWSER, name)) return BY_BROWSER[name]!;
  return `Something went wrong (${failure instanceof Error ? failure.message : String(failure)}).`;
}

/**
 * The sentence for a passkey request the browser refused, by the DOMException's name; the
 * person dismissing a request (NotAllowedError, AbortError) is not said at all where jigkit can
 * tell, and is explained here where it cannot.
 */
const BY_BROWSER: Record<string, string> = {
  SecurityError: "Passkeys cannot be used at this address; open the app at its name (such as localhost) rather than an IP address.",
  NotAllowedError: "The passkey request was cancelled or took too long; try again.",
  AbortError: "The passkey request was cancelled.",
  InvalidStateError: "This device already has a passkey here.",
  NotSupportedError: "This browser or device cannot make a passkey.",
};

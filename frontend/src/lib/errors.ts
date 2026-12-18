/** What to tell a person when a request fails. */

import { ApiError } from "./api";

/** The sentence for each of the API's refusal codes. */
const BY_CODE: Record<string, string> = {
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
  site_changed: "Someone else changed this site meanwhile; it has been reloaded, so check it and try again.",
  invalid: "Some of that is not valid.",
};

/** A failure as a sentence: the API's code explained, an unreachable server, or the raw reason. */
export function errorMessage(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.status === 0) return "The app cannot be reached; check the connection.";
    if (Object.hasOwn(BY_CODE, failure.message)) return BY_CODE[failure.message]!;
  }
  return `Something went wrong (${failure instanceof Error ? failure.message : String(failure)}).`;
}

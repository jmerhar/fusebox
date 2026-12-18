/** Passkeys in this app: what this browser remembers about them, and whether they can work here. */

import { browserAuthenticator, passkeyMemory, type Authenticator } from "@jmerhar/jigkit/passkeys";

export const memory = passkeyMemory("fusebox");

/** An address that is an IP address rather than a name: 127.0.0.1, or [::1] (as `hostname` gives it). */
const ADDRESS = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\]|[0-9a-f]*:[0-9a-f:.]*)$/i;

/**
 * Whether passkeys can work on a page at `hostname`: only in a secure context (HTTPS, or
 * localhost), and only at a name, since a passkey belongs to a domain and a browser refuses one
 * for an IP address.
 */
export function passkeysWork(hostname: string, secure: boolean): boolean {
  return secure && !ADDRESS.test(hostname);
}

/**
 * The browser's authenticator as this app uses it: unsupported where passkeys cannot work
 * (`passkeysWork`), so nothing offers one there; and a wait in the login field's autofill that
 * fails ends as a dismissal, which says nothing, since the person asked for nothing.
 */
export function appAuthenticator(
  inner: Authenticator = browserAuthenticator,
  where: { hostname: string; secure: boolean } = { hostname: location.hostname, secure: isSecureContext },
): Authenticator {
  const works = passkeysWork(where.hostname, where.secure);
  return {
    ...inner,
    supported: () => works && inner.supported(),
    authenticate: async (options, autofill = false) => {
      try {
        return await inner.authenticate(options, autofill);
      } catch (failure) {
        // An Error named as the browser names a cancelled request, which jigkit says nothing about.
        if (autofill) throw Object.assign(new Error("The wait in the autofill ended."), { name: "AbortError" });
        throw failure;
      }
    },
  };
}

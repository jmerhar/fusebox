/** Saving what the interface makes as a file on the person's device. */

/** How long a saved file's link is kept, so the browser has read it before it goes. */
export const LINK_LIFETIME_MS = 60_000;

/** Save `text` as a file called `name`, through a link to it that the page clicks. */
export function saveFile(name: string, text: string, type = "application/json"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), LINK_LIFETIME_MS);
}

/** Saving a form control's value the moment it changes, as the inspector and the table do. */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Save what `control` now holds with `save`, which answers undefined when the change was
 * refused; a refused change puts the control back to `stored()`, read once the save and the
 * fetch after it are done, so it shows what the site holds then, changes queued before it
 * included, and never what was not saved.
 */
export async function commit(control: Control, save: () => Promise<unknown>, stored: () => string): Promise<void> {
  if ((await save()) === undefined) control.value = stored();
}

/** The same for a checkbox: a refused change puts it back to `stored()`. */
export async function commitChecked(box: HTMLInputElement, save: () => Promise<unknown>, stored: () => boolean): Promise<void> {
  if ((await save()) === undefined) box.checked = stored();
}

/** Saving a form control's value the moment it changes, as the inspector and the table do. */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Save what `control` now holds with `save`, which answers the record as the API stored it, or
 * undefined when the change was refused. `stored(record)` is the control's value as `record`
 * holds it, and without one, as the site the editor holds does.
 *
 * A refused change puts the control back to `stored()`, read once the save and the fetch after
 * it are done, so it shows what the site holds then, changes queued before it included, and
 * never what was not saved. A saved one shows `stored` of the API's answer, so a value the API
 * tidied (spaces trimmed, a blank label left unset) shows as it was stored, unless the control
 * was changed again meanwhile.
 */
export async function commit<R>(control: Control, save: () => Promise<R | undefined>, stored: (record?: R) => string): Promise<void> {
  const sent = control.value;
  const answer = await save();
  if (answer === undefined) control.value = stored();
  else if (control.value === sent) control.value = stored(answer);
}

/** The same for a checkbox. */
export async function commitChecked<R>(box: HTMLInputElement, save: () => Promise<R | undefined>, stored: (record?: R) => boolean): Promise<void> {
  const sent = box.checked;
  const answer = await save();
  if (answer === undefined) box.checked = stored();
  else if (box.checked === sent) box.checked = stored(answer);
}

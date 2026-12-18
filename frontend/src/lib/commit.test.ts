import { describe, expect, it } from "vitest";
import { commit, commitChecked } from "./commit";

/** A text field holding `value`. */
function input(value: string): HTMLInputElement {
  const element = document.createElement("input");
  element.value = value;
  return element;
}

describe("commit", () => {
  it("shows the field as the API answered it, once saved", async () => {
    const field = input("Hob ");
    await commit(field, async () => ({ name: "Hob" }), (stored = { name: "Kitchen" }) => stored.name);
    expect(field.value).toBe("Hob");
  });

  it("leaves a field changed again while its save was on its way", async () => {
    const field = input("Hob ");
    await commit(
      field,
      async () => {
        field.value = "Hob and oven";
        return { name: "Hob" };
      },
      (stored = { name: "Kitchen" }) => stored.name,
    );
    expect(field.value).toBe("Hob and oven");
  });

  it("puts a refused field back to what the site holds once the save is done", async () => {
    let held = "Kitchen";
    const field = input("X");
    await commit<{ name: string }>(
      field,
      async () => {
        held = "Cooker";
        return undefined;
      },
      (stored = { name: held }) => stored.name,
    );
    expect(field.value).toBe("Cooker");
  });
});

describe("commitChecked", () => {
  /** A checkbox, ticked or not. */
  function box(checked: boolean): HTMLInputElement {
    const element = document.createElement("input");
    element.type = "checkbox";
    element.checked = checked;
    return element;
  }

  it("shows a box as the API answered it, unless it changed again meanwhile", async () => {
    const answered = box(true);
    await commitChecked(answered, async () => ({ print: false }), (stored = { print: true }) => stored.print);
    expect(answered.checked).toBe(false);
    const changedAgain = box(true);
    await commitChecked(
      changedAgain,
      async () => {
        changedAgain.checked = false;
        return { print: true };
      },
      (stored = { print: true }) => stored.print,
    );
    expect(changedAgain.checked).toBe(false);
  });

  it("puts a refused box back", async () => {
    const refused = box(true);
    await commitChecked<{ print: boolean }>(refused, async () => undefined, (stored = { print: false }) => stored.print);
    expect(refused.checked).toBe(false);
  });
});

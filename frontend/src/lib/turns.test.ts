import { describe, expect, it } from "vitest";
import { Turns } from "./turns.svelte";

/** A promise and the function that settles it. */
function deferred<T>() {
  let settle!: (value: T) => void;
  let fail!: (reason: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => ((settle = resolve), (fail = reject)));
  return { promise, settle, fail };
}

describe("Turns", () => {
  it("runs each task after the one before it, whether that one succeeded or failed", async () => {
    const turns = new Turns();
    const order: string[] = [];
    const first = deferred<string>();
    const second = deferred<string>();
    const a = turns.run(() => (order.push("a"), first.promise));
    const b = turns.run(() => (order.push("b"), second.promise));
    const c = turns.run(async () => (order.push("c"), "c"));
    // With nothing before it, the first starts at once; the others wait their turn.
    expect(order).toEqual(["a"]);
    expect(turns.busy).toBe(true);

    first.fail(new Error("refused"));
    await expect(a).rejects.toThrow("refused");
    await Promise.resolve();
    expect(order).toEqual(["a", "b"]);
    second.settle("b");
    expect(await b).toBe("b");
    expect(await c).toBe("c");
    expect(order).toEqual(["a", "b", "c"]);
    expect(turns.busy).toBe(false);
  });
});

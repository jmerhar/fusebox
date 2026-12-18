import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { ChangeRunner, outdated } from "./runner.svelte";

describe("ChangeRunner", () => {
  it("fetches after a change made, or keeps what it has when asked, and answers the change's answer", async () => {
    const fetch = vi.fn(async () => undefined);
    const runner = new ChangeRunner(fetch);
    expect(await runner.run(async () => "made")).toBe("made");
    expect(fetch).toHaveBeenCalledOnce();
    expect(await runner.run(async () => 2, { after: "keep" })).toBe(2);
    expect(fetch).toHaveBeenCalledOnce();
    expect([runner.error, runner.stale, runner.busy]).toEqual(["", "", false]);
  });

  it("fetches again after a refusal that means its copy is out of date, and only then", async () => {
    for (const [failure, fetched] of [
      [new ApiError(409, "site_changed"), 1],
      [new ApiError(409, "bad_order"), 1],
      [new ApiError(404, "not_found"), 1],
      [new ApiError(422, "supply_cycle"), 0],
      [new Error("boom"), 0],
    ] as const) {
      const fetch = vi.fn(async () => undefined);
      const runner = new ChangeRunner(fetch);
      expect(await runner.run(() => Promise.reject(failure))).toBeUndefined();
      expect(fetch, failure.message).toHaveBeenCalledTimes(fetched);
      expect(outdated(failure)).toBe(fetched === 1);
      expect(runner.error).not.toBe("");
    }
  });

  it("says a refusal in its own words when asked, until the next change is queued", async () => {
    const runner = new ChangeRunner(async () => undefined);
    await runner.run(() => Promise.reject(new ApiError(422, "supply_cycle")), { say: () => "Not that." });
    expect(runner.error).toBe("Not that.");
    void runner.run(async () => undefined);
    expect(runner.error).toBe("");
    let beside = "";
    await runner.run(() => Promise.reject(new ApiError(422, "template_does_not_fit")), { say: (failure) => ((beside = String(failure)), "") });
    expect([runner.error, beside]).toEqual(["", "ApiError: template_does_not_fit"]);
  });

  it("makes a change refused because the site changed again, from what is there by then", async () => {
    let revision = 1;
    const sent: number[] = [];
    const runner = new ChangeRunner(async () => {
      revision = 2;
    });
    const change = async () => {
      sent.push(revision);
      if (revision === 1) throw new ApiError(409, "site_changed");
      return "made";
    };
    expect(await runner.run(change)).toBeUndefined();
    expect(runner.repeatable).toBe(true);
    expect(await runner.again()).toBe("made");
    expect(sent).toEqual([1, 2]);
    expect(runner.repeatable).toBe(false);
    expect(await runner.again()).toBeUndefined();
    expect(sent).toEqual([1, 2]);

    await runner.run(() => Promise.reject(new ApiError(404, "not_found")));
    expect(runner.repeatable).toBe(false);
    await runner.run(change);
    revision = 1;
    await runner.run(change);
    expect(runner.repeatable).toBe(true);
    runner.dismiss();
    expect([runner.error, runner.repeatable]).toEqual(["", false]);
  });

  it("holds every change back after a failed fetch, a change made then still answering as made, until a retry fetches", async () => {
    let failing = true;
    const runner = new ChangeRunner(async () => {
      if (failing) throw new ApiError(0, "Failed to fetch");
    });
    expect(await runner.run(async () => "made")).toBe("made");
    expect(runner.stale).toBe("The app cannot be reached; check the connection.");
    const held = vi.fn(async () => "sent");
    expect(await runner.run(held)).toBeUndefined();
    expect(held).not.toHaveBeenCalled();

    expect(await runner.retry()).toBe(false);
    failing = false;
    expect(await runner.retry()).toBe(true);
    expect(runner.stale).toBe("");
    expect(await runner.run(held)).toBe("sent");
  });
});

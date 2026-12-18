/**
 * Changes made through the API one at a time, with one policy for what follows each: the
 * editor, the Sites page and the print view all make their changes through a ChangeRunner.
 */

import { ApiError } from "./api";
import { errorMessage } from "./errors";
import { Turns } from "./turns.svelte";

/**
 * The refusals that mean the page's copy is out of date: someone changed the site meanwhile, an
 * order no longer names what is there, or what the change acts on is gone.
 */
export function outdated(failure: unknown): boolean {
  return failure instanceof ApiError && (failure.message === "site_changed" || failure.message === "bad_order" || failure.status === 404);
}

/** Whether a refusal is the one a change can simply be made again after: the site changed meanwhile. */
const overtaken = (failure: unknown): boolean => failure instanceof ApiError && failure.message === "site_changed";

/** How a change is made, besides the policy every change shares. */
export interface Options {
  /**
   * What follows the change once made: fetching what the page shows again ("fetch", the
   * default), or nothing ("keep"), when the change's own answer is all that changed.
   */
  after?: "fetch" | "keep";
  /**
   * Why the change failed, as a sentence; `errorMessage` by default. An empty sentence leaves
   * `error` empty, for a change whose own control says why beside it.
   */
  say?: (failure: unknown) => string;
}

/**
 * Runs changes in turns (`Turns`), so each builds what it sends from what the one before left,
 * and applies one policy to each:
 *
 * - A refused change is said in `error` until the next change is asked for. One refused as
 *   outdated (`outdated`) fetches what the page shows again, so a retry starts from what is
 *   there; one refused because the site changed meanwhile can be made again with `again`, as a
 *   function of what is there by then.
 * - A change that was made fetches what the page shows again, unless it asks to keep it (when its
 *   own answer is all that changed).
 * - A fetch that fails is said in `stale`, and every change is then held back without being sent,
 *   until `retry` fetches it. A change made whose fetch fails still answers as made.
 */
export class ChangeRunner {
  /** Why the last change failed, as a sentence; empty when it did not. */
  error = $state("");
  /** Why what the page shows could not be fetched again, as a sentence; empty when it was. */
  stale = $state("");
  /** The last change refused because the site changed meanwhile, which `again` makes again. */
  private overtaken = $state<(() => Promise<unknown>) | null>(null);
  private readonly turns = new Turns();

  /** @param fetch fetches what the page shows again, throwing when it cannot */
  constructor(private readonly fetch: () => Promise<void>) {}

  /** Whether a change, or a fetch after one, is waiting its turn or on its way. */
  get busy(): boolean {
    return this.turns.busy;
  }

  /** Whether the last change was refused because the site changed meanwhile, and can be made again. */
  get repeatable(): boolean {
    return this.overtaken !== null;
  }

  /**
   * Make a change once the changes before it are done, and then fetch what the page shows, as
   * `options` say. Answers the change's own answer, or undefined when it was refused or held back.
   */
  run<T>(change: () => Promise<T>, options: Options = {}): Promise<T | undefined> {
    const { after = "fetch", say = errorMessage } = options;
    // Cleared as the change is queued, so a refusal of the change before it stays in view.
    this.error = "";
    this.overtaken = null;
    return this.turns.run(async () => {
      if (this.stale) return undefined;
      let answer: T;
      try {
        answer = await change();
      } catch (failure) {
        // Said once the page's copy is fetched again, which the sentence may say it has been.
        if (outdated(failure)) await this.reload();
        this.error = say(failure);
        // Offered once the site is fetched again, since it is made from what is there then.
        if (overtaken(failure) && !this.stale) this.overtaken = () => this.run(change, options);
        return undefined;
      }
      if (after === "fetch") await this.reload();
      return answer;
    });
  }

  /** Stop saying why the last change failed, as when the person moves on to something else. */
  dismiss(): void {
    this.error = "";
    this.overtaken = null;
  }

  /** Make the last change refused because the site changed meanwhile again, from what is there now. */
  again(): Promise<unknown> {
    const change = this.overtaken;
    return change ? change() : Promise.resolve(undefined);
  }

  /**
   * Fetch what the page shows once the changes before it are done, after a fetch failed;
   * answers whether it was fetched.
   */
  async retry(): Promise<boolean> {
    await this.turns.run(() => this.reload());
    return this.stale === "";
  }

  /** Fetch what the page shows, saying in `stale` why it could not be fetched. */
  private async reload(): Promise<void> {
    try {
      await this.fetch();
      this.stale = "";
    } catch (failure) {
      this.stale = errorMessage(failure);
    }
  }
}

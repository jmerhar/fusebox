<!--
  The site's change history, newest first, fetched when it is shown and again after every
  change: each batch of changes one request made, with who made it and when,
  and whether it has been undone. Older batches come a page at a time, and fetching it again
  after a change fetches as many pages as are shown. Fetches run one at a time, so an answer
  never lands after one asked for later.
-->
<script lang="ts">
  import { CHANGES_PAGE, type Change } from "../lib/api";
  import { batches, batchText } from "../lib/changes";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";

  let { editor }: { editor: SiteEditor } = $props();

  let changes = $state<Change[]>([]);
  let more = $state(false);
  let problem = $state("");

  /** The fetch running or last run, which the next waits for. */
  let queue: Promise<void> = Promise.resolve();

  /** Run `fetch` once the fetches before it are done, and say why it failed if it did. */
  function load(fetch: () => Promise<void>): Promise<void> {
    queue = queue.then(async () => {
      try {
        await fetch();
        problem = "";
      } catch (failure) {
        problem = errorMessage(failure);
      }
    });
    return queue;
  }

  /**
   * Whether a change belongs to the site's first batch, which nothing is older than: its
   * creation, or the import that made it (every change of an import carries its summary).
   */
  const first = (change: Change) => (change.summary ?? null) !== null || (change.entity === "site" && change.action === "create");
  /** Whether there may be older changes than `page`'s: it is full, and does not reach the first batch. */
  const olderThan = (page: Change[]) => page.length === CHANGES_PAGE && !first(page.at(-1)!);

  /** Fetch the newest changes again, as many pages of them as are shown, and at least one. */
  async function newest(): Promise<void> {
    const pages = Math.max(1, Math.ceil(changes.length / CHANGES_PAGE));
    let fetched: Change[] = [];
    let page: Change[] = [];
    for (let count = 0; count < pages && (count === 0 || page.length === CHANGES_PAGE); count++) {
      page = await editor.api.changes(editor.id, fetched.at(-1)?.id);
      fetched = [...fetched, ...page];
    }
    changes = fetched;
    more = olderThan(page);
  }

  /** Fetch the page before the last change shown. */
  async function older(): Promise<void> {
    const page = await editor.api.changes(editor.id, changes.at(-1)!.id);
    changes = [...changes, ...page];
    more = olderThan(page);
  }

  // Fetched when shown, and again whenever the site is fetched.
  $effect(() => {
    void editor.site?.revision;
    void load(newest);
  });
</script>

<section class="card history" aria-labelledby="history-heading">
  <h2 id="history-heading">Change history</h2>
  {#if problem}<p role="alert" class="alert bad">{problem}</p>{/if}
  <ol class="list">
    {#each batches(changes) as batch (batch[0]!.batch)}
      <li class:undone={batch[0]!.undone}>
        <span class="what">
          <span>{batchText(batch, editor.site ?? undefined)}</span>
          <small>{batch[0]!.user_name ?? "Someone whose account is gone"}, {moment(batch[0]!.at)}</small>
        </span>
        {#if batch[0]!.undone}<span class="tag">Undone</span>{/if}
      </li>
    {/each}
  </ol>
  {#if more}<button type="button" class="secondary small" onclick={() => load(older)}>Show older changes</button>{/if}
</section>

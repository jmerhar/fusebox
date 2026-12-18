<!--
  The site's change history, newest first, fetched when it is opened and again after every
  change while it is open: each batch of changes one request made, with who made it and when,
  and whether it has been undone. Older batches come a page at a time, and fetching it again
  after a change fetches as many pages as are shown. Fetches run one at a time, so an answer
  never lands after one asked for later.
-->
<script lang="ts">
  import { CHANGES_PAGE, type Change } from "../lib/api";
  import { batches, describe, said } from "../lib/changes";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";

  let { editor }: { editor: SiteEditor } = $props();

  let open = $state(false);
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
    more = page.length === CHANGES_PAGE;
  }

  /** Fetch the page before the last change shown. */
  async function older(): Promise<void> {
    const page = await editor.api.changes(editor.id, changes.at(-1)!.id);
    changes = [...changes, ...page];
    more = page.length === CHANGES_PAGE;
  }

  // Fetched on opening, and again whenever the site is fetched while open.
  $effect(() => {
    void editor.site?.revision;
    if (open) void load(newest);
  });
</script>

<details class="card history" bind:open>
  <summary><h2>Change history</h2></summary>
  {#if problem}<p role="alert" class="alert bad">{problem}</p>{/if}
  <ol class="list">
    {#each batches(changes) as batch (batch[0]!.batch)}
      <li class:undone={batch[0]!.undone}>
        <span class="what">
          <span>{said(batch).map((change) => describe(change, editor.site ?? undefined)).join("; ")}</span>
          <small>{batch[0]!.user_name ?? "Someone whose account is gone"}, {moment(batch[0]!.at)}</small>
        </span>
        {#if batch[0]!.undone}<span class="tag">Undone</span>{/if}
      </li>
    {/each}
  </ol>
  {#if more}<button type="button" class="secondary small" onclick={() => load(older)}>Show older changes</button>{/if}
</details>

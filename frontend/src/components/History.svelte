<!--
  The site's change history, newest first, fetched when it is opened and again after every
  change while it is open: each batch of changes one request made, with who made it and when,
  and whether it has been undone. Older batches come a page at a time.
-->
<script lang="ts">
  import type { Change } from "../lib/api";
  import { batches, describe } from "../lib/changes";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { errorMessage } from "../lib/errors";
  import { moment } from "../lib/format";

  let { editor }: { editor: SiteEditor } = $props();

  /** How many changes a page holds, as the API pages them by default. */
  const PAGE = 50;

  let open = $state(false);
  let changes = $state<Change[]>([]);
  let more = $state(false);
  let problem = $state("");

  /** Fetch the newest page, or the page before the last change shown. */
  async function load(older = false): Promise<void> {
    try {
      const page = await editor.api.changes(editor.id, older ? changes.at(-1)!.id : undefined);
      changes = older ? [...changes, ...page] : page;
      more = page.length === PAGE;
      problem = "";
    } catch (failure) {
      problem = errorMessage(failure);
    }
  }

  // Fetched on opening, and again whenever the site's revision moves while open.
  $effect(() => {
    void editor.site?.revision;
    if (open) void load();
  });
</script>

<details class="card history" bind:open>
  <summary><h2>Change history</h2></summary>
  {#if problem}<p role="alert">{problem}</p>{/if}
  <ol class="list">
    {#each batches(changes) as batch (batch[0]!.batch)}
      <li class:undone={batch[0]!.undone}>
        <span class="what">
          <span>{batch.map(describe).join("; ")}</span>
          <small>{batch[0]!.user_name ?? "Someone whose account is gone"}, {moment(batch[0]!.at)}</small>
        </span>
        {#if batch[0]!.undone}<span class="tag">Undone</span>{/if}
      </li>
    {/each}
  </ol>
  {#if more}<button type="button" class="secondary small" onclick={() => load(true)}>Show older changes</button>{/if}
</details>

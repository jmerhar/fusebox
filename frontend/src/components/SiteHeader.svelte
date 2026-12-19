<!--
  The head of every page of a site: its name, and the tabs that go between its pages, the one shown
  marked current. `actions` go beside the name (the editor's undo). Hidden in print.
-->
<script lang="ts" module>
  /** The pages of a site, in the order of their tabs. */
  export type SiteTab = "panels" | "devices" | "equipment" | "stickers" | "map" | "diagram" | "settings";

  /** Each tab's words and the address it goes to under `#/sites/<id>`. */
  export const TABS: { tab: SiteTab; label: string; path: string }[] = [
    { tab: "panels", label: "Panels", path: "" },
    { tab: "devices", label: "Devices", path: "/devices" },
    { tab: "equipment", label: "Equipment", path: "/equipment" },
    { tab: "stickers", label: "Stickers", path: "/stickers" },
    { tab: "map", label: "Door map", path: "/map" },
    { tab: "diagram", label: "Diagram", path: "/diagram" },
    { tab: "settings", label: "Settings", path: "/settings" },
  ];
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  let { id, name, current, actions }: { id: number; name: string; current: SiteTab; actions?: Snippet } = $props();
</script>

<header class="site-header screen-only">
  <div class="site-head">
    <h1 tabindex="-1">{name}</h1>
    {@render actions?.()}
  </div>
  <nav aria-label="Site pages">
    <ul class="site-tabs">
      {#each TABS as { tab, label, path } (tab)}
        <li><a href="#/sites/{id}{path}" aria-current={tab === current ? "page" : undefined}>{label}</a></li>
      {/each}
    </ul>
  </nav>
</header>

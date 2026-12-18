<!--
  Which of the supply's phases arrives on each of the fed side's, for a feed wired with its
  phases crossed: three selects, one for each of the site's phases. Choosing a phase another
  already takes swaps the two, so the three always name each phase once.
-->
<script lang="ts">
  import { commit } from "../lib/commit";
  import { assign, supplied, type PhaseMap } from "../lib/phases";

  let {
    names,
    map,
    disabled = false,
    save,
  }: {
    names: readonly string[];
    map: PhaseMap;
    disabled?: boolean;
    /** Save the new map; answers undefined when it was refused, which puts the select back. */
    save: (map: PhaseMap) => Promise<unknown>;
  } = $props();
</script>

<fieldset class="phase-map">
  <legend>Phases from the supply {#if map}<span class="tag warn">Crossed</span>{/if}</legend>
  <div class="field-row">
    {#each names as own (own)}
      <label
        >{own} from
        <select value={supplied(map, own)} {disabled} onchange={(event) => commit(event.currentTarget, () => save(assign(map, names, own, event.currentTarget.value)), () => supplied(map, own))}>
          {#each names as theirs (theirs)}<option value={theirs}>{theirs}</option>{/each}
        </select>
      </label>
    {/each}
  </div>
</fieldset>

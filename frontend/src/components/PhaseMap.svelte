<!--
  Which of the supply's phases arrives on each of the fed side's, for a feed wired with its
  phases crossed: three selects, one for each of the site's phases. Choosing a phase another
  already takes swaps the two in the map as it stands when the change's turn comes, so the three
  always name each phase once, however quickly they change.
-->
<script lang="ts">
  import { commit } from "../lib/commit";
  import { assign, supplied, type PhaseMap } from "../lib/phases";

  let {
    names,
    map,
    save,
  }: {
    names: readonly string[];
    map: PhaseMap;
    /**
     * Save the new map, as a function of the map when the change's turn comes; answers undefined
     * when it was refused, which puts the select back.
     */
    save: (change: (current: PhaseMap) => PhaseMap) => Promise<{ supply_phase_map: PhaseMap } | undefined>;
  } = $props();

  /** Have the supply's phase `theirs` arrive on the fed side's `own`. */
  function choose(own: string, event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
    const theirs = event.currentTarget.value;
    return commit(
      event.currentTarget,
      () => save((current) => assign(current, names, own, theirs)),
      (stored) => supplied(stored ? stored.supply_phase_map : map, own),
    );
  }
</script>

<fieldset class="phase-map">
  <legend>Phases from the supply {#if map}<span class="tag warn">Crossed</span>{/if}</legend>
  <div class="field-row">
    {#each names as own (own)}
      <label
        >{own} from
        <select value={supplied(map, own)} onchange={(event) => choose(own, event)}>
          {#each names as theirs (theirs)}<option value={theirs}>{theirs}</option>{/each}
        </select>
      </label>
    {/each}
  </div>
</fieldset>

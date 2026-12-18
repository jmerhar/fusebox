<!--
  The selected device's fields, each saved the moment it changes; its place on the rails, moved
  a module at a time, made narrower or wider, or moved to another row; and its supply, with the
  phase map of a crossed feed. The API refuses an overlap, a device past the rail's end or a
  supply that would feed itself, and the page says so.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import type { Device, DeviceIn } from "../lib/api";
  import { RESIDUAL_KINDS } from "../lib/bodies";
  import { commit, commitChecked } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";
  import { DEVICE_KINDS } from "../lib/words";
  import PhaseMap from "./PhaseMap.svelte";
  import SupplySelect from "./SupplySelect.svelte";

  let { editor, device }: { editor: SiteEditor; device: Device } = $props();

  const site = $derived(editor.site!);
  const place = $derived(editor.row(device.row_id)!);
  const end = $derived(device.position + device.span >= place.row.modules);
  /** Every row of the site, for moving the device to another. */
  const rows = $derived(site.panels.flatMap((panel) => panel.rows.map((row, index) => ({ row, name: `${panel.name}, row ${index + 1}` }))));

  type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  type Change = Event & { currentTarget: Field };

  /**
   * Save `changes` from the control that changed, which then shows `field` of the device as
   * stored: as the API answered, or as the site holds it if refused.
   */
  function save(event: Change, changes: Partial<DeviceIn>, field: (stored: Device) => unknown): Promise<void> {
    return commit(event.currentTarget, () => editor.saveDevice(device, changes), (stored = held()) => String(field(stored) ?? ""));
  }

  /**
   * The device as the site holds it, or as this form last showed it once it is gone (deleted
   * elsewhere), while the form is on its way out; the inspector makes a form for each device.
   */
  let shown = untrack(() => device);
  $effect.pre(() => {
    if (device) shown = device;
  });
  const held = () => editor.device(shown.id) ?? shown;

  /** A field's text, or null when it is blank. */
  const orNull = (event: Change) => event.currentTarget.value || null;

  /** A number field's value, or null when it is blank. */
  const numberOrNull = (event: Change) => (event.currentTarget.value === "" ? null : Number(event.currentTarget.value));

  /** Move or resize the device from where it is when the change's turn comes, unless `off`. */
  function reposition(off: boolean, change: (current: Device) => Partial<DeviceIn>): void {
    if (!off) void editor.saveDevice(device, change);
  }

  /** Delete the device, unless a change is on its way. */
  function remove(): void {
    if (!editor.busy) void editor.removeDevice(device);
  }

  const residual = $derived(RESIDUAL_KINDS.includes(device.kind));
</script>

<!--
  The buttons are marked unavailable rather than disabled, so one keeps the keyboard's focus while
  its own change runs or after it reaches the rail's end; a press while marked does nothing.
-->
{#snippet action(label: string, off: boolean, change: (current: Device) => Partial<DeviceIn>)}
  <button type="button" class="secondary small" aria-disabled={off} onclick={() => reposition(off, change)}>{label}</button>
{/snippet}

<fieldset class="placement">
  <legend>Move or resize</legend>
  <div class="actions">
    {@render action("Move left", editor.busy || device.position === 0, (now) => ({ position: now.position - 1 }))}
    {@render action("Move right", editor.busy || end, (now) => ({ position: now.position + 1 }))}
    {@render action("Narrower", editor.busy || device.span === 1, (now) => ({ span: now.span - 1 }))}
    {@render action("Wider", editor.busy || end, (now) => ({ span: now.span + 1 }))}
  </div>
  <div class="field-row">
    <label class="grow"
      >Row
      <select value={device.row_id} onchange={(event) => save(event, { row_id: Number(event.currentTarget.value) }, (stored) => stored.row_id)}>
        {#each rows as { row, name } (row.id)}<option value={row.id}>{name}</option>{/each}
      </select>
    </label>
    <label
      >First module
      <input
        type="number"
        min="1"
        max={place.row.modules - device.span + 1}
        value={device.position + 1}
        onchange={(event) => save(event, { position: Number(event.currentTarget.value) - 1 }, (stored) => stored.position + 1)}
      />
    </label>
    <label
      >Modules wide
      <input
        type="number"
        min="1"
        max={place.row.modules}
        value={device.span}
        onchange={(event) => save(event, { span: Number(event.currentTarget.value) }, (stored) => stored.span)}
      />
    </label>
  </div>
</fieldset>

<fieldset>
  <legend>Supply</legend>
  <label
    >Fed from
    <SupplySelect
      {editor}
      record={device}
      self={{ kind: "device", id: device.id }}
      label="Fed from"
      save={(change) => editor.saveDevice(device, change)}
    />
  </label>
  {#if device.supply_device_id !== null || device.supply_node_id !== null}
    <PhaseMap
      names={site.phase_names}
      map={device.supply_phase_map}
      save={(change) => editor.saveDevice(device, (now) => ({ supply_phase_map: change(now.supply_phase_map) }))}
    />
  {/if}
</fieldset>

<label
  >Kind
  <select value={device.kind} onchange={(event) => save(event, { kind: event.currentTarget.value as Device["kind"] }, (stored) => stored.kind)}>
    {#each Object.entries(DEVICE_KINDS) as [kind, word] (kind)}<option value={kind}>{word}</option>{/each}
  </select>
</label>
<div class="field-row">
  <label class="grow"
    >Label
    <input
      value={device.label ?? ""}
      placeholder={device.number ?? ""}
      maxlength={LIMITS.device.label}
      aria-describedby="label-hint"
      onchange={(event) => save(event, { label: orNull(event) }, (stored) => stored.label)}
    />
  </label>
  <label class="grow"
    >Rating
    <input value={device.rating} maxlength={LIMITS.device.rating} onchange={(event) => save(event, { rating: event.currentTarget.value }, (stored) => stored.rating)} />
  </label>
</div>
<small id="label-hint">Left blank, the label shows the number its cupboard gives it.</small>
<label
  >Name
  <input value={device.name} maxlength={LIMITS.device.name} onchange={(event) => save(event, { name: event.currentTarget.value }, (stored) => stored.name)} />
</label>
<label
  >Details
  <textarea rows="2" value={device.details} maxlength={LIMITS.device.details} onchange={(event) => save(event, { details: event.currentTarget.value }, (stored) => stored.details)}
  ></textarea>
</label>
<div class="field-row">
  <label
    >Poles
    <select value={device.poles} onchange={(event) => save(event, { poles: Number(event.currentTarget.value) }, (stored) => stored.poles)}>
      {#each [1, 2, 3, 4] as poles (poles)}<option value={poles}>{poles}</option>{/each}
    </select>
  </label>
  <label class="grow"
    >Phase
    <select value={device.phase ?? ""} onchange={(event) => save(event, { phase: orNull(event) }, (stored) => stored.phase)}>
      <option value="">From its supply</option>
      {#each [...site.phase_names, "3-phase"] as phase (phase)}<option value={phase}>{phase}</option>{/each}
    </select>
  </label>
</div>
<label
  >Make and model
  <input value={device.make_model} maxlength={LIMITS.device.makeModel} onchange={(event) => save(event, { make_model: event.currentTarget.value }, (stored) => stored.make_model)} />
</label>
{#if residual}
  <div class="field-row">
    <label
      >Sensitivity (mA)
      <input
        type="number"
        min="1"
        max={LIMITS.device.sensitivity}
        value={device.sensitivity_ma ?? ""}
        onchange={(event) => save(event, { sensitivity_ma: numberOrNull(event) }, (stored) => stored.sensitivity_ma)}
      />
    </label>
    <label
      >RCD type
      <select value={device.rcd_type ?? ""} onchange={(event) => save(event, { rcd_type: orNull(event) as Device["rcd_type"] }, (stored) => stored.rcd_type)}>
        <option value="">Not known</option>
        {#each ["AC", "A", "F", "B"] as type (type)}<option value={type}>{type}</option>{/each}
      </select>
    </label>
  </div>
  <div class="field-row">
    <label
      ><input
        type="checkbox"
        checked={device.colour === null}
        onchange={(event) =>
          commitChecked(
            event.currentTarget,
            () => {
              const palette = event.currentTarget.checked;
              return editor.saveDevice(device, (now) => ({ colour: palette ? null : (now.group_colour ?? "#888888") }));
            },
            (stored = held()) => stored.colour === null,
          )}
      /> The palette's colour</label
    >
    <label
      >Colour
      <input
        type="color"
        value={device.colour ?? device.group_colour ?? "#888888"}
        disabled={device.colour === null}
        onchange={(event) => save(event, { colour: event.currentTarget.value }, (stored) => stored.colour)}
      />
    </label>
  </div>
{/if}
{#if device.kind === "spd"}
  <div class="field-row">
    <label
      >Type
      <select value={device.spd_type ?? ""} onchange={(event) => save(event, { spd_type: orNull(event) as Device["spd_type"] }, (stored) => stored.spd_type)}>
        <option value="">Not known</option>
        {#each ["1", "2", "1+2", "3"] as type (type)}<option value={type}>Type {type}</option>{/each}
      </select>
    </label>
    <label
      >Configuration
      <select value={device.spd_config ?? ""} onchange={(event) => save(event, { spd_config: orNull(event) as Device["spd_config"] }, (stored) => stored.spd_config)}>
        <option value="">Not known</option>
        {#each ["1+1", "3+1", "4+0"] as config (config)}<option value={config}>{config}</option>{/each}
      </select>
    </label>
  </div>
  <label
    ><input
      type="checkbox"
      checked={device.spd_signalling}
      onchange={(event) =>
        commitChecked(event.currentTarget, () => editor.saveDevice(device, { spd_signalling: event.currentTarget.checked }), (stored = held()) => stored.spd_signalling)}
    /> A remote signalling contact</label
  >
{/if}
<button type="button" class="danger" aria-disabled={editor.busy} onclick={remove}>Delete the device</button>

<!--
  What is selected, in detail and to edit: a device with the values the API derives for it (what
  protects it, its phases, what it protects) and its fields, a row, a panel, or a free module to
  add a device at. Each form is kept while the same thing stays selected, so a field keeps its
  focus when the site is fetched again after a change.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import type { Device } from "../lib/api";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { deviceCupboard, protectsText, siteTitle } from "../lib/labels";
  import { DEVICE_KINDS, NODE_KINDS, deviceTitle, nodeTitle } from "../lib/words";
  import DeviceForm from "./DeviceForm.svelte";
  import NodeForm from "./NodeForm.svelte";
  import CupboardForm from "./CupboardForm.svelte";
  import PanelForm from "./PanelForm.svelte";
  import RowForm from "./RowForm.svelte";
  import SlotForm from "./SlotForm.svelte";

  let { editor }: { editor: SiteEditor } = $props();

  const selection = $derived(editor.selection);
  const device = $derived(selection?.kind === "device" ? editor.device(selection.id) : undefined);
  const row = $derived(
    selection?.kind === "row" ? editor.row(selection.id) : selection?.kind === "slot" ? editor.row(selection.rowId) : undefined,
  );
  const panel = $derived(selection?.kind === "panel" ? editor.panel(selection.id) : undefined);
  const node = $derived(selection?.kind === "node" ? editor.node(selection.id) : undefined);
  const cupboard = $derived(selection?.kind === "cupboard" ? editor.cupboard(selection.id) : undefined);

  let aside = $state<HTMLElement>();
  /** The editor's hand-offs already acted on: those before it was shown, on another tab, count as done. */
  let handed = untrack(() => editor.handoffs);

  // Selecting something, from the drawing, the table or here, brings it into view and puts the
  // focus on its heading (or its form's first field), so the keyboard goes on from there; an
  // addition or removal, which takes away the control that had the focus, does the same instead
  // of letting the focus fall to the top of the page.
  $effect(() => {
    if (editor.handoffs > handed && aside) {
      handed = editor.handoffs;
      const field = editor.focusInto === "form" ? aside.querySelector<HTMLElement>("form select, form input") : null;
      (field ?? aside.querySelector<HTMLElement>("h2") ?? aside).focus({ preventScroll: true });
      aside.scrollTop = 0;
      // Brought into view below the app bar and any message held in view above the page.
      const held = [...document.querySelectorAll<HTMLElement>(".editor-alert")].reduce((sum, alert) => sum + alert.offsetHeight, 0);
      aside.style.scrollMarginTop = `calc(4.5rem + ${held}px)`;
      aside.scrollIntoView({ block: "nearest" });
    }
  });

  /**
   * Hand the keyboard's focus back to the drawing on Escape: to what is selected there, else its
   * first part. A select takes Escape for itself while it is open, so this sees it only after.
   */
  function back(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !aside?.contains(event.target as Node)) return;
    const drawing = document.querySelector(".drawing");
    const target = drawing?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? drawing?.querySelector<HTMLElement>("button");
    if (!target) return;
    event.preventDefault();
    target.focus();
  }

  /** Where a device sits: its panel, row and modules. */
  function place(device: Device): string {
    const where = editor.row(device.row_id)!;
    const modules =
      device.span === 1 ? `module ${device.position + 1}` : `modules ${device.position + 1}–${device.position + device.span}`;
    return `${where.panel.name}, row ${where.index + 1}, ${modules}`;
  }

  /** What protects a device or node, in words. */
  function protectedBy(record: { id: number; protecting_device_id: number | null }, kind: "device" | "node"): string {
    if (record.protecting_device_id === null) return "No RCD";
    if (kind === "device" && record.protecting_device_id === record.id) return "Itself";
    const own = kind === "device" ? editor.device(record.id) : undefined;
    const home = own && deviceCupboard(editor.site!, own);
    return siteTitle(editor.site!, editor.device(record.protecting_device_id)!, home);
  }

  /** The labels of what an RCD or RCBO protects, panel by panel. */
  const protects = (device: Device) => protectsText(editor.site!, device);
</script>

<svelte:window onkeydown={back} />

<aside class="inspector card" aria-label="Selected" tabindex="-1" bind:this={aside}>
  {#if device}
    <h2 tabindex="-1">{deviceTitle(device)}</h2>
    <dl class="facts">
      <dt>Kind</dt>
      <dd>{DEVICE_KINDS[device.kind]}</dd>
      <dt>Place</dt>
      <dd>{place(device)}</dd>
      <dt>Protected by</dt>
      <dd>
        <span class="swatch" style:background={device.group_colour ?? "transparent"} aria-hidden="true"></span>
        {protectedBy(device, "device")}
      </dd>
      {#if device.protects.length > 0}
        <dt>Protects</dt>
        <dd>{protects(device)}</dd>
      {/if}
      <dt>Phase</dt>
      <dd>{device.printed_phase ?? "Not known"}{#if device.site_phase && device.site_phase !== device.printed_phase}, {device.site_phase} in the site's terms{/if}</dd>
    </dl>
    {#if device.backed_up || device.second_source}
      <p class="chips">
        {#if device.backed_up}<span class="tag accent">Backed up</span>{/if}
        {#if device.second_source}<span class="tag warn">Second power source</span>{/if}
      </p>
    {/if}
    {#key device.id}<DeviceForm {editor} {device} />{/key}
  {:else if selection?.kind === "slot" && row}
    <h2 tabindex="-1">Free module {selection.position + 1}</h2>
    <p class="muted">On row {row.index + 1} of {row.panel.name}.</p>
    {#key `${selection.rowId}:${selection.position}`}<SlotForm {editor} place={row} position={selection.position} />{/key}
  {:else if row}
    <h2 tabindex="-1">Row {row.index + 1} of {row.panel.name}</h2>
    {#key row.row.id}<RowForm {editor} place={row} />{/key}
  {:else if panel}
    <h2 tabindex="-1">Panel {panel.name}</h2>
    {#key panel.id}<PanelForm {editor} {panel} />{/key}
  {:else if cupboard}
    <h2 tabindex="-1">Cupboard {cupboard.name}</h2>
    {#if cupboard.needs_warning}<p><span class="tag warn">Second power source</span></p>{/if}
    {#key cupboard.id}<CupboardForm {editor} {cupboard} />{/key}
  {:else if node}
    <h2 tabindex="-1">{nodeTitle(node)}</h2>
    <dl class="facts">
      <dt>Kind</dt>
      <dd>{NODE_KINDS[node.kind]}</dd>
      <dt>Protected by</dt>
      <dd>
        <span class="swatch" style:background={node.group_colour ?? "transparent"} aria-hidden="true"></span>
        {protectedBy(node, "node")}
      </dd>
    </dl>
    {#if node.backed_up || node.second_source}
      <p class="chips">
        {#if node.backed_up}<span class="tag accent">Backed up</span>{/if}
        {#if node.second_source}<span class="tag warn">Second power source</span>{/if}
      </p>
    {/if}
    {#key node.id}<NodeForm {editor} {node} />{/key}
  {:else if editor.site?.panels.length === 0}
    <p class="muted">Start with a panel: on the Panels tab, name it under New panel and add it.</p>
  {:else}
    <p class="muted">Select a label, a row, a panel or a free module in the drawing, a device in the list, or supply equipment, to see it here.</p>
  {/if}
</aside>

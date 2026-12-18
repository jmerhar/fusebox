# Plan

Fusebox is a self-hosted app for documenting an electrical installation's distribution boards
(fuse boxes, consumer units, a Dutch *meterkast*) and printing what goes on them: a sticker strip
under every rail, colour-banded by the residual-current device (RCD) that protects each circuit,
and a one-page circuit map for the inside of the door.

It grows out of a single-page prototype that did this for one house. The prototype proved the
printing: labels drawn in millimetres, split across sticker sheets at device boundaries, with a
plain-paper test print to check the scale before using a sticker sheet. Its weak points are what
this app is for: one installation's layout written into the page, two fixed panels, "protected
by" as free text, and data kept in a file and the browser's storage.

## The model

- **Site:** one installation. Its phase names (L1–L3 by default, any three names allowed), its
  default sticker template, the label colour for each RCD group, and its display settings.
- **Panel:** a board in the site, in order. Its module width in millimetres (17.5 by default),
  and, when another panel feeds it, the device it is fed from and a **phase map**: which of the
  feeding panel's phases arrives on each of its own. A sub-panel wired with two phases crossed is
  then described as it is, and every circuit's phase is worked out in the site's terms.
- **Row:** a DIN rail in a panel, in order: its number of modules and the height of the label
  zone under it.
- **Device:** something on a row, at a module position, so many modules wide. A kind (breaker,
  RCD, RCBO, surge protector, isolator, meter, terminal block, blank), poles, a rating, make and
  model, a label (the short number or code printed on the sticker), a name, details, and:
  - **protected by:** a link to the RCD or RCBO upstream, not text. It gives the colour band, the
    "protects 1–4" line on an RCD, and what an RCD's trip switches off;
  - **phase:** the busbar phase it sits on, as printed in its panel; the site phase follows from
    the panel's phase map.
- **Surge protector (SPD):** a device that protects no circuit downstream and is wired in
  parallel, so it takes no part in the protection links. Its type (1, 2, 1+2 or 3), configuration
  (1+1, 3+1 or 4+0) and whether it has a remote signalling contact are recorded; its sticker and
  the door map say how to read its status window and that a red window means a cartridge to
  replace.
- **Supply equipment and connections:** what sits outside the panels but carries power to or
  between them, as nodes: the grid connection and its meter, a main switch, a backup unit, an
  inverter, microinverters, a battery, a sub-panel's feed cable. Each connection between two
  nodes, devices or panels records its conductors (3-phase, single-phase), the switch or
  breaker it runs through, and which terminals it lands on, so the whole path from the meter to
  every circuit is described, not only the panels.
- **Power sources and backup outputs:** what generates or stores (solar on an inverter or
  microinverters, a battery, a generator) and the device it feeds in through, and which panels a
  backup unit's backup output feeds. Every panel with a second power source behind it gets the
  warning sticker and a line on the door map without being told.
- **Numbering:** each panel numbers its circuits (breakers and RCBOs) on its own, either in
  order along its rails or by module position, which is how many enclosures and installers'
  tables number them. RCDs are numbered apart (RCD 1, 2…), and switches, meters and surge
  protectors are named rather than numbered. A device's label can always be typed by hand, and
  the door map names the panel with the number ("Studio 12").
- **Sticker template:** a sheet size and its grid of labels. Avery L7168 (A4, two labels of
  199.6 × 143.5 mm) to start, and any other sheet entered by its dimensions.

Every change is recorded, so an edit can be undone and the history of a board is kept.

## The wiring diagram

A complete single-line diagram of the site, generated from the model rather than drawn: the
grid connection and meter, the main switch, any backup unit with its grid and load sides, the
inverters and other sources, every panel with its RCDs, the circuits behind each RCD, and feeds
between panels. Each circuit shows its label, name, rating and phase; each RCD and RCBO its
rating and sensitivity; sources and backed-up sections are marked, and so are the points that
stay live when a switch is off. It is shown in the interface, where selecting an element edits
it, and printed on A4 or A3 for the door or for an electrician. Because it comes from the same
model as the labels, the diagram and the stickers cannot disagree.

## The interface

- A site's panels drawn to scale, with their devices and labels; selecting one edits it.
- A table of every circuit across the site, for editing names, details and protection in bulk.
- Rows and devices edited in place: add, remove, resize, move along the rail.
- Printing: choose a template and the rows to print, see the sheets, then print the stickers,
  the plain-paper test print or the door map from the browser's print view at 100%. Each piece is
  captioned with where it goes; a printer nudge corrects a printer's offset.
- Import and export of a site as JSON, and import of the prototype's data file.

Printing stays in the browser, as in the prototype: the text-fitting relies on the browser's
layout, and a print view with `@page { size: A4; margin: 0 }` prints at exact size. A PDF made on
the server can follow if browser printing proves unreliable.

## Building it

From the [jigkit](https://github.com/jmerhar/jigkit) template, like the author's other apps: a
FastAPI backend over SQLite that serves a Svelte 5 interface, in one container.

- English only: the template's translations and language switching are removed.
- Logins with first-run setup, passkeys and revocable sessions, as the template makes them, with
  no roles: everyone who can log in can do everything.
- Migrations with Alembic, tests at full coverage, the API's schema committed and the
  interface's types generated from it.
- [devtools](https://github.com/jmerhar/devtools) for CI, lint, coverage and Dependabot; the
  image is published to `ghcr.io/jmerhar/fusebox`.
- The template's sample table and notifications removed, unless notifications find a use.
- GPL-3.0-or-later, like the author's other self-hosted apps.
- Tests use made-up installations; no real one enters the repository.

## Milestones

1. **Scaffold.** Render the template, remove what fusebox does not use, CI green, the image
   published.
2. **Model and API.** Sites, panels, rows, devices, templates, the change history; protection
   links and phase maps validated; the derived values (colour group, site phase, what an RCD
   protects) computed in one place and tested.
3. **Editor.** The scaled panel view and the circuit table, editing rows and devices.
4. **Printing.** Sticker sheets, the test print and the door map, with the prototype's layout and
   text fitting carried over; templates.
5. **Wiring diagram.** Supply equipment and connections in the model, and the single-line
   diagram generated from it, on screen and printed.
6. **Import.** The prototype's data file and JSON export/import; feeds between panels.
7. **First deployment.** On the author's home server, with a real installation imported and
   printed.

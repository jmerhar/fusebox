# Plan

Fusebox is a self-hosted app for documenting an electrical installation's distribution boards
(fuse boxes, consumer units, a Dutch *meterkast*) and printing what goes on them: a sticker strip
under every rail, colour-banded by the residual-current device (RCD) that protects each circuit,
a warning sticker on every board with a second power source behind it, a door map for the inside
of the door, and a single-line wiring diagram of the whole installation.

It grows out of the author's earlier single-page label maker, which did this for one house. That
page proved the printing: labels drawn in millimetres, split across sticker sheets at device
boundaries, with a plain-paper test print to check the scale before using a sticker sheet. Its
weak points are what this app is for: one installation's layout written into the page, two fixed
panels, "protected by" as free text, and data kept in a file (`data.js`) and the browser's
storage.

## The model

- **Site:** one installation. Its phase names (L1–L3 by default; any three names of up to 20
  characters that differ in more than case, none of them "3-phase"), its default sticker
  template, its display settings and its printer nudge.
- **Cupboard:** the panels behind one door (a meter cupboard holding two enclosures side by
  side), in order, numbered together, with one door map, and the warning stickers it carries,
  each a title and a text its owner writes (one per language, say), printed when ticked.
- **Panel:** a board in a cupboard, in order: its module width in millimetres (17.5 by
  default) and how it numbers its circuits.
- **Row:** a DIN rail in a panel, in order: its number of modules, the height of the label zone
  under it, and whether it is printed.
- **Device:** something on a row, at a module position, so many modules wide. A kind (breaker,
  RCD, RCBO, surge protector, isolator, meter, terminal block or other), poles, a rating, make
  and model, a label (the short number or code printed on the sticker), a name, details, for an
  RCD or RCBO its sensitivity, its type and the label colour of the group it heads when it is
  not to take the palette's, and:
  - **supply:** the device or supply node it is fed from, and, where a feed crosses phases, a
    **phase map** saying which of the feeding side's phases arrives on each of its own. A device's
    physical place and its supply are independent: a main switch can sit in one panel and feed a
    backup unit that feeds every other panel;
  - **phase:** the busbar phase it sits on, as printed in its panel: a site phase for a device
    of one or two poles, "3-phase" for one of three or four. A single-phase device fed from a
    single-phase one is on that one's phase, through the feed's phase map.

  The supply links form one graph, and everything else follows from it: the RCD or RCBO that
  protects a circuit (its colour band, the "protects 1–4" line on an RCD, what an RCD's trip
  switches off), each circuit's phase in the site's terms through any crossed feed, and what is
  backed up or has a second power source behind it.
- **Surge protector (SPD):** a device wired in parallel that protects no circuit downstream, so
  it takes no part in protection and nothing is fed from it. Its type (1, 2, 1+2 or 3),
  configuration (1+1, 3+1 or 4+0) and whether it has a remote signalling contact are recorded;
  the door map says how to read its status window and that a red window means a cartridge to
  replace.
- **Supply nodes:** what sits outside the panels but carries power to or between them: the grid
  connection, its meter, a switch, a backup unit, an inverter, microinverters, a battery, a
  generator, or other equipment. They take part in the supply graph like devices, so the whole
  path from the grid to every circuit is described, not only the panels.
- **Power sources and backup units:** nodes that generate or store (an inverter,
  microinverters, a battery, a generator) are connected into the graph where they feed in, and
  everything downstream of a backup unit is backed up. A source also feeds back towards the
  grid through everything between its connection point and the grid connection, backup units
  included, so that path has a second power source behind it: switching off a board on it does
  not make the board dead. Every cupboard with something on that path needs a warning sticker,
  which the print view points out until it has one (NEN 1010 and IEC 60364-7-712 want it at the
  origin and at every board on the way). A board a backup unit supplies is backed up but needs no
  warning, since its own feed isolates it from the grid and the source alike.
- **Numbering:** every breaker, RCBO and RCD in one cupboard has a number of its own, so the door
  map on that cupboard's door names each one unambiguously. Circuits (breakers and RCBOs) count
  on across the cupboard's panels in order, each panel either in order along its rails or by
  module position (which is how many enclosures and installers' tables number them), starting
  after the highest number the cupboard gave before it; RCDs count on the same way (RCD 1,
  RCD 2…), and every other kind goes by its name. Numbers repeat in other cupboards. A device's
  label can always be typed by hand, and the editor warns when two devices of one cupboard
  show the same one. Wherever a label could mean devices of more than one cupboard, it follows
  the cupboard's name ("Studio · 12").
- **Sticker template:** a sheet size and its grid of labels. Avery L7168 (A4, two labels of
  199.6 × 143.5 mm) to start, and any other sheet entered by its dimensions. A site made or
  imported without one takes the first template (the lowest id, Avery L7168 while it exists).

Every change is recorded, so an edit can be undone and the history of a board is kept.

## The wiring diagram

A complete single-line diagram of the site, generated from the model rather than drawn: the
grid connection and meter, the main switch, any backup unit with its grid and load sides, the
inverters and other sources, every panel with its RCDs, the circuits behind each RCD, and feeds
between panels. Each circuit shows its label, name, rating and phase; each RCD and RCBO its
rating and sensitivity. What a backup unit supplies is shaded, and what has a second power
source behind it is marked, with a warning on every page of a site with a power source that
parts of it can be live with the grid switched off. It is shown in the interface, where
selecting an element opens it in the editor, and printed on A4, A3 or Letter for the door or for
an electrician. Because it comes from the same model as the labels, the diagram and the stickers
cannot disagree.

## The interface

- A site's panels drawn to scale, with their devices and labels; selecting one edits it.
- A table of every circuit across the site, for editing names, details, supplies and phases in
  bulk.
- Rows and devices edited in place: add, remove, resize, move along the rail.
- Printing: choose a template and the rows to print, see the sheets, then print the stickers,
  the plain-paper test print or a cupboard's door map from the browser's print view at 100%.
  Each piece is captioned with where it goes; a printer nudge corrects a printer's offset.
  Sticker templates are added, changed and deleted there too.
- Import and export of a site as JSON, and import of the earlier label maker's `data.js`.

Printing stays in the browser, as in the earlier label maker: the text fitting relies on the
browser's layout, and the print view sets `@page` to the size of the sheet shown (without
margins for the sticker sheets and the test print, with its own for the door map), so it prints
at exact size. A PDF made on the server can follow if browser printing proves unreliable.

## Building it

From the [jigkit](https://github.com/jmerhar/jigkit) template, like the author's other apps: a
FastAPI backend over SQLite that serves a Svelte 5 interface, in one container.

- English only: the template's translations and language switching are removed.
- One account, made at first run, with passkeys, and sessions that the Account page lists and
  logs out; no roles or further users.
- Migrations with Alembic, tests with coverage gates, the API's schema committed and the
  interface's types generated from it.
- [devtools](https://github.com/jmerhar/devtools) for CI, lint, coverage and Dependabot; the
  image is published to `ghcr.io/jmerhar/fusebox`.
- The template's sample table and notifications removed.
- GPL-3.0-or-later, like the author's other self-hosted apps.
- Tests use made-up installations; no real one enters the repository.

## Milestones

1. **Scaffold** (done). Render the template, remove what fusebox does not use, CI green, the
   image published.
2. **Model and API** (done). Sites, panels, rows, devices, supply nodes, templates, the change
   history; supply links and phase maps validated; the derived values (protecting device, colour
   group, site phase, what an RCD protects, backed up, second source, numbering) computed in one
   place and tested.
3. **Editor** (done). The scaled panel view and the circuit table, editing rows and devices.
4. **Printing** (done). Sticker sheets, the test print, warning stickers and the door map, with
   the earlier label maker's layout and text fitting carried over; templates.
5. **Wiring diagram** (done). The single-line diagram generated from the supply graph, on screen
   and printed.
6. **Import** (done). The earlier label maker's `data.js`, and JSON export and import of a whole
   site.
7. **First deployment** (not yet). On the author's home server, with a real installation
   imported and printed.

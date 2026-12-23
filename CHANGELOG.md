# Changelog

## Unreleased

### Added

- **Redo**: the editor brings back the change undone last, named on its button beside Undo, until
  something else is changed. `GET /sites/{id}/redo` answers what it would bring back and `POST
  /sites/{id}/redo` brings it back; upgrading adds an undo mark to the change history.

### Fixed

- **The change history no longer offers older changes past the site's first batch**, which an
  import of more than a page of changes made it do, though there was nothing older to show.

- **A board a backup unit supplies no longer gets the second-power-source warning** or the
  lightning mark: its own main switch, or the feed upstream of it, isolates it from the grid and
  the source alike, so it is shown as backed up only. The warning and the mark follow a power
  source's path back to the grid: the source, the point it connects into and everything upstream
  of that, through any backup unit, such as a meter cupboard whose main switch feeds the backup
  unit. "The backup unit keeps it live" is said only of a board on that path upstream of a
  backup unit.

### Changed

- **An electric look**: cool neutrals with an electric-blue accent in place of the green, a live
  wire from blue to amber under the app bar, an amber bolt beside the name, and a new icon, an
  amber lightning bolt on near-black.
- **Cupboards are records of their own:** a site holds cupboards, in order, and each holds its
  panels, in order. A cupboard is renamed, moved and deleted (once empty) from the drawing,
  where it is selected by its name, and a panel moves to another cupboard from its inspector. A
  panel added without one gets a cupboard of its own, named after it. Upgrading turns the
  cupboard names panels had into cupboards.
- **Warning stickers are each cupboard's own:** the print view lists, for each cupboard that
  needs a warning, its stickers, each with a title and a text written by its owner (one per
  language, say), added, changed and deleted there, and each ticked to print or not like a
  row. A cupboard that needs a warning and has none is pointed out; a new sticker starts with a
  sentence saying what the warning means for it. The site's isolation instructions are gone,
  and the door map no longer repeats the warning.
- **The editor marks a cupboard that needs a warning** at its name in the drawing instead of a
  banner over it.
- **What labels show** (details, rating, phase) is set in the print view, where unticking the
  details prints labels with their names only; the door map's panels and legend can each be left
  out there.
- **Exported documents are format version 2:** cupboards, with their stickers, hold their
  panels. Documents of version 1 are refused.
- **A site's pages are the app's navigation:** Panels, Devices, Equipment, Stickers, Door map,
  Diagram and Settings, in the bar at the top (the tab bar on a phone), in place of the "Sites"
  page, the links above the editor and the print view's own choice of what to show. Where there
  is more than one site, a menu named after the one shown goes to another or to the list; the
  brand always goes to the list. The test print is a tickbox on the Stickers tab. The selection
  is kept from tab to tab. The devices list takes the page's width, and a device's number opens
  it in the drawing; selecting a piece of equipment no longer scrolls the page up to the drawing.
  The site settings and the change history are open on the Settings tab.
- **Undo floats at the foot of the window, naming the change it reverts,** beside what the last
  change did, and shows only while there is something to undo. `GET /sites/{id}/undo` answers
  that change.
- **Warning stickers are set larger and less tightly**, with room around the words, growing
  taller on the label as their words ask.
- **Switches, meters, surge protectors and terminal blocks get a short code** in place of their
  name on their label, a letter for their kind and a number counted within the cupboard (Q1,
  P1, F1, X1, as IEC 81346 designates them), so every label is short and the name can go
  beside it.
- **A label's band holds its label alone**, without the protecting RCD that wide labels added
  ("14 RCD 4", "own RCD"); the band's colour and the door map's legend say which RCD it is.
- **An RCD's "Protected by" says "Heads its group"** in the devices list and the inspector.
- **The door map's drawing shows each device by its label alone**, in rows only as tall as the
  coloured band, and its table names every device; an RCD without a name of its own is named
  there by what it protects.
- **The door map prints every cupboard's map by default**, each on its own page; one cupboard's
  is chosen from the list, which offers all cupboards first.
- **The devices list is grouped by cupboard**, and a label is named with its cupboard only where
  it is read from another cupboard (a supply or an RCD there, a supply select's choices), so a
  cupboard's own numbers are never prefixed. The history and the supply equipment, which belong
  to no cupboard, name every label's cupboard once more than one cupboard has devices.

## 0.1.0 — 2026-12-19

### Added

- **One account**, made at the first run, which logs in with a password or a passkey. Passkeys
  are offered only where a browser allows them: over HTTPS or at `localhost`, at a host name
  rather than an IP address. The Account page changes the account's name, password and
  passkeys, and the theme on this browser, and lists the browsers logged in, each of which can
  be logged out. A login lasts 90 days from its last use. Failed logins are limited per client
  address. When a session ends while the app is open, the login form appears and leads back to
  the same page.
- **Sites:** a page listing the sites, where a site is added, renamed, deleted, exported or
  imported, saying what each action did. Unknown addresses and missing sites get a page saying
  so, and every page has its own browser title.
- **The model of an installation:** sites with their panels, rows, devices and supply equipment
  (grid connection, meter, switch, backup unit, inverter, microinverters, battery, generator).
  A device's place on its rail is kept apart from what it is fed from, and from those supply
  links the app works out which RCD or RCBO protects each circuit and its label colour, each
  circuit's phase in the grid connection's terms through feeds wired with crossed phases, what
  is backed up, what has a second power source behind it, and the numbering. A power source
  marks as having a second source behind it what it feeds, its path back to the grid
  connection (not the connection itself), and everything a backup unit on that path supplies,
  which the unit keeps live from the source with the grid side off.
- **Cupboards:** panels given the same cupboard name (a meter cupboard holding two enclosures)
  number their circuits and RCDs in one run, each panel's numbering starting after the highest
  number before it, so every number in a cupboard is its own; a panel in no named cupboard
  numbers on its own. Each cupboard gets a door map of its own, and the editor and the print
  view warn of a label two devices of one cupboard show.
- **The rules a site keeps**, each refused with a sentence saying what is wrong: no device
  overlaps another or leaves its row; supply links form no loop and stay within the site; a
  device's phase suits its poles ("3-phase" for three or four, a single phase for one or two)
  and, for a single-phase device fed from one, matches its supply's; nothing is fed from a
  surge protector; and a site holds at most 2000 devices, 200 pieces of supply equipment and 100
  panels, and a panel 50 rows.
- **Changes from two browsers cannot overwrite each other:** a change made from an outdated copy
  of the site is refused, and the editor offers to make it again on the site as it then is.
  Every change is recorded with who made it and when.
- **The editor:** a site's panels drawn to scale in millimetres, each row's devices on their
  rail with the label strip under it. Every label is colour-banded by its RCD group, its number
  in dark or light ink, whichever reads on the colour, with its name, details, rating and phase
  fitted to it; an RCD's label lists what it protects, panel by panel. Selecting a label, row,
  panel or free module opens it in the inspector beside the drawing, and the address follows
  what is selected, so a link opens the editor on it.
- **Editing in the inspector**, each field saved as it changes: a device's kind, label, name,
  details, rating, poles, phase, make and model, RCD and surge protector fields, its place (moved
  a module at a time, resized, or moved to another row) and its removal; a device added at a free
  module; a row's modules, label height, printing and place, and its deletion; a panel's name,
  module width, numbering, cupboard and place, a new row, and its deletion; and new panels. Panels within a
  site and rows within a panel move as one change, which one undo reverts. A refused change is
  explained and the field put back. Each change says what it did, including which labels it
  renumbered, so their stickers can be printed again; deleting a device or supply equipment that
  feeds anything asks first and says what was left without a supply.
- **The circuit table:** every device across the site, with names, details, kinds, ratings,
  supplies and phases edited in place, what protects each one shown in its group's colour, and
  its phase in the grid connection's terms. It stays quick at 2000 devices, and on a phone each
  device's cells stack. Selecting in the table, the drawing or the inspector selects in all
  three.
- **Supplies:** what each device or piece of supply equipment is fed from (for a power source,
  what it is connected into), chosen from the site's devices, surge protectors aside, and its
  supply equipment; the phase map of a feed wired with crossed phases, behind a disclosure open
  only for a feed whose phases cross; and the supply equipment listed, added, edited and
  removed. A label another cupboard shows too is named with its cupboard ("Studio · RCD 1")
  wherever the site's devices are listed together.
- **Undo and history:** undo on the site's page, saying what it reverted; the change history,
  each batch with who made it and when, older ones a page at a time, and an import as one entry
  saying what it made; and the site's settings
  (name, phase names, what labels show, default sticker template), each saved as it changes.
- **Export and import:** a whole site exported as a JSON file and imported as a new site,
  supply links, crossed phase maps, panels' cupboards and its sticker template included. A file breaking any rule
  is refused, saying where by panel, row and device, and nothing is made; a file from a newer
  version of Fusebox, or a JSON file that is not a Fusebox export, is refused before it is sent.
- **Import of a `data.js`** from the author's earlier single-page label maker: panels and rails
  from its layout, each circuit where its cells put it, kinds, ratings, poles and surge protector
  types read from the device text, and supply links from the RCDs named. What could not be
  carried over is listed to set in the editor, among it RCDs, RCBOs and switches with no supply,
  a circuit on another phase than its RCD's, and a phase its poles do not suit. Its panels go in
  one cupboard, "Meter cupboard", as it made one door map for them. A file it cannot read is
  refused, saying where in the file's own terms.
- **Printing**, from the site's print view at 100%:
  - sticker sheets: the label strips of the rows chosen, cut at device boundaries into as few
    pieces as fit the template's labels, packed onto its sheets from any label of a partly used
    first sheet, and each captioned with where it goes;
  - a warning sticker for each panel with a second power source behind it, naming the sources,
    saying so when a backup unit keeps the panel live with the grid supply off, and printing the
    isolation instructions the owner writes; it is at least 60 × 25 mm, and larger as its words
    need;
  - a plain-paper test print with the labels' outlines and a 100 mm bar, and a printer nudge,
    kept for each site, to correct a printer's offset;
  - a door map for each cupboard on A4 or Letter, one cupboard's or every one's, each from a
    new page and opened directly from the site's page: its panels drawn small with each row to
    scale, its RCD groups, a table of its devices with the phase its label prints, and tips; a
    label from another cupboard follows that cupboard's name;
  - every caption, number and foot shrunk to fit, a label's band and foot kept at least 5 and
    3.5 mm tall on a short row, and a piece listed instead of printed when its text cannot be
    fitted legibly, when it is too large for the template's labels, or when the
    nudge takes it off the paper or into the printer's margin;
  - sticker templates added, changed and deleted, starting with Avery L7168, which a new or
    imported site without one takes as its default; a template a site uses cannot be deleted.
- **The wiring diagram:** a single-line diagram of each site, generated from its supply links:
  the grid connection and meter at the top, switches, a backup unit with its power sources
  beside it, each panel's incoming device, RCDs branching into their circuits (label, name,
  rating and phase), RCBOs and surge protectors with their own symbols, and feeds between places
  drawn as cables with the phases they cross. What a backup unit supplies is shaded and
  outlined, and what has a second power source behind it is marked, with a warning on screen and
  on every printed page of a site with a power source that parts of it can be live with the grid
  switched off. Anything not connected to a grid connection is listed apart. On screen it zooms,
  drags and moves with the arrow keys, remembers how it was left, and has a text version of the
  supply tree in rail order; selecting a box or an entry opens the editor on it. It prints on
  A4, A3 or Letter, over several pages when large, each page numbered with its row and column.
- **Running it:** one container image, `ghcr.io/jmerhar/fusebox`, that brings its database up
  to date before it serves and stops, saying why, when the database's schema is not the one its
  version expects. With `PUBLIC_URL` set, the app answers only at that address and at loopback
  ones. Request bodies are limited to 1 MiB, and imports to 24 MiB. The API is documented at
  `/api/docs`.

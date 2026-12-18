# Changelog

## Unreleased

### Added

- Logging in with a password or a passkey, first-run setup, and an account page with the
  theme, password, passkeys and the browsers logged in, each of which can be logged out.
  Passkeys are offered only where a browser allows them (over HTTPS or on localhost, at a name
  rather than an IP address). A session that ends while the app is open shows the login form,
  which leads back to the same page. Failed logins sent together count against the address's
  limit as they arrive, and checking a password never holds the app up.
- The model of an installation and its API: sites with their panels, rows, devices and supply
  equipment, each device's place on its rail kept apart from what it is fed from; the values
  derived from that supply graph (the protecting RCD and label colour, the phase in the site's
  terms through crossed feeds, backup and second-source flags, numbering); sticker templates,
  starting with Avery L7168, which a site made or imported without one takes as its default, and
  of which one a site uses cannot be deleted, even while the site is being given it; and every
  change recorded, with undo. A power source marks what it feeds, its path back to the grid, and
  everything a backup unit on that path supplies, which the unit keeps live from it with the
  grid side off, as having a second power source behind it. A device's phase suits its poles
  and, when it has one of its own, is the phase of what it is fed from; nothing is fed from a
  surge protector. Changes to one site apply one at a time, each waiting its turn however long
  the one before takes and checked against what it left, and a change made from an outdated copy
  of the site is refused, so two browsers cannot overwrite each other's changes. A site holds at
  most 2000 devices, 200 pieces of supply equipment and 100 panels, and a panel 50 rows, so every
  site can be exported, and is answered in time in proportion to its size, however long its
  supply chains are.
- Putting a site's panels, or a panel's rows, in a new order as one change, which one undo
  reverts. A panel or row made or moved to a place moves the others along, and one deleted
  closes the gap, so no two share a place.
- A Sites page: the list of sites, adding, renaming, deleting, exporting and importing one,
  saying what each did and keeping the keyboard's focus in place.
- A page saying so for an address the app does not have or a site that is not there, and a
  browser title naming each page.
- A site's panels drawn to scale in millimetres, each row's devices on their rail and the label
  strip under it, every label colour-banded by its RCD's group with its number (in dark or light
  ink, whichever reads on the colour), name, details, rating and phase fitted to it, and an RCD's
  label listing what it protects panel by panel; selecting a label, row, panel or free module shows
  it beside the drawing.
- Editing in the inspector, each field saved as it changes: a device's kind, label, name,
  details, rating, poles, phase, make and model, RCD and surge protector fields, its place
  (moved a module at a time, resized, or moved to another row) and its removal; a device added
  at a free module; a row's modules, label height and printing, its place in the panel, and its
  deletion; a panel's name, module width and numbering, its place among the panels, a new row,
  and its deletion; and new panels. A change the API refuses is explained and the field put
  back, and one refused because someone else changed the site meanwhile can be applied again to
  the site as it is then. Each change says what it did, and which labels it renumbered so their
  stickers can be printed again; deleting a device or supply equipment that feeds anything asks
  first and says what was left without a supply. The address follows what is selected.
- A table of every device across the site, editing names, details, kinds, ratings, supplies
  and phases in place (a supply shown by name, with its select opened in its place), with what
  protects each one in its group's colour and its phase in the site's terms, quick to show even
  at 2000 devices; selecting in the table, the drawing or the inspector selects in all three, and on a
  phone each circuit's cells stack.
- Supplies: what each device or piece of supply equipment is fed from (a source: connected
  into), chosen from every device but surge protectors, which take no part in the supply, and
  every node of the site in the inspector or the table, the choice edged in the colour of the
  device's own label and titled with what protects it; the phase map of a feed wired with its
  phases crossed, as three selects that always name each phase once; and the supply equipment
  listed, added, edited and removed.
- Undo on the site page, saying what it reverted, and reverting nothing but fetching the site
  again when someone else changed it meanwhile; the change history, each batch with who made
  it and when, older batches a page at a time; and the site's settings (name, phase names, what
  labels show, default sticker template), each saved as it changes.
- Export of a whole site as a JSON document, and import of one as a new site: everything in it,
  supply links and crossed phase maps included, with its sticker template; a document breaking
  any of the rules is refused, saying where by panel, row and device, and nothing is made. A
  document from a newer version of fusebox, or a JSON file that is not a fusebox document, is
  refused before it is sent.
- Import of the single-page prototype's `data.js`: panels and rails from its layout, each
  circuit where its cells put it, kinds, ratings and poles guessed from the device text, supply
  links from the RCDs named, and a list of what could not be carried over to set in the editor,
  among it the RCDs, RCBOs and switches nothing in the file feeds, a circuit on another phase
  than its RCD's and a phase its poles do not suit; a file it cannot read is refused, saying
  where in its own terms (a line, a row and circuit).
- Printing, from a site's print view at 100%, where sticker templates can also be added, changed and
  deleted: the label strips of the rows chosen, cut at device boundaries into as few pieces as fit
  the chosen template's labels, as even as the devices allow, packed onto its sheets (from any label
  of a partly used first sheet) and each captioned with where it goes, every caption, number and
  foot shrunk to fit, and listed where it cannot be fitted legibly, as are pieces the printer nudge
  takes off the paper or into its edge; a plain-paper test print with the labels' outlines and a 100
  mm bar kept 10 mm inside the paper's edge, clear of the labels where the sheet leaves room and of
  everything printed, and a printer nudge kept per site; a warning sticker, at least 60 × 25 mm and
  larger as its words ask, for each panel with a second power source behind it, naming the sources,
  saying so when a backup unit with a source keeps the panel live with the grid supply off, and
  printing the isolation instructions the owner writes; and a door map, on A4 or Letter, with every
  panel drawn small and each row to scale, the RCD groups, the table of every device (with the phase
  its label prints, and the grid connection's name for it behind a crossed feed) and tips, which
  keeps a margin on every page it runs onto and names the panel with a label wherever more than one
  panel has devices.
- A single-line wiring diagram of each site, generated from its supply graph: the grid connection
  and meter at the top, switches, a backup unit with its power sources beside it, each panel's
  incoming device, RCDs branching into their circuits (label, name, rating and phase in the grid
  connection's terms, after the panel's own name for it where the two differ), RCBOs and surge
  protectors with their own symbols, feeds between places drawn as cables with the phases they
  cross, what a backup unit keeps supplied shaded and outlined, a label another panel uses too under
  its panel's name, and what lies on a power source's path to the grid, is fed from where one
  connects or is supplied by a backup unit on that path marked, with a warning on screen and on
  every printed page of a site with a power source that parts of it can be live with the grid
  switched off; anything not connected to a grid connection is listed apart. It zooms, drags and
  moves with the arrow keys on screen, keeping how it was left for coming back to it, has a text
  version listing the supply tree in rail order with everything each box says, and prints on A4, A3
  or Letter, over several pages when it is large, cut through as few boxes as it can, each page
  numbered among every sheet printed with its row and column. Selecting a box, an entry of the text
  version or an unconnected element opens the editor with it selected.
- Running it: the container stops, saying why, when the database's schema after the migrations
  is not the one its version expects; with `PUBLIC_URL` set the app answers only at that address
  and a loopback one; a request larger than the app takes is refused before it is read, and
  anything that needs a login reads nothing without one; and HEAD is answered as GET.

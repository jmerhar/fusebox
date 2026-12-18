# Changelog

## Unreleased

### Added

- Logging in with a password or a passkey, first-run setup, and an account page with the
  theme, password and passkeys.
- The model of an installation and its API: sites with their panels, rows, devices and supply
  equipment, each device's place on its rail kept apart from what it is fed from; the values
  derived from that supply graph (the protecting RCD and label colour, the phase in the site's
  terms through crossed feeds, backup and second-source flags, numbering); sticker templates,
  starting with Avery L7168; and every change recorded, with undo. A power source marks both
  what it feeds and its path back to the grid as having a second power source behind it.
  Changes to one site apply one at a time, each checked against what the last one left, and a
  change to a site's settings made from an outdated copy of them is refused.
- A Sites page: the list of sites, adding, renaming and deleting one.
- A site's panels drawn to scale in millimetres, each row's devices on their rail and the label
  strip under it, every label colour-banded by its RCD's group with its number, name, details,
  rating and phase fitted to it; selecting a label, row, panel or free module shows it beside
  the drawing.

### Fixed

- Deleting a sticker template while a site was being given it as its default could fail with a
  server error; one of the two is refused instead.

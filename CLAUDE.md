# Fusebox

## What this is

A self-hosted app that documents an electrical installation's distribution boards and prints
what goes on them: a sticker strip under every rail, colour-banded by the RCD that protects each
circuit, warning stickers for boards with a second power source, a door map for the inside of
the door, and a single-line wiring diagram. One container: a FastAPI backend over SQLite that
also serves a Svelte interface. [PLAN.md](PLAN.md) is the product and its milestones;
[README.md](README.md) is how to run and use it.

"The prototype" in the code and below is the author's earlier single-page label maker, whose
`data.js` the app imports (`api/prototype.py`).

## Layout

```
backend/src/fusebox/
  config.py        settings from the environment, on jigkit's AppSettings
  auth.py          passwords and sessions on jigkit.auth; the write header
  models.py        the tables on jigkit's Base: users, sessions, passkeys; sticker templates;
                   sites, panels, rows, devices, supply nodes, and the change history
  topology.py      everything derived from a site's layout and supply graph, pure: the upstream
                   chain, protecting device, colour group and colour, what an RCD protects,
                   printed and site phase, backed up, second source, panel and cupboard
                   warning and backup, numbering, and the graph's shape the diagram is drawn
                   from
  diagram.py       the wiring diagram's layout, pure: boxes, lines and shaded regions placed
                   from a Topology, and what is not connected to a grid connection
  state.py         SiteState: a site loaded whole (panels, rows, devices, nodes) and its Topology
  validation.py    the rules a site keeps, raising Invalid(code), which the API answers as 422
  history.py       snapshot(), Recorder (one batch of changes per request) and undo()
  api/
    app.py         create_app: the account routers, the site routers behind the session
                   dependency, the Invalid, request validation, HTTP error and busy database
                   handlers, the body limits (BodyLimit), the public host check (HostCheck),
                   HEAD answered as GET, and jigkit's health route, write guard, security
                   headers and SPA serving
    deps.py        Services (built once per process: the engine, the login throttle, the
                   passkey ceremonies, the setup lock, the write turn), the request
                   dependencies, SessionFirst (a route that reads no body without a session),
                   take_turn (a write's turn in the process), not_found and get_or_404
    schemas.py     every request and response model; the interface's types come from these.
                   SiteFields, PanelFields, RowFields, DeviceFields and NodeFields are a record's
                   own fields, shared by its request model and its exported form
    document.py    the export format (SiteDocument), the prototype upload and the import's answer
    exchange.py    a site exported as a document, and a document imported as a new site
    prototype.py   the single-page prototype's data.js read into a SiteDocument, with a report
    views.py       a site's records as responses, with their derived values (derived and
                   panel_derived name them as the responses do)
    editing.py     what the writing routers share: lock, lock_template, first_template, load,
                   load_holding, apply a body, arrange, renumber and reorder (positions),
                   remove()
    cookies.py     issuing and clearing the session cookie
    schema.py      the app as `make openapi` builds it
    routers/       setup, auth, passkeys, account; sites.py (sites, history, undo), panels.py
                   (panels and rows, and their order), devices.py (devices and nodes),
                   templates.py, exchange.py (export, import, import of the prototype's file),
                   diagram.py (a site's laid-out diagram)
  __main__.py      `python -m fusebox [--reload]`, through jigkit's serve
backend/alembic/   migrations, run by jigkit's environment; bin/entrypoint.sh runs them before
                   the app starts, then `alembic check`, and stops when the schema differs from
                   the models. 0001 seeds the Avery L7168 template
backend/tests/     pytest; helpers.py (ok, refused, and Builder, which makes a site through the
                   API); test_topology.py builds sites in memory, among them a farmhouse shaped
                   like a real installation with made-up names; test_access.py sweeps the routes;
                   test_exchange.py and test_prototype.py import, the latter
                   tests/fixtures/example-cottage.js, a made-up file in the prototype's shape
frontend/          Svelte 5, Vite, TypeScript, in English
  src/App.svelte   setup, login, then the hash routes: #/ (sites), a site's tabs at
                   #/sites/<id> (panels), /devices, /equipment and /settings (each with
                   ?select=device:<id> to open it with that selected), /stickers (?test for
                   the test print), /map (?cupboard=<name> for one cupboard's) and /diagram,
                   #/account; any other address shows NotFound
  src/pages/       Sites.svelte (list, add, rename, delete, export, import), Site.svelte (the
                   editor's tabs: panels, devices, equipment, settings and history, with what
                   the last change did and undo floating at the foot of the window),
                   Print.svelte (the stickers and door map tabs: sticker sheets,
                   test print, a door map per cupboard, the sticker templates), Diagram.svelte
                   (the wiring diagram: zoom, drag and arrow keys, legend, a text version of
                   the supply tree, the unconnected list, and its print pages), Account.svelte (the account's name, password, passkeys and
                   sessions, and the theme)
  src/components/  the editor's parts: Drawing.svelte (the panels to scale) and Label.svelte
                   (one label), Inspector.svelte (what is selected) with DeviceForm, RowForm,
                   PanelForm, NodeForm and SlotForm (a device added at a free module),
                   CircuitTable.svelte (every device, edited inline), Nodes.svelte (the supply
                   equipment), SupplySelect.svelte ("fed from", edged in the colour of the
                   device's own label band) and PhaseMap.svelte (behind a disclosure, three selects kept a
                   permutation by lib/phases.ts), SiteSettings.svelte and History.svelte
                   (lib/changes.ts words each change), NotFound.svelte (an unknown address or a
                   missing site); print/ the print view's: StickerSheet, StickerLabel,
                   WarningSticker, DoorMap, TemplateForm (a new sticker template, or a change
                   to one)
  src/lib/editor.svelte.ts  SiteEditor: the site as the API last answered, the selection, and
                   every change (run() makes one and fetches the site again)
  src/lib/turns.svelte.ts  Turns: writes run one at a time, each after the one before
  src/lib/runner.svelte.ts  ChangeRunner, on Turns: how every page (the editor, the Sites page,
                   the print view) makes a change and what follows it
  src/lib/bodies.ts  records as PUT bodies (stored fields only) and forKind; commit.ts saves a
                   control's value, then shows it as stored, or as it was when refused
  src/lib/drawing.ts  the drawing's geometry in millimetres, each label's face and its band's
                   ink (`inkOn`); fit.ts shrinks a label's text until it fits, as the printed
                   labels will (`fit` for a box of lines, `fitLine` for one line by its width);
                   labels.ts groups panels into cupboards and names devices by label
                   across them (what an RCD protects, `siteLabel` for a whole site's lists,
                   `clashes` for a label two devices of one cupboard show)
  src/lib/print/   sheets.ts (template geometry, pieces split at device boundaries, the
                   warning sticker's size, shelf packing from a starting label, pieces off the
                   paper, where the test print's calibration bar goes), warning.ts (each
                   cupboard's warning), doormap.ts; testing.ts holds made-up templates and a site
                   with sources for their tests
  src/lib/settings.ts  a site's settings as the API takes them: settingsIn (every field) and
                   settings (a PUT body: those, the revision read and changes on top)
  src/lib/api.ts   the API client, with Refusal (a refusal's `at` and FastAPI's field list);
                   api-types.ts is generated from the API's schema (make openapi)
  src/lib/limits.ts  the request models' limits and defaults the controls use, which
                   limits.test.ts holds to openapi.json
  src/lib/places.ts  a refusal's place in words: a field, a place in an exported document, or
                   one in the prototype's file
  src/lib/supply.ts  what the supply selects offer
  src/lib/passkeys.ts  where passkeys can work, and the authenticator the app uses
  src/lib/words.ts the words for the API's kinds of device and supply equipment
  src/lib/errors.ts  the sentence for each refusal code
  src/lib/download.ts  saving a file the interface made (an export) on the person's device
  src/lib/WiringDiagram.svelte  draws the API's laid-out diagram as SVG, whole or a part of it
  src/lib/diagram.ts the diagram's words, text fitting, symbols, and how it splits into pages
  src/lib/pan.ts   dragging a scrolled view around, or moving it with the arrow keys
  src/testing.ts   a stand-in API answering by method and path, and a sample site
  src/diagram-testing.ts  a sample site with supply links and its laid-out diagram, which a
                   test holds to the backend's answer in fixtures/sample-site.json
  src/fixtures/    the API's answers for made-up sites, written by `make fixtures` and checked
                   against the backend by test_fixtures.py
  openapi.json     the API's schema, committed so `make contract` can prove it current
bin/               the scripts the Makefile and CI run that are fusebox's own
devtools.toml      the shared scripts fetched from jmerhar/devtools into .devtools/ (gitignored)
CHANGELOG.md       every release's notes; new work goes under `## Unreleased`
```

## The model

- **There is one account**, made at first run (`routers/setup.py`); there are no invitations,
  roles or owners.
- **A site** is one installation. It names its three phases (L1–L3 by default; up to 20 characters
  each, differing in more than case, none of them "3-phase") and holds panels, supply nodes and its
  history, and keeps the printer nudge. Its **cupboards** (`Cupboard`, in order) hold its panels (in
  order within each) and its **warning stickers** (`WarningSticker`: a title, a text and whether it
  prints, in order), which the owner writes, one per language say; the app never makes up a safety
  procedure. A panel made without a cupboard gets one of its own named after it; a cupboard is
  deleted only once empty (`cupboard_not_empty`). A site made or imported without a default sticker
  template takes the one with the lowest id (`editing.first_template`; the seeded Avery L7168 while
  it exists, and the lowest left when it is deleted while being taken), and the print view falls
  back to the same for a site that has none.
- **A device has a physical place and, separately, an electrical supply.** The place is its row
  (a DIN rail in a panel), its 0-based module position and its span. The supply is the one
  device *or* node it is fed from, with an optional phase map. The two are independent: a
  breaker in one panel can be fed from an RCD in another.
- **Nodes** are supply equipment outside the panels: grid, meter, backup unit, switch, other,
  and the sources (inverter, microinverters, battery, generator), whose supply link means what
  they are connected *into*. Devices are breakers, RCDs, RCBOs, SPDs, isolators, meters,
  terminal blocks and other (`schemas.DeviceKind`, `NodeKind`).
- **A phase map** sits on a supply link and maps each of the site's phase names, as the fed side
  prints them, to the supply's phase. A sub-panel wired with two phases crossed is described as
  it is.
- **Everything derived is computed in `topology.py` and nowhere else, and never stored.** That
  is: the protecting device (an RCBO protects itself, else the nearest RCD or RCBO upstream);
  the group (the id of the RCD or RCBO heading it: an RCD's or RCBO's own, anything else its
  protecting device's, or null) and its colour (the head's own colour, else for an RCD the
  palette by its place in rail order among the site's RCDs, else `RCBO_COLOUR`); what an RCD or
  RCBO protects (what it is the nearest RCD or RCBO upstream of, RCBOs and inner RCDs included,
  apart from SPDs, meters and terminal blocks); the printed phase (its own, else "3-phase" for 3
  or 4 poles, else a single-phase supply device's, carried back through the link's map); the
  site phase (through every map on the way up); backed up (a backup unit upstream); second
  source (on a source's path back to the grid: the source itself, its connection point and
  everything upstream of that, through backup units; what is fed from a point on the path, away
  from it, is not, nor is what a backup unit supplies, which its own feed isolates from the grid
  and the source alike; a grid connection never), and which sources those are; a panel's
  warning (anything in it on a source's path, so switching off its own supply does not make it
  dead), the sources it names and whether anything in it is backed up, or on a path upstream
  of a backup unit on it (which keeps the panel live with the grid supply off); a cupboard's
  warning, the same over all its panels (`SiteDetail.cupboards`), since the warning sticker
  belongs to the cupboard, beside its main switch or on its door; the numbering (below); and
  the graph's shape (what each element feeds, whether a link is a feed between places, which
  phases it crosses). If the interface or a new endpoint needs one of these, it asks the
  topology.
- **A cupboard is the panels with the same `cupboard` name** (a panel with none is a cupboard of its
  own, called by the panel's name), and **every number in a cupboard is its own**, so its door map
  names each device unambiguously. The numbering (`Topology.number`) runs across a cupboard's panels
  in the site's panel order, then rows, then rails: breakers and RCBOs count on, each panel's scheme
  (`sequential` or `module`, its module positions offset) starting after the highest number given in
  the cupboard before it, and RCDs continue "RCD n". Isolators, meters, surge protectors and
  terminal blocks take an IEC 81346 reference designation, a letter for their kind and a count of
  that letter in the cupboard ("Q1", "P1", "F1", "X1", `topology.DESIGNATION_LETTERS`); "other" goes
  by its name. A door map's drawing shows each device by its label alone, and its table names them.
  Numbers repeat across cupboards. A label typed by hand can still repeat one, which the editor and
  the print view warn of (`labels.clashes`).
- **The wiring diagram is laid out on the server, in `diagram.py`,** and the interface only
  draws it. The layout reads every fact about the model from the topology and adds geometry
  alone, so it stays beside the one place that derives the model, is tested with pytest against
  the same in-memory sites (including properties that must hold for any site: nothing drawn
  over anything else, each element once, shading over exactly what is backed up), and gives
  the same drawing for the same model whatever order its records were made in. The interface
  fits the text into the boxes it is given by counting cells of a monospaced face, character by
  character as a reader sees them: one for the face's own characters (within half a percent of
  their drawn width), two for a wide East Asian character, two and a half for an emoji, which
  fallback fonts draw a little narrower than that, and none for one that draws nothing, so text
  stays inside its room without being measured. A crossed feed's phase label is the exception:
  the layout sizes it from the phase names (one pair to a line, counted the same way by
  `diagram.cells`), and spaces the columns and rows of that diagram so it clears everything, so
  the interface never cuts it. The two counters answer alike for the shared list in
  `fixtures/text-cells.json`, which `make fixtures` writes and `text-cells.test.ts` checks.
- **The diagram's lightning mark is not a safety indicator.** It marks the topology's second
  source: a power source and every element on its path to the grid connection (never the grid
  connection itself, which is the grid's side), and its legend says exactly that. Anything else can
  be live too, so a site with any power source (`power_sources` on the diagram) carries a note on
  screen and on every printed page that parts of it can be live with the grid switched off.
  Never word the mark as all that can be live.

## Things worth knowing before changing anything

- **A write loads the whole site** (`state.load_site`), applies the change to the loaded rows,
  checks it with `validation.py` against the whole, and answers with derived values recomputed
  from the same state. Sites are small; do not optimise this into partial loads without a
  reason, because the cycle and overlap checks need the whole. A site holds at most 2000
  devices, 200 nodes and 100 panels, and a panel 50 rows (`validation.MAX_DEVICES`,
  `MAX_NODES`, `MAX_PANELS`, `MAX_ROWS`), many times a large house; creating one past that is
  refused, and so is an import holding more, so every site fits the export's limits. Checks of
  many records at once (an import) share one `validation.Lookup`, so they gather the site's
  indexes once.
- **Deriving a whole site takes time in proportion to its size, however deep its chains run.**
  A `Topology` keeps what it works out for each element: a value that follows from what feeds
  an element goes through `Topology._fold`, which works it out once per element from the top
  of the chain down, and what is gathered over the whole site (what each RCD protects, the
  sources behind each element) is gathered in one pass. Never walk `upstream` for every
  element. `TestScale` in `test_topology.py` counts the reads of the records for a chain as
  deep as a site allows and fails when that grows with the depth. Cycle detection is
  `Topology.in_cycles`, which the supply check reads too.
- **Writes to a site run one at a time.** A write's first statement takes SQLite's write lock
  (`editing.lock`, a no-op `UPDATE site` on its site), and only then does it read anything it
  checks; `editing.load` and `load_holding` do both, and undo calls `lock` and
  `check_revision`. A second write waits for the first to commit and validates against what it
  left, so two writes that are each valid alone cannot together leave a cycle or an overlap,
  and of undos sent together from one revision, one reverts. A new write to a site loads
  through these, never through `get_or_404` and a load of its own, and they compare the
  revision it carries under the lock (below); creating a site
  takes no site's lock (only a template's, below), and reads take none. A write that relies on a
  sticker template existing (a site naming it as its default, an imported one included, or a new
  or imported site taking the first) or on no site using it (deleting it) reads it through
  `editing.lock_template`, which takes the same lock, so the template cannot be deleted in
  between. `test_concurrency.py` holds writes after their reads to prove it. Before taking
  SQLite's lock a write waits for its turn in the process (`deps.take_turn`, which `lock` and
  `lock_template` call, as do the writes to sites and templates that take neither), held to the
  end of its transaction, so a queue of long writes waits there rather than running past
  SQLite's five-second busy timeout; a write that still waits that long (one that takes no
  turn, such as a login's) is answered 503 `database_busy`.
- **Rule violations are `Invalid(code)`, answered as 422 with the code as `detail`.** The codes
  are stable: `supply_both`,
  `supply_other_site` (any device or node not of this site, missing ones included),
  `supply_cycle`, `bad_phase_map` (not a permutation of the site's phases, or a map without a
  supply), `bad_phase`, `bad_phase_names`, `device_overlap`, `device_outside_row`,
  `row_other_site`, `field_not_for_kind` (sensitivity, RCD type and colour on RCDs and RCBOs
  only; the SPD fields on SPDs only), `template_not_found`, `template_does_not_fit`,
  `bad_order` (a new order of panels or rows that does not name each of them once),
  `phase_poles` ("3-phase" without three or four poles, a single phase with more than two),
  `supply_phase_mismatch` (a device's own single phase other than the one the device it is fed
  from is on, through the link's map, or a change that leaves what it feeds so), `supply_is_spd`
  (a surge protector takes no part in supply), `too_many_devices`, `too_many_nodes`,
  `too_many_panels`, `too_many_rows`; and for an import, `duplicate_key`, `unknown_key` and
  `prototype_unreadable`. An `Invalid` raised with
  `at` answers it beside `detail`: where in the body the rule is broken, a path like FastAPI's
  `loc` without its leading `"body"`. A request FastAPI cannot validate gets its usual 422, a
  `detail` list of errors, each without its `input` and `ctx`, which may hold NaN, an exception
  or nesting too deep to encode. Request bodies are strict (`schemas.In`, which every request
  model and the document's parts take): a number or a switch sent as text, or a number sent as
  a switch, is refused rather than converted, while a float takes a whole number, and a field
  the model does not have is refused. Names (`schemas.Name`) are kept without the spaces around
  them, which do not count against their length; only spaces is refused. A body is at most
  1 MiB, an import's 24 MiB (`app.MAX_BODY_BYTES`, `document.MAX_IMPORT_BYTES`), refused with 413
  `body_too_large` as soon as it passes that, before it is read whole. The
  prototype's data file is read leniently (`prototype.Lenient`), as the prototype wrote it.
- **A refusal carries its place to the person.** The API client passes an `Invalid`'s `at`, and
  FastAPI's list of fields it could not validate, through jigkit's `fetcher`, `invalid` and
  `refused` options as a `Refusal`; `errorMessage` says where, in words a `where` function gives
  (a field by default; the Sites page's import, `places.ts`'s place in the document or the
  prototype's file). A refusal for an ended session calls `Api.signedOut`, which shows the login
  form and keeps the address.
- **`errors.ts` has a sentence for every refusal code the API answers with**: the `Invalid`
  codes, every `HTTPException` code (among them `unreadable_body`, FastAPI's 400 for a body it
  cannot read at all, and `not_found` and `method_not_allowed` for a path or method no route
  takes, which `app.refuse_unreadable` answers as codes), and jigkit's
  (`not_authenticated`, the write guard's `missing_write_header` and `foreign_origin`, the
  client's `invalid` for a body that fails validation). `test_refusals.py` scans the backend's
  source and fails on a code without one, and holds the site limits the sentences name
  (`MAX_DEVICES`, `MAX_NODES`, `MAX_PANELS`, `MAX_ROWS` in `errors.ts`) to `validation`'s.
- **Every change to a site goes through `history.Recorder`, in the same transaction.** A change
  holds the record's stored columns before and after (`snapshot`, without the ORM-maintained
  timestamps and the site's revision), not its derived values, so undo can put them back
  exactly. An update that changes nothing records nothing.
- **One request is one batch, and undo reverts a whole batch, newest first.** The recording
  order is what makes that work. Deleting a panel records the other panels' new places, then
  `editing.remove` cuts the supply of whatever survives and deletes the devices, deepest in the
  supply graph first, then the panel's rows go, then the panel; deleting a row is the same
  without the panel. Reverted in reverse, the panel comes back before its rows, a device before
  what it feeds, and the cut links last. Keep that order when adding a cascading write.
- **Undo records nothing new**: it marks the batch undone, and gives its changes an `undo_mark`,
  the site's newest change id then. It stops at the site's own creation (`nothing_to_undo`);
  deleting a site deletes its history and cannot be undone. `GET /sites/{id}/undo` answers the
  batch undo would revert next (`history.undoable`, the query undo itself uses), which the
  editor's Undo names. A template deleted since a site change is left unset when that change is
  undone, or redone.
- **Redo brings back the batch undone last** (`history.redo`), in the order it was made, and only
  while nothing was changed since: a batch is redoable while its `undo_mark` is still the site's
  newest change id, so any new change ends redo without touching the undone rows, and of
  several batches undone in a row the oldest was undone last. It records nothing new either;
  `GET /sites/{id}/redo` answers what it would bring back, and `nothing_to_redo` refuses it when
  there is none.
- **Deleted rows never give their id to a new row** (`sqlite_autoincrement` on panel, row,
  device, node), so a change's `entity_id` names one thing and undo can restore it under its
  old id.
- **Renaming a site's phases renames them by position** on every device and phase map, in the
  same batch as the site's change.
- **A site travels as a `SiteDocument`** (`GET /sites/{id}/export`, `POST /sites/import`):
  `{"format": "fusebox-site", "version": 2, ...}`, without ids, cupboards holding their stickers and
  panels, panels their rows and rows their devices in order, supply links naming a device or node by
  its `key`, the default template by its name and dimensions (an import reuses a template with both
  the same, and adds one otherwise, so the same dimensions under another name are another template;
  a document without one takes the first, as a new site does). Its records take their fields from
  the `*Fields` models, so a column added to a table goes into the `*Fields` model to travel;
  `test_exchange.py` fails on a stored column the document does not carry. Export, import and export
  give the same document, for a site with a template.
- **An import makes a new site in one batch** (its creation, so undo has nothing to take apart),
  summed up on its first change (`Change.summary`: where it came from, how many panels, devices
  and nodes), which the changes listing gives every change of the batch, so the history shows
  the import as one entry however it is paged;
  every record made before any is checked, then each checked with `validation.py` as the other
  writes are and refused with `at`; the transaction rolls back, leaving nothing. The prototype's
  `data.js` is read as JSON after `window.METERKAST_DATA =` (never run) and mapped to a
  `SiteDocument` that imports the same way, its panels all in one cupboard ("Meter cupboard",
  as the prototype made one door map for them); what it cannot map goes in the answer's `report`,
  among it a link that would close a loop of RCDs. Its refusals give `at` in the file's terms
  (a line, a path into its data, `["row", n]` with `"circuit", id` after it, or
  `["panel", name]`), never a path into the document the person never sees.
  A new format version means a new `Literal` and a reader for the old one.
- **PUT replaces**: a body is the whole record, and a field left out takes its default. The
  exception is `position` on panels and rows, where null means "last" on create and "where it
  is" on update.
- **A site's cupboards, a cupboard's panels and stickers, and a panel's rows, are numbered 0, 1, 2…
  in order**, so no two share a position. Making one at a position, or moving one there, puts it
  there and moves the others along (`editing.arrange`; past the last is last); deleting one closes
  the gap (`editing.renumber`). The others' moves are recorded in the same batch, before the
  record's own change, so one undo puts every position back. `PUT /sites/{id}/cupboards/order`, `PUT
  /cupboards/{id}/panels/order`, `PUT /cupboards/{id}/stickers/order` and `PUT
  /panels/{id}/rows/order` take every id in the new order and renumber them from 0 in one batch,
  which undo reverts whole; the editor reorders through them. Sorting breaks a tie on the id
  (`editing.place`, `Topology.rail_order`), so every order is total.
- **A site's `revision` counts every recorded batch** to it or anything in it (once per
  `Recorder`) and every undo. Every write to a site or its records sends the revision it read:
  `PUT /sites/{id}` in its body, and every create, update, delete and order of its panels, rows,
  devices and nodes, and undo, as the `revision` query (`deps.Revision`). `editing.load`,
  `load_holding` and undo compare it under the site's lock and refuse a mismatch with 409
  `site_changed` (a record or site not there is 404 whatever the revision), so a client working
  from an outdated copy cannot overwrite what another browser changed, nor undo a change it has
  not seen. Creating or deleting a site carries none. The interface sends the revision of the
  site as last fetched or saved, and on that refusal fetches it again (below). The revision is
  not part of a snapshot (`history.MAINTAINED`), so undo never winds it back.
- **The supply foreign keys form a cycle** (device → node → device, and device → device).
  `SupplyMixin.supply_device_id`, which both devices and nodes take, is `use_alter`, which keeps
  SQLAlchemy's table sort quiet; SQLite renders it inline anyway.
  Nullable JSON columns use `none_as_null` so None is SQL NULL.
- **Routers are mounted public or protected in `app.py`.** The site routers are included with
  the session dependency, so every route in them needs a session whether or not it names the
  user; `test_every_route_but_the_public_ones_needs_a_session` sweeps the schema and fails on
  any route that answers without one, given a body it cannot read. Adding a public route means
  adding it to `PUBLIC` there. A router whose routes need a session is built with
  `route_class=SessionFirst`, which refuses a request without one before FastAPI reads its body
  (FastAPI reads the body before it solves any dependency); the passkey routers are two,
  `passkeys.router` for an account's passkeys and `passkeys.login` for logging in.
- **Every write under /api needs the `X-Requested-With: fusebox` header**, and any Origin must
  be the app's own (jigkit's write guard). The interface's client sends it. With `PUBLIC_URL`
  set, a request to any other host is refused with 400 `unknown_host` and a write from any other
  origin with `foreign_origin` (`app.HostCheck`); a loopback host passes, with its own origin,
  for the container's health check, a proxy that names the app by its address and an SSH
  tunnel.
- **The interface shows the derived values the API answers with, never its own.** The drawing,
  inspector and table read protection, groups, colours, phases, numbering and warnings from
  the site's detail; geometry (where a label sits, which modules are free) and wording are the
  interface's own. A label is unique only within its cupboard, so wherever labels of several
  cupboards are listed together (what an RCD protects, a door map's legend and table) those of
  another cupboard follow its name. A label read from a cupboard (the circuit table, grouped by
  cupboard; a device's supply select and inspector; the drawing; the door map) takes its own
  cupboard's name only when it is in another cupboard ("Studio · RCD 1"), and one read from no
  cupboard (the supply equipment, the history) always does once more than one cupboard has
  devices, all through `siteLabel` in `lib/labels.ts`.
- **Every page makes its changes through `ChangeRunner`** (`lib/runner.svelte.ts`), the print
  view's sticker template changes included, one policy for all: changes take turns; a refusal
  is said until the next change is asked for (and, in the editor, until something else is
  selected); one that means the copy is out of date (a 404, `site_changed` or `bad_order`)
  fetches it again, and one refused with `site_changed` can then be applied again ("Apply my
  change again"), built from the site as fetched; a change made fetches what the page shows
  again unless its answer is all that changed; and a fetch that fails holds every change back,
  unsent, until "Fetch it again" succeeds.
- **An edit is saved the moment its control changes**, site settings included, as the record's
  whole body with the change on top (`bodies.ts`, `settings.ts`; a PUT replaces), and the editor
  then fetches the whole site, since a change can move derived values anywhere in it. A refused
  change shows the code's sentence and puts the control back to what the site holds once its
  turn and the fetch after it are done; a saved one shows the value as the API answered it,
  tidied (`commit.ts`). A form whose record is gone by then falls back to the record as it last
  showed it. Each change says what it did at the foot of the window (`SiteEditor.notice`): what
  was added, saved, moved, deleted or undone, and which labels it renumbered, whose stickers on
  the board need printing again. Deleting a device or supply equipment that feeds anything asks
  first. Changes run one at a time (`SiteEditor.run` queues them), each building its body
  from the site as the change before left it, so two fields changed in quick succession both
  stick. A change relative to where a record stands (a move, a new supply keeping the phase
  map, a swap of phases) is a function of the record when its turn comes (`Change`), never of
  the record as it was when the control changed; moving a panel or row can be pressed again
  while a move is on its way, and one that would go past an end by its turn is left out. A
  change whose fetch after it fails is still made, and answers as made; the page then says the
  site could not be fetched, and holds every change back without sending it
  (`SiteEditor.stale`) until "Fetch it again" succeeds.
- **The editor and the print view never let the keyboard's focus fall to the top of the
  page.** A button that starts a change is marked `aria-disabled` while it cannot be used,
  never `disabled` (which drops the focus of a control disabled under it), and its handler
  ignores a press while marked; a form control stays usable while a change is on its way, and
  its change waits its turn (`ChangeRunner`). Every selection, from the drawing, the table, the
  supply list or the inspector, hands the focus to the inspector's heading and brings the
  inspector into view
  (`SiteEditor.select`, `handoffs`); "Add a device" hands it to the new device's form, and a
  removal to the inspector; Escape in the inspector hands it back to what is selected in the
  drawing. The Sites page does the same: Rename focuses its field, Save and Cancel hand the focus
  back to the site's Rename button, and a deletion to the next site. A link can open the editor
  with a record selected the same way: `#/sites/<id>?select=device:<id>` (`selectHref`; also
  `node`, `row` and `panel`), which every box of the wiring diagram, entry of its text version
  and unconnected element links to; the editor selects it once the site is fetched
  (`SiteEditor.open`), and nothing when the site no longer holds it, saying so. The address
  then follows the selection (replaced, not pushed).
- **The drawing is in millimetres**, as the labels print: inline sizes in `mm`, and the whole
  drawing scaled with CSS `zoom` to fit its frame, never below `MIN_SCALE` (the frame scrolls
  sideways instead). What must keep a size in CSS pixels at any zoom (the focus ring, the
  panel and row titles' 24 px) divides by `--zoom`, which the drawing sets beside `zoom`. A
  plate is never narrower than `MIN_PLATE_MM`, so an empty panel shows its name and "No rows
  yet."; a longer name is cut short with an ellipsis.
- **Printing stays in the browser.** The print view draws every sheet at true size in millimetres,
  adds `@page { size: <shown page>; margin: 0 }` while it is open (the door map takes a
  `MAP_MARGIN_MM` margin instead, kept on every page it runs onto, and splits no panel, table line
  or tip between pages), and hides the app around the pages in print. Labels take `labelFace` (the
  drawing's) and `fit`, run once the pages are drawn and again when the fonts have loaded, so the
  stickers say what the drawing says. A one-line text (a caption, a label's band or foot) is fitted
  by its width (`fitLine`), never below 1.2 mm, and the page lists each piece whose text does not
  fit at that size, or whose warning would go below 2 mm; it also lists pieces the printer nudge
  takes off the paper or within `PRINTER_MARGIN_MM` of its edge. A piece too large for the
  template's labels is listed on the page, never printed overflowing, and a warning sticker is never
  shrunk below 60 × 25 mm (`WARNING_MIN_MM`): a smaller label lists it with them. It is 110 × 40 mm
  while its words fit, and grows, taller then as wide as the label, as an estimate of their length
  asks (`warningSize`). The sheets can start at a later label of the first sheet, for one partly
  used, which is not saved. The warning stickers are the cupboard's own (`lib/print/warning.ts`),
  each printed when ticked; a cupboard that `needs_warning` without one is pointed out (`missing`),
  and a new one starts with a sentence from its `backup_sourced` (`defaultText`), for the owner to
  change. The door map leaves the warning to the stickers. Each cupboard has a door map of its own,
  for its own door: every cupboard's prints, each from a new page, unless one cupboard is chosen. A
  door map prints on A4 or Letter, the sticker sheets' paper unless chosen.
- **Print waits for the changes being saved**: a control saves when it loses focus, which
  pressing Print does, so the button prints once the last of them is answered, and not at all
  when it is refused. The print view's changes take turns (`ChangeRunner`), each built from the
  site as the one before left it, so its controls stay usable while one is saved.
- **The diagram prints from the browser like the stickers.** `printPlan` (in `diagram.ts`) puts
  it on one A4, A3 or Letter page, in whichever orientation prints it larger, when that keeps
  it at 0.2 mm per CSS pixel or more (its smallest text near 5 pt); otherwise it splits it into
  pages at that scale, cut between boxes where possible (`cuts`, a gutter clear of them; a tree
  whose parents stand between their children's columns can leave no clean cut down it, and is
  then cut where it crosses the fewest boxes, at least half a page along), and leaves out pages
  with nothing on them. It also tries scales a little under, down to `SHRINK_SCALE` (0.18),
  and takes the largest that prints on the fewest pages, so no page holds a sliver. Each page's
  caption numbers it among every sheet printed and gives its row and column among those
  printed. What is not connected prints on a
  page of its own, counted with the rest; with nothing drawn and nothing unconnected, the page
  offers no printing. Under the drawing each page keeps room for its caption, warning and
  legend (`printFooter`, more on a narrow page, measured with the longest names), and the
  drawing never shrinks into it, so it prints at the plan's scale. The printed pages exist only
  while the browser prints (from `beforeprint` to `afterprint`, which Chrome's printToPDF fires
  too, and from Print), and each draws only what reaches into its part (`crop`), so a large
  site keeps one drawing in the page.
- **The print view and the diagram each set `@page`** with a stylesheet they add to the head
  while they are open and remove when they close, and scope their print rules with
  `body:has(.print-view)` and `body:has(.diagram-page)`, so neither changes how the other prints.
- **A site's settings go back through `lib/settings.ts`**: `settings()` for a PUT body, every
  setting from the revision read with the changes on top, so a page that changes some keeps the
  others (the settings form keeps the print view's, and the reverse); a new site setting goes
  there too.
- **The interface's limits come from the API's schema too**: the maximum lengths, ranges and
  defaults its controls and new records use are in `lib/limits.ts`, and `limits.test.ts` fails
  when one differs from `openapi.json`. A new limited field goes there.
- **Passkeys are offered only where they can work** (`lib/passkeys.ts`): in a secure context at
  a name, not an IP address, which a browser refuses a passkey for; a failed wait in the login
  field's autofill says nothing.
- **The interface's types come from the API's schema.** Changing a response model means running
  `make openapi` and committing `frontend/openapi.json` and `frontend/src/lib/api-types.ts`;
  `make contract` and CI fail otherwise. Fields with a default come out required in the
  generated types, so a client method that sends a partial body says so in its own type
  (`createSite`).
- **Migrations only go forward, and 0001 is frozen.** A model change takes a new migration from
  `make revision M="what changed"`, checked by hand before it is committed. Never edit or
  regenerate a migration once it is on `main`: the `edge` image has run it on real databases,
  which keep its result.
- **The tests build their schema with `create_all`, not the migrations,** and seed the L7168
  template as the migration does. `test_migrations.py` runs `alembic upgrade head` and compares
  the result with the models, and checks the seed, so a model change without a migration fails
  there.
  `test_entrypoint.py` runs the entrypoint, which refuses to start on a schema that differs
  from the models after the migrations.
- **No real installation enters the repository.** Fixtures use made-up names.
- **The lockfile records only the public npm registry.** Regenerate it with `make lockfile`,
  never a plain `npm install`; `make lint` and CI check it.

## Commands

```bash
make install        # backend/.venv (with uv) and frontend/node_modules
make dev            # API :8000 + Vite :5173 with hot reload
make test           # both suites
make test-backend ARGS="-k undo"   # pytest, with its arguments
make test-frontend ARGS="drawing"  # ESLint, svelte-check, then vitest with its arguments
make coverage       # both suites with coverage, the combined summary and the gates
make lint           # ShellCheck, ruff, lockfile, versions, compose files, devtools, Python, ESLint
make openapi        # after changing the API: the schema and the interface's types
make fixtures       # after changing the layout or a derived value: the interface's fixtures
make contract       # make openapi, then fail if the committed schema or types changed
make check          # lint, contract and coverage: gate a commit on this
make migrate        # apply the migrations to the development database in data/
make revision M="what changed"   # generate a migration from the models
make release V=X.Y.Z             # then push main and the tag
```

## Testing conventions

- Two coverage suites, gated in `coverage.toml` just under what is measured. Raise a gate as
  coverage climbs; never lower one.
- Each backend test gets its own data directory and SQLite file (`conftest.py`).
- Derived values are tested in `test_topology.py` against sites built in memory; the API tests
  check that the site answers with them and that every rule refuses with its code.
- The diagram's layout and the graph-shape queries it uses are tested in `test_diagram.py`,
  on the farmhouse and on random sites grown from a seed.
- Every validation rule, every derived value and undo of each kind of change has a test, and a
  new test should fail when the code it covers is broken: mutate the code and watch it fail
  before trusting it. A phase-map test needs a map that is not its own inverse (a rotation),
  or it cannot tell the map from its inverse.
- Interface tests drive the real client over `fakeApi` (`src/testing.ts`), answering by method
  and path (`urls` keeps each request's query; an answer that is a function may return a
  promise, to answer later). An editing test waits with `settle()` for the editor's `aria-busy`
  to clear before reading what was sent. jsdom lays nothing out, so a test of sizes reads the
  inline styles (millimetres), and `fit` is tested with faked measurements. A fixture standing
  for an answer the backend computes, such as a laid-out diagram, lives in `src/fixtures/` and
  is rewritten by `make fixtures`; `test_fixtures.py` fails when one differs from what the
  backend answers.

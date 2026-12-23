# Fusebox

A self-hosted web app for documenting a home's electrical installation: its distribution boards
(fuse boxes, consumer units, a Dutch *meterkast*), the devices on their rails, and what feeds
what. From that one description it prints a sticker strip for under every rail, colour-banded by
the residual-current device (RCD) that protects each circuit, warning stickers for boards with a
second power source behind them, a door map for the inside of the cabinet door, and a
single-line wiring diagram of the whole installation.

**Fusebox is in early development.** The [CHANGELOG](CHANGELOG.md) lists what each release
brought; [PLAN.md](PLAN.md) describes what it is meant to become and how far each milestone has
got.

## Safety

Fusebox records what you tell it and draws what follows from that. It does not check your
installation, and a label is only as right as the description behind it. Before working on
anything, isolate it and prove it dead with a voltage tester, whatever a label or the diagram
says: a board with solar panels, a battery or a generator behind it can be live with the grid
switched off. Work on an installation is for a qualified electrician wherever the law asks for
one.

## Running it

Fusebox runs as one container that keeps everything in a `data` directory beside its compose
file:

```bash
mkdir -p fusebox/data && cd fusebox
curl -O https://raw.githubusercontent.com/jmerhar/fusebox/main/docker-compose.yml
docker compose up -d
```

- **The image** the compose file names, `ghcr.io/jmerhar/fusebox:0.1`, follows the 0.1
  releases. `edge` is the build of the latest commit on `main`, for what is not released yet.
  Read [Upgrading](#upgrading) before pulling a newer image of either.
- **The image is built for amd64 (x86-64) only.** On an ARM machine (a Raspberry Pi, a Mac with
  Apple silicon), build it from a clone of this repository with `make up`, or add
  `platform: linux/amd64` to the service to run it under emulation.
- **`data` is made before starting**, since Docker would otherwise create it owned by root. The
  container runs as user 1000:1000; if that user cannot write `data`, give it your own ids in a
  `.env` file beside the compose file:
  `printf 'APP_UID=%s\nAPP_GID=%s\n' "$(id -u)" "$(id -g)" >> .env`.
- **It listens on `127.0.0.1:8000` only.** Reach it from elsewhere through a reverse proxy
  (below).
- **Settings** are environment variables, each explained in `docker-compose.yml`. Put the ones
  you change in `.env` and run `docker compose up -d` again to apply them.

### First run

Open <http://localhost:8000> and make the account. Whoever opens a new installation first makes
it, so do this before anyone else can reach the app. On a headless server, reach it through an
SSH tunnel from your own computer before setting up the reverse proxy:

```bash
ssh -L 8000:localhost:8000 you@your-server
```

Then open <http://localhost:8000> on your computer. Passkeys need the app at a host name, either
over HTTPS or at `localhost`; a browser refuses them at an IP address such as
`http://127.0.0.1:8000`. A passkey belongs to the host name it was made at, so add yours once the
app is reachable at its public address.

### Behind a reverse proxy

Put a reverse proxy that terminates TLS in front of the app, and set `PUBLIC_URL` in `.env` to
the address it serves the app at, such as `PUBLIC_URL=https://fusebox.example.com`. With it set:

- the app answers only requests whose Host header is that host name, so the proxy must pass the
  Host header on; a request for any other host is refused with `unknown_host`. Loopback hosts
  (`localhost`, `127.0.0.1`) always pass, so the SSH tunnel keeps working;
- passkeys belong to that host name and work only there.

The proxy should also set `X-Forwarded-For` and `X-Forwarded-Proto`, which the app believes from
loopback and Docker's networks (`FORWARDED_ALLOW_IPS`): the login limit counts failed attempts
per client address. A proxy on another machine needs `APP_BIND` set to an address it can reach
and its own address added to `FORWARDED_ALLOW_IPS`. Imports can be up to 24 MiB. With Caddy,
which does all of this by default:

```
fusebox.example.com {
    reverse_proxy 127.0.0.1:8000
}
```

With nginx, inside the `server` block for the host name:

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 25m;
}
```

### The account

Fusebox has one account, made at the first run; there are no further users or invitations. The
Account page changes its name, password and passkeys, and lists the browsers logged in, each of
which can be logged out.

To reset a forgotten password, run this beside the compose file while the app runs. It asks for
the new password (at least 10 characters) and logs out every browser:

```bash
docker compose exec fusebox python -c "
import getpass, sqlite3
from jigkit.auth import hash_password
db = sqlite3.connect('/data/fusebox.db')
new = hash_password(getpass.getpass('New password: '))
db.execute('UPDATE user SET password_hash = ?', (new,))
db.execute('DELETE FROM session')
db.commit()"
```

### Backups

Everything Fusebox keeps is in `data`: the database (`fusebox.db`, with `fusebox.db-wal` and
`fusebox.db-shm` beside it while it runs) and the log in `data/logs`. The database keeps recent
changes in the `-wal` file, so copying `fusebox.db` alone while the app runs can miss them or
catch it half-written. Either stop the app while copying:

```bash
docker compose stop
tar czf "fusebox-$(date +%F).tar.gz" data
docker compose start
```

or have the app's own Python make a consistent copy while it runs, then move it out of `data`:

```bash
docker compose exec fusebox python -c "
import sqlite3
copy = sqlite3.connect('/data/fusebox-backup.db')
sqlite3.connect('/data/fusebox.db').backup(copy)
copy.close()"
mv data/fusebox-backup.db "fusebox-$(date +%F).db"
```

To restore, stop the app, put the copy in place and start it again:

```bash
docker compose down
# from the archive:
rm -rf data && tar xzf fusebox-2026-12-18.tar.gz
# or from the database copy:
rm -f data/fusebox.db-wal data/fusebox.db-shm && cp fusebox-2026-12-18.db data/fusebox.db
docker compose up -d
```

A copy made by an older version is brought up to date when it starts; one made by a newer
version than the image does not start. Exporting each site from the Sites page as well gives a
copy in the app's own format, which a later version imports.

### Upgrading

Before pulling a newer image, export every site from the Sites page and back up `data`, as a
precaution. Note the image you are running, so you can go back to it:

```bash
docker image inspect --format '{{index .RepoDigests 0}}' ghcr.io/jmerhar/fusebox:0.1
docker compose pull && docker compose up -d
```

The container brings the database up to date before it serves, then checks that its schema is
exactly what this version expects. If it is not, the container stops instead of serving (and
restarts, and stops again), and `docker compose logs fusebox` ends with "the database's schema
does not match this version's models after the migrations; not starting".

Then either go back: set `image:` to the digest you noted, restore the backup and start it
again; or start afresh: move `data` aside, start the new image on an empty `data` directory and
import the sites you exported. Either way, please
[open an issue](https://github.com/jmerhar/fusebox/issues) with the log. Database changes only go
forward, so an older image cannot open a database a newer one has brought up to date; the backup
is the way back.

## Using it

1. **Sites.** A site is one installation. Make one on the Sites page (*New site*), or import an
   export, or a `data.js` from the author's earlier single-page label maker.
2. **Panels and rows.** In the site, add a panel for each board (*New panel*) and set its module
   width (17.5 mm by default), then select it and add its rows (*Add a row*), one per DIN rail,
   with the number of modules each holds. A new panel gets a cupboard of its own; to put panels
   that sit behind one door together, select a cupboard by its name in the drawing and add the
   panel there, or choose its *Cupboard* in the panel's inspector. A cupboard's circuits and
   RCDs are numbered in one run, so every number in it is its own, and it has one door map.
   Switches, meters, surge protectors and terminal blocks get a short code instead, a letter for
   their kind and a number: Q1 for the first switch, P1 for the first meter, F1 and X1.
3. **Devices.** Select a free module in the drawing, or a row and then *Add a device*, and add
   the device there: its kind, width in modules, poles, rating, phase and name. The inspector
   beside the drawing edits whatever is selected, and the *Devices* tab edits every device at
   once. Each change is saved as you make it; *Undo*, at the foot of the window, says which
   change it reverts, and *Redo* brings back what was undone, until you change something else.
4. **Supplies and equipment.** Give every device what it is *Fed from*: the RCD above a group of
   breakers, the main switch above the RCDs. Add what sits outside the panels on the
   *Equipment* tab (the grid connection, its meter, a backup unit, an inverter, a battery) and
   link it the same way. Protection, label colours, phases and warnings follow from these links.
5. **A test print.** Open *Stickers*, tick *Test print on plain paper* and print it at 100%
   (actual size) with no margins. Check that the bar measures 100 mm, hold the page against a
   sticker sheet, and set the printer nudge if the outlines are off.
6. **Stickers.** Untick the test print, choose the sticker template, what the labels show and
   the rows to print, and print on the sticker sheets the same way. Each piece is captioned with
   where it goes.
   A cupboard with a power source behind it needs a warning sticker: the *Stickers* tab says so,
   and there you add its stickers, one for each language you want, each with a title and a text
   of your own, and tick which to print.
7. **The door map and the wiring diagram.** The *Door map* tab prints a cupboard's
   panels, their RCD groups and a table of their devices for the inside of that cupboard's door;
   it prints every cupboard's, each on its own page, unless you choose one there. *Diagram*
   shows the single-line diagram, which prints on A4, A3 or Letter.
8. **Keep an export.** *Export* on the Sites page saves a site as a JSON file you can import
   again, here or on another server.

## The API

Everything the interface does goes through a JSON API under `/api`. Its interactive
documentation is at `/api/docs` and its schema at `/api/openapi.json` (committed as
`frontend/openapi.json`). Requests need a logged-in session cookie, and every write also the
header `X-Requested-With: fusebox`.

## Reporting a vulnerability

See [SECURITY.md](SECURITY.md).

## Developing

You need [uv](https://docs.astral.sh/uv/) (it installs the Python version `.python-version`
names), Node 24 with npm, Docker with Compose, [ShellCheck](https://www.shellcheck.net/) for
`make lint`, and network access to GitHub: the first `make` fetches the shared build tooling
into `.devtools/`. `make app-icons` also needs `rsvg-convert`.

```bash
make install    # the backend's virtualenv and the frontend's packages
make dev        # the stack with hot reload: the API on :8000, the interface on :5173
make check      # lint, the API contract, both suites and their coverage gates
make openapi    # after changing the API: the schema and the interface's types
make fixtures   # after changing the diagram's layout or a derived value: the interface's fixtures
make revision M="what changed"   # after changing a model: a new migration
make lockfile   # after changing frontend/package.json: its lockfile, regenerated in Docker
make help       # everything else
```

`make test-backend ARGS="-k undo"` passes its arguments to pytest, and
`make test-frontend ARGS=...` to vitest. [CLAUDE.md](CLAUDE.md) holds the codebase's layout and
standing rules, for people and coding agents alike.

The backend is Python (FastAPI, SQLAlchemy, SQLite, Alembic) on
[jigkit](https://github.com/jmerhar/jigkit); the interface is Svelte 5 with TypeScript, in
English. The build tooling comes from [devtools](https://github.com/jmerhar/devtools), and the
app ships as one container image.

- `backend/src/fusebox/`: settings, models and the API's routes; `topology.py` derives
  everything that follows from a site's supply graph, and `diagram.py` lays out the wiring
  diagram from it.
- `backend/alembic/`: migrations, run by the container before it serves.
- `backend/tests/`: pytest, against a throwaway database per test.
- `frontend/src/`: the interface: `App.svelte`, `pages/`, `components/` (the editor's parts)
  and `lib/`.
- `frontend/icons/app-icon.svg`: the home-screen icon, which `make app-icons` renders into
  `frontend/public/icons/`.

## License

[GPL-3.0-or-later](LICENSE).

# Fusebox

A self-hosted app for documenting an electrical installation's distribution boards (fuse boxes,
consumer units, a Dutch *meterkast*) and printing what goes on them: a sticker strip under every
rail, colour-banded by the residual-current device (RCD) that protects each circuit, a one-page
circuit map for the inside of the door, and a single-line wiring diagram of the whole
installation, all from one model of it.

**Fusebox is in early development.** What exists so far: logins, passkeys and an account page;
the model of an installation and its API; a Sites page that lists sites, exports a site as JSON
and imports one, or the single-page prototype's `data.js`, as a new site; the editor, which
draws a site's panels to scale with their labels and edits panels, rows, devices, their
supplies and the supply equipment, with a circuit table, undo and the change history; printing:
sticker sheets for any template, a plain-paper test print and the circuit map for the door; and
each site's single-line wiring diagram, generated from its supply graph, on screen and printed
on A4, A3 or Letter. [PLAN.md](PLAN.md) describes what it will do and the milestones on the way.

## Running it

```bash
mkdir -p fusebox/data && cd fusebox
curl -O https://raw.githubusercontent.com/jmerhar/fusebox/main/docker-compose.yml
docker compose up -d
```

No release is published yet, so the `0.1` tag the compose file names does not exist. Until one
is, set `image:` to `ghcr.io/jmerhar/fusebox:edge`, the build of the latest commit on `main`, or
build and start it from a clone of this repository with `make up`.

- **`data` is created first** because Docker would otherwise create it as root. The container
  runs as user 1000:1000; if that user cannot write `data`, give it your own ids in a `.env`
  file beside the compose file: `printf 'APP_UID=%s\nAPP_GID=%s\n' "$(id -u)" "$(id -g)" > .env`.
- **It listens on `127.0.0.1:8000`.** Put a reverse proxy that terminates TLS in front of it to
  reach it from elsewhere, and set `PUBLIC_URL` to the address it serves the app at.

Open http://127.0.0.1:8000 and make the first account; whoever arrives first makes it, so do that
before anyone else can reach the app. The settings are environment variables, each explained in
`docker-compose.yml`; everything the app keeps is in `./data`.

## Developing

```bash
make install    # the backend's virtualenv and the frontend's packages
make dev        # the stack with hot reload: the API on :8000, the interface on :5173
make check      # lint, the API contract, both suites and their coverage gates
make openapi    # after changing the API: the schema and the interface's types
make fixtures   # after changing the diagram's layout or a derived value: the interface's fixtures
make lockfile   # after changing frontend/package.json: its lockfile, regenerated in Docker
make help       # everything else
```

The backend is Python (FastAPI, SQLAlchemy, SQLite) on
[jigkit](https://github.com/jmerhar/jigkit); the interface is Svelte 5 with TypeScript, in
English. The build tooling comes from [devtools](https://github.com/jmerhar/devtools), and the
app ships as one container image.

| Path | What it holds |
|---|---|
| `backend/src/fusebox/` | settings, models, the API's routes; `topology.py` derives everything that follows from a site's supply graph, and `diagram.py` lays out the wiring diagram from it |
| `backend/alembic/` | migrations, run by the container before it serves |
| `backend/tests/` | pytest, against a throwaway database per test |
| `frontend/src/` | the interface: `App.svelte`, `pages/`, `components/` (the editor's parts), `lib/` |
| `frontend/icons/app-icon.svg` | the home-screen icon; `make app-icons` renders `frontend/public/icons/` |

## License

[GPL-3.0-or-later](LICENSE).

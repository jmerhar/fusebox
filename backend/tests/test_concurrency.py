"""Writes to one site arriving together: each is checked against the state it commits on, so
two that are each valid alone cannot together break a rule, and of undos made together from one
revision, one reverts.

Writes to a site's records carry the revision their client read, compared under the site's
lock, so of two writes made from the same revision the second is refused with 409
``site_changed``. Each test holds every write, once it has read what it checks, until the others
have read too or a moment has passed (``hold``). Writes that read without the site's lock all
read the old state and then all write, which is the interleaving these tests exist to refuse;
writes that take the lock first wait for it instead, and the hold only costs them the moment.
"""

import asyncio
import contextvars
import sqlite3
from collections.abc import Callable
from contextlib import suppress

import httpx
import jigkit.db
import pytest
from helpers import Builder, ok, refused
from sqlalchemy.exc import OperationalError
from test_layout import put_device

from fusebox import history
from fusebox.api import editing, exchange
from fusebox.api.app import refuse_busy
from fusebox.api.routers import sites, templates

#: How long a held write waits for the others to catch up, in seconds.
HOLD = 0.3


@pytest.fixture
async def site(client, user) -> Builder:
    """An empty site."""
    return await Builder.new(client)


@pytest.fixture
async def row(site) -> dict:
    """A row of twelve modules in the site's one panel."""
    return await site.row((await site.panel())["id"], 12)


@pytest.fixture
def hold(monkeypatch) -> Callable[[object, str, int], None]:
    """Hold the coroutine function ``name`` of ``target`` after it returns, until ``count`` calls
    have returned or ``HOLD`` seconds have passed; calls after the ``count``th pass at once."""

    def wrap(target: object, name: str, count: int) -> None:
        """Hold ``target.name`` for ``count`` calls."""
        original = getattr(target, name)
        arrived = 0
        everyone = asyncio.Event()

        async def held(*args, **kwargs):
            """The original call, then the wait for the others."""
            nonlocal arrived
            result = await original(*args, **kwargs)
            arrived += 1
            if arrived >= count:
                everyone.set()
            with suppress(TimeoutError):
                await asyncio.wait_for(everyone.wait(), HOLD)
            return result

        monkeypatch.setattr(target, name, held)

    return wrap


def refusals(responses) -> list[tuple[int, str | None]]:
    """Each response's status, and the refusal code of those refused, sorted by status."""
    return sorted(
        (r.status_code, r.json()["detail"] if r.status_code >= 400 else None) for r in responses
    )


#: What the second of two writes made from the same revision answers.
CHANGED = (409, "site_changed")


async def test_two_feeds_that_would_close_a_cycle(client, site, row, hold) -> None:
    a = await site.device(row["id"], 0)
    b = await site.device(row["id"], 1)
    read = await site.at()
    hold(editing, "load_site", 2)
    responses = await asyncio.gather(
        put_device(client, a, read, supply_device_id=b["id"]),
        put_device(client, b, read, supply_device_id=a["id"]),
    )
    assert refusals(responses) == [(200, None), CHANGED]
    supplies = [d["supply_device_id"] for d in (await site.get())["devices"]]
    assert supplies.count(None) == 1


async def test_two_devices_moved_to_the_same_place(client, site, row, hold) -> None:
    a = await site.device(row["id"], 0)
    b = await site.device(row["id"], 1)
    read = await site.at()
    hold(editing, "load_site", 2)
    responses = await asyncio.gather(
        put_device(client, a, read, position=5), put_device(client, b, read, position=5)
    )
    assert refusals(responses) == [(200, None), CHANGED]
    assert sorted(d["position"] for d in (await site.get())["devices"]) in ([0, 5], [1, 5])


async def test_a_row_shrunk_while_a_device_moves_to_its_end(client, site, row, hold) -> None:
    device = await site.device(row["id"], 0)
    read = await site.at()
    hold(editing, "load_site", 2)
    responses = await asyncio.gather(
        put_device(client, device, read, position=11),
        client.put(f"/api/rows/{row['id']}", json={"modules": 8}, params=read),
    )
    assert refusals(responses) == [(200, None), CHANGED]
    whole = await site.get()
    assert whole["devices"][0]["position"] < whole["panels"][0]["rows"][0]["modules"]


async def test_a_feed_set_while_its_supply_is_deleted(client, site, row, monkeypatch) -> None:
    rcd = await site.device(row["id"], 0, "rcd", span=2)
    breaker = await site.device(row["id"], 2)
    read = await site.at()
    loaded, deleted = asyncio.Event(), asyncio.Event()
    putting = contextvars.ContextVar("putting", default=False)
    original = editing.load_site

    async def load_site(*args):
        """Load the site; the PUT then waits for the delete to answer, or for ``HOLD``."""
        state = await original(*args)
        if putting.get():
            loaded.set()
            with suppress(TimeoutError):
                await asyncio.wait_for(deleted.wait(), HOLD)
        return state

    async def delete():
        """Delete the RCD once the PUT has read the site, and say so."""
        await asyncio.wait_for(loaded.wait(), HOLD)
        response = await client.delete(f"/api/devices/{rcd['id']}", params=read)
        deleted.set()
        return response

    async def put():
        """Feed the breaker from the RCD."""
        putting.set(True)
        return await put_device(client, breaker, read, supply_device_id=rcd["id"])

    monkeypatch.setattr(editing, "load_site", load_site)
    responses = await asyncio.gather(delete(), put())
    assert refusals(responses) in ([(200, None), CHANGED], [(204, None), CHANGED])
    devices = {d["id"]: d for d in (await site.get())["devices"]}
    if rcd["id"] in devices:
        assert devices[breaker["id"]]["supply_device_id"] == rcd["id"]
    else:
        assert devices[breaker["id"]]["supply_device_id"] is None


async def test_two_orders_of_the_panels(client, site, hold) -> None:
    a, b, c = [await site.panel(name, "Main") for name in "ABC"]
    read = await site.at()
    url = f"/api/cupboards/{site.cupboards['Main']['id']}/panels/order"
    hold(editing, "load_site", 2)
    responses = await asyncio.gather(
        client.put(url, json={"ids": [c["id"], a["id"], b["id"]]}, params=read),
        client.put(url, json={"ids": [b["id"], c["id"], a["id"]]}, params=read),
    )
    assert refusals(responses) == [(200, None), CHANGED]
    [done] = [r.json() for r in responses if r.status_code == 200]
    whole = await site.get()
    assert [p["id"] for p in whole["panels"]] == [p["id"] for p in done]
    assert [p["position"] for p in whole["panels"]] == [0, 1, 2]


async def test_a_panel_added_while_the_panels_are_ordered(client, site, hold) -> None:
    a, b = await site.panel("A", "Main"), await site.panel("B", "Main")
    main = site.cupboards["Main"]["id"]
    read = await site.at()
    hold(editing, "load_site", 2)
    responses = await asyncio.gather(
        client.put(
            f"/api/cupboards/{main}/panels/order",
            json={"ids": [b["id"], a["id"]]},
            params=read,
        ),
        client.post(
            f"/api/sites/{site.site_id}/panels",
            json={"name": "C", "cupboard_id": main},
            params=read,
        ),
    )
    assert refusals(responses) in ([(200, None), CHANGED], [(201, None), CHANGED])
    names = [p["name"] for p in (await site.get())["panels"]]
    assert names in (["B", "A"], ["A", "B", "C"])


async def test_a_row_added_while_the_rows_are_ordered(client, site, hold) -> None:
    panel = await site.panel()
    top, bottom = await site.row(panel["id"], 4), await site.row(panel["id"], 6)
    read = await site.at()
    hold(editing, "load_site", 2)
    responses = await asyncio.gather(
        client.put(
            f"/api/panels/{panel['id']}/rows/order",
            json={"ids": [bottom["id"], top["id"]]},
            params=read,
        ),
        client.post(f"/api/panels/{panel['id']}/rows", json={"modules": 8}, params=read),
    )
    assert refusals(responses) in ([(200, None), CHANGED], [(201, None), CHANGED])
    modules = [r["modules"] for r in (await site.get())["panels"][0]["rows"]]
    assert modules in ([6, 4], [4, 6, 8])


async def test_a_record_deleted_before_the_lock_is_not_found(client, site, row, monkeypatch):
    device = await site.device(row["id"], 0)
    original = editing._load_locked
    first = True

    async def load(db, site_id):
        """On the first call, delete the device from another request before loading."""
        nonlocal first
        if first:
            first = False
            await ok(client.delete(f"/api/devices/{device['id']}", params=await site.at()), 204)
        return await original(db, site_id)

    monkeypatch.setattr(editing, "_load_locked", load)
    # Not found, though the site has changed since the revision the PUT carries.
    await refused(put_device(client, device, await site.at(), name="Gone"), 404, "not_found")


async def test_undos_together_revert_one_batch(client, site, row, hold) -> None:
    device = await site.device(row["id"], 0)
    for name in ("one", "two", "three"):
        device = await ok(put_device(client, device, name=name))
    hold(history, "_revert", 3)
    url, query = f"/api/sites/{site.site_id}/undo", await site.at()
    responses = await asyncio.gather(*(client.post(url, params=query) for _ in range(3)))
    # Each compares the revision under the site's lock: the first reverts, the others find the
    # site changed since, rather than each reverting a batch its client never saw.
    assert refusals(responses) == [(200, None), CHANGED, CHANGED]
    assert (await site.get())["devices"][0]["name"] == "two"
    changes = await site.changes()
    assert [c["undone"] for c in changes[:2]] == [True, False]


#: A sheet a site can take as its default while the test deletes it.
SHEET = {
    "name": "Four up",
    "page_width_mm": 100,
    "page_height_mm": 100,
    "label_width_mm": 50,
    "label_height_mm": 50,
    "columns": 2,
    "rows": 2,
}


@pytest.mark.parametrize("write", ["create", "update"])
async def test_a_template_deleted_while_a_site_takes_it(client, site, hold, write) -> None:
    template = await ok(client.post("/api/templates", json=SHEET), 201)
    hold(sites, "_check", 2)
    hold(templates, "_in_use", 2)
    taking = (
        client.post("/api/sites", json={"name": "Other", "default_template_id": template["id"]})
        if write == "create"
        else site.put(name="Test house", default_template_id=template["id"])
    )
    taken, deleted = await asyncio.gather(taking, client.delete(f"/api/templates/{template['id']}"))
    statuses = (taken.status_code, deleted.status_code)
    assert statuses in ((200 if write == "update" else 201, 409), (422, 204)), statuses
    if deleted.status_code == 409:
        assert deleted.json()["detail"] == "template_in_use"
        assert taken.json()["default_template_id"] == template["id"]
    else:
        assert taken.json()["detail"] == "template_not_found"
    left = {t["id"] for t in await ok(client.get("/api/templates"))}
    defaults = {s["default_template_id"] for s in await ok(client.get("/api/sites"))}
    assert defaults - {None} <= left


async def test_a_template_deleted_while_an_import_reuses_it(client, user, hold) -> None:
    template = await ok(client.post("/api/templates", json=SHEET), 201)
    document = {
        "format": "fusebox-site",
        "version": 2,
        "site": {"name": "Copy", "default_template": SHEET},
    }
    hold(exchange, "_matching", 2)
    hold(templates, "_in_use", 2)
    imported, deleted = await asyncio.gather(
        client.post("/api/sites/import", json=document),
        client.delete(f"/api/templates/{template['id']}"),
    )
    assert imported.status_code == 201, imported.text
    taken = imported.json()["site"]["default_template_id"]
    left = await ok(client.get("/api/templates"))
    assert [t["id"] for t in left if t["name"] == SHEET["name"]] == [taken]
    if deleted.status_code == 409:
        assert (deleted.json()["detail"], taken) == ("template_in_use", template["id"])
    else:
        # Deleted after the import found it and before the import took it: added again.
        assert deleted.status_code == 204


async def test_the_first_template_deleted_while_a_new_site_takes_it(client, user, hold) -> None:
    second = await ok(client.post("/api/templates", json=SHEET), 201)
    hold(sites, "first_template", 2)
    hold(templates, "_in_use", 2)
    taken, deleted = await asyncio.gather(
        client.post("/api/sites", json={"name": "Barn"}), client.delete("/api/templates/1")
    )
    outcome = (taken.status_code, taken.json()["default_template_id"], deleted.status_code)
    # Taken before the delete, which then refuses; or deleted first, and the next one taken.
    assert outcome in ((201, 1, 409), (201, second["id"], 204)), outcome
    left = {t["id"] for t in await ok(client.get("/api/templates"))}
    defaults = {s["default_template_id"] for s in await ok(client.get("/api/sites"))}
    assert defaults - {None} <= left


async def test_the_first_template_deleted_while_an_import_takes_it(client, user, hold) -> None:
    document = {"format": "fusebox-site", "version": 2, "site": {"name": "Copy"}}
    second = await ok(client.post("/api/templates", json=SHEET), 201)
    hold(exchange, "first_template", 2)
    hold(templates, "_in_use", 2)
    imported, deleted = await asyncio.gather(
        client.post("/api/sites/import", json=document), client.delete("/api/templates/1")
    )
    site = imported.json()["site"]
    outcome = (imported.status_code, site["default_template_id"], deleted.status_code)
    assert outcome in ((201, 1, 409), (201, second["id"], 204)), outcome
    left = {t["id"] for t in await ok(client.get("/api/templates"))}
    defaults = {s["default_template_id"] for s in await ok(client.get("/api/sites"))}
    assert defaults - {None} <= left


class TestTurns:
    """Writes take turns in the process, each waiting for the one before to commit however long
    it takes; a write that does not, and waits on the database longer than SQLite will, is
    answered 503 ``database_busy``."""

    @pytest.fixture(autouse=True)
    def impatient(self, monkeypatch) -> None:
        """SQLite gives up on a lock after 50 ms, well inside a held write."""
        monkeypatch.setattr(jigkit.db, "SQLITE_BUSY_TIMEOUT_MS", 50)

    async def test_writes_to_two_sites_wait_their_turn(self, client, user, hold) -> None:
        first, second = await Builder.new(client, "A"), await Builder.new(client, "B")
        reads = [await first.at(), await second.at()]
        hold(editing, "load_site", 2)
        responses = await asyncio.gather(
            *(
                client.post(f"/api/sites/{site.site_id}/panels", json={"name": "P"}, params=read)
                for site, read in zip((first, second), reads, strict=True)
            )
        )
        assert [response.status_code for response in responses] == [201, 201]

    async def test_an_import_bringing_a_new_template_waits_its_turn(
        self, client, user, hold
    ) -> None:
        site = await Builder.new(client)
        read = await site.at()
        sizes = {"page_width_mm": 148, "page_height_mm": 105, "columns": 1, "rows": 1}
        template = {"name": "Postcard", "label_width_mm": 148, "label_height_mm": 105, **sizes}
        site_settings = {"name": "Copy", "default_template": template}
        document = {"format": "fusebox-site", "version": 2, "site": site_settings}
        hold(editing, "load_site", 2)
        responses = await asyncio.gather(
            client.post(f"/api/sites/{site.site_id}/panels", json={"name": "P"}, params=read),
            client.post("/api/sites/import", json=document),
        )
        assert [response.status_code for response in responses] == [201, 201]

    async def test_a_write_that_waits_too_long_is_refused_with_a_code(
        self, client, user, hold
    ) -> None:
        site = await Builder.new(client)
        read = await site.at()
        hold(editing, "load_site", 2)

        async def rename() -> httpx.Response:
            await asyncio.sleep(HOLD / 3)
            return await client.put("/api/account", json={"name": "Bea"})

        _, renamed = await asyncio.gather(
            client.post(f"/api/sites/{site.site_id}/panels", json={"name": "P"}, params=read),
            rename(),
        )
        assert (renamed.status_code, renamed.json()) == (503, {"detail": "database_busy"})


async def test_any_other_database_failure_is_the_servers_error() -> None:
    failure = OperationalError("SELECT 1", None, sqlite3.OperationalError("disk I/O error"))
    with pytest.raises(OperationalError):
        await refuse_busy(None, failure)  # type: ignore[arg-type]

"""Sticker templates, shared by every site."""

from conftest import L7168
from helpers import Builder, ok, refused
from sqlalchemy import text

from fusebox.api import editing

#: A sheet of four labels with margins and gaps that fill the page exactly.
FOUR_UP = {
    "name": "Four up",
    "page_width_mm": 100,
    "page_height_mm": 100,
    "label_width_mm": 47,
    "label_height_mm": 40,
    "columns": 2,
    "rows": 2,
    "margin_left_mm": 4,
    "margin_top_mm": 10,
    "gap_x_mm": 2,
    "gap_y_mm": 10,
}


async def test_the_seeded_template_is_listed(client, user) -> None:
    assert await ok(client.get("/api/templates")) == [{"id": 1, **L7168}]


async def test_a_template_is_made_changed_and_deleted(client, user) -> None:
    made = await ok(client.post("/api/templates", json=FOUR_UP), 201)
    assert made | {"id": 0} == {"id": 0, **FOUR_UP}
    assert [t["name"] for t in await ok(client.get("/api/templates"))] == ["Avery L7168", "Four up"]

    changed = await ok(client.put(f"/api/templates/{made['id']}", json=FOUR_UP | {"name": "Mine"}))
    assert changed["name"] == "Mine"
    await ok(client.delete(f"/api/templates/{made['id']}"), 204)
    assert [t["name"] for t in await ok(client.get("/api/templates"))] == ["Avery L7168"]
    await refused(client.put(f"/api/templates/{made['id']}", json=FOUR_UP), 404, "not_found")
    await refused(client.delete(f"/api/templates/{made['id']}"), 404, "not_found")


async def test_a_new_site_takes_the_first_template_unless_it_names_one(client, user) -> None:
    async def made(**fields) -> dict:
        """A new site, deleted again so it holds no template."""
        site = await ok(client.post("/api/sites", json={"name": "Barn", **fields}), 201)
        await ok(client.delete(f"/api/sites/{site['id']}"), 204)
        return site

    four_up = await ok(client.post("/api/templates", json=FOUR_UP | {"name": "A four up"}), 201)
    # The lowest id, not the first by name.
    assert (await made())["default_template_id"] == 1
    assert (await made(default_template_id=None))["default_template_id"] == 1
    assert (await made(default_template_id=four_up["id"]))["default_template_id"] == four_up["id"]

    await ok(client.delete("/api/templates/1"), 204)
    assert (await made())["default_template_id"] == four_up["id"]
    await ok(client.delete(f"/api/templates/{four_up['id']}"), 204)
    assert (await made())["default_template_id"] is None


async def test_the_first_template_deleted_before_it_is_taken_gives_way_to_the_next(
    client, user, monkeypatch
) -> None:
    second = await ok(client.post("/api/templates", json=FOUR_UP), 201)
    locking = editing.lock_template

    async def deleted_first(db, template_id: int):
        """Lock the template, after another request deleted the first since it was read."""
        await db.execute(text("DELETE FROM sticker_template WHERE id = 1"))
        return await locking(db, template_id)

    monkeypatch.setattr(editing, "lock_template", deleted_first)
    site = await ok(client.post("/api/sites", json={"name": "Barn"}), 201)
    assert site["default_template_id"] == second["id"]


async def test_the_labels_must_fit_on_the_page(client, user) -> None:
    for overflow in (
        {"margin_left_mm": 4.1},
        {"gap_x_mm": 2.1},
        {"label_height_mm": 40.1},
        {"margin_top_mm": 10.1},
        {"gap_y_mm": 10.1},
        {"columns": 3},
    ):
        body = FOUR_UP | overflow
        await refused(client.post("/api/templates", json=body), 422, "template_does_not_fit")
    made = await ok(client.post("/api/templates", json=FOUR_UP), 201)
    await refused(
        client.put(f"/api/templates/{made['id']}", json=FOUR_UP | {"rows": 3}),
        422,
        "template_does_not_fit",
    )
    for bad in ({"columns": 0}, {"label_width_mm": 0}, {"gap_x_mm": -1}, {"name": " "}):
        assert (await client.post("/api/templates", json=FOUR_UP | bad)).status_code == 422, bad


async def test_a_sheet_measured_to_the_edge_fits_despite_rounding(client, user) -> None:
    # 3 × 69.9 + 2 × 0.15 is 210.00000000000003 in floating point: the page's width exactly.
    edge = {"name": "Edge", "page_width_mm": 210, "page_height_mm": 297, "label_width_mm": 69.9}
    edge |= {"label_height_mm": 297, "columns": 3, "rows": 1, "gap_x_mm": 0.15}
    await ok(client.post("/api/templates", json=edge), 201)
    # A hundredth of a millimetre over is still taken; more than that is not.
    await ok(client.post("/api/templates", json=edge | {"margin_left_mm": 0.005}), 201)
    await refused(
        client.post("/api/templates", json=edge | {"margin_left_mm": 0.02}),
        422,
        "template_does_not_fit",
    )


async def test_a_template_a_site_uses_cannot_be_deleted(client, user) -> None:
    site = await Builder.new(client, default_template_id=1)

    await refused(client.delete("/api/templates/1"), 409, "template_in_use")
    await ok(site.put(name="Test house"))
    await ok(client.delete("/api/templates/1"), 204)

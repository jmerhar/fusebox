"""A site's cupboards and their warning stickers: made, changed, put in order and deleted, each
write one change that undo puts back."""

from helpers import Builder, ok, refused

from fusebox import validation


async def test_cupboards_are_made_in_order_renamed_and_put_in_a_new_order(client, user) -> None:
    site = await Builder.new(client)
    url = f"/api/sites/{site.site_id}/cupboards"
    meter = await ok(
        client.post(url, json={"name": " Meter cupboard "}, params=await site.at()), 201
    )
    studio = await ok(client.post(url, json={"name": "Studio"}, params=await site.at()), 201)
    garage = await ok(
        client.post(url, json={"name": "Garage", "position": 0}, params=await site.at()), 201
    )
    assert meter["name"] == "Meter cupboard"
    whole = await site.get()
    assert [(c["name"], c["position"]) for c in whole["cupboards"]] == [
        ("Garage", 0), ("Meter cupboard", 1), ("Studio", 2)
    ]  # fmt: skip

    renamed = await ok(
        client.put(
            f"/api/cupboards/{studio['id']}",
            json={"name": "Garden studio", "position": 0},
            params=await site.at(),
        )
    )
    assert (renamed["name"], renamed["position"]) == ("Garden studio", 0)
    kept = await ok(
        client.put(f"/api/cupboards/{meter['id']}", json={"name": "Meter"}, params=await site.at())
    )
    assert kept["position"] == 2

    ordered = await ok(
        client.put(
            f"{url}/order",
            json={"ids": [meter["id"], garage["id"], studio["id"]]},
            params=await site.at(),
        )
    )
    assert [c["name"] for c in ordered] == ["Meter", "Garage", "Garden studio"]
    await refused(
        client.put(f"{url}/order", json={"ids": [meter["id"]]}, params=await site.at()),
        422,
        "bad_order",
    )
    await site.undo()
    assert [c["name"] for c in (await site.get())["cupboards"]] == [
        "Garden studio", "Garage", "Meter"
    ]  # fmt: skip
    for blank in ("", "   ", "x" * 101):
        response = await client.post(url, json={"name": blank}, params=await site.at())
        assert response.status_code == 422, blank


async def test_a_cupboard_is_deleted_with_its_stickers_only_once_it_holds_no_panel(
    client, user
) -> None:
    site = await Builder.new(client)
    panel = await site.panel("Left", "Meter cupboard")
    meter = site.cupboards["Meter cupboard"]
    await site.cupboard("Studio")
    await site.sticker(meter["id"], title="Warning")
    url = f"/api/cupboards/{meter['id']}"
    await refused(client.delete(url, params=await site.at()), 422, "cupboard_not_empty")

    await ok(client.delete(f"/api/panels/{panel['id']}", params=await site.at()), 204)
    await ok(client.delete(url, params=await site.at()), 204)
    whole = await site.get()
    assert [(c["name"], c["position"]) for c in whole["cupboards"]] == [("Studio", 0)]

    await site.undo()
    whole = await site.get()
    assert [(c["name"], c["position"]) for c in whole["cupboards"]] == [
        ("Meter cupboard", 0), ("Studio", 1)
    ]  # fmt: skip
    assert [s["title"] for s in whole["cupboards"][0]["stickers"]] == ["Warning"]
    await refused(client.delete("/api/cupboards/999", params=await site.at()), 404, "not_found")


async def test_stickers_are_made_in_order_changed_and_deleted(client, user) -> None:
    site = await Builder.new(client)
    cupboard = await site.cupboard("Meter cupboard")
    english = await site.sticker(cupboard["id"], title=" Second power source ", text=" Off. ")
    dutch = await site.sticker(cupboard["id"], title="Tweede voedingsbron", text="Uit.")
    first = await site.sticker(cupboard["id"], title="First", position=0)
    assert (english["title"], english["text"]) == ("Second power source", "Off.")

    def titles(whole: dict) -> list[tuple[str, int]]:
        """The meter cupboard's stickers' titles and positions."""
        return [(s["title"], s["position"]) for s in whole["cupboards"][0]["stickers"]]

    assert titles(await site.get()) == [
        ("First", 0), ("Second power source", 1), ("Tweede voedingsbron", 2)
    ]  # fmt: skip

    url = f"/api/stickers/{dutch['id']}"
    moved = await ok(
        client.put(url, json={"title": "Waarschuwing", "position": 0}, params=await site.at())
    )
    assert (moved["title"], moved["text"], moved["position"]) == ("Waarschuwing", "", 0)
    assert moved["print"] is True
    left_out = {"title": "Waarschuwing", "print": False}
    assert (await ok(client.put(url, json=left_out, params=await site.at())))["print"] is False
    kept = await ok(
        client.put(f"/api/stickers/{first['id']}", json={"title": "1"}, params=await site.at())
    )
    assert kept["position"] == 1

    order = f"/api/cupboards/{cupboard['id']}/stickers/order"
    ordered = await ok(
        client.put(
            order, json={"ids": [english["id"], first["id"], dutch["id"]]}, params=await site.at()
        )
    )
    assert [s["title"] for s in ordered] == ["Second power source", "1", "Waarschuwing"]

    await ok(client.delete(f"/api/stickers/{english['id']}", params=await site.at()), 204)
    assert titles(await site.get()) == [("1", 0), ("Waarschuwing", 1)]
    await site.undo()
    assert titles(await site.get()) == [
        ("Second power source", 0), ("1", 1), ("Waarschuwing", 2)
    ]  # fmt: skip
    await refused(client.delete("/api/stickers/999", params=await site.at()), 404, "not_found")
    too_long = {"text": "x" * 1001}
    response = await client.put(url, json=too_long, params=await site.at())
    assert response.status_code == 422


async def test_a_cupboard_holds_as_many_stickers_and_a_site_as_many_cupboards_as_they_can(
    client, user
) -> None:
    site = await Builder.new(client)
    cupboard = await site.cupboard("Meter cupboard")
    for index in range(validation.MAX_STICKERS):
        await site.sticker(cupboard["id"], title=str(index))
    await refused(
        client.post(
            f"/api/cupboards/{cupboard['id']}/stickers",
            json={"title": "One more"},
            params=await site.at(),
        ),
        422,
        "too_many_stickers",
    )
    for index in range(1, validation.MAX_CUPBOARDS):
        await site.cupboard(f"C{index}")
    await refused(
        client.post(
            f"/api/sites/{site.site_id}/cupboards", json={"name": "Last"}, params=await site.at()
        ),
        422,
        "too_many_cupboards",
    )
    # A panel without a cupboard needs room for one of its own.
    await refused(
        client.post(
            f"/api/sites/{site.site_id}/panels", json={"name": "Alone"}, params=await site.at()
        ),
        422,
        "too_many_cupboards",
    )


async def test_a_panel_goes_to_its_place_in_another_cupboard(client, user) -> None:
    site = await Builder.new(client)
    left = await site.panel("Left", "Meter cupboard")
    right = await site.panel("Right", "Meter cupboard")
    shed = await site.panel("Shed", "Garden")
    url = f"/api/panels/{right['id']}"
    body = {"name": "Right", "cupboard_id": shed["cupboard_id"], "position": 0}
    moved = await ok(client.put(url, json=body, params=await site.at()))
    assert (moved["cupboard_id"], moved["position"]) == (shed["cupboard_id"], 0)
    whole = await site.get()
    assert [c["panel_ids"] for c in whole["cupboards"]] == [
        [left["id"]], [right["id"], shed["id"]]
    ]  # fmt: skip
    await site.undo()
    whole = await site.get()
    assert [c["panel_ids"] for c in whole["cupboards"]] == [
        [left["id"], right["id"]], [shed["id"]]
    ]  # fmt: skip
    unknown = {"name": "Shed", "cupboard_id": 999}
    await refused(
        client.post(f"/api/sites/{site.site_id}/panels", json=unknown, params=await site.at()),
        422,
        "unknown_cupboard",
    )

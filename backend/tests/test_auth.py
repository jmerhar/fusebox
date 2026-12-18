"""First-run setup, logging in and out, and the browsers logged in."""

import asyncio
import time
from pathlib import Path

import httpx
import pytest
from conftest import PASSWORD

import fusebox.auth
from fusebox.config import Settings


async def test_setup_is_needed_until_someone_exists(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/setup")).json() == {"required": True}

    response = await client.post(
        "/api/setup",
        json={"name": " Ana ", "login": " ANA ", "password": PASSWORD},
    )

    assert response.status_code == 201
    assert response.json() == {"id": 1, "name": "Ana", "login": "ana"}
    assert (await client.get("/api/auth/me")).json()["login"] == "ana"
    assert (await client.get("/api/setup")).json() == {"required": False}


async def test_setup_is_closed_once_done(client, user, new_client) -> None:
    async with new_client() as other:
        response = await other.post(
            "/api/setup", json={"name": "B", "login": "b", "password": PASSWORD}
        )

    assert (response.status_code, response.json()["detail"]) == (409, "already_set_up")


async def test_two_setups_at_once_make_one_account(new_client) -> None:
    body = {"name": "A", "login": "a", "password": PASSWORD}
    async with new_client() as first, new_client() as second:
        answers = await asyncio.gather(
            first.post("/api/setup", json=body), second.post("/api/setup", json=body)
        )

    assert sorted(answer.status_code for answer in answers) == [201, 409]


async def test_setup_wants_a_long_password(client: httpx.AsyncClient) -> None:
    short = await client.post("/api/setup", json={"name": "A", "login": "a", "password": "short"})
    assert (short.status_code, short.json()["detail"]) == (422, "password_too_short")


async def test_logging_in_and_out(user, new_client) -> None:
    async with new_client() as browser:
        assert (await browser.get("/api/auth/me")).status_code == 401
        response = await browser.post(
            "/api/auth/login", json={"login": "ANA", "password": PASSWORD}
        )
        assert response.status_code == 200
        assert (await browser.get("/api/auth/me")).json()["name"] == "Ana"

        assert (await browser.post("/api/auth/logout")).status_code == 204
        assert (await browser.get("/api/auth/me")).status_code == 401
        assert (await browser.post("/api/auth/logout")).status_code == 204


async def test_a_wrong_password_or_unknown_login_is_refused_alike(user, new_client) -> None:
    async with new_client() as browser:
        wrong = await browser.post(
            "/api/auth/login", json={"login": "ana", "password": "wrong password"}
        )
        nobody = await browser.post("/api/auth/login", json={"login": "bea", "password": PASSWORD})

    for response in (wrong, nobody):
        assert (response.status_code, response.json()["detail"]) == (401, "invalid_login")


async def test_too_many_failures_block_the_address(user, settings, new_client) -> None:
    async with new_client() as browser:
        for _ in range(settings.login_attempts_per_minute):
            await browser.post(
                "/api/auth/login", json={"login": "ana", "password": "wrong password"}
            )
        response = await browser.post(
            "/api/auth/login", json={"login": "ana", "password": PASSWORD}
        )

    assert (response.status_code, response.json()["detail"]) == (429, "too_many_attempts")


async def test_another_browser_can_be_logged_out(client, user, new_client) -> None:
    async with new_client() as phone:
        await phone.post("/api/auth/login", json={"login": "ana", "password": PASSWORD})
        sessions = (await client.get("/api/auth/sessions")).json()
        assert [session["current"] for session in sessions].count(True) == 1
        other = next(session for session in sessions if not session["current"])

        assert (await client.delete(f"/api/auth/sessions/{other['id']}")).status_code == 204
        assert (await phone.get("/api/auth/me")).status_code == 401
        assert (await client.delete(f"/api/auth/sessions/{other['id']}")).status_code == 404


class TestAttemptsSentTogether:
    """Failed logins sent at once from one address count against its limit as they arrive."""

    @pytest.fixture
    def settings(self, data_dir: Path) -> Settings:
        return Settings(data_dir=data_dir, static_dir=None, login_attempts_per_minute=3)

    async def test_with_a_password(self, user, new_client) -> None:
        async def attempt() -> int:
            async with new_client() as browser:
                body = {"login": "ana", "password": "wrong password"}
                return (await browser.post("/api/auth/login", json=body)).status_code

        answers = await asyncio.gather(*(attempt() for _ in range(9)))
        assert sorted(answers) == [401] * 3 + [429] * 6

    async def test_a_success_clears_the_count(self, user, new_client) -> None:
        async with new_client() as browser:
            wrong = {"login": "ana", "password": "wrong password"}
            for _ in range(2):
                assert (await browser.post("/api/auth/login", json=wrong)).status_code == 401
            right = {"login": "ana", "password": PASSWORD}
            assert (await browser.post("/api/auth/login", json=right)).status_code == 200
            for _ in range(3):
                assert (await browser.post("/api/auth/login", json=wrong)).status_code == 401
            assert (await browser.post("/api/auth/login", json=wrong)).status_code == 429


async def test_a_password_check_leaves_the_server_answering(user, new_client, monkeypatch) -> None:
    def slow_check(password_hash: str, password: str) -> bool:
        time.sleep(0.5)
        return False

    monkeypatch.setattr(fusebox.auth, "verify_password", slow_check)
    finished = []

    async def log_in() -> None:
        async with new_client() as browser:
            body = {"login": "ana", "password": "wrong password"}
            await browser.post("/api/auth/login", json=body)
            finished.append("login")

    async def check_health() -> None:
        await asyncio.sleep(0.1)
        async with new_client() as browser:
            await browser.get("/api/health")
            finished.append("health")

    await asyncio.gather(log_in(), check_health())
    assert finished == ["health", "login"]


async def test_a_login_naming_nobody_spends_a_password_check(user, new_client, monkeypatch) -> None:
    burned = []
    monkeypatch.setattr(fusebox.auth, "burn_password_check", burned.append)
    async with new_client() as browser:
        await browser.post("/api/auth/login", json={"login": "bea", "password": PASSWORD})

    assert burned == [PASSWORD]


async def test_setup_refuses_a_name_or_login_of_only_spaces(client) -> None:
    for name, login in (("   ", "ana"), ("Ana", " \t ")):
        body = {"name": name, "login": login, "password": PASSWORD}
        assert (await client.post("/api/setup", json=body)).status_code == 422
    assert (await client.get("/api/setup")).json() == {"required": True}

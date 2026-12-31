import hashlib
import hmac
import json
from urllib.parse import urlencode

import pytest

from app.auth.telegram import TelegramAuthError, validate_init_data


TOKEN = "123456:TEST_TOKEN_FOR_UNIT_TESTS_ONLY"


def make_init_data(user_id: int = 12345, auth_date: int = 1_700_000_000) -> str:
    values = {
        "auth_date": str(auth_date),
        "user": json.dumps(
            {"id": user_id, "first_name": "Test", "username": "tester"},
            separators=(",", ":"),
        ),
        "query_id": "test-query",
    }
    check_string = "\n".join(f"{key}={value}" for key, value in sorted(values.items()))
    secret = hmac.new(b"WebAppData", TOKEN.encode(), hashlib.sha256).digest()
    values["hash"] = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode(values)


def test_valid_init_data():
    user = validate_init_data(make_init_data(), TOKEN, now=1_700_000_100)
    assert user.id == 12345
    assert user.username == "tester"


def test_tampered_init_data_is_rejected():
    data = make_init_data().replace("tester", "attacker")
    with pytest.raises(TelegramAuthError):
        validate_init_data(data, TOKEN, now=1_700_000_100)


def test_expired_init_data_is_rejected():
    with pytest.raises(TelegramAuthError):
        validate_init_data(make_init_data(), TOKEN, now=1_700_100_000)


def test_future_auth_date_is_rejected():
    with pytest.raises(TelegramAuthError):
        validate_init_data(make_init_data(auth_date=1_700_000_200), TOKEN, now=1_700_000_100)



def test_require_pool_returns_service_unavailable_when_database_is_missing():
    from types import SimpleNamespace

    from fastapi import HTTPException

    from app.main import require_pool

    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(pool=None))
    )

    with pytest.raises(HTTPException) as error:
        require_pool(request)

    assert error.value.status_code == 503
    assert error.value.detail == "База данных игры пока не подключена."

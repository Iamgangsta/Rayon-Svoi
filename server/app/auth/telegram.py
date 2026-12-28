from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl


class TelegramAuthError(ValueError):
    """Raised when Telegram Web App init data is missing or invalid."""


@dataclass(frozen=True)
class TelegramUser:
    id: int
    username: str | None
    first_name: str | None


def validate_init_data(
    init_data: str,
    bot_token: str,
    *,
    max_age_seconds: int = 86_400,
    now: int | None = None,
) -> TelegramUser:
    if not init_data or len(init_data) > 16_384 or not bot_token:
        raise TelegramAuthError("Invalid Telegram init data")

    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
        values: dict[str, str] = {}
        for key, value in pairs:
            if key in values:
                raise TelegramAuthError("Duplicate init data field")
            values[key] = value

        received_hash = values.pop("hash", "")
        if len(received_hash) != 64:
            raise TelegramAuthError("Missing Telegram signature")

        check_string = "\n".join(
            f"{key}={value}" for key, value in sorted(values.items())
        )
        secret_key = hmac.new(
            b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256
        ).digest()
        calculated_hash = hmac.new(
            secret_key, check_string.encode("utf-8"), hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(calculated_hash, received_hash):
            raise TelegramAuthError("Invalid Telegram signature")

        timestamp = int(values["auth_date"])
        current_time = int(time.time()) if now is None else now
        if timestamp > current_time + 60 or current_time - timestamp > max_age_seconds:
            raise TelegramAuthError("Telegram session expired")

        user_data = json.loads(values["user"])
        user_id = int(user_data["id"])
        if user_id <= 0:
            raise TelegramAuthError("Invalid Telegram user")
        username = user_data.get("username")
        first_name = user_data.get("first_name")
        return TelegramUser(
            id=user_id,
            username=username if isinstance(username, str) else None,
            first_name=first_name if isinstance(first_name, str) else None,
        )
    except TelegramAuthError:
        raise
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise TelegramAuthError("Malformed Telegram init data") from exc

from __future__ import annotations

import os
import re
from pathlib import Path
from contextlib import asynccontextmanager
from uuid import UUID

import asyncpg
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

from app.auth.telegram import TelegramAuthError, TelegramUser, validate_init_data


DATABASE_URL = os.getenv("DATABASE_URL", "")
BOT_TOKEN = os.getenv("BOT_TOKEN", "")
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]
MAX_INIT_DATA_AGE = int(os.getenv("TELEGRAM_INIT_DATA_MAX_AGE", "86400"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    if DATABASE_URL:
        app.state.pool = await asyncpg.create_pool(
            DATABASE_URL,
            min_size=int(os.getenv("DB_POOL_MIN_SIZE", "2")),
            max_size=int(os.getenv("DB_POOL_MAX_SIZE", "10")),
            command_timeout=10,
        )
        schema_path = Path(__file__).resolve().parents[1] / "schema.sql"
        schema_sql = schema_path.read_text(encoding="utf-8")
        async with app.state.pool.acquire() as connection:
            await connection.execute(schema_sql)
    else:
        app.state.pool = None
    try:
        yield
    finally:
        if app.state.pool is not None:
            await app.state.pool.close()


app = FastAPI(title="РАЙОН: СВОИ API", version="0.1.0", lifespan=lifespan)
if CORS_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=CORS_ORIGINS,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "X-Telegram-Init-Data"],
    )


class DistrictCreate(BaseModel):
    name: str = Field(min_length=3, max_length=24)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        value = re.sub(r"\s+", " ", value).strip()
        if len(value) < 3 or len(value) > 24:
            raise ValueError("Название должно содержать от 3 до 24 символов.")
        return value


async def authenticated_user(
    x_telegram_init_data: str | None = Header(default=None, alias="X-Telegram-Init-Data"),
) -> TelegramUser:
    if not BOT_TOKEN:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Сервер авторизации ещё не настроен.",
        )
    if not x_telegram_init_data:
        raise HTTPException(status_code=401, detail="Открой игру через Telegram.")
    try:
        return validate_init_data(
            x_telegram_init_data, BOT_TOKEN, max_age_seconds=MAX_INIT_DATA_AGE
        )
    except TelegramAuthError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


async def ensure_player(pool: asyncpg.Pool, user: TelegramUser) -> UUID:
    row = await pool.fetchrow(
        """
        INSERT INTO players (telegram_user_id, telegram_username, first_name)
        VALUES ($1, $2, $3)
        ON CONFLICT (telegram_user_id) DO UPDATE SET
            telegram_username = EXCLUDED.telegram_username,
            first_name = EXCLUDED.first_name
        RETURNING id
        """,
        user.id,
        user.username,
        user.first_name,
    )
    return row["id"]


def require_pool(request: Request) -> asyncpg.Pool:
    pool = getattr(request.app.state, "pool", None)
    if pool is None:
        raise HTTPException(
            status_code=503, detail="База данных игры пока не подключена."
        )
    return pool


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/ready")
async def readiness(request: Request):
    pool = getattr(request.app.state, "pool", None)
    if pool is None:
        raise HTTPException(status_code=503, detail="Database is not configured")
    try:
        await pool.fetchval("SELECT 1")
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    return {"status": "ready"}


@app.get("/api/player/bootstrap")
async def player_bootstrap(
    user: TelegramUser = Depends(authenticated_user),
    pool: asyncpg.Pool = Depends(require_pool),
):
    async with pool.acquire() as connection:
        async with connection.transaction():
            player_id = await ensure_player(connection, user)
            row = await connection.fetchrow(
                "SELECT id, name FROM districts WHERE player_id = $1", player_id
            )
    district = (
        {"id": str(row["id"]), "name": row["name"]} if row is not None else None
    )
    return {"district": district}


@app.post("/api/districts", status_code=status.HTTP_201_CREATED)
async def create_district(
    payload: DistrictCreate,
    user: TelegramUser = Depends(authenticated_user),
    pool: asyncpg.Pool = Depends(require_pool),
):
    async with pool.acquire() as connection:
        async with connection.transaction():
            player_id = await ensure_player(connection, user)
            existing = await connection.fetchrow(
                "SELECT id, name FROM districts WHERE player_id = $1 FOR UPDATE",
                player_id,
            )
            if existing is not None:
                raise HTTPException(
                    status_code=409,
                    detail="У тебя уже есть район. Перезапусти игру, чтобы его загрузить.",
                )
            try:
                row = await connection.fetchrow(
                    """
                    INSERT INTO districts (player_id, name)
                    VALUES ($1, $2)
                    RETURNING id, name
                    """,
                    player_id,
                    payload.name,
                )
            except asyncpg.UniqueViolationError as exc:
                raise HTTPException(
                    status_code=409, detail="Район уже создан."
                ) from exc
    return {"district": {"id": str(row["id"]), "name": row["name"]}}


# The registry is deliberately data-driven: future updates can add slots without
# changing the API contract. Slot IDs must match the client's constructionSlots.ts.
CONSTRUCTION_SLOT_IDS = {f"plot-{index:02d}" for index in range(1, 7)}
BUILDING_TYPES = {"kiosk", "shop", "workshop", "garage", "cafe", "clubhouse"}


class ConstructionPlace(BaseModel):
    slot_id: str = Field(pattern=r"^plot-[0-9]{2,}$")
    building_type: str = Field(min_length=2, max_length=40)


@app.get("/api/districts/{district_id}/construction")
async def get_construction(
    district_id: UUID,
    user: TelegramUser = Depends(authenticated_user),
    pool: asyncpg.Pool = Depends(require_pool),
):
    async with pool.acquire() as connection:
        district = await connection.fetchrow(
            """
            SELECT d.id FROM districts d
            JOIN players p ON p.id = d.player_id
            WHERE d.id = $1 AND p.telegram_user_id = $2
            """,
            district_id, user.id,
        )
        if district is None:
            raise HTTPException(status_code=404, detail="Район не найден.")
        rows = await connection.fetch(
            """
            SELECT slot_id, building_type, status, placed_at
            FROM district_buildings
            WHERE district_id = $1
            ORDER BY slot_id
            """,
            district_id,
        )
    return {"buildings": [
        {"slot_id": row["slot_id"], "building_type": row["building_type"],
         "status": row["status"], "placed_at": row["placed_at"].isoformat()}
        for row in rows
    ]}


@app.post("/api/districts/{district_id}/construction", status_code=status.HTTP_201_CREATED)
async def place_building(
    district_id: UUID,
    payload: ConstructionPlace,
    user: TelegramUser = Depends(authenticated_user),
    pool: asyncpg.Pool = Depends(require_pool),
):
    if payload.slot_id not in CONSTRUCTION_SLOT_IDS:
        raise HTTPException(status_code=400, detail="Неизвестная строительная площадка.")
    if payload.building_type not in BUILDING_TYPES:
        raise HTTPException(status_code=400, detail="Неизвестный тип здания.")
    async with pool.acquire() as connection:
        async with connection.transaction():
            district = await connection.fetchrow(
                """
                SELECT d.id FROM districts d
                JOIN players p ON p.id = d.player_id
                WHERE d.id = $1 AND p.telegram_user_id = $2
                FOR UPDATE OF d
                """,
                district_id, user.id,
            )
            if district is None:
                raise HTTPException(status_code=404, detail="Район не найден.")
            try:
                row = await connection.fetchrow(
                    """
                    INSERT INTO district_buildings (district_id, slot_id, building_type)
                    VALUES ($1, $2, $3)
                    RETURNING slot_id, building_type, status, placed_at
                    """,
                    district_id, payload.slot_id, payload.building_type,
                )
            except asyncpg.UniqueViolationError as exc:
                raise HTTPException(status_code=409, detail="Эта площадка уже занята.") from exc
    return {"building": {
        "slot_id": row["slot_id"], "building_type": row["building_type"],
        "status": row["status"], "placed_at": row["placed_at"].isoformat()
    }}

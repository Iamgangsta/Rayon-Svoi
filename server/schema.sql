CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS players (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    telegram_user_id BIGINT NOT NULL UNIQUE,
    telegram_username VARCHAR(64),
    first_name VARCHAR(128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS districts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    name VARCHAR(24) NOT NULL,
    initial_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT districts_name_length CHECK (char_length(name) BETWEEN 3 AND 24)
);

CREATE INDEX IF NOT EXISTS idx_players_telegram_user_id
    ON players (telegram_user_id);
CREATE INDEX IF NOT EXISTS idx_districts_player_id
    ON districts (player_id);


-- Persistent construction state. The district+slot unique key prevents
-- two buildings from occupying the same plot, including concurrent requests.
CREATE TABLE IF NOT EXISTS district_buildings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    district_id UUID NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
    slot_id VARCHAR(32) NOT NULL,
    building_type VARCHAR(40) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'placed',
    placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT district_buildings_slot_unique UNIQUE (district_id, slot_id),
    CONSTRAINT district_buildings_status CHECK (status IN ('placed', 'building', 'complete'))
);

CREATE INDEX IF NOT EXISTS idx_district_buildings_district
    ON district_buildings (district_id);

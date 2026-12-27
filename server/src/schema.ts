import { DISTRICT_LEVEL_THRESHOLDS } from '@rayon/shared';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  tg_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  banned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS player_profiles (
  user_id INT PRIMARY KEY REFERENCES users(id),
  level INT NOT NULL DEFAULT 1,
  xp INT NOT NULL DEFAULT 0,
  achievements TEXT[] NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS wallets (
  user_id INT PRIMARY KEY REFERENCES users(id),
  rubles INT NOT NULL DEFAULT 0 CHECK (rubles >= 0),
  materials INT NOT NULL DEFAULT 0 CHECK (materials >= 0),
  authority INT NOT NULL DEFAULT 0 CHECK (authority >= 0)
);
CREATE TABLE IF NOT EXISTS operations (
  user_id INT NOT NULL REFERENCES users(id),
  operation_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);
CREATE TABLE IF NOT EXISTS ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  operation_id TEXT NOT NULL,
  resource TEXT NOT NULL,
  delta INT NOT NULL,
  balance_after INT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_user_idx ON ledger(user_id, id DESC);
CREATE TABLE IF NOT EXISTS districts (
  id SERIAL PRIMARY KEY,
  user_id INT UNIQUE NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  name_lower TEXT UNIQUE NOT NULL,
  emblem TEXT NOT NULL,
  color TEXT NOT NULL,
  authority_earned INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE districts ADD COLUMN IF NOT EXISTS prestige INT NOT NULL DEFAULT 0;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS authority_earned INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS districts_rank_idx ON districts(prestige DESC, id);
CREATE INDEX IF NOT EXISTS wallets_authority_idx ON wallets(authority_earned DESC, user_id);
CREATE TABLE IF NOT EXISTS buildings (
  id SERIAL PRIMARY KEY,
  district_id INT NOT NULL REFERENCES districts(id),
  cell INT NOT NULL,
  type TEXT NOT NULL,
  level INT NOT NULL DEFAULT 0,
  build_target_level INT,
  build_finish_at TIMESTAMPTZ,
  last_collect_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (district_id, cell)
);
-- Двор 8x8: купленные закрытые клетки. source='purchase' — куплена игроком (влияет на цену следующей),
-- source='legacy' — сохранена при переезде со старого поля 6x6 (бесплатно, на цену не влияет).
ALTER TABLE districts ADD COLUMN IF NOT EXISTS grid_size INT NOT NULL DEFAULT 6;
ALTER TABLE districts ALTER COLUMN grid_size SET DEFAULT 8;
CREATE TABLE IF NOT EXISTS district_cells (
  district_id INT NOT NULL REFERENCES districts(id),
  cell INT NOT NULL,
  source TEXT NOT NULL DEFAULT 'purchase',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (district_id, cell)
);
-- Одноразовый переезд старых районов (поле 6x6) на поле 8x8: клетка (i,j) -> (i+1,j+1), то есть
-- прежнее поле встаёт в центр. Здания остаются на своих местах; всё, что у игрока было открыто
-- за пределами стартового центра 4x4, сохраняется как 'legacy'. Повторный запуск ничего не меняет.
DO $mig$
DECLARE ids INT[];
BEGIN
  PERFORM pg_advisory_xact_lock(727002);
  SELECT array_agg(id) INTO ids FROM districts WHERE grid_size = 6;
  IF ids IS NOT NULL THEN
    UPDATE buildings SET cell = cell + 100000 WHERE district_id = ANY(ids);
    UPDATE buildings SET cell = ((cell - 100000) / 6 + 1) * 8 + ((cell - 100000) % 6) + 1
      WHERE district_id = ANY(ids) AND cell >= 100000;
    INSERT INTO district_cells(district_id, cell, source)
      SELECT d.id, r * 8 + c, 'legacy'
      FROM districts d
      CROSS JOIN generate_series(1, 6) r
      CROSS JOIN generate_series(1, 6) c
      WHERE d.id = ANY(ids)
        AND NOT (r BETWEEN 2 AND 5 AND c BETWEEN 2 AND 5)
        AND (d.prestige >= ${DISTRICT_LEVEL_THRESHOLDS[2]}
             OR EXISTS (SELECT 1 FROM buildings b WHERE b.district_id = d.id AND b.cell = r * 8 + c))
      ON CONFLICT DO NOTHING;
    UPDATE districts SET grid_size = 8 WHERE id = ANY(ids);
  END IF;
END
$mig$;
CREATE TABLE IF NOT EXISTS gangs (
  id SERIAL PRIMARY KEY,
  user_id INT UNIQUE NOT NULL REFERENCES users(id),
  district_id INT NOT NULL REFERENCES districts(id),
  name TEXT NOT NULL,
  name_lower TEXT UNIQUE NOT NULL,
  emblem TEXT NOT NULL,
  motto TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS quest_progress (
  user_id INT NOT NULL REFERENCES users(id),
  quest_id TEXT NOT NULL,
  period TEXT NOT NULL,
  progress INT NOT NULL DEFAULT 0,
  claimed BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, quest_id, period)
);
CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  props JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- once_key заполняется только для одноразовых событий; обычная аналитика
-- по-прежнему может содержать много событий с одинаковым name.
ALTER TABLE events ADD COLUMN IF NOT EXISTS once_key TEXT;
-- Сохраняем идемпотентность и для одноразовых событий, записанных до этой миграции.
-- Если в старых данных уже есть дубликаты, закрепляем один экземпляр, остальные
-- остаются обычной исторической аналитикой и не мешают созданию уникального индекса.
WITH ranked_once_events AS (
  SELECT id, user_id, name,
         row_number() OVER (PARTITION BY user_id, name ORDER BY id) AS rn
  FROM events
  WHERE name = ANY(ARRAY[
    'signup',
    'onboarding_district_created',
    'first_build',
    'first_collect',
    'first_quest_claimed',
    'tutorial_completed',
    'onboarding_gang_created'
  ]::text[])
    AND once_key IS NULL
)
UPDATE events e
SET once_key = e.name
FROM ranked_once_events r
WHERE e.id = r.id AND r.rn = 1;

CREATE UNIQUE INDEX IF NOT EXISTS events_once_user_name_idx
  ON events(user_id, once_key) WHERE once_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_name_idx ON events(name, created_at);
CREATE INDEX IF NOT EXISTS events_user_idx ON events(user_id, name);
CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  author TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Обучение: этап хранится на сервере. 1..5 — текущий этап, 6 — обучение пройдено.
-- Одноразовая миграция: у кого уже есть здания (или прогресс прежних обучающих заданий) обучение
-- считается пройденным — они не начинают заново, награды им не выдаются повторно. Остальные — с этапа 1.
-- tutorial_collected — сервер видел, что материалы Гаража реально собраны (факт для этапа 3).
DO $tut$
BEGIN
  PERFORM pg_advisory_xact_lock(727003);
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'player_profiles' AND column_name = 'tutorial_stage'
  ) THEN
    ALTER TABLE player_profiles ADD COLUMN tutorial_stage INT NOT NULL DEFAULT 1;
    ALTER TABLE player_profiles ADD COLUMN tutorial_collected BOOLEAN NOT NULL DEFAULT false;
    UPDATE player_profiles p SET tutorial_stage = 6
    WHERE EXISTS (SELECT 1 FROM districts d JOIN buildings b ON b.district_id = d.id WHERE d.user_id = p.user_id)
       OR EXISTS (SELECT 1 FROM quest_progress q
                  WHERE q.user_id = p.user_id AND q.quest_id IN ('t_build', 't_collect') AND q.progress > 0);
  END IF;
END
$tut$;
CREATE OR REPLACE FUNCTION ledger_append_only() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'ledger is append-only'; END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ledger_no_change ON ledger;
CREATE TRIGGER ledger_no_change BEFORE UPDATE OR DELETE ON ledger
  FOR EACH ROW EXECUTE FUNCTION ledger_append_only();
`;

ALTER TABLE items DROP CONSTRAINT items_category_check;
ALTER TABLE items ADD CONSTRAINT items_category_check CHECK
  (category IN ('electronics','appliances','furniture','transportation','hobby','other'));
ALTER TABLE items ADD COLUMN kind TEXT,
  ADD COLUMN valuation_mode TEXT CHECK (valuation_mode IN ('unknown','manual','depreciation')),
  ADD COLUMN valuation_date DATE;
UPDATE items SET valuation_mode = CASE
  WHEN residual_value IS NOT NULL THEN 'manual'
  WHEN category = 'electronics' THEN 'depreciation' ELSE 'unknown' END;
ALTER TABLE items ALTER COLUMN valuation_mode SET DEFAULT 'unknown';
ALTER TABLE items ALTER COLUMN valuation_mode SET NOT NULL;

ALTER TABLE item_expenses ADD COLUMN outcome TEXT CHECK (outcome IN ('resolved','monitoring','unresolved')),
  ADD COLUMN next_maintenance_date DATE;

CREATE TABLE item_checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  expense_id UUID UNIQUE REFERENCES item_expenses(id) ON DELETE CASCADE,
  recorded_at DATE NOT NULL,
  usage TEXT CHECK (usage IN ('frequent','occasional','dormant','unknown')),
  affection TEXT CHECK (affection IN ('loved','neutral','outgrown','unknown')),
  condition TEXT CHECK (condition IN ('good','care','impaired','unknown')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX item_checkins_history ON item_checkins(item_id, recorded_at DESC, created_at DESC);
CREATE TRIGGER trg_checkins_updated_at BEFORE UPDATE ON item_checkins
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE item_images (
  item_id UUID PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  content BYTEA NOT NULL,
  thumbnail BYTEA NOT NULL
);

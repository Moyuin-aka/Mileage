-- Parent / child links between assets.
--
-- A relation expresses "these two things form one setup" — it deliberately
-- carries no money. Every asset keeps its own purchase price, expenses,
-- residual value, sale record and lifecycle; nothing is inherited or merged.
--
-- Only one level is supported: a child may not itself have children, and a
-- parent may not itself have a parent. Those rules need row locks to hold under
-- concurrency, so they are enforced in the API (see src/relations.ts). The
-- partial unique indexes below are the last line of defence.
CREATE TABLE asset_relations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  child_item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Set instead of deleting the row, so the history of "this lens used to be
  -- on that body" survives. Queries treat detached_at IS NULL as active.
  detached_at TIMESTAMPTZ,
  CONSTRAINT asset_relations_no_self_link CHECK (parent_item_id <> child_item_id)
);

-- Each child has at most one active parent, so a lens cannot belong to two
-- bodies at once.
CREATE UNIQUE INDEX asset_relations_one_parent
  ON asset_relations (child_item_id)
  WHERE detached_at IS NULL;

-- The same pair cannot be linked twice while both links are active.
CREATE UNIQUE INDEX asset_relations_unique_pair
  ON asset_relations (parent_item_id, child_item_id)
  WHERE detached_at IS NULL;

-- Listing a parent's children is the hot path (item detail page).
CREATE INDEX asset_relations_parent_active
  ON asset_relations (parent_item_id)
  WHERE detached_at IS NULL;

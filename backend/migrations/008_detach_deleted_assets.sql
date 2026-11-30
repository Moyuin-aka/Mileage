-- Repair links left active by older versions when an endpoint was soft-deleted.
-- Keep the history and all asset ledgers intact.
UPDATE asset_relations r
SET detached_at = NOW()
WHERE r.detached_at IS NULL
  AND EXISTS (
    SELECT 1 FROM items i
    WHERE i.id IN (r.parent_item_id, r.child_item_id)
      AND i.deleted_at IS NOT NULL
  );

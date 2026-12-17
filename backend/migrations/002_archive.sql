-- Stage 2.6 — archive instead of delete.
-- A vehicle or driver with history (trips, fuel, maintenance, expenses) is archived:
-- hidden from lists and pickers, but kept so old trips and reports still show its name.
-- One with no history at all is still deleted outright.

ALTER TABLE vehicles ADD COLUMN archived_at DATETIME NULL;
ALTER TABLE drivers  ADD COLUMN archived_at DATETIME NULL;

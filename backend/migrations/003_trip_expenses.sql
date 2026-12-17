-- Stage 2.7 — trip expenses.
-- An expense can belong to a trip (tolls, driver food, lodging, on-road repairs …)
-- so each trip's real cost and profit can be reported. Expenses without a trip
-- (insurance, permits) stay vehicle-level. Existing rows keep trip_id NULL.

ALTER TABLE expenses
  ADD COLUMN trip_id INT NULL AFTER vehicle_id,
  ADD CONSTRAINT fk_expense_trip FOREIGN KEY (trip_id) REFERENCES trips(id);

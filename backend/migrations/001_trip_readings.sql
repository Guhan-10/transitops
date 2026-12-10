-- Stage 2.3 — trip readings.
-- Adds what a trip needs to report distance actually driven:
--   start_odometer   vehicle odometer when the trip was dispatched
--   actual_distance  final_odometer - start_odometer, set when the trip is completed
--   dispatched_at / completed_at
--
-- Trips completed under v1 never recorded a start reading, so their actual_distance
-- stays NULL ("no actual distance") and they are left out of fuel-efficiency figures.
-- Trips that are still Dispatched get the vehicle's current odometer as their start:
-- v1 only moves the odometer when a trip completes, so it has not changed since dispatch.

ALTER TABLE trips
  ADD COLUMN start_odometer  DECIMAL(12,2) NULL AFTER revenue,
  ADD COLUMN actual_distance DECIMAL(12,2) NULL AFTER final_odometer,
  ADD COLUMN dispatched_at   DATETIME      NULL AFTER created_at,
  ADD COLUMN completed_at    DATETIME      NULL AFTER dispatched_at;

UPDATE trips t
  JOIN vehicles v ON v.id = t.vehicle_id
   SET t.start_odometer = v.odometer
 WHERE t.status = 'Dispatched';

ALTER TABLE trips
  ADD CONSTRAINT chk_trips_final_after_start
    CHECK (final_odometer IS NULL OR start_odometer IS NULL OR final_odometer >= start_odometer),
  ADD CONSTRAINT chk_trips_actual_distance
    CHECK (actual_distance IS NULL OR actual_distance >= 0);

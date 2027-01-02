BEGIN;
ALTER TABLE ride_trips
  ADD COLUMN ride_type text NOT NULL DEFAULT 'standard'
    CHECK (ride_type IN ('standard','comfort','xl')),
  ADD COLUMN seats_required smallint NOT NULL DEFAULT 1
    CHECK (seats_required BETWEEN 1 AND 20);
COMMIT;

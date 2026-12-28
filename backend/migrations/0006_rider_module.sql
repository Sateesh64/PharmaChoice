-- The rider module: where the search for a rider stands, and since when a rider is online.
ALTER TABLE medicine_requests
  ADD COLUMN rider_search_step  TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'which distance is asked next: 0 = the first of rider.search_radii_km' AFTER next_round_at,
  ADD COLUMN rider_search_round SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'counts every round of this order and never goes back' AFTER rider_search_step,
  ADD COLUMN next_rider_round_at DATETIME(3) NULL COMMENT 'when the next riders are asked; NULL while no rider is needed' AFTER rider_search_round,
  ADD COLUMN rider_alerted_at   DATETIME(3) NULL COMMENT 'nobody nearby accepted, so an administrator should look' AFTER next_rider_round_at,
  ADD KEY ix_requests_next_rider (next_rider_round_at);

-- The last round repeats every minute, which can pass 255 when no rider is found for hours.
ALTER TABLE rider_assignments
  MODIFY COLUMN search_round SMALLINT UNSIGNED NOT NULL DEFAULT 1;

ALTER TABLE riders
  ADD COLUMN online_since DATETIME(3) NULL AFTER is_online;

-- Orders that were paid before riders existed are waiting for one now.
UPDATE medicine_requests SET next_rider_round_at = NOW(3) WHERE status = 'paid';

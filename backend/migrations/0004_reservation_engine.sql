-- The reservation engine: when a search for nearby pharmacies began, and when it goes further.
ALTER TABLE medicine_requests
  ADD COLUMN search_started_at DATETIME(3) NULL COMMENT 'refusals and attempts before this moment do not count in the nearby search' AFTER search_radius_km,
  ADD COLUMN next_round_at     DATETIME(3) NULL COMMENT 'when the next pharmacies are asked; NULL while no search is running' AFTER search_started_at,
  ADD KEY ix_requests_next_round (next_round_at);

-- Nearby requests saved by an earlier version were never sent to anyone. The background worker sends them now.
UPDATE medicine_requests SET search_started_at = NOW(3), next_round_at = NOW(3) WHERE selection_mode = 'nearby' AND status = 'submitted';

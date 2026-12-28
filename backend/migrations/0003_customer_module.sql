-- The customer module: which districts each service area covers, and a faster order list.
ALTER TABLE service_areas
  ADD COLUMN state     VARCHAR(80) NOT NULL DEFAULT '' AFTER name,
  ADD COLUMN districts JSON NULL COMMENT 'revenue districts an address may choose, for example ["Hyderabad"]' AFTER state;

ALTER TABLE medicine_requests
  ADD KEY ix_requests_customer_page (customer_id, public_id);

-- The admin module: faster lists and reports, and which kind of account a message was written for.
ALTER TABLE medicine_requests
  ADD KEY ix_requests_created (created_at),
  ADD KEY ix_requests_delivered (delivered_at);

ALTER TABLE complaint_messages
  ADD COLUMN sender_role ENUM('customer','pharmacy','rider','admin') NOT NULL AFTER sender_id;

ALTER TABLE reviews
  ADD COLUMN hidden_reason VARCHAR(300) NULL COMMENT 'why an administrator hid it' AFTER is_hidden,
  ADD KEY ix_reviews_rating (rating);

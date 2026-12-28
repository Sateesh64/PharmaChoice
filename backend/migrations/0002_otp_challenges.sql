-- Each code belongs to one challenge. The browser sends the challenge back with the code, so a code
-- requested by one person can never complete a sign-in or registration that someone else started.
-- user_id is NULL when a code was requested for a contact that has no account. No message is sent
-- then, but the reply looks the same, so nobody can use it to discover who has an account.
ALTER TABLE otp_requests
  ADD COLUMN public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL AFTER id,
  ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER public_id,
  ADD UNIQUE KEY uq_otp_public_id (public_id),
  ADD KEY ix_otp_user (user_id),
  ADD CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users (id);

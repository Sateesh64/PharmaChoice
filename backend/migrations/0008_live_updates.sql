-- Phase 10: live updates, notifications by push and email, announcements, chat.

-- What happened, saved in the same transaction as the change itself. The API then tells people about it.
-- A row without handled_at is still to do, so nothing is lost when a server stops at the wrong moment.
CREATE TABLE app_events (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  type         VARCHAR(40)     NOT NULL,
  data         JSON            NOT NULL COMMENT 'Internal numbers only, never names, medicines or codes',
  tries        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_try_at  DATETIME(3)     NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT 'NULL when done or given up',
  handled_at   DATETIME(3)     NULL,
  created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_app_events_waiting (next_try_at, id),
  KEY ix_app_events_created (created_at)
) ENGINE=InnoDB;

-- Browsers that may receive push notifications. Used only while the sign-in they belong to is open.
CREATE TABLE push_devices (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  session_id   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'user_sessions.family_id',
  token        VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'The installation ID from Firebase',
  created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_devices_token (token),
  KEY ix_push_devices_user (user_id),
  CONSTRAINT fk_push_devices_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE announcements (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  audience     ENUM('customers','pharmacies','riders') NOT NULL,
  title        VARCHAR(120)    NOT NULL,
  body         VARCHAR(400)    NOT NULL,
  recipients   INT UNSIGNED    NULL COMMENT 'Known once it was handed out',
  created_by   BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_announcements_public_id (public_id),
  KEY ix_announcements_creator (created_by),
  CONSTRAINT fk_announcements_creator FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;

-- "not_sent" means that this channel is not used for the message. "waiting" is still to be sent.
ALTER TABLE notifications
  MODIFY push_status ENUM('not_sent','waiting','sent','failed') NOT NULL DEFAULT 'not_sent',
  ADD COLUMN email_status ENUM('not_sent','waiting','sent','failed') NOT NULL DEFAULT 'not_sent' AFTER push_status,
  ADD COLUMN send_tries TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER email_status,
  ADD COLUMN next_send_at DATETIME(3) NULL COMMENT 'NULL when nothing is left to send' AFTER send_tries,
  ADD KEY ix_notifications_sending (next_send_at),
  ADD KEY ix_notifications_created (created_at);

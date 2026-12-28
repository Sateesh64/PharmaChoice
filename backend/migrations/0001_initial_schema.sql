-- PharmaChoice database schema (medicine ordering and delivery platform)
-- Target: MySQL 8.4 LTS, InnoDB, utf8mb4
-- Run: npm run db:migrate
--
-- Conventions
--   * id          internal BIGINT key, never sent to the browser
--   * public_id   26-character ULID, the only identifier used in URLs and APIs
--   * money       DECIMAL(12,2) in INR; the backend calculates in whole paise
--   * time        DATETIME(3) in UTC; the website shows Asia/Kolkata
--   * deletes     foreign keys RESTRICT; accounts are suspended or anonymised, never deleted
--   * live_*      generated columns that hold a value only while a row is live, so a UNIQUE
--                 index on them allows one live row and keeps every old row as history

SET time_zone = '+00:00';

-- ============================================================ 1. AUTHENTICATION AND PEOPLE

CREATE TABLE users (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  full_name         VARCHAR(120) NOT NULL,
  phone             VARCHAR(16) NULL COMMENT 'E.164, for example +919876543210',
  email             VARCHAR(190) NULL,
  password_hash     VARCHAR(100) NULL COMMENT 'bcrypt; NULL for people who sign in only with a code',
  phone_verified_at DATETIME(3) NULL,
  email_verified_at DATETIME(3) NULL,
  failed_logins     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until      DATETIME(3) NULL,
  status            ENUM('pending','active','suspended','deleted') NOT NULL DEFAULT 'pending' COMMENT 'pending until a contact is verified',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_public_id (public_id),
  UNIQUE KEY uq_users_phone (phone),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_status (status, created_at),
  KEY ix_users_name (full_name),
  CONSTRAINT ck_users_contact CHECK (phone IS NOT NULL OR email IS NOT NULL OR status = 'deleted')
) ENGINE=InnoDB;

CREATE TABLE roles (
  id          SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(40) NOT NULL COMMENT 'customer, pharmacy, rider, admin',
  name        VARCHAR(80) NOT NULL,
  permissions JSON NOT NULL COMMENT 'array of permission strings',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (code)
) ENGINE=InnoDB;

CREATE TABLE user_roles (
  user_id    BIGINT UNSIGNED NOT NULL,
  role_id    SMALLINT UNSIGNED NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'which dashboard opens after sign-in',
  granted_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  live_primary_user_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(is_primary = 1, user_id, NULL)) VIRTUAL,
  PRIMARY KEY (user_id, role_id),
  UNIQUE KEY uq_user_roles_one_primary (live_primary_user_id),
  KEY ix_user_roles_role (role_id),
  KEY ix_user_roles_granter (granted_by),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id),
  CONSTRAINT fk_user_roles_granter FOREIGN KEY (granted_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE otp_requests (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  destination  VARCHAR(190) NOT NULL COMMENT 'phone or email the code was sent to',
  channel      ENUM('sms','email') NOT NULL,
  purpose      ENUM('register','login','second_factor','reset_password','change_contact') NOT NULL,
  code_hash    CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'HMAC-SHA-256; the code itself is never stored',
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,
  expires_at   DATETIME(3) NOT NULL,
  consumed_at  DATETIME(3) NULL,
  request_ip   VARCHAR(45) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_otp_lookup (destination, purpose, created_at),
  KEY ix_otp_expiry (expires_at),
  CONSTRAINT ck_otp_attempts CHECK (attempts <= max_attempts)
) ENGINE=InnoDB;

CREATE TABLE user_sessions (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id            BIGINT UNSIGNED NOT NULL,
  family_id          CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'shared by every token rotated from one sign-in',
  refresh_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_agent         VARCHAR(300) NULL,
  ip_address         VARCHAR(45) NULL,
  fcm_token          VARCHAR(255) NULL,
  expires_at         DATETIME(3) NOT NULL,
  rotated_at         DATETIME(3) NULL,
  revoked_at         DATETIME(3) NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token (refresh_token_hash),
  KEY ix_sessions_family (family_id),
  KEY ix_sessions_user (user_id, revoked_at, expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE files (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  purpose     ENUM('prescription','reference','pharmacy_document','rider_document','medicine_image','bill','chat','proof','complaint') NOT NULL,
  storage_key VARCHAR(400) NOT NULL COMMENT 'private S3 object; opened only through short-lived signed URLs',
  mime_type   VARCHAR(100) NOT NULL,
  size_bytes  INT UNSIGNED NOT NULL,
  status      ENUM('pending','ready','rejected') NOT NULL DEFAULT 'pending',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_files_public_id (public_id),
  UNIQUE KEY uq_files_storage_key (storage_key),
  KEY ix_files_uploader (uploaded_by, created_at),
  CONSTRAINT fk_files_uploader FOREIGN KEY (uploaded_by) REFERENCES users (id),
  CONSTRAINT ck_files_size CHECK (size_bytes > 0)
) ENGINE=InnoDB;

CREATE TABLE customer_addresses (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  label         ENUM('home','office','other') NOT NULL DEFAULT 'home',
  contact_name  VARCHAR(120) NOT NULL,
  contact_phone VARCHAR(16) NOT NULL,
  line1 VARCHAR(200) NOT NULL,
  line2 VARCHAR(200) NULL,
  city VARCHAR(80) NOT NULL,
  district VARCHAR(80) NOT NULL COMMENT 'revenue district, used in the medicine delivery check',
  state VARCHAR(80) NOT NULL,
  pincode CHAR(6) NOT NULL,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  landmark      VARCHAR(120) NULL,
  is_default    TINYINT(1) NOT NULL DEFAULT 0,
  archived_at   DATETIME(3) NULL,
  live_default_user_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(is_default = 1 AND archived_at IS NULL, user_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_addresses_public_id (public_id),
  UNIQUE KEY uq_addresses_one_default (live_default_user_id),
  KEY ix_addresses_user (user_id, archived_at),
  CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT ck_addresses_pincode CHECK (REGEXP_LIKE(pincode, '^[1-9][0-9]{5}$'))
) ENGINE=InnoDB;

-- ============================================================ 2. CONFIGURATION

CREATE TABLE service_areas (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(80) NOT NULL,
  latitude   DECIMAL(9,6) NOT NULL,
  longitude  DECIMAL(9,6) NOT NULL,
  radius_km  DECIMAL(5,2) NOT NULL,
  is_active  TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_service_areas_name (name)
) ENGINE=InnoDB;

CREATE TABLE platform_settings (
  setting_key   VARCHAR(80) NOT NULL,
  setting_value JSON NOT NULL,
  description   VARCHAR(300) NOT NULL,
  updated_by    BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (setting_key),
  KEY ix_settings_user (updated_by),
  CONSTRAINT fk_settings_user FOREIGN KEY (updated_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE delivery_fee_rules (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  service_area_id     INT UNSIGNED NOT NULL,
  base_fee            DECIMAL(12,2) NOT NULL,
  included_km         DECIMAL(5,2) NOT NULL,
  per_km_fee          DECIMAL(12,2) NOT NULL,
  platform_fee        DECIMAL(12,2) NOT NULL DEFAULT 0,
  service_tax_percent DECIMAL(5,2) NOT NULL COMMENT 'tax on delivery and platform fees',
  rider_share_percent DECIMAL(5,2) NOT NULL COMMENT 'part of the delivery fee the rider earns',
  effective_from      DATETIME(3) NOT NULL,
  effective_to        DATETIME(3) NULL,
  created_by          BIGINT UNSIGNED NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_delivery_fee_start (service_area_id, effective_from),
  KEY ix_delivery_fee_creator (created_by),
  CONSTRAINT fk_delivery_fee_area FOREIGN KEY (service_area_id) REFERENCES service_areas (id),
  CONSTRAINT fk_delivery_fee_creator FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT ck_delivery_fee_share CHECK (rider_share_percent BETWEEN 0 AND 100),
  CONSTRAINT ck_delivery_fee_dates CHECK (effective_to IS NULL OR effective_to > effective_from)
) ENGINE=InnoDB;

-- ============================================================ 3. MEDICINE CATALOGUE

CREATE TABLE medicine_categories (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  parent_id  INT UNSIGNED NULL,
  slug       VARCHAR(80) NOT NULL,
  name       VARCHAR(120) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_active  TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_medicine_categories_slug (slug),
  KEY ix_medicine_categories_parent (parent_id, sort_order),
  CONSTRAINT fk_medicine_categories_parent FOREIGN KEY (parent_id) REFERENCES medicine_categories (id)
) ENGINE=InnoDB;

CREATE TABLE medicines (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  category_id       INT UNSIGNED NOT NULL,
  brand_name        VARCHAR(160) NOT NULL,
  generic_name      VARCHAR(255) NOT NULL COMMENT 'composition',
  manufacturer      VARCHAR(160) NOT NULL,
  dosage_form       VARCHAR(60) NOT NULL COMMENT 'tablet, syrup, injection',
  strength          VARCHAR(80) NOT NULL,
  pack_size         VARCHAR(60) NOT NULL COMMENT 'for example strip of 10',
  description       VARCHAR(1000) NULL,
  drug_schedule     ENUM('none','G','H','H1','X','narcotic') NOT NULL DEFAULT 'none',
  prescription_rule ENUM('not_required','required','prohibited') NOT NULL COMMENT 'set by admin; prohibited = cannot be ordered here',
  image_file_id     BIGINT UNSIGNED NULL,
  status            ENUM('pending_review','active','archived') NOT NULL DEFAULT 'pending_review' COMMENT 'pharmacies may propose, admin activates',
  proposed_by       BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_medicines_public_id (public_id),
  UNIQUE KEY uq_medicines_product (brand_name, strength, dosage_form, pack_size, manufacturer),
  KEY ix_medicines_generic (generic_name, strength),
  KEY ix_medicines_category (category_id, status, brand_name),
  KEY ix_medicines_image (image_file_id),
  KEY ix_medicines_proposer (proposed_by),
  FULLTEXT KEY fx_medicines_search (brand_name, generic_name),
  CONSTRAINT fk_medicines_category FOREIGN KEY (category_id) REFERENCES medicine_categories (id),
  CONSTRAINT fk_medicines_image FOREIGN KEY (image_file_id) REFERENCES files (id),
  CONSTRAINT fk_medicines_proposer FOREIGN KEY (proposed_by) REFERENCES users (id),
  CONSTRAINT ck_medicines_schedule CHECK (
    (drug_schedule IN ('none','G'))
    OR (drug_schedule IN ('H','H1') AND prescription_rule <> 'not_required')
    OR (drug_schedule IN ('X','narcotic') AND prescription_rule = 'prohibited'))
) ENGINE=InnoDB;

-- ============================================================ 4. PHARMACIES

CREATE TABLE pharmacies (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  owner_user_id           BIGINT UNSIGNED NOT NULL,
  service_area_id         INT UNSIGNED NOT NULL,
  name                    VARCHAR(160) NOT NULL,
  owner_name              VARCHAR(120) NOT NULL,
  contact_phone           VARCHAR(16) NOT NULL,
  contact_email           VARCHAR(190) NOT NULL,
  gstin                   CHAR(15) NULL,
  licence_number_20       VARCHAR(60) NULL COMMENT 'retail drug licence, Form 20',
  licence_number_21       VARCHAR(60) NULL COMMENT 'retail drug licence, Form 21',
  licence_expires_on      DATE NULL,
  pharmacist_name         VARCHAR(120) NULL,
  pharmacist_registration VARCHAR(60) NULL,
  line1 VARCHAR(200) NOT NULL,
  line2 VARCHAR(200) NULL,
  city VARCHAR(80) NOT NULL,
  district VARCHAR(80) NOT NULL COMMENT 'revenue district, used in the medicine delivery check',
  state VARCHAR(80) NOT NULL,
  pincode CHAR(6) NOT NULL,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  location                POINT GENERATED ALWAYS AS (ST_SRID(POINT(longitude, latitude), 4326)) STORED NOT NULL SRID 4326,
  opening_hours           JSON NOT NULL COMMENT '{"mon":[["09:00","21:00"]], ...} in Asia/Kolkata',
  is_accepting_requests   TINYINT(1) NOT NULL DEFAULT 0,
  verification_status     ENUM('draft','submitted','approved','rejected','suspended') NOT NULL DEFAULT 'draft',
  verified_by             BIGINT UNSIGNED NULL,
  verified_at             DATETIME(3) NULL,
  status_reason           VARCHAR(300) NULL,
  rating_average          DECIMAL(3,2) NOT NULL DEFAULT 0,
  rating_count            INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_pharmacies_public_id (public_id),
  UNIQUE KEY uq_pharmacies_owner (owner_user_id),
  UNIQUE KEY uq_pharmacies_licence_20 (licence_number_20),
  UNIQUE KEY uq_pharmacies_licence_21 (licence_number_21),
  KEY ix_pharmacies_eligible (service_area_id, verification_status, is_accepting_requests),
  KEY ix_pharmacies_licence_expiry (licence_expires_on),
  KEY ix_pharmacies_name (name),
  KEY ix_pharmacies_verifier (verified_by),
  SPATIAL KEY sx_pharmacies_location (location),
  CONSTRAINT fk_pharmacies_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
  CONSTRAINT fk_pharmacies_area FOREIGN KEY (service_area_id) REFERENCES service_areas (id),
  CONSTRAINT fk_pharmacies_verifier FOREIGN KEY (verified_by) REFERENCES users (id),
  CONSTRAINT ck_pharmacies_pincode CHECK (REGEXP_LIKE(pincode, '^[1-9][0-9]{5}$')),
  CONSTRAINT ck_pharmacies_approval CHECK (verification_status <> 'approved' OR (
    (licence_number_20 IS NOT NULL OR licence_number_21 IS NOT NULL) AND licence_expires_on IS NOT NULL
    AND pharmacist_registration IS NOT NULL AND verified_at IS NOT NULL))
) ENGINE=InnoDB;

CREATE TABLE pharmacy_documents (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pharmacy_id      BIGINT UNSIGNED NOT NULL,
  document_type    ENUM('drug_licence_20','drug_licence_21','pharmacist_registration','gst_certificate','pan','shop_licence','bank_proof') NOT NULL,
  document_number  VARCHAR(60) NULL,
  file_id BIGINT UNSIGNED NOT NULL,
  expires_on DATE NULL,
  status ENUM('pending','approved','rejected','superseded') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME(3) NULL,
  rejection_reason VARCHAR(300) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_pharmacy_docs_file (file_id),
  KEY ix_pharmacy_docs_pharmacy (pharmacy_id, document_type, status),
  KEY ix_pharmacy_docs_queue (status, created_at),
  KEY ix_pharmacy_docs_expiry (expires_on),
  KEY ix_pharmacy_docs_reviewer (reviewed_by),
  CONSTRAINT fk_pharmacy_docs_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_pharmacy_docs_file FOREIGN KEY (file_id) REFERENCES files (id),
  CONSTRAINT fk_pharmacy_docs_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE pharmacy_qr_codes (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pharmacy_id      BIGINT UNSIGNED NOT NULL,
  token_id         CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '256 random bits, base64url; printed beside its signature',
  key_version      SMALLINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'which server secret signed it',
  status           ENUM('active','revoked') NOT NULL DEFAULT 'active',
  issued_by        BIGINT UNSIGNED NOT NULL,
  expires_at       DATETIME(3) NOT NULL,
  revoked_at       DATETIME(3) NULL,
  revoked_reason   VARCHAR(200) NULL,
  live_pharmacy_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'active', pharmacy_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_qr_token (token_id),
  UNIQUE KEY uq_qr_one_active (live_pharmacy_id),
  KEY ix_qr_pharmacy (pharmacy_id, created_at),
  KEY ix_qr_issuer (issued_by),
  CONSTRAINT fk_qr_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_qr_issuer FOREIGN KEY (issued_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE pharmacy_medicines (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pharmacy_id  BIGINT UNSIGNED NOT NULL,
  medicine_id  BIGINT UNSIGNED NOT NULL,
  mrp          DECIMAL(12,2) NOT NULL COMMENT 'printed maximum retail price',
  price        DECIMAL(12,2) NOT NULL,
  tax_percent  DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT 'tax already inside the price',
  low_stock_at INT UNSIGNED NOT NULL DEFAULT 10,
  is_available TINYINT(1) NOT NULL DEFAULT 1,
  archived_at  DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_pharmacy_medicines_public_id (public_id),
  UNIQUE KEY uq_pharmacy_medicines_once (pharmacy_id, medicine_id),
  KEY ix_pharmacy_medicines_medicine (medicine_id, is_available),
  CONSTRAINT fk_pharmacy_medicines_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_pharmacy_medicines_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id),
  CONSTRAINT ck_pharmacy_medicines_price CHECK (price >= 0 AND price <= mrp)
) ENGINE=InnoDB;

CREATE TABLE pharmacy_medicine_batches (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pharmacy_medicine_id BIGINT UNSIGNED NOT NULL,
  batch_number         VARCHAR(40) NOT NULL,
  expires_on           DATE NOT NULL,
  quantity             INT UNSIGNED NOT NULL COMMENT 'unsigned, so stock can never go below zero',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_batches_number (pharmacy_medicine_id, batch_number),
  KEY ix_batches_expiry (expires_on),
  CONSTRAINT fk_batches_pharmacy_medicine FOREIGN KEY (pharmacy_medicine_id) REFERENCES pharmacy_medicines (id)
) ENGINE=InnoDB COMMENT='Stock of a medicine is the sum of its unexpired batches';

CREATE TABLE commission_rules (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  pharmacy_id        BIGINT UNSIGNED NULL COMMENT 'NULL = platform default; set = agreed rate, which wins',
  commission_percent DECIMAL(5,2) NOT NULL,
  commission_tax_percent DECIMAL(5,2) NOT NULL,
  effective_from     DATETIME(3) NOT NULL,
  effective_to       DATETIME(3) NULL,
  created_by         BIGINT UNSIGNED NULL,
  scope_pharmacy_id  BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(pharmacy_id, 0)) VIRTUAL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_commission_start (scope_pharmacy_id, effective_from),
  KEY ix_commission_pharmacy (pharmacy_id),
  KEY ix_commission_creator (created_by),
  CONSTRAINT fk_commission_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_commission_creator FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT ck_commission_percent CHECK (commission_percent BETWEEN 0 AND 100 AND commission_tax_percent BETWEEN 0 AND 100)
) ENGINE=InnoDB;

-- ============================================================ 5. RIDERS

CREATE TABLE riders (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id               BIGINT UNSIGNED NOT NULL,
  service_area_id       INT UNSIGNED NOT NULL,
  address               VARCHAR(500) NOT NULL,
  vehicle_type          ENUM('bicycle','motorcycle','scooter','electric') NOT NULL,
  vehicle_number        VARCHAR(20) NULL,
  licence_last4         VARCHAR(4) NULL,
  licence_expires_on    DATE NULL,
  max_active_deliveries TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'delivery capacity',
  verification_status   ENUM('draft','submitted','approved','rejected','suspended') NOT NULL DEFAULT 'draft',
  verified_by           BIGINT UNSIGNED NULL,
  verified_at           DATETIME(3) NULL,
  status_reason         VARCHAR(300) NULL,
  is_online             TINYINT(1) NOT NULL DEFAULT 0,
  rating_average        DECIMAL(3,2) NOT NULL DEFAULT 0,
  rating_count          INT UNSIGNED NOT NULL DEFAULT 0,
  offers_received       INT UNSIGNED NOT NULL DEFAULT 0,
  offers_accepted       INT UNSIGNED NOT NULL DEFAULT 0,
  last_delivery_ended_at DATETIME(3) NULL COMMENT 'used to share work fairly',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_riders_public_id (public_id),
  UNIQUE KEY uq_riders_user (user_id),
  UNIQUE KEY uq_riders_vehicle (vehicle_number),
  KEY ix_riders_eligible (service_area_id, verification_status, is_online),
  KEY ix_riders_verifier (verified_by),
  CONSTRAINT fk_riders_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_riders_area FOREIGN KEY (service_area_id) REFERENCES service_areas (id),
  CONSTRAINT fk_riders_verifier FOREIGN KEY (verified_by) REFERENCES users (id),
  CONSTRAINT ck_riders_capacity CHECK (max_active_deliveries BETWEEN 1 AND 5),
  CONSTRAINT ck_riders_online CHECK (is_online = 0 OR verification_status = 'approved')
) ENGINE=InnoDB;

CREATE TABLE rider_documents (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rider_id         BIGINT UNSIGNED NOT NULL,
  document_type    ENUM('identity_proof','pan','driving_licence','vehicle_registration','vehicle_insurance','photo') NOT NULL,
  number_last4     VARCHAR(4) NULL COMMENT 'full identity numbers are never stored',
  file_id BIGINT UNSIGNED NOT NULL,
  expires_on DATE NULL,
  status ENUM('pending','approved','rejected','superseded') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME(3) NULL,
  rejection_reason VARCHAR(300) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rider_docs_file (file_id),
  KEY ix_rider_docs_rider (rider_id, document_type, status),
  KEY ix_rider_docs_queue (status, created_at),
  KEY ix_rider_docs_expiry (expires_on),
  KEY ix_rider_docs_reviewer (reviewed_by),
  CONSTRAINT fk_rider_docs_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT fk_rider_docs_file FOREIGN KEY (file_id) REFERENCES files (id),
  CONSTRAINT fk_rider_docs_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE payout_accounts (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pharmacy_id       BIGINT UNSIGNED NULL,
  rider_id          BIGINT UNSIGNED NULL,
  provider          ENUM('manual','cashfree','razorpay') NOT NULL DEFAULT 'manual',
  provider_payee_id VARCHAR(80) NULL COMMENT 'set once a marketplace payout product is connected',
  account_holder    VARCHAR(120) NOT NULL,
  account_encrypted VARBINARY(255) NULL COMMENT 'AES-256-GCM; empty when the provider keeps the details',
  account_last4     CHAR(4) NOT NULL,
  ifsc              CHAR(11) NOT NULL,
  status            ENUM('pending','active','rejected','disabled') NOT NULL DEFAULT 'pending',
  live_pharmacy_id  BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'active', pharmacy_id, NULL)) VIRTUAL,
  live_rider_id     BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'active', rider_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payout_provider_payee (provider, provider_payee_id),
  UNIQUE KEY uq_payout_one_active_pharmacy (live_pharmacy_id),
  UNIQUE KEY uq_payout_one_active_rider (live_rider_id),
  KEY ix_payout_pharmacy (pharmacy_id),
  KEY ix_payout_rider (rider_id),
  CONSTRAINT fk_payout_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_payout_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT ck_payout_one_owner CHECK ((pharmacy_id IS NULL) <> (rider_id IS NULL))
) ENGINE=InnoDB;

-- ============================================================ 6. MEDICINE REQUESTS

CREATE TABLE medicine_requests (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_number       VARCHAR(20) NOT NULL COMMENT 'shown to people, for example PC-261222-0042',
  idempotency_key      VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  customer_id          BIGINT UNSIGNED NOT NULL,
  service_area_id      INT UNSIGNED NOT NULL,
  selection_mode       ENUM('selected','nearby') NOT NULL,
  selected_pharmacy_id BIGINT UNSIGNED NULL COMMENT 'the only pharmacy asked, in selected mode',
  search_radius_km     DECIMAL(5,2) NULL COMMENT 'radius of the latest broadcast, in nearby mode',
  status               ENUM('submitted','finding_pharmacy','no_pharmacy_found','pharmacy_declined','pharmacy_reserved','pharmacy_reviewing','quotation_pending_approval','payment_pending','paid','rider_assigned','rider_to_pharmacy','rider_at_pharmacy','qr_verified','collected','rider_to_customer','out_for_delivery','delivered','delivery_failed','returned','cancelled') NOT NULL DEFAULT 'submitted',
  preparation_status   ENUM('not_started','preparing','ready') NOT NULL DEFAULT 'not_started' COMMENT 'moves beside the rider states once paid',
  instructions         VARCHAR(1000) NULL,
  -- the address is copied so a later edit never changes a past order
  address_id           BIGINT UNSIGNED NOT NULL,
  delivery_address     VARCHAR(600) NOT NULL,
  delivery_district    VARCHAR(80) NOT NULL,
  delivery_latitude    DECIMAL(9,6) NOT NULL,
  delivery_longitude   DECIMAL(9,6) NOT NULL,
  contact_name         VARCHAR(120) NOT NULL,
  contact_phone        VARCHAR(16) NOT NULL,
  reservation_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  reordered_from_id    BIGINT UNSIGNED NULL,
  status_changed_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  delivered_at         DATETIME(3) NULL,
  cancelled_at         DATETIME(3) NULL,
  cancelled_by         BIGINT UNSIGNED NULL,
  cancellation_reason  VARCHAR(300) NULL,
  lock_version         INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_requests_public_id (public_id),
  UNIQUE KEY uq_requests_number (request_number),
  UNIQUE KEY uq_requests_idempotency (customer_id, idempotency_key),
  KEY ix_requests_customer (customer_id, created_at),
  KEY ix_requests_monitor (status, status_changed_at),
  KEY ix_requests_area (service_area_id, status),
  KEY ix_requests_selected (selected_pharmacy_id, status),
  KEY ix_requests_address (address_id),
  KEY ix_requests_reorder (reordered_from_id),
  KEY ix_requests_canceller (cancelled_by),
  CONSTRAINT fk_requests_customer FOREIGN KEY (customer_id) REFERENCES users (id),
  CONSTRAINT fk_requests_area FOREIGN KEY (service_area_id) REFERENCES service_areas (id),
  CONSTRAINT fk_requests_selected FOREIGN KEY (selected_pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_requests_address FOREIGN KEY (address_id) REFERENCES customer_addresses (id),
  CONSTRAINT fk_requests_reorder FOREIGN KEY (reordered_from_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_requests_canceller FOREIGN KEY (cancelled_by) REFERENCES users (id),
  CONSTRAINT ck_requests_mode CHECK ((selection_mode = 'selected') = (selected_pharmacy_id IS NOT NULL))
) ENGINE=InnoDB;

CREATE TABLE medicine_request_items (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id        BIGINT UNSIGNED NOT NULL,
  medicine_id       BIGINT UNSIGNED NULL COMMENT 'NULL when the customer typed a name not in the catalogue',
  medicine_name     VARCHAR(200) NOT NULL,
  strength          VARCHAR(80) NULL,
  dosage_form       VARCHAR(60) NULL,
  quantity          INT UNSIGNED NOT NULL,
  unit              VARCHAR(30) NOT NULL DEFAULT 'strip',
  notes             VARCHAR(500) NULL,
  allow_substitute  TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'willing to see alternatives; each one still needs approval',
  reference_file_id BIGINT UNSIGNED NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_request_items_medicine (request_id, medicine_id),
  KEY ix_request_items_medicine (medicine_id),
  KEY ix_request_items_file (reference_file_id),
  CONSTRAINT fk_request_items_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_request_items_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id),
  CONSTRAINT fk_request_items_file FOREIGN KEY (reference_file_id) REFERENCES files (id),
  CONSTRAINT ck_request_items_quantity CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE medicine_prescriptions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id      BIGINT UNSIGNED NOT NULL,
  file_id         BIGINT UNSIGNED NOT NULL,
  patient_name    VARCHAR(120) NOT NULL,
  prescriber_name VARCHAR(120) NULL,
  issued_on       DATE NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_prescriptions_file (request_id, file_id),
  KEY ix_prescriptions_file (file_id),
  CONSTRAINT fk_prescriptions_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_prescriptions_file FOREIGN KEY (file_id) REFERENCES files (id)
) ENGINE=InnoDB;

CREATE TABLE request_broadcasts (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id      BIGINT UNSIGNED NOT NULL,
  pharmacy_id     BIGINT UNSIGNED NOT NULL,
  round_number    TINYINT UNSIGNED NOT NULL DEFAULT 1,
  distance_meters INT UNSIGNED NOT NULL,
  status          ENUM('open','reserved','declined','closed') NOT NULL DEFAULT 'open',
  closed_reason   VARCHAR(200) NULL,
  viewed_at       DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_broadcasts_once (request_id, pharmacy_id, round_number),
  KEY ix_broadcasts_inbox (pharmacy_id, status, created_at),
  CONSTRAINT fk_broadcasts_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_broadcasts_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id)
) ENGINE=InnoDB COMMENT='Who was asked. Only a pharmacy with an open row may reserve.';

CREATE TABLE pharmacy_request_reservations (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id      BIGINT UNSIGNED NOT NULL,
  pharmacy_id     BIGINT UNSIGNED NOT NULL,
  broadcast_id    BIGINT UNSIGNED NOT NULL,
  attempt_number  TINYINT UNSIGNED NOT NULL,
  status          ENUM('active','converted','released','expired','quotation_rejected','cancelled') NOT NULL DEFAULT 'active' COMMENT 'converted = paid order',
  reserved_by     BIGINT UNSIGNED NOT NULL,
  expires_at      DATETIME(3) NULL COMMENT 'moved on at each step; NULL once converted',
  closed_at       DATETIME(3) NULL,
  closed_by       BIGINT UNSIGNED NULL COMMENT 'NULL = closed by the system',
  close_reason    VARCHAR(300) NULL,
  live_request_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('active','converted'), request_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_reservations_public_id (public_id),
  UNIQUE KEY uq_reservations_one_live (live_request_id),
  UNIQUE KEY uq_reservations_attempt (request_id, attempt_number),
  UNIQUE KEY uq_reservations_broadcast (broadcast_id),
  UNIQUE KEY uq_reservations_owner (id, pharmacy_id),
  KEY ix_reservations_pharmacy (pharmacy_id, status, created_at),
  KEY ix_reservations_expiry (status, expires_at),
  KEY ix_reservations_reserver (reserved_by),
  KEY ix_reservations_closer (closed_by),
  CONSTRAINT fk_reservations_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_reservations_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_reservations_broadcast FOREIGN KEY (broadcast_id) REFERENCES request_broadcasts (id),
  CONSTRAINT fk_reservations_reserver FOREIGN KEY (reserved_by) REFERENCES users (id),
  CONSTRAINT fk_reservations_closer FOREIGN KEY (closed_by) REFERENCES users (id),
  CONSTRAINT ck_reservations_expiry CHECK (status <> 'active' OR expires_at IS NOT NULL),
  CONSTRAINT ck_reservations_closed CHECK (status IN ('active','converted') OR (closed_at IS NOT NULL AND close_reason IS NOT NULL))
) ENGINE=InnoDB;

CREATE TABLE prescription_reviews (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  prescription_id         BIGINT UNSIGNED NOT NULL,
  reservation_id          BIGINT UNSIGNED NOT NULL COMMENT 'each pharmacy that takes the request must check it again',
  decision                ENUM('approved','rejected') NOT NULL,
  pharmacist_name         VARCHAR(120) NOT NULL,
  pharmacist_registration VARCHAR(60) NOT NULL,
  reason                  VARCHAR(300) NULL,
  reviewed_by             BIGINT UNSIGNED NOT NULL,
  created_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_prescription_reviews_once (prescription_id, reservation_id),
  KEY ix_prescription_reviews_reservation (reservation_id),
  KEY ix_prescription_reviews_user (reviewed_by),
  CONSTRAINT fk_prescription_reviews_prescription FOREIGN KEY (prescription_id) REFERENCES medicine_prescriptions (id),
  CONSTRAINT fk_prescription_reviews_reservation FOREIGN KEY (reservation_id) REFERENCES pharmacy_request_reservations (id),
  CONSTRAINT fk_prescription_reviews_user FOREIGN KEY (reviewed_by) REFERENCES users (id),
  CONSTRAINT ck_prescription_reviews_reason CHECK (decision = 'approved' OR reason IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE request_status_history (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id  BIGINT UNSIGNED NOT NULL,
  from_status VARCHAR(40) NULL,
  to_status   VARCHAR(40) NOT NULL,
  actor_role  ENUM('customer','pharmacy','rider','admin','system','gateway') NOT NULL,
  actor_id    BIGINT UNSIGNED NULL,
  reason      VARCHAR(300) NULL,
  metadata    JSON NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_history_request (request_id, created_at),
  KEY ix_history_actor (actor_id),
  CONSTRAINT fk_history_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_history_actor FOREIGN KEY (actor_id) REFERENCES users (id)
) ENGINE=InnoDB;

-- ============================================================ 7. QUOTATIONS

CREATE TABLE pharmacy_quotations (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reservation_id       BIGINT UNSIGNED NOT NULL,
  pharmacy_id          BIGINT UNSIGNED NOT NULL COMMENT 'must equal the reservation pharmacy; see the two-column foreign key',
  version              SMALLINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'a revision is a new row',
  status               ENUM('draft','submitted','accepted','rejected','expired','superseded','withdrawn') NOT NULL DEFAULT 'draft',
  delivery_fee_rule_id INT UNSIGNED NOT NULL,
  distance_meters      INT UNSIGNED NOT NULL,
  medicine_total       DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT 'tax included; sum of the lines the customer keeps',
  discount             DECIMAL(12,2) NOT NULL DEFAULT 0,
  delivery_fee         DECIMAL(12,2) NOT NULL,
  platform_fee         DECIMAL(12,2) NOT NULL,
  service_tax          DECIMAL(12,2) NOT NULL,
  grand_total          DECIMAL(12,2) GENERATED ALWAYS AS (medicine_total - discount + delivery_fee + platform_fee + service_tax) STORED,
  notes                VARCHAR(500) NULL,
  revision_reason      VARCHAR(300) NULL,
  prepared_by          BIGINT UNSIGNED NOT NULL,
  submitted_at         DATETIME(3) NULL,
  valid_until          DATETIME(3) NULL,
  decided_at           DATETIME(3) NULL,
  rejection_reason     VARCHAR(300) NULL,
  live_reservation_id  BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('submitted','accepted'), reservation_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_quotations_public_id (public_id),
  UNIQUE KEY uq_quotations_version (reservation_id, version),
  UNIQUE KEY uq_quotations_one_live (live_reservation_id),
  KEY ix_quotations_owner (reservation_id, pharmacy_id),
  KEY ix_quotations_pharmacy (pharmacy_id, status, created_at),
  KEY ix_quotations_expiry (status, valid_until),
  KEY ix_quotations_fee_rule (delivery_fee_rule_id),
  KEY ix_quotations_preparer (prepared_by),
  CONSTRAINT fk_quotations_reservation FOREIGN KEY (reservation_id, pharmacy_id) REFERENCES pharmacy_request_reservations (id, pharmacy_id),
  CONSTRAINT fk_quotations_fee_rule FOREIGN KEY (delivery_fee_rule_id) REFERENCES delivery_fee_rules (id),
  CONSTRAINT fk_quotations_preparer FOREIGN KEY (prepared_by) REFERENCES users (id),
  CONSTRAINT ck_quotations_amounts CHECK (medicine_total >= 0 AND discount >= 0 AND discount <= medicine_total AND delivery_fee >= 0 AND platform_fee >= 0 AND service_tax >= 0),
  CONSTRAINT ck_quotations_submitted CHECK (status = 'draft' OR status = 'withdrawn' OR (submitted_at IS NOT NULL AND valid_until IS NOT NULL)),
  CONSTRAINT ck_quotations_revision CHECK (version = 1 OR revision_reason IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE pharmacy_quotation_items (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  quotation_id        BIGINT UNSIGNED NOT NULL,
  request_item_id     BIGINT UNSIGNED NOT NULL,
  line_type           ENUM('requested','substitute','unavailable') NOT NULL,
  medicine_id         BIGINT UNSIGNED NULL,
  medicine_name       VARCHAR(200) NOT NULL,
  strength            VARCHAR(80) NULL,
  quantity            INT UNSIGNED NOT NULL COMMENT 'may be less than requested; 0 when unavailable',
  unit                VARCHAR(30) NOT NULL,
  mrp                 DECIMAL(12,2) NOT NULL DEFAULT 0,
  unit_price          DECIMAL(12,2) NOT NULL DEFAULT 0,
  tax_percent         DECIMAL(5,2) NOT NULL DEFAULT 0,
  line_total          DECIMAL(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  substitution_reason VARCHAR(300) NULL,
  customer_decision   ENUM('not_needed','pending','approved','rejected') NOT NULL DEFAULT 'not_needed',
  decided_at          DATETIME(3) NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_quotation_items_line (quotation_id, request_item_id, line_type),
  KEY ix_quotation_items_request_item (request_item_id),
  KEY ix_quotation_items_medicine (medicine_id),
  CONSTRAINT fk_quotation_items_quotation FOREIGN KEY (quotation_id) REFERENCES pharmacy_quotations (id),
  CONSTRAINT fk_quotation_items_request_item FOREIGN KEY (request_item_id) REFERENCES medicine_request_items (id),
  CONSTRAINT fk_quotation_items_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id),
  CONSTRAINT ck_quotation_items_price CHECK (unit_price >= 0 AND unit_price <= mrp),
  CONSTRAINT ck_quotation_items_type CHECK (
    (line_type = 'requested' AND quantity > 0 AND customer_decision = 'not_needed')
    OR (line_type = 'unavailable' AND quantity = 0 AND customer_decision = 'not_needed')
    OR (line_type = 'substitute' AND quantity > 0 AND customer_decision <> 'not_needed' AND substitution_reason IS NOT NULL AND medicine_id IS NOT NULL))
) ENGINE=InnoDB;

-- ============================================================ 8. PAYMENTS

CREATE TABLE payments (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'also our order id at the gateway',
  request_id        BIGINT UNSIGNED NOT NULL,
  quotation_id      BIGINT UNSIGNED NOT NULL,
  customer_id       BIGINT UNSIGNED NOT NULL,
  amount            DECIMAL(12,2) NOT NULL COMMENT 'copied by the server from the accepted quotation',
  currency          CHAR(3) NOT NULL DEFAULT 'INR',
  provider          ENUM('mock','cashfree','razorpay') NOT NULL COMMENT 'mock = labelled development simulation',
  is_test           TINYINT(1) NOT NULL DEFAULT 1,
  provider_order_id VARCHAR(80) NULL,
  status            ENUM('created','pending','captured','captured_unused','failed','expired') NOT NULL DEFAULT 'created' COMMENT 'captured_unused = money arrived after the order moved on; refund it',
  failure_reason    VARCHAR(300) NULL,
  expires_at        DATETIME(3) NOT NULL,
  captured_at       DATETIME(3) NULL,
  live_request_id   BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('created','pending','captured'), request_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_public_id (public_id),
  UNIQUE KEY uq_payments_one_live (live_request_id),
  UNIQUE KEY uq_payments_provider_order (provider, provider_order_id),
  KEY ix_payments_request (request_id),
  KEY ix_payments_quotation (quotation_id),
  KEY ix_payments_customer (customer_id, created_at),
  KEY ix_payments_status (status, created_at),
  CONSTRAINT fk_payments_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_payments_quotation FOREIGN KEY (quotation_id) REFERENCES pharmacy_quotations (id),
  CONSTRAINT fk_payments_customer FOREIGN KEY (customer_id) REFERENCES users (id),
  CONSTRAINT ck_payments_amount CHECK (amount > 0),
  CONSTRAINT ck_payments_captured CHECK (status NOT IN ('captured','captured_unused') OR captured_at IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE payment_attempts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id          BIGINT UNSIGNED NOT NULL,
  provider            ENUM('mock','cashfree','razorpay') NOT NULL,
  provider_payment_id VARCHAR(80) NOT NULL COMMENT 'unique transaction reference at the gateway',
  method              VARCHAR(30) NULL COMMENT 'upi, card, netbanking',
  amount              DECIMAL(12,2) NOT NULL,
  status              ENUM('pending','succeeded','failed') NOT NULL,
  error_code          VARCHAR(80) NULL,
  error_message       VARCHAR(300) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_attempts_provider_payment (provider, provider_payment_id),
  KEY ix_attempts_payment (payment_id, created_at),
  CONSTRAINT fk_attempts_payment FOREIGN KEY (payment_id) REFERENCES payments (id)
) ENGINE=InnoDB;

CREATE TABLE payment_webhook_events (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider          ENUM('mock','cashfree','razorpay') NOT NULL,
  provider_event_id VARCHAR(120) NOT NULL COMMENT 'gateway event id, or a hash of the raw body if there is none',
  event_type        VARCHAR(80) NOT NULL,
  payload           JSON NOT NULL,
  status            ENUM('received','processed','ignored','failed') NOT NULL DEFAULT 'received',
  error             VARCHAR(500) NULL,
  processed_at      DATETIME(3) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_webhooks_event (provider, provider_event_id),
  KEY ix_webhooks_status (status, created_at)
) ENGINE=InnoDB;

CREATE TABLE refunds (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payment_id         BIGINT UNSIGNED NOT NULL,
  medicine_amount    DECIMAL(12,2) NOT NULL DEFAULT 0,
  service_amount     DECIMAL(12,2) NOT NULL DEFAULT 0,
  amount             DECIMAL(12,2) GENERATED ALWAYS AS (medicine_amount + service_amount) STORED,
  borne_by           ENUM('platform','pharmacy') NOT NULL COMMENT 'who the medicine part is recovered from',
  reason             VARCHAR(300) NOT NULL,
  status             ENUM('requested','approved','rejected','processing','succeeded','failed') NOT NULL DEFAULT 'requested',
  requested_by       BIGINT UNSIGNED NULL COMMENT 'NULL = raised by the system',
  approved_by        BIGINT UNSIGNED NULL,
  provider_refund_id VARCHAR(80) NULL,
  completed_at       DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_refunds_public_id (public_id),
  UNIQUE KEY uq_refunds_provider (provider_refund_id),
  KEY ix_refunds_payment (payment_id),
  KEY ix_refunds_queue (status, created_at),
  KEY ix_refunds_requester (requested_by),
  KEY ix_refunds_approver (approved_by),
  CONSTRAINT fk_refunds_payment FOREIGN KEY (payment_id) REFERENCES payments (id),
  CONSTRAINT fk_refunds_requester FOREIGN KEY (requested_by) REFERENCES users (id),
  CONSTRAINT fk_refunds_approver FOREIGN KEY (approved_by) REFERENCES users (id),
  CONSTRAINT ck_refunds_amounts CHECK (medicine_amount >= 0 AND service_amount >= 0 AND medicine_amount + service_amount > 0)
) ENGINE=InnoDB;

-- ============================================================ 9. BILLS

CREATE TABLE purchase_bills (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id     BIGINT UNSIGNED NOT NULL,
  quotation_id   BIGINT UNSIGNED NOT NULL,
  pharmacy_id    BIGINT UNSIGNED NOT NULL,
  bill_number    VARCHAR(40) NOT NULL,
  medicine_total DECIMAL(12,2) NOT NULL,
  discount       DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_total      DECIMAL(12,2) GENERATED ALWAYS AS (medicine_total - discount) STORED,
  file_id        BIGINT UNSIGNED NULL COMMENT 'generated PDF',
  generated_by   BIGINT UNSIGNED NOT NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bills_public_id (public_id),
  UNIQUE KEY uq_bills_request (request_id),
  UNIQUE KEY uq_bills_quotation (quotation_id),
  UNIQUE KEY uq_bills_number (pharmacy_id, bill_number),
  KEY ix_bills_file (file_id),
  KEY ix_bills_generator (generated_by),
  CONSTRAINT fk_bills_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_bills_quotation FOREIGN KEY (quotation_id) REFERENCES pharmacy_quotations (id),
  CONSTRAINT fk_bills_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_bills_file FOREIGN KEY (file_id) REFERENCES files (id),
  CONSTRAINT fk_bills_generator FOREIGN KEY (generated_by) REFERENCES users (id),
  CONSTRAINT ck_bills_amounts CHECK (medicine_total >= 0 AND discount BETWEEN 0 AND medicine_total)
) ENGINE=InnoDB;

CREATE TABLE purchase_bill_items (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bill_id           BIGINT UNSIGNED NOT NULL,
  quotation_item_id BIGINT UNSIGNED NOT NULL,
  batch_id          BIGINT UNSIGNED NULL,
  medicine_name     VARCHAR(200) NOT NULL,
  batch_number      VARCHAR(40) NOT NULL,
  expires_on        DATE NOT NULL,
  quantity          INT UNSIGNED NOT NULL,
  unit_price        DECIMAL(12,2) NOT NULL,
  tax_percent       DECIMAL(5,2) NOT NULL DEFAULT 0,
  line_total        DECIMAL(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bill_items_batch (bill_id, quotation_item_id, batch_number),
  KEY ix_bill_items_quotation_item (quotation_item_id),
  KEY ix_bill_items_batch (batch_id),
  CONSTRAINT fk_bill_items_bill FOREIGN KEY (bill_id) REFERENCES purchase_bills (id),
  CONSTRAINT fk_bill_items_quotation_item FOREIGN KEY (quotation_item_id) REFERENCES pharmacy_quotation_items (id),
  CONSTRAINT fk_bill_items_batch FOREIGN KEY (batch_id) REFERENCES pharmacy_medicine_batches (id),
  CONSTRAINT ck_bill_items_values CHECK (quantity > 0 AND unit_price >= 0)
) ENGINE=InnoDB;

-- ============================================================ 10. RIDER ASSIGNMENT AND DELIVERY

CREATE TABLE rider_assignments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id      BIGINT UNSIGNED NOT NULL,
  rider_id        BIGINT UNSIGNED NOT NULL,
  status          ENUM('offered','accepted','rejected','expired','withdrawn','released','completed') NOT NULL DEFAULT 'offered',
  strategy        ENUM('offer','auto','manual') NOT NULL,
  search_round    TINYINT UNSIGNED NOT NULL DEFAULT 1,
  assigned_by     BIGINT UNSIGNED NULL COMMENT 'set when an admin assigns by hand',
  distance_meters INT UNSIGNED NULL COMMENT 'rider to pharmacy when offered',
  score           DECIMAL(6,4) NULL,
  rider_earning   DECIMAL(12,2) NOT NULL COMMENT 'amount promised on the offer',
  expires_at      DATETIME(3) NOT NULL,
  responded_at    DATETIME(3) NULL,
  ended_at        DATETIME(3) NULL,
  reason          VARCHAR(300) NULL,
  live_request_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('accepted','completed'), request_id, NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_assignments_public_id (public_id),
  UNIQUE KEY uq_assignments_one_live (live_request_id),
  UNIQUE KEY uq_assignments_offer (request_id, rider_id, search_round),
  KEY ix_assignments_rider (rider_id, status, created_at),
  KEY ix_assignments_expiry (status, expires_at),
  KEY ix_assignments_admin (assigned_by),
  CONSTRAINT fk_assignments_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_assignments_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT fk_assignments_admin FOREIGN KEY (assigned_by) REFERENCES users (id),
  CONSTRAINT ck_assignments_manual CHECK (strategy <> 'manual' OR assigned_by IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE rider_locations (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rider_id        BIGINT UNSIGNED NOT NULL,
  assignment_id   BIGINT UNSIGNED NOT NULL COMMENT 'history is kept only during a delivery',
  latitude        DECIMAL(9,6) NOT NULL,
  longitude       DECIMAL(9,6) NOT NULL,
  accuracy_meters SMALLINT UNSIGNED NULL,
  recorded_at     DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_locations_rider (rider_id, recorded_at),
  KEY ix_locations_assignment (assignment_id, recorded_at),
  KEY ix_locations_purge (recorded_at),
  CONSTRAINT fk_locations_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT fk_locations_assignment FOREIGN KEY (assignment_id) REFERENCES rider_assignments (id)
) ENGINE=InnoDB COMMENT='Route trail, one point per 30 s. The live position is in Redis.';

CREATE TABLE pharmacy_visits (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assignment_id   BIGINT UNSIGNED NOT NULL,
  pharmacy_id     BIGINT UNSIGNED NOT NULL,
  arrived_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  qr_code_id      BIGINT UNSIGNED NULL COMMENT 'NULL when an admin verified by hand',
  overridden_by   BIGINT UNSIGNED NULL,
  distance_meters INT UNSIGNED NULL COMMENT 'rider to pharmacy at the scan',
  verified_at     DATETIME(3) NULL,
  handed_over_by  BIGINT UNSIGNED NULL COMMENT 'pharmacy user who released the package',
  handed_over_at  DATETIME(3) NULL,
  collected_at    DATETIME(3) NULL,
  proof_file_id   BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_visits_assignment (assignment_id),
  KEY ix_visits_pharmacy (pharmacy_id, arrived_at),
  KEY ix_visits_qr (qr_code_id),
  KEY ix_visits_override (overridden_by),
  KEY ix_visits_handover (handed_over_by),
  KEY ix_visits_proof (proof_file_id),
  CONSTRAINT fk_visits_assignment FOREIGN KEY (assignment_id) REFERENCES rider_assignments (id),
  CONSTRAINT fk_visits_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_visits_qr FOREIGN KEY (qr_code_id) REFERENCES pharmacy_qr_codes (id),
  CONSTRAINT fk_visits_override FOREIGN KEY (overridden_by) REFERENCES users (id),
  CONSTRAINT fk_visits_handover FOREIGN KEY (handed_over_by) REFERENCES users (id),
  CONSTRAINT fk_visits_proof FOREIGN KEY (proof_file_id) REFERENCES files (id),
  CONSTRAINT ck_visits_verified CHECK (verified_at IS NULL OR qr_code_id IS NOT NULL OR overridden_by IS NOT NULL),
  CONSTRAINT ck_visits_collected CHECK (collected_at IS NULL OR (verified_at IS NOT NULL AND handed_over_at IS NOT NULL))
) ENGINE=InnoDB;

CREATE TABLE qr_scan_attempts (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rider_id        BIGINT UNSIGNED NOT NULL,
  request_id      BIGINT UNSIGNED NULL,
  qr_code_id      BIGINT UNSIGNED NULL,
  result          ENUM('success','invalid','revoked','expired','pharmacy_inactive','not_assigned','wrong_pharmacy','not_paid','wrong_status','too_far') NOT NULL,
  latitude        DECIMAL(9,6) NULL,
  longitude       DECIMAL(9,6) NULL,
  distance_meters INT UNSIGNED NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_scans_request (request_id, created_at),
  KEY ix_scans_rider (rider_id, created_at),
  KEY ix_scans_qr (qr_code_id),
  KEY ix_scans_result (result, created_at),
  CONSTRAINT fk_scans_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT fk_scans_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_scans_qr FOREIGN KEY (qr_code_id) REFERENCES pharmacy_qr_codes (id)
) ENGINE=InnoDB;

CREATE TABLE delivery_verifications (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id    BIGINT UNSIGNED NOT NULL,
  otp_encrypted VARBINARY(128) NOT NULL COMMENT 'AES-256-GCM, so only the customer page can show the code again',
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts  TINYINT UNSIGNED NOT NULL DEFAULT 5,
  expires_at    DATETIME(3) NOT NULL,
  verified_at   DATETIME(3) NULL,
  verified_by   BIGINT UNSIGNED NULL COMMENT 'the rider user, or an admin for an override',
  method        ENUM('otp','admin_override') NULL,
  latitude      DECIMAL(9,6) NULL,
  longitude     DECIMAL(9,6) NULL,
  proof_file_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_verifications_request (request_id),
  KEY ix_verifications_user (verified_by),
  KEY ix_verifications_proof (proof_file_id),
  CONSTRAINT fk_verifications_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_verifications_user FOREIGN KEY (verified_by) REFERENCES users (id),
  CONSTRAINT fk_verifications_proof FOREIGN KEY (proof_file_id) REFERENCES files (id),
  CONSTRAINT ck_verifications_attempts CHECK (attempts <= max_attempts),
  CONSTRAINT ck_verifications_done CHECK (verified_at IS NULL OR (verified_by IS NOT NULL AND method IS NOT NULL))
) ENGINE=InnoDB;

-- ============================================================ 11. SETTLEMENTS

CREATE TABLE payment_settlements (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id           BIGINT UNSIGNED NOT NULL,
  payment_id           BIGINT UNSIGNED NOT NULL,
  pharmacy_id          BIGINT UNSIGNED NULL,
  rider_id             BIGINT UNSIGNED NULL,
  kind                 ENUM('pharmacy_sale','rider_delivery','adjustment') NOT NULL,
  gross_amount         DECIMAL(12,2) NOT NULL COMMENT 'negative only on an adjustment that takes money back',
  commission           DECIMAL(12,2) NOT NULL DEFAULT 0,
  commission_tax       DECIMAL(12,2) NOT NULL DEFAULT 0,
  statutory_deductions DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_amount           DECIMAL(12,2) GENERATED ALWAYS AS (gross_amount - commission - commission_tax - statutory_deductions) STORED,
  status               ENUM('on_hold','eligible','processing','paid','failed','cancelled') NOT NULL DEFAULT 'on_hold',
  eligible_at          DATETIME(3) NULL,
  provider             ENUM('manual','cashfree','razorpay') NOT NULL DEFAULT 'manual' COMMENT 'manual = recorded by admin, no money moved by the system',
  provider_reference   VARCHAR(80) NULL,
  bank_reference       VARCHAR(40) NULL COMMENT 'UTR',
  failure_reason       VARCHAR(300) NULL,
  paid_at              DATETIME(3) NULL,
  adjusts_id           BIGINT UNSIGNED NULL,
  live_key             VARCHAR(60) GENERATED ALWAYS AS (IF(kind <> 'adjustment' AND status <> 'cancelled', CONCAT(request_id, ':', kind), NULL)) VIRTUAL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_settlements_public_id (public_id),
  UNIQUE KEY uq_settlements_once (live_key),
  KEY ix_settlements_request (request_id),
  KEY ix_settlements_payment (payment_id),
  KEY ix_settlements_pharmacy (pharmacy_id, status, created_at),
  KEY ix_settlements_rider (rider_id, status, created_at),
  KEY ix_settlements_release (status, eligible_at),
  KEY ix_settlements_adjusts (adjusts_id),
  CONSTRAINT fk_settlements_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_settlements_payment FOREIGN KEY (payment_id) REFERENCES payments (id),
  CONSTRAINT fk_settlements_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_settlements_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT fk_settlements_adjusts FOREIGN KEY (adjusts_id) REFERENCES payment_settlements (id),
  CONSTRAINT ck_settlements_one_payee CHECK ((pharmacy_id IS NULL) <> (rider_id IS NULL)),
  CONSTRAINT ck_settlements_kind CHECK (
    (kind = 'pharmacy_sale' AND pharmacy_id IS NOT NULL AND gross_amount >= 0)
    OR (kind = 'rider_delivery' AND rider_id IS NOT NULL AND gross_amount >= 0)
    OR (kind = 'adjustment' AND adjusts_id IS NOT NULL))
) ENGINE=InnoDB;

-- ============================================================ 12. COMMUNICATION, FEEDBACK AND AUDIT

CREATE TABLE notifications (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  request_id  BIGINT UNSIGNED NULL,
  type        VARCHAR(60) NOT NULL COMMENT 'for example quotation.submitted',
  title       VARCHAR(120) NOT NULL,
  body        VARCHAR(400) NOT NULL COMMENT 'no medicine names, because push text shows on locked screens',
  link        VARCHAR(300) NULL,
  push_status ENUM('not_sent','sent','failed') NOT NULL DEFAULT 'not_sent',
  read_at     DATETIME(3) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_notifications_inbox (user_id, read_at, created_at),
  KEY ix_notifications_request (request_id),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_notifications_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id)
) ENGINE=InnoDB;

CREATE TABLE chat_messages (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id        BIGINT UNSIGNED NOT NULL,
  channel           ENUM('customer_rider','customer_pharmacy') NOT NULL,
  sender_id         BIGINT UNSIGNED NOT NULL,
  recipient_id      BIGINT UNSIGNED NOT NULL,
  client_message_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'stops a resend from appearing twice',
  body              VARCHAR(2000) NULL,
  file_id           BIGINT UNSIGNED NULL,
  read_at           DATETIME(3) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_chat_public_id (public_id),
  UNIQUE KEY uq_chat_client_message (request_id, sender_id, client_message_id),
  KEY ix_chat_thread (request_id, channel, id),
  KEY ix_chat_unread (recipient_id, read_at),
  KEY ix_chat_sender (sender_id),
  KEY ix_chat_file (file_id),
  CONSTRAINT fk_chat_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_chat_sender FOREIGN KEY (sender_id) REFERENCES users (id),
  CONSTRAINT fk_chat_recipient FOREIGN KEY (recipient_id) REFERENCES users (id),
  CONSTRAINT fk_chat_file FOREIGN KEY (file_id) REFERENCES files (id),
  CONSTRAINT ck_chat_content CHECK (body IS NOT NULL OR file_id IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE reviews (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id  BIGINT UNSIGNED NOT NULL,
  reviewer_id BIGINT UNSIGNED NOT NULL,
  pharmacy_id BIGINT UNSIGNED NULL,
  rider_id    BIGINT UNSIGNED NULL,
  subject     VARCHAR(10) GENERATED ALWAYS AS (IF(pharmacy_id IS NULL, 'rider', 'pharmacy')) STORED,
  rating      TINYINT UNSIGNED NOT NULL,
  comment     VARCHAR(1000) NULL,
  is_hidden   TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_reviews_once (request_id, subject),
  KEY ix_reviews_reviewer (reviewer_id),
  KEY ix_reviews_pharmacy (pharmacy_id, created_at),
  KEY ix_reviews_rider (rider_id, created_at),
  CONSTRAINT fk_reviews_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users (id),
  CONSTRAINT fk_reviews_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id),
  CONSTRAINT fk_reviews_rider FOREIGN KEY (rider_id) REFERENCES riders (id),
  CONSTRAINT ck_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT ck_reviews_subject CHECK ((pharmacy_id IS NULL) <> (rider_id IS NULL))
) ENGINE=InnoDB;

CREATE TABLE complaints (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  raised_by   BIGINT UNSIGNED NOT NULL,
  request_id  BIGINT UNSIGNED NULL,
  category    ENUM('wrong_medicine','missing_medicine','damaged','expired_medicine','late','behaviour','payment','safety','other') NOT NULL,
  subject     VARCHAR(160) NOT NULL,
  priority    ENUM('normal','high','urgent') NOT NULL DEFAULT 'normal',
  status      ENUM('open','in_progress','waiting_for_user','resolved','closed') NOT NULL DEFAULT 'open',
  assigned_to BIGINT UNSIGNED NULL,
  refund_id   BIGINT UNSIGNED NULL,
  resolution  VARCHAR(2000) NULL,
  resolved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_complaints_public_id (public_id),
  KEY ix_complaints_queue (status, priority, created_at),
  KEY ix_complaints_raiser (raised_by, created_at),
  KEY ix_complaints_request (request_id),
  KEY ix_complaints_assignee (assigned_to, status),
  KEY ix_complaints_refund (refund_id),
  CONSTRAINT fk_complaints_raiser FOREIGN KEY (raised_by) REFERENCES users (id),
  CONSTRAINT fk_complaints_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_complaints_assignee FOREIGN KEY (assigned_to) REFERENCES users (id),
  CONSTRAINT fk_complaints_refund FOREIGN KEY (refund_id) REFERENCES refunds (id)
) ENGINE=InnoDB;

CREATE TABLE complaint_messages (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  complaint_id BIGINT UNSIGNED NOT NULL,
  sender_id    BIGINT UNSIGNED NOT NULL,
  body         VARCHAR(2000) NOT NULL,
  file_id      BIGINT UNSIGNED NULL,
  is_internal  TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'staff note, never shown to the user',
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_complaint_messages_thread (complaint_id, id),
  KEY ix_complaint_messages_sender (sender_id),
  KEY ix_complaint_messages_file (file_id),
  CONSTRAINT fk_complaint_messages_complaint FOREIGN KEY (complaint_id) REFERENCES complaints (id),
  CONSTRAINT fk_complaint_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id),
  CONSTRAINT fk_complaint_messages_file FOREIGN KEY (file_id) REFERENCES files (id)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id    BIGINT UNSIGNED NULL,
  action      VARCHAR(80) NOT NULL COMMENT 'for example pharmacy.approve, prescription.view',
  entity_type VARCHAR(40) NOT NULL,
  entity_id   BIGINT UNSIGNED NOT NULL,
  before_data JSON NULL,
  after_data  JSON NULL,
  ip_address  VARCHAR(45) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_audit_entity (entity_type, entity_id, created_at),
  KEY ix_audit_actor (actor_id, created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users (id)
) ENGINE=InnoDB;

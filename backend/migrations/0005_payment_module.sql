-- The payment module: when to ask the gateway again, why a refund failed, and which stock belongs to a paid order.
ALTER TABLE payments
  ADD COLUMN checkout_session  VARCHAR(1000) NULL COMMENT 'opens the checkout page of the gateway' AFTER provider_order_id,
  ADD COLUMN next_check_at     DATETIME(3) NULL COMMENT 'when the gateway is asked again; NULL = nothing left to ask' AFTER expires_at,
  ADD COLUMN gateway_closed_at DATETIME(3) NULL COMMENT 'when the unpaid order was closed at the gateway' AFTER next_check_at,
  ADD KEY ix_payments_next_check (next_check_at);

ALTER TABLE refunds
  ADD COLUMN decision_reason VARCHAR(300) NULL COMMENT 'why an administrator approved or rejected it' AFTER approved_by,
  ADD COLUMN failure_reason  VARCHAR(300) NULL AFTER decision_reason,
  ADD COLUMN next_check_at   DATETIME(3) NULL COMMENT 'when it is sent, or asked about again' AFTER provider_refund_id,
  ADD KEY ix_refunds_next_check (next_check_at);

-- Stock is taken out of its batches when an order is paid. These rows make it possible to put back exactly the same
-- units after a cancellation, or to replace the guess with the batches that the pharmacist really packed.
CREATE TABLE order_stock_allocations (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id        BIGINT UNSIGNED NOT NULL,
  quotation_item_id BIGINT UNSIGNED NOT NULL,
  batch_id          BIGINT UNSIGNED NOT NULL,
  quantity          INT UNSIGNED NOT NULL,
  returned_at       DATETIME(3) NULL COMMENT 'put back into the batch',
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_allocations_request (request_id),
  KEY ix_allocations_item (quotation_item_id),
  KEY ix_allocations_batch (batch_id),
  CONSTRAINT fk_allocations_request FOREIGN KEY (request_id) REFERENCES medicine_requests (id),
  CONSTRAINT fk_allocations_item FOREIGN KEY (quotation_item_id) REFERENCES pharmacy_quotation_items (id),
  CONSTRAINT fk_allocations_batch FOREIGN KEY (batch_id) REFERENCES pharmacy_medicine_batches (id),
  CONSTRAINT ck_allocations_quantity CHECK (quantity > 0)
) ENGINE=InnoDB;

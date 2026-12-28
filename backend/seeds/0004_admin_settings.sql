-- Two business decisions that an administrator can change on the Settings page.
INSERT INTO platform_settings (setting_key, setting_value, description) VALUES
  ('order.customer_cancel_until',      '"rider_assigned"', 'How long a customer can cancel a paid order without asking support'),
  ('rider.failed_delivery_pay_percent', '100', 'Part of the promised earning that a rider gets when a delivery fails and the package is returned');

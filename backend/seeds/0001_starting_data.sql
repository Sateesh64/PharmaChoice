-- PharmaChoice starting data. Every fee, percentage, limit and medicine here is a
-- DEMO VALUE for development. Set real values from the admin dashboard before launch.

INSERT INTO roles (code, name, permissions) VALUES
  ('customer', 'Customer', JSON_ARRAY()),
  ('pharmacy', 'Pharmacy', JSON_ARRAY()),
  ('rider',    'Rider',    JSON_ARRAY()),
  ('admin',    'Administrator', JSON_ARRAY('*'));

INSERT INTO service_areas (name, latitude, longitude, radius_km) VALUES
  ('Hyderabad', 17.385000, 78.486700, 25.00);

INSERT INTO delivery_fee_rules (service_area_id, base_fee, included_km, per_km_fee, platform_fee, service_tax_percent, rider_share_percent, effective_from)
VALUES (1, 40.00, 3.00, 10.00, 5.00, 18.00, 80.00, '2026-01-01');

INSERT INTO commission_rules (pharmacy_id, commission_percent, commission_tax_percent, effective_from)
VALUES (NULL, 10.00, 18.00, '2026-01-01');

INSERT INTO medicine_categories (slug, name, sort_order) VALUES
  ('pain-and-fever', 'Pain and fever', 1), ('cold-and-allergy', 'Cold and allergy', 2),
  ('stomach-care', 'Stomach care', 3), ('diabetes', 'Diabetes', 4),
  ('heart-and-blood-pressure', 'Heart and blood pressure', 5), ('antibiotics', 'Antibiotics', 6),
  ('vitamins', 'Vitamins and supplements', 7), ('first-aid', 'First aid', 8);

-- Invented brands with real generic names, so the demo never misstates a real product.
-- Schedules are demo values: a pharmacist must confirm each one before real use.
INSERT INTO medicines (public_id, category_id, brand_name, generic_name, manufacturer, dosage_form, strength, pack_size, drug_schedule, prescription_rule, status) VALUES
  ('01DEMOMED00000000000000001', 1, 'Demofen',   'Paracetamol',             'Demo Pharma A', 'tablet',  '500 mg', 'strip of 10', 'none', 'not_required', 'active'),
  ('01DEMOMED00000000000000002', 1, 'Paracalm',  'Paracetamol',             'Demo Pharma B', 'tablet',  '500 mg', 'strip of 15', 'none', 'not_required', 'active'),
  ('01DEMOMED00000000000000003', 2, 'Allerdem',  'Cetirizine',              'Demo Pharma A', 'tablet',  '10 mg',  'strip of 10', 'none', 'not_required', 'active'),
  ('01DEMOMED00000000000000004', 3, 'Rehydem',   'Oral rehydration salts',  'Demo Pharma C', 'powder',  '21.8 g', 'sachet',      'none', 'not_required', 'active'),
  ('01DEMOMED00000000000000005', 4, 'Glucodem',  'Metformin',               'Demo Pharma B', 'tablet',  '500 mg', 'strip of 10', 'H',    'required',     'active'),
  ('01DEMOMED00000000000000006', 5, 'Amlodem',   'Amlodipine',              'Demo Pharma A', 'tablet',  '5 mg',   'strip of 10', 'H',    'required',     'active'),
  ('01DEMOMED00000000000000007', 6, 'Azidem',    'Azithromycin',            'Demo Pharma C', 'tablet',  '500 mg', 'strip of 3',  'H',    'required',     'active');

INSERT INTO platform_settings (setting_key, setting_value, description) VALUES
  ('pharmacy.search_radii_km',        '[3, 5, 8]', 'Radius for each broadcast round'),
  ('pharmacy.round_wait_minutes',     '5',    'Wait for an acceptance before widening the search'),
  ('pharmacy.same_district_only',     'true', 'Only pharmacies in the delivery district are eligible'),
  ('reservation.quote_minutes',       '15',   'Time a pharmacy has to submit a quotation after reserving'),
  ('reservation.max_attempts',        '5',    'Reservations allowed on one request before the customer must decide'),
  ('reservation.max_open_per_pharmacy','10',  'Unquoted reservations one pharmacy may hold'),
  ('quotation.valid_minutes',         '30',   'Time the customer has to decide'),
  ('quotation.max_revisions',         '2',    'Revisions allowed on one reservation'),
  ('payment.expiry_minutes',          '15',   'Time the customer has to pay after accepting'),
  ('payment.provider',                '"mock"', 'mock, cashfree or razorpay'),
  ('rider.allocation_strategy',       '"offer"', 'offer = riders accept, auto = best rider is assigned'),
  ('rider.search_radii_km',           '[2, 4, 7]', 'Radius for each rider search round'),
  ('rider.offers_per_round',          '3',    'Riders offered the delivery at the same time'),
  ('rider.offer_seconds',             '30',   'Time a rider has to accept'),
  ('rider.location_max_age_seconds',  '90',   'Ignore riders whose last position is older'),
  ('rider.location_history_days',     '30',   'Days before the route trail is deleted'),
  ('qr.valid_days',                   '180',  'Life of a pharmacy QR code'),
  ('qr.max_distance_meters',          '200',  'Furthest a rider may be from the pharmacy when scanning'),
  ('delivery.near_customer_meters',   '500',  'Distance at which an order becomes out for delivery'),
  ('delivery.otp_hours',              '6',    'Life of a delivery code'),
  ('settlement.hold_hours',           '24',   'Complaint window before a settlement can be paid'),
  ('settlement.statutory_percent',    '0',    'Set with an accountant before launch');

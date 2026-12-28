-- The payment gateway needs secret keys, so it is chosen in backend/.env (PAYMENT_PROVIDER) and not in this table.
DELETE FROM platform_settings WHERE setting_key = 'payment.provider';

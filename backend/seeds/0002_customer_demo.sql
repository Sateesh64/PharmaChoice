-- More DEMO data for the customer module. Invented brands with real generic names.
-- Schedules are demo values: a pharmacist must confirm each one before real use.
UPDATE service_areas
   SET state = 'Telangana', districts = JSON_ARRAY('Hyderabad', 'Medchal-Malkajgiri', 'Rangareddy', 'Sangareddy')
 WHERE name = 'Hyderabad';

-- The first demo medicines had the letter O in their IDs. An ID may contain the digit 0, but not the letter O.
UPDATE medicines SET public_id = REPLACE(public_id, '01DEMOMED', '01DEM0MED') WHERE public_id LIKE '01DEMOMED%';

INSERT INTO medicines (public_id, category_id, brand_name, generic_name, manufacturer, dosage_form, strength, pack_size, description, drug_schedule, prescription_rule, status)
SELECT d.public_id, c.id, d.brand, d.generic, d.maker, d.form, d.strength, d.pack, d.info, d.sched, d.rule_name, 'active'
  FROM (
    SELECT '01DEM0MED00000000000000008' AS public_id, 'pain-and-fever' AS slug, 'Demofen Junior' AS brand, 'Paracetamol' AS generic, 'Demo Pharma A' AS maker, 'syrup' AS form, '250 mg/5 ml' AS strength, 'bottle of 60 ml' AS pack, 'Liquid paracetamol for pain and fever.' AS info, 'none' AS sched, 'not_required' AS rule_name
    UNION ALL SELECT '01DEM0MED00000000000000009', 'pain-and-fever', 'Ibudem', 'Ibuprofen', 'Demo Pharma B', 'tablet', '400 mg', 'strip of 10', 'For pain and swelling.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000A', 'pain-and-fever', 'Diclodem Gel', 'Diclofenac', 'Demo Pharma C', 'gel', '1%', 'tube of 30 g', 'For the skin over a painful joint or muscle.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000B', 'cold-and-allergy', 'Loradem', 'Loratadine', 'Demo Pharma B', 'tablet', '10 mg', 'strip of 10', 'For allergy symptoms.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000C', 'cold-and-allergy', 'Monteludem', 'Montelukast', 'Demo Pharma A', 'tablet', '10 mg', 'strip of 10', 'For asthma and allergy, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000D', 'cold-and-allergy', 'Salbudem', 'Salbutamol', 'Demo Pharma C', 'inhaler', '100 mcg', '200 doses', 'For breathing problems, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000E', 'cold-and-allergy', 'Salinedem', 'Sodium chloride', 'Demo Pharma A', 'nasal drops', '0.65%', 'bottle of 20 ml', 'Salt water drops for a blocked nose.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000F', 'stomach-care', 'Pantodem', 'Pantoprazole', 'Demo Pharma B', 'tablet', '40 mg', 'strip of 15', 'Reduces stomach acid, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000G', 'stomach-care', 'Omedem', 'Omeprazole', 'Demo Pharma A', 'capsule', '20 mg', 'strip of 15', 'Reduces stomach acid, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000H', 'stomach-care', 'Antadem', 'Magnesium and aluminium hydroxide', 'Demo Pharma C', 'syrup', '250 mg/5 ml', 'bottle of 170 ml', 'For acidity.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000J', 'stomach-care', 'Ondadem', 'Ondansetron', 'Demo Pharma B', 'tablet', '4 mg', 'strip of 10', 'For vomiting, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000K', 'diabetes', 'Glimedem', 'Glimepiride', 'Demo Pharma A', 'tablet', '1 mg', 'strip of 10', 'For type 2 diabetes, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000M', 'diabetes', 'Sitadem', 'Sitagliptin', 'Demo Pharma C', 'tablet', '100 mg', 'strip of 10', 'For type 2 diabetes, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000N', 'diabetes', 'Glucodem Forte', 'Metformin', 'Demo Pharma B', 'tablet', '1000 mg', 'strip of 10', 'For type 2 diabetes, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000P', 'heart-and-blood-pressure', 'Telmidem', 'Telmisartan', 'Demo Pharma A', 'tablet', '40 mg', 'strip of 10', 'For high blood pressure, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000Q', 'heart-and-blood-pressure', 'Atordem', 'Atorvastatin', 'Demo Pharma B', 'tablet', '10 mg', 'strip of 10', 'Lowers cholesterol, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000R', 'heart-and-blood-pressure', 'Amlocalm', 'Amlodipine', 'Demo Pharma C', 'tablet', '5 mg', 'strip of 10', 'For high blood pressure, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000S', 'antibiotics', 'Amoxidem', 'Amoxicillin', 'Demo Pharma A', 'capsule', '500 mg', 'strip of 10', 'An antibiotic, as prescribed.', 'H', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000T', 'antibiotics', 'Cefidem', 'Cefixime', 'Demo Pharma B', 'tablet', '200 mg', 'strip of 10', 'An antibiotic, as prescribed.', 'H1', 'required'
    UNION ALL SELECT '01DEM0MED0000000000000000V', 'vitamins', 'Vitadem D3', 'Cholecalciferol', 'Demo Pharma C', 'capsule', '1000 IU', 'strip of 10', 'Vitamin D supplement.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000W', 'vitamins', 'Vitadem C', 'Ascorbic acid', 'Demo Pharma A', 'chewable tablet', '500 mg', 'strip of 15', 'Vitamin C supplement.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000X', 'vitamins', 'Calcidem', 'Calcium carbonate and vitamin D3', 'Demo Pharma B', 'tablet', '500 mg', 'strip of 15', 'Calcium supplement.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000Y', 'first-aid', 'Povidem', 'Povidone-iodine', 'Demo Pharma C', 'ointment', '5%', 'tube of 20 g', 'For cleaning small wounds.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED0000000000000000Z', 'first-aid', 'Bandadem', 'Sterile adhesive dressing', 'Demo Pharma A', 'dressing', 'medium', 'box of 20', 'Covers small cuts.', 'none', 'not_required'
    UNION ALL SELECT '01DEM0MED00000000000000010', 'pain-and-fever', 'Morphidem', 'Morphine', 'Demo Pharma C', 'tablet', '10 mg', 'strip of 10', 'A controlled medicine. It cannot be ordered online.', 'narcotic', 'prohibited'
  ) AS d
  JOIN medicine_categories c ON c.slug = d.slug;

-- Runs once, when the MySQL volume is first created.
-- Automated tests use their own database, so they never touch development data.
CREATE DATABASE IF NOT EXISTS pharmachoice_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT ALL PRIVILEGES ON pharmachoice_test.* TO 'pharmachoice'@'%';

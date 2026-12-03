-- Configure dedicated single owner account credentials (salted PBKDF2-SHA512 hash only; no plaintext secrets)
-- Runs once via schema_migrations version tracking.

-- Ensure at most one owner account exists
UPDATE users
SET role = 'user', is_verified = FALSE, updated_at = NOW()
WHERE role = 'owner'
  AND id NOT IN (
    SELECT id FROM users WHERE role = 'owner' ORDER BY created_at ASC LIMIT 1
  );

-- Release phone or Google email collisions from non-owner rows if any
UPDATE users
SET phone_number = NULL, updated_at = NOW()
WHERE role <> 'owner'
  AND phone_number IS NOT NULL
  AND REGEXP_REPLACE(phone_number, '[\s\-()+]', '', 'g') = '990074825193';

UPDATE users
SET google_email = NULL, updated_at = NOW()
WHERE role <> 'owner'
  AND LOWER(COALESCE(google_email, '')) = 'kefat105@gmail.com';

-- Bind dedicated number, Google email, and salted PBKDF2-SHA512 password hash to the single owner account
UPDATE users
SET phone_number = '9900-7482-5193',
    google_email = 'kefat105@gmail.com',
    email = CASE
      WHEN email = '' AND NOT EXISTS (
        SELECT 1 FROM users u2 WHERE u2.role <> 'owner' AND LOWER(u2.email) = 'kefat105@gmail.com'
      ) THEN 'kefat105@gmail.com'
      ELSE email
    END,
    password_hash = 'b4207ff90ad8d4297a1ebecafc26f5bb44ea69fc9c5844f166050079a88419e5f8d3240f2dd5b54d2212c1393444e5eea81dd8328934229549f03728dac0cbf6',
    password_salt = 'e9b349f462eda1692bf82edaafdfd921',
    password_iterations = 120000,
    has_password = TRUE,
    auth_providers = '["password","google"]'::jsonb,
    is_verified = TRUE,
    is_phone_verified = TRUE,
    updated_at = NOW()
WHERE role = 'owner';

-- Create the owner account cleanly on fresh databases where no owner exists yet
INSERT INTO users (
  id, username, email, phone_number, password_hash, password_salt, password_iterations,
  has_password, auth_provider, auth_providers, google_email, display_name,
  bio, joined_date, is_verified, role, is_email_verified, is_phone_verified, privacy
)
SELECT
  'usr_owner_motherland',
  CASE
    WHEN EXISTS (SELECT 1 FROM users WHERE LOWER(username) = 'motherland') THEN 'motherland_owner'
    ELSE 'motherland'
  END,
  CASE
    WHEN EXISTS (SELECT 1 FROM users WHERE LOWER(email) = 'kefat105@gmail.com') THEN ''
    ELSE 'kefat105@gmail.com'
  END,
  '9900-7482-5193',
  'b4207ff90ad8d4297a1ebecafc26f5bb44ea69fc9c5844f166050079a88419e5f8d3240f2dd5b54d2212c1393444e5eea81dd8328934229549f03728dac0cbf6',
  'e9b349f462eda1692bf82edaafdfd921',
  120000,
  TRUE,
  'password',
  '["password","google"]'::jsonb,
  'kefat105@gmail.com',
  'Motherland',
  'Welcome to MOTHERLAND',
  'November 2026',
  TRUE,
  'owner',
  TRUE,
  TRUE,
  '{"profileVisibility":"public","showOnlineStatus":true,"allowDirectMessages":"everyone","showContactInfo":true}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'owner');

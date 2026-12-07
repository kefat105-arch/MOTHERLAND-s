-- Add user country code preference (BD, IN, PK, NP, or ISO-3166 alpha-2 country)
ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'BD';

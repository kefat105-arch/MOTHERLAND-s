-- One-time full reset of legacy MOTHERLAND accounts (demo, test, regular, and legacy "Motherland" account)
-- Preserves all external platform data (YouTube, TikTok, Instagram, Facebook) untouched.
-- Runs strictly once via schema_migrations version 9 so the single Founder & Owner account can be bootstrapped cleanly.

DELETE FROM users;

DELETE FROM otp_codes;
DELETE FROM verified_contacts;

DELETE FROM conversations;
DELETE FROM chat_messages;
DELETE FROM call_records;
DELETE FROM user_reports;
DELETE FROM expired_stories_archive;

DELETE FROM short_videos
WHERE source = 'motherland';

DELETE FROM long_videos
WHERE source = 'motherland';

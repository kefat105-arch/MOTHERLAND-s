-- One-time cleanup of all automated test/demo/non-owner accounts
-- Preserves the owner account (role = 'owner') and never re-runs after version 5 is recorded in schema_migrations.

DELETE FROM users
WHERE role <> 'owner';

DELETE FROM conversations c
WHERE NOT EXISTS (
  SELECT 1 FROM conversation_participants cp WHERE cp.conversation_id = c.id
);

DELETE FROM chat_messages
WHERE sender_id NOT IN (SELECT id FROM users);

DELETE FROM call_records
WHERE caller_id NOT IN (SELECT id FROM users);

DELETE FROM user_reports
WHERE reporter_id NOT IN (SELECT id FROM users);

DELETE FROM short_videos
WHERE source = 'motherland'
  AND (author_id IS NULL OR author_id NOT IN (SELECT id FROM users));

DELETE FROM long_videos
WHERE source = 'motherland'
  AND (author_id IS NULL OR author_id NOT IN (SELECT id FROM users));

DELETE FROM expired_stories_archive
WHERE user_id NOT IN (SELECT id FROM users);

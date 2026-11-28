-- MOTHERLAND Schema Migration 006
-- Allows post reactions, saved posts, and comments to reference external feed IDs
-- (e.g. yt_feed_*, yt_*, short_*) that are streamed dynamically and not persisted in `posts`.

ALTER TABLE post_reactions
  DROP CONSTRAINT IF EXISTS post_reactions_post_id_fkey;

ALTER TABLE saved_posts
  DROP CONSTRAINT IF EXISTS saved_posts_post_id_fkey;

ALTER TABLE post_comments
  DROP CONSTRAINT IF EXISTS post_comments_post_id_fkey;

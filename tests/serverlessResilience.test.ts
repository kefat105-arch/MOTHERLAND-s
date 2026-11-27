import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { VERIFIED_YOUTUBE_VIDEOS } from '../src/services/youtubeService.ts';
import { directYouTubeService } from '../src/services/directYouTubeService.ts';
import {
  BD_YOUTUBE_LIVE_CHANNELS,
  EMERGENCY_LIVE_TV_FALLBACK,
  filterLiveChannels,
  getServerlessLiveCatalog,
  resolveServerlessYoutubeLive,
} from '../src/services/serverlessLiveTvService.ts';
import {
  addLocalLiveComment,
  addLocalPostComment,
  claimLocalGameCenterTask,
  convertRobloxToGameCenterCatalog,
  deleteLocalCustomGameItem,
  deleteLocalDraft,
  deleteLocalPost,
  deleteLocalWatchHistoryItem,
  DOMAIN_STORAGE_KEYS,
  getLocalCustomGamesList,
  getLocalDrafts,
  getLocalGameCenterOverview,
  getLocalGameCenterRankings,
  getLocalLiveChannelSocial,
  getLocalLivePrefs,
  getLocalPostComments,
  getLocalPosts,
  getLocalSavedCollection,
  getLocalStories,
  getLocalWatchHistory,
  markLocalStoryViewed,
  recordLocalGameCenterPlayed,
  recordLocalLiveRecent,
  recordLocalWatchProgress,
  saveLocalCustomGameItem,
  saveLocalDraft,
  saveLocalPost,
  saveLocalStory,
  SERVERLESS_GAMES_CATALOG,
  toggleLocalLiveFavorite,
  toggleLocalLiveLike,
  toggleLocalPostReaction,
  toggleLocalSavePost,
  toggleLocalSaveVideo,
} from '../src/services/serverlessFallbackStore.ts';

describe('Bangladeshi Songs Catalog & Zero-Backend YouTube Resilience', () => {
  const parseDurationSec = (dur?: string): number => {
    const parts = String(dur || '').split(':').map((p) => Number(p) || 0);
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  };

  test('VERIFIED_YOUTUBE_VIDEOS contains >= 25 Bangladeshi songs including Shorts', () => {
    const banglaSongs = VERIFIED_YOUTUBE_VIDEOS.filter((v) =>
      (v.tags || []).some((t) => /bangla|bangladesh/i.test(t))
    );
    const banglaShorts = banglaSongs.filter((v) => {
      const sec = parseDurationSec(v.duration);
      return sec > 0 && sec <= 180;
    });

    assert.ok(banglaSongs.length >= 25, `Expected >= 25 Bangladeshi songs, got ${banglaSongs.length}`);
    assert.ok(banglaShorts.length >= 5, `Expected >= 5 Bangladeshi Shorts, got ${banglaShorts.length}`);
    for (const v of banglaSongs) {
      assert.match(v.videoId, /^[A-Za-z0-9_-]{11}$/);
      assert.ok(v.title.length > 0);
    }
  });

  test('directYouTubeService feeds (bangla, music, shorts, live) succeed when fetch fails completely', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch (simulated backend & API outage)');
    }) as typeof fetch;

    try {
      const banglaFeed = await directYouTubeService.getFeed({
        type: 'long',
        category: 'bangla',
        pageSize: 12,
      });
      assert.ok(banglaFeed.items.length >= 8, 'Expected Bangladeshi songs in bangla category fallback');
      assert.ok(
        banglaFeed.items.some((item) => /Coke Studio|James|Minar|Habib|Warfaze|Artcell|Tahsan|Bangla/i.test(item.title)),
        'Expected iconic Bangladeshi music artists in bangla fallback feed'
      );

      const musicFeed = await directYouTubeService.getFeed({
        type: 'long',
        category: 'music',
        pageSize: 10,
      });
      assert.ok(musicFeed.items.length >= 8, 'Expected music videos in music category fallback');

      const shortsFeed = await directYouTubeService.getDirectShortsFeed({
        pageSize: 8,
      });
      assert.ok(shortsFeed.shorts.length >= 5, 'Expected curated Shorts in Shorts fallback feed');
      for (const sh of shortsFeed.shorts) {
        assert.ok((sh.durationSeconds || 0) <= 180, `Short ${sh.id} exceeds 180s`);
      }

      const searchRes = await directYouTubeService.searchVideos('Coke Studio Bangla', '', 10);
      assert.ok(searchRes.items.length >= 1, 'Expected searchVideos fallback results');

      const liveRes = await directYouTubeService.getLiveStreams('', '');
      assert.ok(liveRes.items.length >= 6, 'Expected Live YouTube stations even when YouTube API fails');
      assert.ok(
        liveRes.items.some((item) => /Jamuna TV|Coke Studio Bangla|Channel 24/i.test(item.title)),
        'Expected Bangladeshi Live TV & Music streams in getLiveStreams fallback'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Serverless Live TV Directory & Broadcast Resolver', () => {
  test('returns curated BD News, Bangla Music, PK, and direct HTTPS HLS fallback channels without backend', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('Network unreachable');
    }) as typeof fetch;

    try {
      const catalog = await getServerlessLiveCatalog();
      assert.ok(catalog.channels.length >= BD_YOUTUBE_LIVE_CHANNELS.length + EMERGENCY_LIVE_TV_FALLBACK.length);
      assert.ok(catalog.counts.BD >= 15);
      assert.ok(catalog.counts.BANGLA >= 15);

      const musicOnly = filterLiveChannels(catalog.channels, { category: 'music' });
      assert.ok(musicOnly.length >= 3, 'Expected curated Bangla music channels in Live TV directory');

      const allEmergencyHttps = EMERGENCY_LIVE_TV_FALLBACK.every((ch) =>
        ch.streams.some((s) => s.url.startsWith('https://'))
      );
      assert.equal(allEmergencyHttps, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('resolves slugged BD News & Bangla Music Live channels when backend and search fail', async () => {
    const jamuna = await resolveServerlessYoutubeLive('jamuna-tv-bd', async () => null);
    assert.match(jamuna.videoId, /^[A-Za-z0-9_-]{11}$/);

    const cokeMusic = await resolveServerlessYoutubeLive('coke-studio-bangla-music', async () => null);
    assert.match(cokeMusic.videoId, /^[A-Za-z0-9_-]{11}$/);

    const gaanBangla = await resolveServerlessYoutubeLive('gaan-bangla-music-bd', async () => {
      throw new Error('Quota exceeded');
    });
    assert.match(gaanBangla.videoId, /^[A-Za-z0-9_-]{11}$/);
  });
});

describe('Domain-Isolated Serverless Fallback Store', () => {
  test('uses distinct storage keys per domain and supports full CRUD offline from server', () => {
    const keys = Object.values(DOMAIN_STORAGE_KEYS);
    assert.equal(new Set(keys).size, keys.length, 'Every fallback domain must use an isolated storage key');

    // 1. Watch History
    const rec = recordLocalWatchProgress({
      videoId: 'yt_test_1',
      youtubeId: 'zEqqW-USajs',
      videoType: 'long',
      source: 'youtube',
      title: 'Coke Studio Bangla — Bulbuli',
      channelTitle: 'Coke Studio Bangla',
      watchSeconds: 45,
      durationSeconds: 180,
    });
    assert.equal(rec.meaningfulView, true);
    assert.equal(getLocalWatchHistory().history.length, 1);
    assert.equal(deleteLocalWatchHistoryItem('yt_test_1'), true);
    assert.equal(getLocalWatchHistory().history.length, 0);

    // 2. Saved Videos & Posts
    const saveVid = toggleLocalSaveVideo({
      videoId: 'yt_save_1',
      videoType: 'long',
      youtubeId: 'p1yoQ83TG1k',
      title: 'Minar Rahman — Jhoom',
      channelTitle: 'Gaanchill Music',
    });
    assert.equal(saveVid.isSaved, true);
    const savePost = toggleLocalSavePost('post_saved_1');
    assert.equal(savePost.isSaved, true);
    const saved = getLocalSavedCollection();
    assert.equal(saved.videos.length, 1);
    assert.equal(saved.posts.length, 1);

    // 3. Drafts
    const drafted = saveLocalDraft({ mode: 'post', content: 'Draft from Bangladesh' });
    assert.equal(getLocalDrafts().drafts.length, 1);
    deleteLocalDraft(drafted.draft.id);
    assert.equal(getLocalDrafts().drafts.length, 0);

    // 4. Live TV Social
    const likeRes = toggleLocalLiveLike('coke-studio-bangla-music');
    assert.equal(likeRes.isLiked, true);
    assert.equal(likeRes.likesCount, 1);
    addLocalLiveComment('coke-studio-bangla-music', 'Darun gaan!', { displayName: 'Arif' });
    assert.equal(getLocalLiveChannelSocial('coke-studio-bangla-music').comments.length, 1);
    const favRes = toggleLocalLiveFavorite('coke-studio-bangla-music');
    assert.equal(favRes.isFavorite, true);
    recordLocalLiveRecent('coke-studio-bangla-music');
    assert.deepEqual(getLocalLivePrefs().recent, ['coke-studio-bangla-music']);

    // 5. Game Center & Custom 3D Games
    const catalog = convertRobloxToGameCenterCatalog(SERVERLESS_GAMES_CATALOG);
    assert.equal(catalog.length, SERVERLESS_GAMES_CATALOG.length);
    const played = recordLocalGameCenterPlayed('cyber_velocity', 'CYBER VELOCITY 2099', '3d_world');
    assert.equal(played.recentlyPlayed.length, 1);
    const overview = getLocalGameCenterOverview(catalog);
    const claimable = overview.tasks.find((t) => t.canClaim);
    assert.ok(claimable, 'Expected at least one claimable local Game Center task');
    const claimRes = claimLocalGameCenterTask(claimable!.id);
    assert.equal(claimRes.ok, true);
    assert.ok((claimRes.balance || 0) > overview.walletBalance);
    assert.equal(getLocalGameCenterRankings({ displayName: 'Tester' }).rankings.length, 1);

    const savedCustom = saveLocalCustomGameItem({ title: 'Dhaka Parkour 3D', objects: [] });
    assert.equal(getLocalCustomGamesList().length, 1);
    deleteLocalCustomGameItem(savedCustom.game.id);
    assert.equal(getLocalCustomGamesList().length, 0);

    // 6. Local Posts & Stories
    const localPost = saveLocalPost({
      id: 'post_local_test_1',
      source: 'motherland',
      author: { id: 'u1', displayName: 'Tester', username: 'tester', avatar: '' },
      content: 'Serverless post check',
      hashtags: [],
      audience: 'public',
      stats: { likes: 0, comments: 0, shares: 0 },
      createdAt: new Date().toISOString(),
    });
    assert.equal(getLocalPosts().length, 1);
    const reactRes = toggleLocalPostReaction(localPost.id, 'fire');
    assert.equal(reactRes.likes, 1);
    addLocalPostComment(localPost.id, 'Great post', { displayName: 'Tester' });
    assert.equal(getLocalPostComments(localPost.id).comments.length, 1);
    deleteLocalPost(localPost.id);
    assert.equal(getLocalPosts().length, 0);

    const story = saveLocalStory({
      id: 'story_local_test_1',
      userId: 'u1',
      userDisplayName: 'Tester',
      userUsername: 'tester',
      userAvatar: '',
      source: 'motherland',
      mediaUrl: 'https://i.ytimg.com/vi/zEqqW-USajs/hqdefault.jpg',
      mediaType: 'image',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      viewersCount: 0,
      isViewed: false,
      isOwn: true,
    });
    markLocalStoryViewed(story.id);
    const loadedStories = getLocalStories();
    assert.equal(loadedStories.length, 1);
    assert.equal(loadedStories[0].isViewed, true);
  });
});

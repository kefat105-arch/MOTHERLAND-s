/**
 * Isolated Serverless MOTHERLAND Social Engine
 * Handles MOTHERLAND native posts, stories, media conversion, profile lookups,
 * and paginated user posts completely independently when the backend server is
 * offline, restarting, or unavailable, and mirrors with Firebase Firestore when signed in.
 */

import type { Post, Story, UserProfile } from '../../types';
import { auth } from '../../firebase';
import { syncPostToFirestore } from '../firebase/firebasePostsService';
import { getOfflinePosts, getOfflineStories, mirrorOnlinePosts, mirrorOnlineStories } from '../offlineVideoEngine';
import {
  getLocalPosts,
  getLocalStories,
  saveLocalPost,
  saveLocalStory,
  updateLocalPost,
} from '../serverlessFallbackStore';
import { serverlessAuthProcessor } from './serverlessAuthProcessor';

function buildAuthor(user: UserProfile | null) {
  if (user?.id) {
    return {
      id: user.id,
      username: user.username || 'motherland_user',
      displayName: user.displayName || user.username || 'MOTHERLAND User',
      avatar: user.avatar || '',
      isVerified: Boolean(user.isVerified),
    };
  }
  return {
    id: 'ml_guest_local',
    username: 'guest',
    displayName: 'Guest Creator',
    avatar: '',
    isVerified: false,
  };
}

export const serverlessMotherlandEngine = {
  async uploadMediaServerless(
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ url: string; filename: string; size: number; mimeType: string }> {
    if (onProgress) onProgress(30);
    const mimeType = file.type || 'application/octet-stream';
    const isSmallImage = mimeType.startsWith('image/') && file.size <= 3 * 1024 * 1024;
    let url = '';
    if (isSmallImage) {
      url = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve(URL.createObjectURL(file));
        reader.readAsDataURL(file);
      });
    } else {
      url = URL.createObjectURL(file);
    }
    if (onProgress) onProgress(100);
    return {
      url,
      filename: file.name || `media_${Date.now()}`,
      size: file.size || 0,
      mimeType,
    };
  },

  async createPostServerless(
    data: {
      content: string;
      mediaType?: 'image' | 'video' | 'none';
      mediaUrl?: string;
      images?: string[];
      thumbnailUrl?: string;
      mediaAspectRatio?: '1:1' | '4:5' | '16:9' | '9:16';
      hashtags?: string[];
      audience?: 'public' | 'friends' | 'only_me';
    },
    currentUser: UserProfile | null
  ): Promise<{ post: Post; publishResults: any[] }> {
    const nowIso = new Date().toISOString();
    const post: Post = {
      id: `post_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source: 'motherland',
      author: buildAuthor(currentUser),
      content: String(data.content || '').trim(),
      mediaType: data.mediaType || (data.mediaUrl || data.images?.length ? 'image' : 'none'),
      mediaUrl: data.mediaUrl,
      images: data.images,
      thumbnailUrl: data.thumbnailUrl,
      mediaAspectRatio: data.mediaAspectRatio || 'original',
      hashtags: Array.isArray(data.hashtags) ? data.hashtags : [],
      audience: data.audience || 'public',
      createdAt: nowIso,
      stats: {
        likes: 0,
        comments: 0,
        shares: 0,
        views: 0,
      },
      userInteractions: {
        isLiked: false,
        isSaved: false,
      },
    };
    saveLocalPost(post);
    void mirrorOnlinePosts([post]);

    const fbUser = auth.currentUser;
    if (fbUser && fbUser.emailVerified) {
      void syncPostToFirestore(fbUser, post).catch(() => {});
    }

    return {
      post,
      publishResults: [{ platform: 'motherland', status: 'Published' }],
    };
  },

  async createStoryServerless(
    data: { mediaUrl: string; mediaType?: 'image' | 'video'; caption?: string },
    currentUser: UserProfile | null
  ): Promise<{ story: Story }> {
    const now = Date.now();
    const author = buildAuthor(currentUser);
    const story: Story = {
      id: `story_local_${now}_${Math.random().toString(36).slice(2, 6)}`,
      userId: author.id,
      userDisplayName: author.displayName,
      userUsername: author.username,
      userAvatar: author.avatar,
      isUserVerified: author.isVerified,
      source: 'motherland',
      mediaUrl: data.mediaUrl,
      mediaType: data.mediaType || 'image',
      caption: data.caption || '',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
      viewersCount: 1,
      isViewed: false,
      isOwn: true,
    };
    saveLocalStory(story);
    void mirrorOnlineStories([story]);
    return { story };
  },

  async getMotherlandFeedServerless(page = 1, pageSize = 10): Promise<{
    posts: Post[];
    total: number;
    page: number;
    hasMore: boolean;
  }> {
    const localCreated = getLocalPosts();
    const mirrored = await getOfflinePosts().catch(() => []);
    const allMl = [...localCreated, ...mirrored]
      .filter((p) => p?.source === 'motherland')
      .filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const start = (Math.max(1, page) - 1) * pageSize;
    return {
      posts: allMl.slice(start, start + pageSize),
      total: allMl.length,
      page,
      hasMore: allMl.length > start + pageSize,
    };
  },

  async getStoriesServerless(): Promise<Story[]> {
    const local = getLocalStories();
    const cached = await getOfflineStories().catch(() => []);
    return [...local, ...cached]
      .filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i);
  },

  updatePostServerless(
    postId: string,
    payload: { content?: string; audience?: 'public' | 'friends' | 'only_me'; hashtags?: string[] }
  ): { post: Post } {
    const res = updateLocalPost(postId, payload);
    if (!res.post) {
      throw new Error('Post not found in local store.');
    }
    return { post: res.post };
  },

  async getUserByIdServerless(
    id: string,
    currentUser: UserProfile | null
  ): Promise<{
    user: UserProfile;
    posts: Post[];
    isFriend: boolean;
    isFollowing: boolean;
    isCurrentUser: boolean;
  }> {
    const localFeed = await this.getMotherlandFeedServerless(1, 200);
    const userPosts = localFeed.posts.filter(
      (p) => p.author?.id === id || p.author?.username?.toLowerCase() === id.toLowerCase()
    );
    const foundUser =
      (currentUser && (currentUser.id === id || currentUser.username === id) ? currentUser : null) ||
      serverlessAuthProcessor.findUserByIdServerless(id, localFeed.posts) ||
      ({
        id,
        username: id,
        displayName: id,
        avatar: '',
        coverImage: '',
        bio: '',
        joinedDate: new Date().toISOString(),
        friendsCount: 0,
        followersCount: 0,
        followingCount: 0,
        postsCount: userPosts.length,
        privacy: {
          profileVisibility: 'public',
          showOnlineStatus: true,
          allowDirectMessages: 'everyone',
          showContactInfo: true,
        },
      } as UserProfile);

    return {
      user: { ...foundUser, postsCount: userPosts.length },
      posts: userPosts,
      isFriend: false,
      isFollowing: false,
      isCurrentUser: Boolean(currentUser && currentUser.id === foundUser.id),
    };
  },

  async getUserPostsServerless(
    userId: string,
    page = 1,
    pageSize = 24
  ): Promise<{ posts: Post[]; total: number; page: number; hasMore: boolean }> {
    const localFeed = await this.getMotherlandFeedServerless(1, 500);
    const matched = localFeed.posts.filter(
      (p) => p.author?.id === userId || p.author?.username?.toLowerCase() === userId.toLowerCase()
    );
    const start = (Math.max(1, page) - 1) * pageSize;
    return {
      posts: matched.slice(start, start + pageSize),
      total: matched.length,
      page,
      hasMore: matched.length > start + pageSize,
    };
  },
};

export const SERVERLESS_MOTHERLAND_META = {
  id: 'motherland_social',
  label: 'MOTHERLAND Social Engine',
  serverless: true,
} as const;

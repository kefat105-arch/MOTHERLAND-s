import { api } from '../../api';
import type { NotificationItem } from '../../types';
import { serverlessInteractionsEngine } from '../motherland/serverlessInteractionsEngine';
import { socialCommentsEngine } from './socialCommentsEngine';

export const MAX_AUTO_REPLIES_PER_THREAD = 2;
export const COMMENT_AUTO_REPLY_EVENT = 'ml:comment-auto-reply-added';

const THREAD_COUNTS_STORAGE_KEY = 'ml_domain_auto_reply_threads_v1';
const pendingAutoReplyTimers = new Map<string, number>();

interface AutoReplyThreadState {
  counts: Record<string, number>;
}

function readThreadState(): AutoReplyThreadState {
  try {
    const raw = localStorage.getItem(THREAD_COUNTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { counts: parsed?.counts || {} };
    }
  } catch {
    // ignore storage errors
  }
  return { counts: {} };
}

function writeThreadState(state: AutoReplyThreadState): void {
  try {
    const keys = Object.keys(state.counts);
    if (keys.length > 400) {
      for (const k of keys.slice(0, keys.length - 400)) {
        delete state.counts[k];
      }
    }
    localStorage.setItem(THREAD_COUNTS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function detectCommentLanguage(text: string): 'bn' | 'banglish' | 'hi' | 'zh' | 'ar' | 'en' {
  const s = String(text || '').trim();
  if (/[\u0980-\u09FF]/.test(s)) return 'bn';
  if (/[\u0900-\u097F]/.test(s)) return 'hi';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh';
  if (/[\u0600-\u06FF]/.test(s)) return 'ar';
  if (
    /\b(vai|bhai|apu|bro|kemon|valo|bhalo|sundor|darun|khub|onek|ki|keno|kothay|tumi|apni|dhonnobad|shukriya|mon|jinis|amar|tomar)\b/i.test(
      s
    )
  ) {
    return 'banglish';
  }
  return 'en';
}

function buildContextAwareOfflineCreatorReply(params: {
  commentText: string;
  postTitle?: string;
  creatorName: string;
  usedCountBefore: number;
}): string {
  const text = params.commentText.trim();
  const lang = detectCommentLanguage(text);
  const hasQuestion = /\?|？|\b(kothay|kobe|kivabe|keno|ki|how|what|where|when|why|which|link|name|song|part|episode)\b/i.test(text);
  const titleHint = params.postTitle
    ? params.postTitle.replace(/#\S+/g, '').trim().slice(0, 46)
    : '';
  const isFollowUp = params.usedCountBefore >= 1;

  if (lang === 'bn') {
    if (hasQuestion) {
      return isFollowUp
        ? `হ্যাঁ, ${titleHint ? `"${titleHint}" নিয়ে ` : ''}আপনার কথাটা নোট করলাম, খুব দ্রুত বিস্তারিত পোস্ট বা নেক্সট পার্টে শেয়ার করবো।`
        : `দারুণ প্রশ্ন করেছেন! ${titleHint ? `"${titleHint}" ` : ''}সম্পর্কে আরও বিস্তারিত নেক্সট আপডেটে দিয়ে দেবো, সাথেই থাকুন।`;
    }
    return isFollowUp
      ? `আপনার এই সাপোর্ট ও সুন্দর কথার জন্য আবারও অনেক ধন্যবাদ! সামনে আরও ভালো কিছু আসছে।`
      : `অনেক ধন্যবাদ এমন সুন্দর কমেন্টের জন্য!${titleHint ? ` "${titleHint}"` : ''} ভালো লেগেছে জেনে সত্যিই খুব খুশি হলাম।`;
  }

  if (lang === 'banglish') {
    if (hasQuestion) {
      return isFollowUp
        ? `Ji oboshshoi, ei bishoye aro details next update e share kore dibo!`
        : `Valo prosno korechen!${titleHint ? ` "${titleHint}" er` : ''} details ta khub shighroi next part e niye ashbo.`;
    }
    return isFollowUp
      ? `Onek dhonnobad apnar ei support er jonno, shathe thakun!`
      : `Onek dhonnobad shundor comment er jonno! Video ta apnar bhalo legese jene khub khushi holam.`;
  }

  if (lang === 'hi') {
    if (hasQuestion) {
      return isFollowUp
        ? `जी बिल्कुल, इसकी पूरी जानकारी मैं जल्दी ही अगले अपडेट में शेयर कर दूँगा!`
        : `बहुत अच्छा सवाल है!${titleHint ? ` "${titleHint}" की` : ''} पूरी जानकारी जल्द ही अगले पार्ट में लेकर आऊँगा।`;
    }
    return isFollowUp
      ? `आपके प्यार और सपोर्ट के लिए फिर से बहुत-बहुत धन्यवाद!`
      : `इतने प्यारे कमेंट के लिए दिल से शुक्रिया! खुशी हुई कि आपको यह पसंद आया।`;
  }

  if (lang === 'zh') {
    if (hasQuestion) {
      return isFollowUp
        ? `好的，我很快会在下一期详细补充说明的，感谢关注！`
        : `谢谢提问！关于这个内容我会在接下来的更新里更详细地分享。`;
    }
    return isFollowUp
      ? `再次感谢你的支持和鼓励！我们会继续带来更好的内容。`
      : `非常感谢你的喜欢和支持！看到你的评论真的很开心。`;
  }

  if (lang === 'ar') {
    return hasQuestion
      ? `سؤال رائع! سأشارك التفاصيل الكاملة في التحديث القادم إن شاء الله.`
      : `شكراً جزيلاً على تعليقك الجميل ودعمك المستمر!`;
  }

  if (hasQuestion) {
    return isFollowUp
      ? `Got it! I'll make sure to include more details about this in the next update.`
      : `Great question! ${titleHint ? `I'll share more details on "${titleHint}" soon—` : ''}stay tuned for the follow-up!`;
  }
  return isFollowUp
    ? `Really appreciate you taking the time to reply again—thank you so much for the support!`
    : `Thank you so much for the kind words!${titleHint ? ` Glad you enjoyed "${titleHint}".` : ' Really appreciate your support!'}`;
}

function mapSourceToNotificationCategory(source?: string): NotificationItem['category'] {
  const s = String(source || '').toLowerCase();
  if (s === 'youtube') return 'youtube';
  if (s === 'facebook') return 'facebook';
  if (s === 'instagram') return 'instagram';
  if (s === 'tiktok' || s === 'bilibili' || s === 'rednote' || s === 'douyin') return s;
  return 'motherland';
}

export const commentAutoReplyEngine = {
  getThreadKey(postId: string, rootCommentId: string): string {
    return `${postId}::${rootCommentId}`;
  },

  getAutoReplyCount(threadKey: string): number {
    const state = readThreadState();
    return Number(state.counts[threadKey] || 0);
  },

  hasReachedLimit(threadKey: string): boolean {
    return this.getAutoReplyCount(threadKey) >= MAX_AUTO_REPLIES_PER_THREAD;
  },

  shouldTriggerAutoReply(params: {
    postId: string;
    rootCommentId: string;
    currentUserId?: string;
    currentUsername?: string;
    creatorId?: string;
    creatorUsername?: string;
    creatorHasManuallyReplied?: boolean;
  }): boolean {
    if (!params.postId || !params.rootCommentId) return false;
    // Never auto-reply to the creator/post owner themselves
    if (params.currentUserId && params.creatorId && params.currentUserId === params.creatorId) {
      return false;
    }
    if (
      params.currentUsername &&
      params.creatorUsername &&
      params.currentUsername.toLowerCase() === params.creatorUsername.toLowerCase()
    ) {
      return false;
    }
    // Stop if creator has seen/replied manually
    if (
      params.creatorHasManuallyReplied ||
      socialCommentsEngine.isCreatorSeenThread(params.postId, params.rootCommentId)
    ) {
      return false;
    }
    const threadKey = this.getThreadKey(params.postId, params.rootCommentId);
    return !this.hasReachedLimit(threadKey);
  },

  async generateUnseenCreatorReply(params: {
    postId: string;
    rootCommentId: string;
    commentText: string;
    postTitle?: string;
    source?: string;
    creatorId?: string;
    creatorName?: string;
    creatorUsername?: string;
    creatorAvatar?: string;
    conversationHistory?: Array<{ author: string; text: string }>;
  }): Promise<{
    replyText: string;
    usedReplies: number;
    remainingReplies: number;
    notification?: NotificationItem;
  } | null> {
    const threadKey = this.getThreadKey(params.postId, params.rootCommentId);
    const state = readThreadState();
    const currentCount = Number(state.counts[threadKey] || 0);
    if (currentCount >= MAX_AUTO_REPLIES_PER_THREAD) {
      return null;
    }
    if (socialCommentsEngine.isCreatorSeenThread(params.postId, params.rootCommentId)) {
      return null;
    }

    const creatorName = (params.creatorName || 'Creator').trim() || 'Creator';
    let replyText = '';
    let serverNotification: NotificationItem | undefined;

    // 1) Try server-side Gemini ('gemini-4-hydrogen') endpoint first when online
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      const token = api.getToken?.();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/comments/auto-reply', {
        method: 'POST',
        credentials: 'include',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          threadKey,
          postId: params.postId,
          commentText: params.commentText,
          postTitle: params.postTitle || '',
          source: params.source || 'motherland',
          creatorId: params.creatorId || '',
          creatorName,
          creatorUsername: params.creatorUsername || '',
          creatorAvatar: params.creatorAvatar || '',
          conversationHistory: params.conversationHistory || [],
        }),
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data?.skipped && data?.reason === 'MAX_REPLIES_REACHED') {
          state.counts[threadKey] = MAX_AUTO_REPLIES_PER_THREAD;
          writeThreadState(state);
          return null;
        }
        if (typeof data?.replyText === 'string' && data.replyText.trim()) {
          replyText = data.replyText.trim();
        }
        if (data?.notification && data.notification.id) {
          serverNotification = data.notification as NotificationItem;
        }
      }
    } catch {
      // Server offline / unreachable -> fall through to serverless context-aware multilingual generator
    }

    // 2) Serverless context-aware fallback when offline or server unavailable
    if (!replyText) {
      replyText = buildContextAwareOfflineCreatorReply({
        commentText: params.commentText,
        postTitle: params.postTitle,
        creatorName,
        usedCountBefore: currentCount,
      });
    }

    if (!replyText) return null;

    const latestState = readThreadState();
    const latestCount = Number(latestState.counts[threadKey] || 0);
    if (latestCount >= MAX_AUTO_REPLIES_PER_THREAD) {
      return null;
    }
    const nextCount = latestCount + 1;
    latestState.counts[threadKey] = nextCount;
    writeThreadState(latestState);

    return {
      replyText,
      usedReplies: nextCount,
      remainingReplies: Math.max(0, MAX_AUTO_REPLIES_PER_THREAD - nextCount),
      notification: serverNotification,
    };
  },

  /**
   * Singleton background scheduler so auto-replies & notifications still complete
   * even if the user closes CommentsDrawer right after commenting.
   */
  scheduleBackgroundCreatorAutoReply(params: {
    postId: string;
    rootCommentId: string;
    commentText: string;
    postTitle?: string;
    source?: string;
    currentUserId?: string;
    currentUsername?: string;
    creatorId?: string;
    creatorName?: string;
    creatorUsername?: string;
    creatorAvatar?: string;
    creatorHasManuallyReplied?: boolean;
    conversationHistory?: Array<{ author: string; text: string }>;
  }): void {
    const eligible = this.shouldTriggerAutoReply({
      postId: params.postId,
      rootCommentId: params.rootCommentId,
      currentUserId: params.currentUserId,
      currentUsername: params.currentUsername,
      creatorId: params.creatorId,
      creatorUsername: params.creatorUsername,
      creatorHasManuallyReplied: params.creatorHasManuallyReplied,
    });
    if (!eligible) return;

    const threadKey = this.getThreadKey(params.postId, params.rootCommentId);
    const existingTimer = pendingAutoReplyTimers.get(threadKey);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      pendingAutoReplyTimers.delete(threadKey);
    }

    const resolvedCreatorName =
      (params.creatorName || '').trim() ||
      (params.source && params.source !== 'motherland'
        ? `${params.source.toUpperCase()} Creator`
        : 'Creator');

    const timerId = window.setTimeout(async () => {
      pendingAutoReplyTimers.delete(threadKey);
      try {
        const res = await this.generateUnseenCreatorReply({
          postId: params.postId,
          rootCommentId: params.rootCommentId,
          commentText: params.commentText,
          postTitle: params.postTitle,
          source: params.source || 'motherland',
          creatorId: params.creatorId,
          creatorName: resolvedCreatorName,
          creatorUsername: params.creatorUsername,
          creatorAvatar: params.creatorAvatar,
          conversationHistory: params.conversationHistory,
        });
        if (!res?.replyText) return;

        socialCommentsEngine.addExternalReply({
          postId: params.postId,
          parentId: params.rootCommentId,
          authorId: params.creatorId || `${params.source || 'motherland'}_creator`,
          authorName: resolvedCreatorName,
          authorUsername: params.creatorUsername,
          authorAvatar: params.creatorAvatar,
          text: res.replyText,
          isAutoCreatorReply: true,
        });

        const notif: NotificationItem = res.notification || {
          id: `notif_local_autoreply_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          category: mapSourceToNotificationCategory(params.source),
          type: 'comment',
          sender: {
            id: params.creatorId || `${params.source || 'motherland'}_creator`,
            displayName: resolvedCreatorName,
            username:
              params.creatorUsername ||
              resolvedCreatorName.toLowerCase().replace(/\s+/g, '_'),
            avatar: params.creatorAvatar || '',
          },
          title: `${resolvedCreatorName} replied to your comment`,
          body: res.replyText,
          targetId: params.postId,
          targetType: 'comment',
          isRead: false,
          createdAt: new Date().toISOString(),
        };
        serverlessInteractionsEngine.addNotificationServerless(notif);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(COMMENT_AUTO_REPLY_EVENT, {
              detail: { postId: params.postId, parentId: params.rootCommentId },
            })
          );
        }
      } catch {
        // ignore background auto-reply failures
      }
    }, 1500);

    pendingAutoReplyTimers.set(threadKey, timerId);
  },
};

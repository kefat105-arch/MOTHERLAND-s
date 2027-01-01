import React, { useEffect, useState } from 'react';
import {
  Flame,
  Cloud,
  CheckCircle2,
  RefreshCw,
  Heart,
  MessageCircle,
  Send,
  LogOut,
  ChevronDown,
  ChevronUp,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  addFirestorePostComment,
  hasUserLikedFirestorePost,
  subscribeFirestorePostComments,
  toggleFirestorePostLike,
  type FirestorePostComment,
  type FirestoreSocialPost,
} from '../services/firebaseSocialService';
import type { Post, UserProfile } from '../types';
import { useHorizontalSwipeDismiss } from '../hooks/useBackNavigation';

interface FirebaseConsoleCardProps {
  currentUser: UserProfile | null;
  posts?: Post[];
  onAuthSuccess?: (user: UserProfile) => void;
}

const FirestorePostItem: React.FC<{
  post: FirestoreSocialPost;
}> = ({ post }) => {
  const { firebaseUser } = useFirebase();
  const [liked, setLiked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const commentsSwipe = useHorizontalSwipeDismiss(() => setShowComments(false), showComments);
  const [comments, setComments] = useState<FirestorePostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    hasUserLikedFirestorePost(firebaseUser, post.id)
      .then((res) => {
        if (active) setLiked(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [firebaseUser, post.id]);

  useEffect(() => {
    if (!showComments || !firebaseUser) return;
    const unsub = subscribeFirestorePostComments(
      post.id,
      (list) => setComments(list),
      () => {}
    );
    return () => unsub();
  }, [showComments, firebaseUser, post.id]);

  const handleToggleLike = async () => {
    if (!firebaseUser || likeBusy) return;
    setLikeBusy(true);
    try {
      const next = !liked;
      setLiked(next);
      await toggleFirestorePostLike(firebaseUser, post.id, !next);
    } catch {
      setLiked((prev) => !prev);
    } finally {
      setLikeBusy(false);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !commentText.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      await addFirestorePostComment(firebaseUser, post, commentText.trim());
      setCommentText('');
    } finally {
      setCommentBusy(false);
    }
  };

  return (
    <div className="rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {post.authorAvatar ? (
            <img
              src={post.authorAvatar}
              alt={post.authorName}
              className="w-7 h-7 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-[var(--accent-primary-soft)] flex items-center justify-center text-[11px] font-bold text-[var(--accent-primary)] shrink-0">
              {post.authorName?.[0] || 'M'}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-[var(--text-primary)] truncate">{post.authorName}</p>
            <p className="text-[10px] text-[var(--text-secondary)] truncate">@{post.authorUsername}</p>
          </div>
        </div>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 border border-amber-500/25 shrink-0">
          {post.audience === 'only_me' ? 'Private' : 'Cloud'}
        </span>
      </div>

      <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap break-words">{post.content}</p>

      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={handleToggleLike}
          disabled={likeBusy}
          className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg transition-colors ${
            liked
              ? 'bg-rose-500/15 text-rose-400'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
          <span>{post.likesCount}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 rounded-lg hover:bg-[var(--bg-surface)] transition-colors"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>{post.commentsCount}</span>
        </button>
      </div>

      {showComments && (
        <div
          {...commentsSwipe.handlers}
          style={commentsSwipe.style}
          className="pt-2 border-t border-[var(--border-subtle)] space-y-2"
        >
          {comments.length === 0 ? (
            <p className="text-[11px] text-[var(--text-muted)]">এখনো কোনো কমেন্ট নেই</p>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {comments.map((c) => (
                <div key={c.id} className="text-[11px] bg-[var(--bg-surface)] rounded-lg px-2.5 py-1.5">
                  <span className="font-bold text-[var(--text-primary)]">{c.authorName}: </span>
                  <span className="text-[var(--text-secondary)]">{c.text}</span>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleSendComment} className="flex gap-1.5">
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Firestore-এ কমেন্ট লিখুন..."
              maxLength={1000}
              className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="submit"
              disabled={commentBusy || !commentText.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export const FirebaseConsoleCard: React.FC<FirebaseConsoleCardProps> = ({
  currentUser,
  posts = [],
  onAuthSuccess,
}) => {
  const {
    firebaseUser,
    isAuthReady,
    firestorePosts,
    isSyncing,
    firebaseError,
    projectId,
    clearFirebaseError,
    signInWithFirebaseGoogle,
    connectFirebaseOnly,
    syncPostsBatchToCloud,
    signOutFirebase,
  } = useFirebase();

  const [notice, setNotice] = useState('');
  const [showCloudFeed, setShowCloudFeed] = useState(false);

  const handleConnect = async () => {
    clearFirebaseError();
    setNotice('');
    try {
      if (!currentUser) {
        const user = await signInWithFirebaseGoogle();
        onAuthSuccess?.(user);
        setNotice('Google (Firebase) ও MOTHERLAND অ্যাকাউন্ট সফলভাবে যুক্ত হয়েছে।');
      } else {
        await connectFirebaseOnly(currentUser);
        setNotice('Firebase Console ও Cloud Firestore সফলভাবে সংযুক্ত হয়েছে।');
      }
    } catch (err: any) {
      setNotice(err?.message || 'Firebase সংযোগ করা যায়নি।');
    }
  };

  const handleSyncPosts = async () => {
    clearFirebaseError();
    setNotice('');
    try {
      const myPosts = currentUser
        ? posts.filter((p) => p.source === 'motherland' && p.author?.id === currentUser.id)
        : [];
      const fallbackPosts =
        myPosts.length > 0 ? myPosts : posts.filter((p) => p.source === 'motherland').slice(0, 5);
      if (fallbackPosts.length === 0) {
        setNotice('সিঙ্ক করার মতো কোনো MOTHERLAND পোস্ট এখনো নেই। নতুন পোস্ট করলে অটো-সিঙ্ক হবে।');
        return;
      }
      const count = await syncPostsBatchToCloud(fallbackPosts);
      setNotice(`${count}টি পোস্ট Cloud Firestore-এ সফলভাবে সিঙ্ক হয়েছে।`);
      setShowCloudFeed(true);
    } catch (err: any) {
      setNotice(err?.message || 'পোস্ট সিঙ্ক ব্যর্থ হয়েছে।');
    }
  };

  return (
    <div
      data-testid="firebase-console-card"
      className="ml-glass rounded-2xl p-4 space-y-3 border border-amber-500/25"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-sm font-extrabold text-[var(--text-primary)]">
                Firebase Console &amp; Firestore Sync
              </p>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                {projectId}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              আগের PostgreSQL সিস্টেমের পাশাপাশি Google Auth ও Cloud Firestore সচল
            </p>
          </div>
        </div>
      </div>

      {(firebaseError || notice) && (
        <div
          className={`p-2.5 rounded-xl text-xs space-y-2 ${
            firebaseError
              ? 'bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger)]'
              : 'bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)]'
          }`}
        >
          <div className="flex items-start gap-2">
            {firebaseError ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{firebaseError || notice}</span>
          </div>
          {firebaseError && /iframe|full tab|পপ-আপ|popup/i.test(firebaseError) && typeof window !== 'undefined' && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] font-bold text-[11px] hover:opacity-90 transition-opacity"
            >
              <span>Open in Full Tab for Google Sign-In</span>
            </a>
          )}
        </div>
      )}

      {!isAuthReady ? (
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] py-1">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Firebase প্রস্তুত হচ্ছে...</span>
        </div>
      ) : firebaseUser ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5 min-w-0">
              {firebaseUser.photoURL ? (
                <img
                  src={firebaseUser.photoURL}
                  alt={firebaseUser.displayName || 'Firebase User'}
                  className="w-8 h-8 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-amber-500/20 flex items-center justify-center text-xs font-bold text-amber-400 shrink-0">
                  {(firebaseUser.displayName || firebaseUser.email || 'G')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                  {firebaseUser.displayName || 'Google Connected'}
                </p>
                <p className="text-[10px] text-[var(--text-secondary)] truncate">
                  {firebaseUser.email} · Firestore Connected
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={signOutFirebase}
              title="Disconnect Firebase Google Session"
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleSyncPosts}
              disabled={isSyncing}
              className="py-2.5 px-3 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isSyncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>পোস্ট সিঙ্ক করুন</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCloudFeed((v) => !v)}
              className="py-2.5 px-3 rounded-xl bg-[var(--bg-surface-alt)] hover:border-[var(--accent-primary-border)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5 text-amber-400" />
              <span>Firestore ফিড ({firestorePosts.length})</span>
              {showCloudFeed ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {showCloudFeed && (
            <div className="space-y-2 pt-1 max-h-96 overflow-y-auto pr-0.5">
              {firestorePosts.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)] text-center py-3 bg-[var(--bg-surface-alt)] rounded-xl">
                  এখনো কোনো পোস্ট Cloud Firestore-এ সিঙ্ক করা হয়নি। উপরের “পোস্ট সিঙ্ক করুন” বাটনে ট্যাপ করুন অথবা নতুন পোস্ট তৈরি করুন।
                </p>
              ) : (
                firestorePosts.map((fp) => <FirestorePostItem key={fp.id} post={fp} />)
              )}
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={handleConnect}
          disabled={isSyncing}
          data-testid="firebase-connect-google-btn"
          className="w-full py-2.5 px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
        >
          {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
          <span>Google দিয়ে Firebase Console-এ সংযুক্ত হোন</span>
        </button>
      )}
    </div>
  );
};

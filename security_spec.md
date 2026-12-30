# MOTHERLAND Firebase Security Specification (Phase 0)

## 1. Data Invariants
1. **Global Safety Net**: All unmatched paths under `/databases/{database}/documents` default to `allow read, write: if false;`.
2. **PII Isolation (Split Collection Strategy)**:
   - Public display profiles live at `/public_profiles/{userId}` with zero PII (`email`, `phoneNumber`, `address` strictly excluded).
   - Private account link data (`email`, `provider`, `motherlandUserId`) lives at `/users/{userId}/private/account` and is readable/writable ONLY by `request.auth.uid == userId` with `email_verified == true`.
3. **Identity Integrity & Verified Email**:
   - Every write requires `request.auth != null && request.auth.token.email_verified == true`.
   - `authorUid` / `uid` / `userId` in payloads MUST equal `request.auth.uid` on create and remain immutable on update.
4. **Master Gate & Atomicity**:
   - Subcollections `/social_posts/{postId}/likes/{userId}` and `/social_posts/{postId}/comments/{commentId}` verify parent existence (`exists(...)` on create, `get(...)` for visibility/audience checks) and enforce `existsAfter`/`getAfter` atomicity with `likesCount` / `commentsCount` on the parent `/social_posts/{postId}` document.
   - `social_posts` `list` queries explicitly enforce `resource.data.audience == 'public' || resource.data.authorUid == request.auth.uid` inside the rule (no blanket reads, no `get()` in `allow list`).
5. **Temporal Integrity & Path Hardening**:
   - All document IDs (`userId`, `postId`, `commentId`) match `^[a-zA-Z0-9_\\-]+$` and length `<= 128`.
   - `createdAt` equals `request.time` on create and is immutable on update; `updatedAt` equals `request.time` on create and update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on Public Profile**: `{ uid: "u1", motherlandUserId: "usr_1", username: "ali", displayName: "Ali", updatedAt: "<serverTime>", role: "admin" }` -> Rejected by `hasOnly(...)`.
2. **PII Leak Attempt on Public Profile**: `{ uid: "u1", motherlandUserId: "usr_1", username: "ali", displayName: "Ali", email: "ali@example.com", updatedAt: "<serverTime>" }` -> Rejected by `hasOnly(...)`.
3. **Cross-User Private Account Read**: User `u2` calls `get(/users/u1/private/account)` -> Rejected (`request.auth.uid == userId` fails).
4. **Unverified Email Spoof Write**: User with `email_verified: false` attempts to create `/social_posts/p1` -> Rejected (`request.auth.token.email_verified == true` fails).
5. **Identity Spoofing on Post Create**: User `u2` posts `{ ..., authorUid: "u1" }` -> Rejected (`incoming().authorUid == request.auth.uid` fails).
6. **Path Poisoning (Oversized/Invalid ID)**: Create `/social_posts/bad$id!!` or 300-char ID -> Rejected by `isValidId(postId)`.
7. **Post Immutability Bypass (Reassign Author)**: Owner updates `authorUid` or `createdAt` -> Rejected by `incoming().authorUid == existing().authorUid && incoming().createdAt == existing().createdAt`.
8. **Fake Timestamp Injection**: Create post with client timestamp `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> Rejected (`incoming().createdAt == request.time`).
9. **Private Post Scraping via List Query**: User `u2` lists `/social_posts` without filtering `audience == 'public'` -> Rejected by `allow list` evaluating `resource.data`.
10. **Non-Atomic Like Count Inflation**: User updates `/social_posts/p1` `likesCount` + 50 without batching `/likes/{uid}` -> Rejected (`likesCount == existing().likesCount + 1` and `existsAfter(...)` fail).
11. **Orphaned Comment Creation**: Create `/social_posts/nonexistent_post/comments/c1` -> Rejected by Master Gate `exists(/databases/$(database)/documents/social_posts/$(postId))`.
12. **Comment on Someone Else's Private (`only_me`) Post**: User `u2` creates comment under `u1`'s `only_me` post -> Rejected (`get(...).data.audience == 'public' || ...authorUid == request.auth.uid`).

## 3. Game Messenger Security Invariants (`/game_chats/{gameId}`)
1. **Master Gate**: `/game_chats/{gameId}/presence/{userId}` and `/game_chats/{gameId}/messages/{messageId}` strictly require `exists(/databases/$(database)/documents/game_chats/$(gameId))`.
2. **Active Player Message Gate**: Creating a message at `/game_chats/{gameId}/messages/{messageId}` requires active presence (`exists(/databases/$(database)/documents/game_chats/$(gameId)/presence/$(request.auth.uid))` and `get(.../presence/$(request.auth.uid)).data.active == true`) so only players actively inside that game can message.
3. **Identity & Query Integrity**: `presence` writes require `uid == request.auth.uid` and `isOwner(userId)`; `messages` writes require `senderUid == request.auth.uid`; `allow list` enforces `resource.data.gameId == gameId` (and `resource.data.active == true` for presence).
4. **Temporal & Schema Enforcement**: `lastSeenAt == request.time`, `createdAt == request.time`, `hasAll`/`hasOnly` exact key sets, and string bounds (`text.size() <= 500`, `gameTitle.size() <= 120`).
5. **Adversarial Checks**:
   - Sending message to `/game_chats/ext_bloxd_io/messages/m1` without active `presence/{uid}` doc -> `PERMISSION_DENIED`.
   - Spoofing `presence/{otherUid}` or `senderUid` -> `PERMISSION_DENIED`.
   - Injecting `role: "mod"` or `email` into `GameChatPresence` -> Rejected by `hasOnly(...)`.
   - Forging `createdAt` in `GameChatMessage` -> Rejected by `incoming().createdAt == request.time`.

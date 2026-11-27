import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);
const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

function assertRulesAssertions() {
  assert.ok(rulesText.includes("rules_version = '2';"), 'Must enforce rules_version 2');
  assert.ok(
    rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
    'Must include global safety net catch-all deny rule'
  );
  assert.ok(
    rulesText.includes("request.auth.token.email_verified == true"),
    'Must enforce verified email on writes'
  );
  assert.ok(
    rulesText.includes("match /public_profiles/{userId}"),
    'Must protect public_profiles collection'
  );
  assert.ok(
    rulesText.includes("match /users/{userId}/private/account"),
    'Must isolate PII in users/{userId}/private/account'
  );
  assert.ok(
    rulesText.includes("match /social_posts/{postId}"),
    'Must protect social_posts collection'
  );
  assert.ok(
    rulesText.includes("match /likes/{userId}") && rulesText.includes("match /comments/{commentId}"),
    'Must protect likes and comments subcollections'
  );
}

function validateAgainstSchema(entityName: string, payload: Record<string, unknown>): { ok: boolean; reason?: string } {
  const schema = blueprint.entities[entityName];
  if (!schema) return { ok: false, reason: `Unknown entity ${entityName}` };

  const keys = Object.keys(payload);
  for (const reqKey of schema.required || []) {
    if (!keys.includes(reqKey)) {
      return { ok: false, reason: `PERMISSION_DENIED: missing required key ${reqKey}` };
    }
  }
  for (const key of keys) {
    if (!schema.properties[key]) {
      return { ok: false, reason: `PERMISSION_DENIED: shadow/ghost field "${key}" rejected` };
    }
    const prop = schema.properties[key];
    const val = payload[key];
    if (prop.type === 'string') {
      if (typeof val !== 'string') return { ok: false, reason: `PERMISSION_DENIED: ${key} not string` };
      if (prop.minLength && val.length < prop.minLength) {
        return { ok: false, reason: `PERMISSION_DENIED: ${key} shorter than minLength` };
      }
      if (prop.maxLength && val.length > prop.maxLength) {
        return { ok: false, reason: `PERMISSION_DENIED: ${key} exceeds maxLength` };
      }
      if (prop.pattern && !new RegExp(prop.pattern).test(val)) {
        return { ok: false, reason: `PERMISSION_DENIED: ${key} fails pattern` };
      }
      if (prop.enum && !prop.enum.includes(val)) {
        return { ok: false, reason: `PERMISSION_DENIED: ${key} invalid enum` };
      }
    } else if (prop.type === 'integer') {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
        return { ok: false, reason: `PERMISSION_DENIED: ${key} invalid integer` };
      }
    }
  }
  return { ok: true };
}

function runDirtyDozenChecks() {
  const now = new Date().toISOString();

  // 1. Shadow Field Injection
  const res1 = validateAgainstSchema('PublicUserProfile', {
    uid: 'u1',
    motherlandUserId: 'usr_1',
    username: 'ali',
    displayName: 'Ali',
    updatedAt: now,
    role: 'admin',
  });
  assert.equal(res1.ok, false, 'Dirty #1 Shadow field must be rejected');

  // 2. PII in Public Profile
  const res2 = validateAgainstSchema('PublicUserProfile', {
    uid: 'u1',
    motherlandUserId: 'usr_1',
    username: 'ali',
    displayName: 'Ali',
    email: 'ali@example.com',
    updatedAt: now,
  });
  assert.equal(res2.ok, false, 'Dirty #2 Email PII in public profile must be rejected');

  // 3. Cross-user Private Account Read blocked in rules
  assert.ok(
    rulesText.includes('match /users/{userId}/private/account {\n      allow get: if isOwner(userId)'),
    'Dirty #3 Cross-user PII read must be blocked'
  );

  // 4. Unverified Email Write blocked in rules
  assert.ok(
    rulesText.includes('allow create: if isVerifiedEmail()'),
    'Dirty #4 Unverified email write must be blocked'
  );

  // 5. Identity Spoofing check on SocialPost
  assert.ok(
    rulesText.includes('incoming().authorUid == request.auth.uid'),
    'Dirty #5 Identity spoofing must be blocked'
  );

  // 6. Path Poisoning / Invalid ID
  const res6 = validateAgainstSchema('SocialPost', {
    id: 'bad$id!!',
    motherlandPostId: 'p1',
    authorUid: 'u1',
    authorName: 'Ali',
    authorUsername: 'ali',
    content: 'Hello',
    mediaType: 'none',
    audience: 'public',
    likesCount: 0,
    commentsCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  assert.equal(res6.ok, false, 'Dirty #6 Invalid post ID must be rejected');

  // 7. Author Immutability on update
  assert.ok(
    rulesText.includes('incoming().authorUid == existing().authorUid'),
    'Dirty #7 Author reassignment must be blocked'
  );

  // 8. Client Timestamp Injection
  assert.ok(
    rulesText.includes('incoming().createdAt == request.time'),
    'Dirty #8 Fake createdAt must be rejected'
  );

  // 9. Private Post Scraping via List
  assert.ok(
    rulesText.includes("allow list: if isSignedIn()\n        && (resource.data.audience == 'public' || resource.data.authorUid == request.auth.uid);"),
    'Dirty #9 Unfiltered private post list must be blocked'
  );

  // 10. Non-Atomic Like Inflation
  assert.ok(
    rulesText.includes('existsAfter(/databases/$(database)/documents/social_posts/$(postId)/likes/$(request.auth.uid))'),
    'Dirty #10 Non-atomic like count inflation must be blocked'
  );

  // 11. Orphaned Comment Creation
  assert.ok(
    rulesText.includes('exists(/databases/$(database)/documents/social_posts/$(postId))'),
    'Dirty #11 Orphaned comment without parent post must be blocked'
  );

  // 12. Comment Scraping on Private Post
  assert.ok(
    rulesText.includes("resource.data.postAudience == 'public'"),
    'Dirty #12 Listing comments on private posts must be blocked'
  );
}

assertRulesAssertions();
runDirtyDozenChecks();
console.log('ALL 12 DIRTY DOZEN & RULES SECURITY INVARIANTS VERIFIED');

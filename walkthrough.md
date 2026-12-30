# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Exposed API Key | `server.ts`, `src/services/youtubeService.ts`, `.env.example` | 268, 11, 16 | A YouTube Data API key was hardcoded directly in client/server code and `.env.example`. | High | Fixed | Removed all hardcoded API keys and `VITE_YOUTUBE_API_KEY`; all YouTube Data API calls now run server-side through `/api/youtube/v3/:endpoint` using keys stored in the encrypted Owner Lock Vault or server environment. |
| Exposed Sensitive File | `public/assets/aistudio/Paste_November_10__2026_-_12_34PM_19f2223c`, `server.ts` | 1 | Public static asset files could expose pasted key strings and backup `.zip`/config files over HTTP. | High | Fixed | Redacted pasted key strings, added `public/robots.txt`, and blocked non-image files under `/assets/aistudio/*`, dotfiles (`/.env`, `/.git`), `/data/*`, `/backups/*`, and `*.lock.vault` with `404` before Vite/static serving. |
| Unsanitized HTML Rendering | `src/components/social-apps/SocialAppsViewer.tsx` | 272 | YouTube comment HTML (`textDisplay`) was injected directly with `dangerouslySetInnerHTML`. | High | Fixed | Replaced raw HTML injection with plain-text entity decoding and safe React text rendering so scripts and event-handler payloads cannot execute. |
| Over-Exposed Infrastructure Status | `server.ts` | 6459, 6489 | Public `/api/health` and `/api/status` exposed masked key lengths, key source, DB driver details, S3 bucket/region metadata, and total user counts. | Medium | Fixed | Restricted `/api/health`, `/api/status`, `/api/youtube/status`, and `/api/auth/founder-status` to minimal public health status while gating operational/vault diagnostics behind the Owner role. |
| Unauthenticated / Broad Server Hub & Key Prompts | `server.ts`, `src/components/MenuView.tsx`, `src/components/PlatformHubModal.tsx`, `src/components/VideoSection.tsx`, `src/components/smartclass/VideoCallChatDrawer.tsx` | 19063, 756, 30, 2082, 232 | Multi-server registry routes and API configuration screens lacked strict Owner-only isolation and surfaced internal project IDs/key inputs to normal users. | High | Fixed | Enforced `requireOwner` (`user.role === 'owner'`) on `/api/owner/vault/*`, `/api/servers*`, and `/api/youtube/set-key`, and hid all API/vault management panels from non-owner accounts. |
| Client-Supplied API Key Override | `src/server/smartClassServer.ts` | 193 | `/api/youtube/search` accepted a `req.body.apiKey` override from client requests. | Medium | Fixed | Removed client-supplied `apiKey` override so SmartClass routes always use the server's active encrypted vault/environment key. |
| Lack of Dedicated Encrypted Secret Storage | `src/server/ownerSecretVault.ts`, `src/components/ServerManagementModal.tsx` | 1, 1 | Secrets lacked a dedicated encrypted, hidden server lock file controllable solely by the Owner account. | High | Fixed | Created an `AES-256-GCM` (`scrypt`-derived) hidden server lock vault at `data/.motherland_owner.lock.vault` (`0600` permissions) managed exclusively via Owner-authenticated routes. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Encrypted Owner Lock Vault | `src/server/ownerSecretVault.ts` | Encrypts all stored secrets with `AES-256-GCM`, random salt + 96-bit IV + AAD domain tag, and `scrypt` key derivation (`VAULT_MASTER_KEY`/`OWNER_SECRET` + persistent server secret) inside `data/.motherland_owner.lock.vault` (never served statically). |
| Owner Role Enforcement | `server.ts` (`requireOwner`) | Verifies authenticated user session and `user.role === 'owner'` before allowing `/api/owner/vault*`, `/api/servers*`, or `/api/youtube/set-key` access (`401` when signed out, `403` for non-owners). |
| Bot, Crawler & File Isolation | `server.ts`, `public/robots.txt` | Blocks search crawlers/bots from `/api/owner/*`, `/api/servers*`, `/api/auth/founder-status`, and returns `404` for `/.env`, `/data/*`, `/backups/*`, `/server.ts`, `.lock.vault`, and non-image `/assets/aistudio/*` files alongside `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex, nofollow`. |
| Same-Origin API Proxy | `server.ts` (`GET /api/youtube/v3/:endpoint`) | Strips any client `key`/`access_token` query parameters and executes allowlisted read-only YouTube Data API v3 calls purely on the backend. |
| Safe Text Rendering | `src/components/social-apps/SocialAppsViewer.tsx` | Decodes safe HTML entities into plain text rendered inside JSX instead of injecting HTML markup. |

---

## PoC Verification

### 1. Non-Owner & Unauthenticated Access to Owner Vault and Key Settings
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Authorization / Exposed Secret Management |
| Impact | High |
| Affected File | `server.ts` (`requireOwner`, `/api/owner/vault*`, `/api/servers*`, `/api/youtube/set-key`) |
| Test Scenario | Unauthenticated and standard non-owner (`role: 'user'`) requests to `GET /api/owner/vault`, `POST /api/owner/vault/secret`, `POST /api/owner/vault/reveal`, `GET /api/servers`, and `POST /api/youtube/set-key` |

#### How It Was Fixed
Added `requireOwner` middleware enforcing authenticated session verification plus strict `user.role === 'owner'` checks on every vault, server management, and key-configuration route.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests arrive at `/api/owner/vault`, `/api/servers`, or `/api/youtube/set-key`. | Enters `requireOwner` middleware |
| 2 | Without a valid token, `getAuthUser(req)` returns `null`. | Blocked with **HTTP 401** (`AUTH_REQUIRED`) |
| 3 | With a registered standard user (`role: 'user'`), `user.role !== 'owner'` triggers rejection. | Blocked with **HTTP 403** (`OWNER_ONLY`) |

#### Conclusion
**Fix Verified** - Neither unauthenticated callers nor non-owner accounts can view, save, reveal, or modify any secret in the Owner Lock Vault or server configuration.

---

### 2. Direct Probe for Hidden Lock File, `.env`, Source Files, Archives & Bot Crawlers
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive File & Bot Scanner Exposure |
| Impact | High |
| Affected File | `server.ts` (Pre-static Security & Bot Shield middleware), `public/robots.txt` |
| Test Scenario | HTTP requests to `/.env`, `/.env.example`, `/data/.motherland_owner.lock.vault`, `/data/.auth_secret`, `/server.ts`, `/assets/aistudio/*.zip`, `/wp-login.php`, plus `Googlebot` crawler requests to `/api/owner/vault`, `/api/servers`, and `/api/auth/founder-status` |

#### How It Was Fixed
Mounted an early middleware before Express static and Vite middlewares that immediately returns `404` for dotfiles, vault/database/backup files, server source files, and non-image archive/config assets, and returns `403` to crawler user-agents on sensitive endpoints.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Scanner requests `/data/.motherland_owner.lock.vault`, `/.env`, or `/assets/aistudio/motherland__1__4fa2564a.zip`. | Hits pre-static security middleware in `server.ts` |
| 2 | Path matches dotfile / vault / private folder / non-image `/assets/aistudio/` rule. | Immediately returns **HTTP 404** |
| 3 | Crawler (`Googlebot`) requests `/api/auth/founder-status` or `/api/owner/vault`. | Immediately returns **HTTP 403** (`BOT_ACCESS_DENIED`) |

#### Conclusion
**Fix Verified** - Sensitive lock files, environment templates, archives, and server internals are unreachable over HTTP and blocked from bots while image assets continue loading normally (`HTTP 200`).

---

### 3. Encrypted-at-Rest Verification of `data/.motherland_owner.lock.vault`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Plaintext Secret Storage Prevention |
| Impact | High |
| Affected File | `src/server/ownerSecretVault.ts` |
| Test Scenario | Store sentinel secret `VERIFY_SECURITY_PROBE = "super_secret_token_9988776655"` via `setVaultSecret()`, inspect `data/.motherland_owner.lock.vault` on disk, inspect masked UI preview, and test `revealVaultSecret()` |

#### How It Was Fixed
Every secret entry written to `data/.motherland_owner.lock.vault` is serialized and encrypted as `AES-256-GCM` ciphertext with a unique salt, random 12-byte IV, authentication tag, and AAD binding before atomic `0600` disk write.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `setVaultSecret()` normalizes key name and encrypts payload via `encryptVaultPayload()`. | Written atomically with `AES-256-GCM` |
| 2 | Raw file check scans `data/.motherland_owner.lock.vault` for the secret value and key name. | Neither plaintext string exists on disk (`false`) |
| 3 | `listVaultSecretsMasked()` returns masked preview (`••••••••••••6655`) and Owner-only `revealVaultSecret()` decrypts the original value. | Original value intact solely for authenticated Owner |

#### Conclusion
**Fix Verified** - Even direct filesystem inspection of `.motherland_owner.lock.vault` reveals only authenticated `AES-256-GCM` ciphertext without any plaintext keys or secrets.

---

### 4. Unsanitized Comment Markup (XSS Prevention)
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized HTML Rendering |
| Impact | High |
| Affected File | `src/components/social-apps/SocialAppsViewer.tsx` |
| Test Scenario | Comment payload containing `<img src=x onerror=alert(1)>` in `c.textDisplay` |

#### How It Was Fixed
Removed `dangerouslySetInnerHTML` and replaced it with `formatSafeCommentText()`, which converts `<br>` breaks to newlines, strips HTML tags, decodes safe character entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`), and renders strictly as React text nodes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Untrusted comment string `<img src=x onerror=alert(1)>` passes into `formatSafeCommentText()`. | HTML tag stripped before render |
| 2 | Resulting string is rendered inside `{formatSafeCommentText(c.textDisplay)}` JSX text node with `whitespace-pre-wrap`. | React escapes text output automatically; no DOM element or `onerror` handler created |

#### Conclusion
**Fix Verified** - Executable HTML and script payloads inside external video comments cannot execute in the browser.

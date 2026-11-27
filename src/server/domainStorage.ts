import fs from 'fs';
import path from 'path';
import {
  CURRENT_SCHEMA_VERSION,
  PersistencePaths,
  atomicWriteJsonSync,
  computeSha256,
  ensureDirExists,
  listDatabaseBackups,
  loadDatabaseSafely,
  verifyBackupFile,
} from './persistence.ts';

export type DomainKind = 'array' | 'object' | 'meta';

export interface DomainPartitionSpec {
  id: string;
  group:
    | 'accounts'
    | 'posts'
    | 'stories'
    | 'videos'
    | 'network'
    | 'messaging'
    | 'media'
    | 'system'
    | 'services';
  filename: string;
  kind: DomainKind;
  schemaKey?: string;
}

export const DOMAIN_PARTITIONS: DomainPartitionSpec[] = [
  // Accounts & Auth
  { id: 'users', group: 'accounts', filename: 'users.json', kind: 'array', schemaKey: 'users' },
  { id: 'sessions', group: 'accounts', filename: 'sessions.json', kind: 'array', schemaKey: 'sessions' },
  { id: 'otpCodes', group: 'accounts', filename: 'otp_codes.json', kind: 'array', schemaKey: 'otpCodes' },
  {
    id: 'verifiedContacts',
    group: 'accounts',
    filename: 'verified_contacts.json',
    kind: 'array',
    schemaKey: 'verifiedContacts',
  },
  {
    id: 'loginActivity',
    group: 'accounts',
    filename: 'login_activity.json',
    kind: 'array',
    schemaKey: 'loginActivity',
  },
  {
    id: 'youtubeOAuth',
    group: 'accounts',
    filename: 'youtube_oauth.json',
    kind: 'object',
    schemaKey: 'youtubeOAuth',
  },

  // Posts, Reactions, Comments & Drafts
  { id: 'posts', group: 'posts', filename: 'posts.json', kind: 'array', schemaKey: 'posts' },
  { id: 'reactions', group: 'posts', filename: 'reactions.json', kind: 'array', schemaKey: 'reactions' },
  { id: 'savedPosts', group: 'posts', filename: 'saved_posts.json', kind: 'array', schemaKey: 'savedPosts' },
  {
    id: 'postComments',
    group: 'posts',
    filename: 'post_comments.json',
    kind: 'object',
    schemaKey: 'postComments',
  },
  { id: 'drafts', group: 'posts', filename: 'drafts.json', kind: 'array', schemaKey: 'drafts' },

  // Stories
  { id: 'stories', group: 'stories', filename: 'stories.json', kind: 'array', schemaKey: 'stories' },
  {
    id: 'expiredStoriesArchive',
    group: 'stories',
    filename: 'expired_stories_archive.json',
    kind: 'array',
    schemaKey: 'expiredStoriesArchive',
  },

  // Videos & Watch History
  {
    id: 'shortVideos',
    group: 'videos',
    filename: 'short_videos.json',
    kind: 'array',
    schemaKey: 'shortVideos',
  },
  {
    id: 'longVideos',
    group: 'videos',
    filename: 'long_videos.json',
    kind: 'array',
    schemaKey: 'longVideos',
  },
  {
    id: 'savedVideos',
    group: 'videos',
    filename: 'saved_videos.json',
    kind: 'array',
    schemaKey: 'savedVideos',
  },
  {
    id: 'watchHistory',
    group: 'videos',
    filename: 'watch_history.json',
    kind: 'array',
    schemaKey: 'watchHistory',
  },

  // Social Graph & Notifications
  {
    id: 'friendships',
    group: 'network',
    filename: 'friendships.json',
    kind: 'array',
    schemaKey: 'friendships',
  },
  {
    id: 'friendRequests',
    group: 'network',
    filename: 'friend_requests.json',
    kind: 'array',
    schemaKey: 'friendRequests',
  },
  { id: 'follows', group: 'network', filename: 'follows.json', kind: 'array', schemaKey: 'follows' },
  { id: 'blocks', group: 'network', filename: 'blocks.json', kind: 'array', schemaKey: 'blocks' },
  {
    id: 'notifications',
    group: 'network',
    filename: 'notifications.json',
    kind: 'array',
    schemaKey: 'notifications',
  },
  { id: 'reports', group: 'network', filename: 'reports.json', kind: 'array', schemaKey: 'reports' },

  // Wave Messaging & Calls
  {
    id: 'conversations',
    group: 'messaging',
    filename: 'conversations.json',
    kind: 'array',
    schemaKey: 'conversations',
  },
  {
    id: 'conversationMessages',
    group: 'messaging',
    filename: 'conversation_messages.json',
    kind: 'object',
    schemaKey: 'conversationMessages',
  },
  { id: 'calls', group: 'messaging', filename: 'calls.json', kind: 'array', schemaKey: 'calls' },

  // Media Registry
  {
    id: 'mediaAssets',
    group: 'media',
    filename: 'media_assets.json',
    kind: 'array',
    schemaKey: 'mediaAssets',
  },

  // System & Server Registry
  { id: 'schemaMeta', group: 'system', filename: 'schema_meta.json', kind: 'meta' },
  { id: 'servers', group: 'system', filename: 'servers.json', kind: 'array', schemaKey: 'servers' },
  {
    id: 'serverHistory',
    group: 'system',
    filename: 'server_history.json',
    kind: 'array',
    schemaKey: 'serverHistory',
  },
  {
    id: 'adminConfigMessages',
    group: 'system',
    filename: 'admin_config_messages.json',
    kind: 'array',
    schemaKey: 'adminConfigMessages',
  },

  // Services & Recommendations
  {
    id: 'bdServicePrefs',
    group: 'services',
    filename: 'bd_service_prefs.json',
    kind: 'object',
    schemaKey: 'bdServicePrefs',
  },
  {
    id: 'recommendationProfiles',
    group: 'services',
    filename: 'recommendation_profiles.json',
    kind: 'object',
    schemaKey: 'recommendationProfiles',
  },
];

export interface DomainFileInfo {
  id: string;
  group: string;
  relativePath: string;
  exists: boolean;
  byteSize: number;
}

function getPartitionFilePath(domainsDir: string, spec: DomainPartitionSpec): string {
  return path.join(domainsDir, spec.group, spec.filename);
}

function extractPartitionPayload(data: Record<string, any>, spec: DomainPartitionSpec): any {
  if (spec.kind === 'meta') {
    return {
      schemaVersion: Number(data.schemaVersion || CURRENT_SCHEMA_VERSION),
      migrationsApplied: Array.isArray(data.migrationsApplied) ? data.migrationsApplied : [],
      lastBackupAt: data.lastBackupAt || new Date().toISOString(),
    };
  }
  const key = spec.schemaKey!;
  if (spec.kind === 'array') {
    return Array.isArray(data[key]) ? data[key] : [];
  }
  return data[key] && typeof data[key] === 'object' && !Array.isArray(data[key]) ? data[key] : {};
}

function applyPartitionPayload(target: Record<string, any>, spec: DomainPartitionSpec, value: any): void {
  if (spec.kind === 'meta') {
    const meta = value && typeof value === 'object' ? value : {};
    target.schemaVersion = Number(meta.schemaVersion || 0);
    target.migrationsApplied = Array.isArray(meta.migrationsApplied) ? meta.migrationsApplied : [];
    if (meta.lastBackupAt) {
      target.lastBackupAt = meta.lastBackupAt;
    }
    return;
  }
  const key = spec.schemaKey!;
  if (spec.kind === 'array') {
    target[key] = Array.isArray(value) ? value : [];
  } else {
    target[key] = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }
}

function isValidPartitionValue(spec: DomainPartitionSpec, value: any): boolean {
  if (spec.kind === 'array') return Array.isArray(value);
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export class DomainPartitionManager {
  private lastSavedHashes = new Map<string, string>();
  private readonly paths: PersistencePaths;

  constructor(paths: PersistencePaths) {
    this.paths = paths;
    ensureDirExists(this.paths.domainsDir);
    for (const spec of DOMAIN_PARTITIONS) {
      ensureDirExists(path.join(this.paths.domainsDir, spec.group));
    }
  }

  /**
   * Loads all domain collections from their independent files under data/domains/.
   * If domain files do not exist yet, migrates cleanly from legacy motherland_db.json
   * (or verified backup / initial seed) and writes each collection to its own file.
   * Faults in one single file NEVER cascade to any other domain file.
   */
  public loadAll<T extends Record<string, any> & { users: any[]; posts: any[] }>(
    initialSeedFactory: () => T
  ): {
    data: T;
    loadedFrom: 'primary' | 'backup_recovery' | 'fresh_seed';
    recoveredBackup?: string;
    migratedFromMonolith: boolean;
  } {
    const hasAnyPartition = DOMAIN_PARTITIONS.some((spec) =>
      fs.existsSync(getPartitionFilePath(this.paths.domainsDir, spec))
    );

    if (!hasAnyPartition) {
      const legacy = loadDatabaseSafely<T>(this.paths, initialSeedFactory);
      this.writeAllPartitions(legacy.data);
      return {
        data: legacy.data,
        loadedFrom: legacy.loadedFrom,
        recoveredBackup: legacy.recoveredBackup,
        migratedFromMonolith: true,
      };
    }

    const assembled: Record<string, any> = initialSeedFactory();
    let fallbackBackupData: Record<string, any> | null | undefined;
    let recoveredBackupName: string | undefined;
    let anyRecoveredFromBackup = false;

    const getFallbackBackup = (): Record<string, any> | null => {
      if (fallbackBackupData !== undefined) return fallbackBackupData ?? null;
      const backups = listDatabaseBackups(this.paths);
      for (const b of backups) {
        const verified = verifyBackupFile(b.filePath);
        if (verified.valid && verified.parsed) {
          fallbackBackupData = verified.parsed;
          recoveredBackupName = b.filename;
          return fallbackBackupData ?? null;
        }
      }
      fallbackBackupData = null;
      return null;
    };

    for (const spec of DOMAIN_PARTITIONS) {
      const filePath = getPartitionFilePath(this.paths.domainsDir, spec);
      if (!fs.existsSync(filePath)) {
        // Initialize missing partition without disturbing any other domain
        const seedVal = extractPartitionPayload(assembled, spec);
        applyPartitionPayload(assembled, spec, seedVal);
        const sha = atomicWriteJsonSync(filePath, seedVal, true);
        this.lastSavedHashes.set(spec.id, sha);
        continue;
      }

      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (!isValidPartitionValue(spec, parsed)) {
          throw new Error(`Invalid structure for partition ${spec.group}/${spec.filename}`);
        }
        applyPartitionPayload(assembled, spec, parsed);
        this.lastSavedHashes.set(spec.id, computeSha256(Buffer.from(JSON.stringify(parsed, null, 2), 'utf-8')));
      } catch (err: any) {
        console.error(
          `[DOMAIN STORAGE ISOLATION] Partition ${spec.group}/${spec.filename} failed read (${err?.message}). Preserving corrupt copy and recovering ONLY this partition.`
        );
        try {
          fs.copyFileSync(filePath, `${filePath}.corrupt.${Date.now()}`);
        } catch {
          // ignore forensic copy error
        }

        const backup = getFallbackBackup();
        const recoveredVal = backup
          ? extractPartitionPayload(backup, spec)
          : extractPartitionPayload(assembled, spec);
        applyPartitionPayload(assembled, spec, recoveredVal);
        const sha = atomicWriteJsonSync(filePath, recoveredVal, true);
        this.lastSavedHashes.set(spec.id, sha);
        if (backup) {
          anyRecoveredFromBackup = true;
        }
      }
    }

    return {
      data: assembled as T,
      loadedFrom: anyRecoveredFromBackup ? 'backup_recovery' : 'primary',
      recoveredBackup: recoveredBackupName,
      migratedFromMonolith: false,
    };
  }

  public writeAllPartitions(data: Record<string, any>): void {
    for (const spec of DOMAIN_PARTITIONS) {
      const filePath = getPartitionFilePath(this.paths.domainsDir, spec);
      const payload = extractPartitionPayload(data, spec);
      const sha = atomicWriteJsonSync(filePath, payload, true);
      this.lastSavedHashes.set(spec.id, sha);
    }
  }

  /**
   * Saves ONLY the domain files whose serialized content hash changed.
   * Zero cross-domain writes or side effects.
   */
  public saveChangedPartitions(data: Record<string, any>): {
    savedFiles: string[];
    lastDigest: string;
  } {
    const savedFiles: string[] = [];
    const compositeHashes: string[] = [];

    for (const spec of DOMAIN_PARTITIONS) {
      const filePath = getPartitionFilePath(this.paths.domainsDir, spec);
      const payload = extractPartitionPayload(data, spec);
      const serialized = JSON.stringify(payload, null, 2);
      const buf = Buffer.from(serialized, 'utf-8');
      const nextSha = computeSha256(buf);
      compositeHashes.push(`${spec.id}:${nextSha}`);

      if (this.lastSavedHashes.get(spec.id) !== nextSha || !fs.existsSync(filePath)) {
        const writtenSha = atomicWriteJsonSync(filePath, payload, true);
        this.lastSavedHashes.set(spec.id, writtenSha);
        savedFiles.push(`${spec.group}/${spec.filename}`);
      }
    }

    return {
      savedFiles,
      lastDigest: computeSha256(compositeHashes.join('|')),
    };
  }

  /**
   * Writes an isolated per-domain snapshot folder under data/backups/domains/<backupFolderName>/
   */
  public writeDomainBackupSnapshot(data: Record<string, any>, folderName: string): string {
    const targetRoot = path.join(this.paths.backupsDir, 'domains', folderName);
    ensureDirExists(targetRoot);
    for (const spec of DOMAIN_PARTITIONS) {
      const groupDir = path.join(targetRoot, spec.group);
      ensureDirExists(groupDir);
      const payload = extractPartitionPayload(data, spec);
      atomicWriteJsonSync(path.join(groupDir, spec.filename), payload, false);
    }
    return targetRoot;
  }

  public getDomainInventory(): {
    domainsDir: string;
    partitionCount: number;
    files: DomainFileInfo[];
  } {
    const files: DomainFileInfo[] = DOMAIN_PARTITIONS.map((spec) => {
      const fullPath = getPartitionFilePath(this.paths.domainsDir, spec);
      const exists = fs.existsSync(fullPath);
      const byteSize = exists ? fs.statSync(fullPath).size : 0;
      return {
        id: spec.id,
        group: spec.group,
        relativePath: `${spec.group}/${spec.filename}`,
        exists,
        byteSize,
      };
    });
    return {
      domainsDir: this.paths.domainsDir,
      partitionCount: files.length,
      files,
    };
  }
}

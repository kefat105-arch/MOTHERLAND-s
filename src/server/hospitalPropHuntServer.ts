import {
  HOSPITAL_ENDED_SECONDS,
  HOSPITAL_HIDE_SECONDS,
  HOSPITAL_MAX_HIDER_LIVES,
  HOSPITAL_MAX_PLAYERS,
  HOSPITAL_NAV_WAYPOINTS,
  HOSPITAL_PANIC_BURST_MS,
  HOSPITAL_PROP_CATALOG,
  HOSPITAL_PUNCH_COOLDOWN_MS,
  HOSPITAL_SCAN_COOLDOWN_MS,
  HOSPITAL_SEEK_SECONDS,
  HOSPITAL_STARTING_SECONDS,
  HOSPITAL_STATIC_PROPS,
  getHospitalFloorIndexFromY,
  hasHospitalLineOfSight,
  resolveHospitalCollisions,
  resolveHospitalFloorY,
  type HospitalNavWaypoint,
  type HospitalPropKind,
} from '../shared/hospitalPropHuntLayout';
import type { RobloxAvatarConfig } from '../types';

export type HospitalMatchPhase = 'waiting' | 'starting' | 'hiding' | 'seeking' | 'ended';
export type HospitalTeamRole = 'hider' | 'seeker';

export interface HospitalRadarPing {
  x: number;
  y: number;
  z: number;
  floorNum: number;
  expiresAt: number;
}

export interface HospitalNpcState {
  id: string;
  displayName: string;
  isNpc: true;
  role: HospitalTeamRole;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  grounded: boolean;
  morphedProp: HospitalPropKind | null;
  propLocked: boolean;
  caught: boolean;
  lives: number;
  hp: number;
  maxHp: number;
  score: number;
  avatarConfig: RobloxAvatarConfig;
  pathQueue: string[];
  targetWaypointId: string;
  assignedSpotId: string;
  desiredProp: HospitalPropKind;
  aiPauseUntil: number;
  scanCooldownUntil: number;
  chaseTargetId: string | null;
  chaseLastX: number;
  chaseLastY: number;
  chaseLastZ: number;
  chaseExpiresAt: number;
  recentPatrolIds?: string[];
}

export interface HospitalPublicState {
  matchPhase: HospitalMatchPhase;
  phaseTimer: number;
  doorOpen: boolean;
  round: number;
  winner: 'hiders' | 'seekers' | null;
  winnerReason: string;
  humanCount: number;
  npcCount: number;
  totalParticipants: number;
  aliveHiders: number;
  totalHiders: number;
  activeSeekers: number;
  roles: Record<string, HospitalTeamRole>;
  morphedProps: Record<string, HospitalPropKind | null>;
  propLocked: Record<string, boolean>;
  caughtIds: Record<string, boolean>;
  hiderLives: Record<string, number>;
  panicSpeedUntil: Record<string, number>;
  hunterHp: Record<string, number>;
  stunnedUntil: Record<string, number>;
  radarCooldownUntil: Record<string, number>;
  radarPings: Record<string, HospitalRadarPing | null>;
  npcs: Array<{
    id: string;
    displayName: string;
    role: HospitalTeamRole;
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    grounded: boolean;
    morphedProp: HospitalPropKind | null;
    propLocked: boolean;
    caught: boolean;
    lives: number;
    hp: number;
    score: number;
    avatarConfig: RobloxAvatarConfig;
  }>;
  lastEvent: { seq: number; kind: string; text: string; actorName: string; ts: number } | null;
}

interface HospitalRoomEngineState {
  matchPhase: HospitalMatchPhase;
  phaseTimer: number;
  round: number;
  winner: 'hiders' | 'seekers' | null;
  winnerReason: string;
  roles: Record<string, HospitalTeamRole>;
  morphedProps: Record<string, HospitalPropKind | null>;
  propLocked: Record<string, boolean>;
  caughtIds: Record<string, boolean>;
  hiderLives: Record<string, number>;
  invulnUntil: Record<string, number>;
  panicSpeedUntil: Record<string, number>;
  hunterHp: Record<string, number>;
  stunnedUntil: Record<string, number>;
  punchCooldownUntil: Record<string, number>;
  radarCooldownUntil: Record<string, number>;
  radarPings: Record<string, HospitalRadarPing | null>;
  prevEntityPos: Record<string, { x: number; y: number; z: number; movedAt: number }>;
  lastMorphAt: Record<string, number>;
  npcs: HospitalNpcState[];
  lastEvent: { seq: number; kind: string; text: string; actorName: string; ts: number } | null;
  eventSeq: number;
  subTickAccumMs: number;
}

const WAYPOINT_MAP = new Map<string, HospitalNavWaypoint>(
  HOSPITAL_NAV_WAYPOINTS.map((w) => [w.id, w])
);
const HIDING_WAYPOINTS = HOSPITAL_NAV_WAYPOINTS.filter((w) => w.hidingSpot);
const PATROL_WAYPOINTS = HOSPITAL_NAV_WAYPOINTS.filter((w) => w.id !== 'f1_hold');

const NPC_PRESETS: Array<{ name: string; avatar: RobloxAvatarConfig }> = [
  {
    name: 'Dr. Arif',
    avatar: {
      skinHex: 0xf1c27d,
      shirtHex: 0xe2e8f0,
      pantsHex: 0x334155,
      hairHex: 0x1e293b,
      hatStyle: 'hair_swept',
      faceMood: 'focused',
      accessory: 'none',
    },
  },
  {
    name: 'NadiaNurse',
    avatar: {
      skinHex: 0xffdbac,
      shirtHex: 0x0d9488,
      pantsHex: 0x115e59,
      hairHex: 0x3b2f2f,
      hatStyle: 'cap',
      faceMood: 'smile',
      accessory: 'none',
    },
  },
  {
    name: 'ShadowRafi',
    avatar: {
      skinHex: 0xc68642,
      shirtHex: 0x312e81,
      pantsHex: 0x0f172a,
      hairHex: 0x090d16,
      hatStyle: 'hair_spiky',
      faceMood: 'confident',
      accessory: 'none',
    },
  },
  {
    name: 'Maya_X',
    avatar: {
      skinHex: 0xf1c27d,
      shirtHex: 0xbe123c,
      pantsHex: 0x1e293b,
      hairHex: 0x451a03,
      hatStyle: 'bandana',
      faceMood: 'cool_shades',
      accessory: 'none',
    },
  },
  {
    name: 'SajidPro',
    avatar: {
      skinHex: 0xe0ac69,
      shirtHex: 0x1d4ed8,
      pantsHex: 0x0f172a,
      hairHex: 0x111827,
      hatStyle: 'hair_spiky',
      faceMood: 'focused',
      accessory: 'none',
    },
  },
  {
    name: 'Tahsin99',
    avatar: {
      skinHex: 0xffdbac,
      shirtHex: 0x047857,
      pantsHex: 0x1f2937,
      hairHex: 0x27272a,
      hatStyle: 'cap',
      faceMood: 'smile',
      accessory: 'none',
    },
  },
  {
    name: 'ZaraMedic',
    avatar: {
      skinHex: 0xf3c297,
      shirtHex: 0x7c3aed,
      pantsHex: 0x1e1b4b,
      hairHex: 0x1c1917,
      hatStyle: 'hair_swept',
      faceMood: 'confident',
      accessory: 'none',
    },
  },
];

function computePath(startId: string, goalId: string): string[] {
  if (startId === goalId) return [];
  const queue: Array<{ id: string; path: string[] }> = [{ id: startId, path: [] }];
  const visited = new Set<string>([startId]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const wp = WAYPOINT_MAP.get(cur.id);
    if (!wp) continue;
    for (const nextId of wp.neighbors) {
      if (visited.has(nextId)) continue;
      const nextPath = [...cur.path, nextId];
      if (nextId === goalId) return nextPath;
      visited.add(nextId);
      queue.push({ id: nextId, path: nextPath });
    }
  }
  return [];
}

function pickSeekerPatrolWaypoint(
  npc: HospitalNpcState,
  seekerSlotIdx: number,
  initialExit: boolean
): HospitalNavWaypoint {
  const recent = new Set(npc.recentPatrolIds || []);
  let pool = PATROL_WAYPOINTS.filter((w) => w.id !== 'f1_door_out' && !recent.has(w.id));
  if (pool.length === 0) {
    npc.recentPatrolIds = [];
    pool = PATROL_WAYPOINTS.filter((w) => w.id !== 'f1_door_out');
  }

  if (initialExit) {
    // Disperse the 4 Seekers across distinct floors & wings when the security door opens
    // so they genuinely search room by room instead of crowding or running straight to a Hider.
    const floorOrWingPool =
      seekerSlotIdx === 0
        ? pool.filter((w) => w.floor === 0 && w.x <= -6)
        : seekerSlotIdx === 1
        ? pool.filter((w) => w.floor === 0 && w.x >= 6)
        : seekerSlotIdx === 2
        ? pool.filter((w) => w.floor === 1)
        : pool.filter((w) => w.floor === 2);
    if (floorOrWingPool.length > 0) {
      pool = floorOrWingPool;
    }
  } else {
    // Slightly prefer rooms/spots over plain stairwell landings when sweeping
    const hidingRooms = pool.filter((w) => w.hidingSpot);
    if (hidingRooms.length >= 3 && Math.random() < 0.78) {
      pool = hidingRooms;
    }
  }

  const chosen = pool[Math.floor(Math.random() * pool.length)] || PATROL_WAYPOINTS[0];
  const nextRecent = [...(npc.recentPatrolIds || []), chosen.id].slice(-10);
  npc.recentPatrolIds = nextRecent;
  return chosen;
}

function findNearestWaypointId(x: number, y: number, z: number): string {
  let bestId = 'f1_door_out';
  let bestDist = Infinity;
  for (const wp of HOSPITAL_NAV_WAYPOINTS) {
    const d = Math.hypot(wp.x - x, (wp.y - y) * 2.5, wp.z - z);
    if (d < bestDist) {
      bestDist = d;
      bestId = wp.id;
    }
  }
  return bestId;
}

const LARGE_PROP_SET = new Set<HospitalPropKind>(
  HOSPITAL_PROP_CATALOG.filter((p) => p.largeProp).map((p) => p.kind)
);

function pickNonDuplicatePropForSpot(spot: HospitalNavWaypoint): HospitalPropKind {
  const nearbyLargeKinds = new Set<HospitalPropKind>();
  for (const sp of HOSPITAL_STATIC_PROPS) {
    if (sp.floor !== spot.floor) continue;
    if (Math.hypot(sp.x - spot.x, sp.z - spot.z) <= 7.5 && LARGE_PROP_SET.has(sp.kind)) {
      nearbyLargeKinds.add(sp.kind);
    }
  }
  const pool = (spot.preferredProps || []).filter((k) => !nearbyLargeKinds.has(k));
  if (pool.length > 0) {
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const safeSmallFallback: HospitalPropKind[] = [
    'nightstand',
    'wheelchair',
    'supply_crate',
    'laundry_cart',
    'mop_bucket',
    'dead_plant',
    'biohazard_bin',
    'fire_extinguisher',
  ];
  return safeSmallFallback[Math.floor(Math.random() * safeSmallFallback.length)];
}

export class HospitalPropHuntRoomManager {
  private states = new Map<string, HospitalRoomEngineState>();

  public ensureState(roomId: string): HospitalRoomEngineState {
    let st = this.states.get(roomId);
    if (!st) {
      st = {
        matchPhase: 'waiting',
        phaseTimer: HOSPITAL_STARTING_SECONDS,
        round: 1,
        winner: null,
        winnerReason: '',
        roles: {},
        morphedProps: {},
        propLocked: {},
        caughtIds: {},
        hiderLives: {},
        invulnUntil: {},
        panicSpeedUntil: {},
        hunterHp: {},
        stunnedUntil: {},
        punchCooldownUntil: {},
        radarCooldownUntil: {},
        radarPings: {},
        prevEntityPos: {},
        lastMorphAt: {},
        npcs: [],
        lastEvent: null,
        eventSeq: 0,
        subTickAccumMs: 0,
      };
      this.states.set(roomId, st);
    }
    return st;
  }

  public removeState(roomId: string): void {
    this.states.delete(roomId);
  }

  private pushEvent(st: HospitalRoomEngineState, kind: string, text: string, actorName: string): void {
    st.eventSeq += 1;
    st.lastEvent = { seq: st.eventSeq, kind, text, actorName, ts: Date.now() };
  }

  private makeNpc(index: number, role: HospitalTeamRole, inHolding: boolean): HospitalNpcState {
    const preset = NPC_PRESETS[index % NPC_PRESETS.length];
    const id = `npc_hosp_${index + 1}`;
    const slotX = ((index % 4) - 1.5) * 4.2;
    const slotZ = inHolding ? 22.0 + Math.floor(index / 4) * 4.5 : 13.5;
    const spot = HIDING_WAYPOINTS[index % HIDING_WAYPOINTS.length];
    return {
      id,
      displayName: `${preset.name} [AI]`,
      isNpc: true,
      role,
      x: slotX,
      y: 0,
      z: slotZ,
      yaw: Math.PI,
      speed: 0,
      grounded: true,
      morphedProp: null,
      propLocked: false,
      caught: false,
      lives: HOSPITAL_MAX_HIDER_LIVES,
      hp: 100,
      maxHp: 100,
      score: 0,
      avatarConfig: preset.avatar,
      pathQueue: [],
      targetWaypointId: inHolding ? 'f1_hold' : 'f1_door_out',
      assignedSpotId: spot.id,
      desiredProp: pickNonDuplicatePropForSpot(spot),
      aiPauseUntil: 0,
      scanCooldownUntil: 0,
      chaseTargetId: null,
      chaseLastX: slotX,
      chaseLastY: 0,
      chaseLastZ: slotZ,
      chaseExpiresAt: 0,
    };
  }

  private clearPlayerMaps(st: HospitalRoomEngineState, id: string): void {
    delete st.roles[id];
    delete st.morphedProps[id];
    delete st.propLocked[id];
    delete st.caughtIds[id];
    delete st.hiderLives[id];
    delete st.invulnUntil[id];
    delete st.panicSpeedUntil[id];
    delete st.hunterHp[id];
    delete st.stunnedUntil[id];
    delete st.punchCooldownUntil[id];
    delete st.radarCooldownUntil[id];
    delete st.radarPings[id];
    delete st.prevEntityPos[id];
    delete st.lastMorphAt[id];
  }

  public syncHumanRoster(
    roomId: string,
    humans: Array<{ id: string; x: number; y: number; z: number; yaw: number; score: number }>
  ): void {
    const st = this.ensureState(roomId);
    const humanIds = new Set(humans.map((h) => h.id));

    for (const key of Object.keys(st.roles)) {
      if (!key.startsWith('npc_hosp_') && !humanIds.has(key)) {
        this.clearPlayerMaps(st, key);
      }
    }

    if (humans.length === 0) {
      st.npcs = [];
      st.matchPhase = 'waiting';
      return;
    }

    const neededNpcs = Math.max(0, HOSPITAL_MAX_PLAYERS - humans.length);

    while (st.npcs.length > neededNpcs) {
      const popped = st.npcs.pop();
      if (popped) {
        this.clearPlayerMaps(st, popped.id);
      }
    }
    while (st.npcs.length < neededNpcs) {
      const idx = st.npcs.length;
      const allIds = [...humans.map((h) => h.id), ...st.npcs.map((n) => n.id)];
      let hiders = 0;
      let seekers = 0;
      for (const id of allIds) {
        if (st.roles[id] === 'seeker') seekers++;
        else if (st.roles[id] === 'hider') hiders++;
      }
      const role: HospitalTeamRole = hiders < 4 && hiders <= seekers ? 'hider' : 'seeker';
      const npc = this.makeNpc(idx, role, st.matchPhase === 'starting' || st.matchPhase === 'waiting' || role === 'seeker');
      st.roles[npc.id] = role;
      st.morphedProps[npc.id] = null;
      st.propLocked[npc.id] = false;
      st.caughtIds[npc.id] = false;
      st.hiderLives[npc.id] = HOSPITAL_MAX_HIDER_LIVES;
      st.hunterHp[npc.id] = 100;
      st.npcs.push(npc);
    }

    for (const h of humans) {
      if (!st.roles[h.id]) {
        const allIds = [...humans.map((x) => x.id), ...st.npcs.map((x) => x.id)];
        let hiderCount = 0;
        let seekerCount = 0;
        for (const id of allIds) {
          if (st.roles[id] === 'hider') hiderCount++;
          else if (st.roles[id] === 'seeker') seekerCount++;
        }
        const assigned: HospitalTeamRole = hiderCount < 4 ? 'hider' : seekerCount < 4 ? 'seeker' : 'hider';
        st.roles[h.id] = assigned;
        st.morphedProps[h.id] = null;
        st.propLocked[h.id] = false;
        st.caughtIds[h.id] = false;
        st.hiderLives[h.id] = HOSPITAL_MAX_HIDER_LIVES;
        st.hunterHp[h.id] = 100;
        h.x = (Math.random() - 0.5) * 12;
        h.y = 0;
        h.z = st.matchPhase === 'hiding' && assigned === 'hider' ? 13.5 : 24.5;
        h.yaw = Math.PI;
      }
    }

    if (st.matchPhase === 'waiting' && humans.length + st.npcs.length === HOSPITAL_MAX_PLAYERS) {
      this.startLobbyCountdown(roomId, humans);
    }
  }

  public startLobbyCountdown(
    roomId: string,
    humans: Array<{ id: string; x: number; y: number; z: number; yaw: number }>
  ): void {
    const st = this.ensureState(roomId);
    st.matchPhase = 'starting';
    st.phaseTimer = HOSPITAL_STARTING_SECONDS;
    st.winner = null;
    st.winnerReason = '';
    st.invulnUntil = {};
    st.panicSpeedUntil = {};
    st.stunnedUntil = {};
    st.punchCooldownUntil = {};
    st.radarCooldownUntil = {};
    st.radarPings = {};

    // Spread all 8 participants comfortably across the enlarged 31m x 15m Intake Hall
    humans.forEach((h, i) => {
      h.x = ((i % 4) - 1.5) * 4.4;
      h.y = 0;
      h.z = 22.0 + Math.floor(i / 4) * 4.5;
      h.yaw = Math.PI;
      st.morphedProps[h.id] = null;
      st.propLocked[h.id] = false;
      st.caughtIds[h.id] = false;
      st.hiderLives[h.id] = HOSPITAL_MAX_HIDER_LIVES;
      st.hunterHp[h.id] = 100;
    });

    st.npcs.forEach((npc, idx) => {
      const slotIdx = humans.length + idx;
      npc.x = ((slotIdx % 4) - 1.5) * 4.4;
      npc.y = 0;
      npc.z = 22.0 + Math.floor(slotIdx / 4) * 4.5;
      npc.yaw = Math.PI;
      npc.speed = 0;
      npc.morphedProp = null;
      npc.propLocked = false;
      npc.caught = false;
      npc.lives = HOSPITAL_MAX_HIDER_LIVES;
      npc.hp = 100;
      npc.pathQueue = [];
      npc.chaseTargetId = null;
      npc.chaseExpiresAt = 0;
      npc.recentPatrolIds = [];
      st.morphedProps[npc.id] = null;
      st.propLocked[npc.id] = false;
      st.caughtIds[npc.id] = false;
      st.hiderLives[npc.id] = HOSPITAL_MAX_HIDER_LIVES;
      st.hunterHp[npc.id] = 100;
    });

    this.pushEvent(st, 'round_starting', 'ম্যাচ শুরু হচ্ছে!', 'Hospital System');
  }

  private pickFreeHidingSpot(
    st: HospitalRoomEngineState,
    excludeNpcId: string,
    preferDifferentFloorFrom?: 0 | 1 | 2
  ): HospitalNavWaypoint {
    const takenSpots = new Set(
      st.npcs
        .filter((n) => n.id !== excludeNpcId && n.role === 'hider' && !n.caught)
        .map((n) => n.assignedSpotId)
    );
    let candidates = HIDING_WAYPOINTS.filter((w) => !takenSpots.has(w.id));
    if (candidates.length === 0) candidates = HIDING_WAYPOINTS;
    if (preferDifferentFloorFrom !== undefined) {
      const otherFloor = candidates.filter((w) => w.floor !== preferDifferentFloorFrom);
      if (otherFloor.length > 0) candidates = otherFloor;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  private assignBalancedRolesAndBeginHide(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string; x: number; y: number; z: number; yaw: number }>
  ): void {
    const allIds = [...humans.map((h) => h.id), ...st.npcs.map((n) => n.id)];
    for (let i = allIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [allIds[i], allIds[j]] = [allIds[j], allIds[i]];
    }

    const spots = [...HIDING_WAYPOINTS].sort(() => Math.random() - 0.5);
    let hiderIdx = 0;
    let seekerIdx = 0;

    allIds.forEach((id, idx) => {
      const role: HospitalTeamRole = idx < 4 ? 'hider' : 'seeker';
      st.roles[id] = role;
      st.morphedProps[id] = null;
      st.propLocked[id] = false;
      st.caughtIds[id] = false;
      st.hiderLives[id] = HOSPITAL_MAX_HIDER_LIVES;
      st.hunterHp[id] = 100;
      delete st.invulnUntil[id];
      delete st.panicSpeedUntil[id];
      delete st.stunnedUntil[id];
      delete st.radarCooldownUntil[id];
      delete st.radarPings[id];
      delete st.lastMorphAt[id];

      const human = humans.find((h) => h.id === id);
      const npc = st.npcs.find((n) => n.id === id);

      if (role === 'hider') {
        const spawnX = (hiderIdx - 1.5) * 3.2;
        const spawnZ = 13.5;
        if (human) {
          human.x = spawnX;
          human.y = 0;
          human.z = spawnZ;
          human.yaw = Math.PI;
        }
        if (npc) {
          npc.role = 'hider';
          npc.x = spawnX;
          npc.y = 0;
          npc.z = spawnZ;
          npc.yaw = Math.PI;
          npc.morphedProp = null;
          npc.propLocked = false;
          npc.caught = false;
          npc.lives = HOSPITAL_MAX_HIDER_LIVES;
          npc.chaseTargetId = null;
          npc.chaseExpiresAt = 0;
          const spot = spots[hiderIdx % spots.length];
          npc.assignedSpotId = spot.id;
          npc.desiredProp = pickNonDuplicatePropForSpot(spot);
          npc.pathQueue = computePath('f1_door_out', spot.id);
          npc.targetWaypointId = npc.pathQueue[0] || spot.id;
          npc.aiPauseUntil = 0;
        }
        hiderIdx++;
      } else {
        const spawnX = (seekerIdx - 1.5) * 3.8;
        const spawnZ = 24.5;
        if (human) {
          human.x = spawnX;
          human.y = 0;
          human.z = spawnZ;
          human.yaw = Math.PI;
        }
        if (npc) {
          npc.role = 'seeker';
          npc.x = spawnX;
          npc.y = 0;
          npc.z = spawnZ;
          npc.yaw = Math.PI;
          npc.morphedProp = null;
          npc.propLocked = false;
          npc.caught = false;
          npc.hp = 100;
          npc.pathQueue = [];
          npc.targetWaypointId = 'f1_hold';
          npc.chaseTargetId = null;
          npc.chaseExpiresAt = 0;
        }
        seekerIdx++;
      }
    });

    st.matchPhase = 'hiding';
    st.phaseTimer = HOSPITAL_HIDE_SECONDS;
    this.pushEvent(st, 'hide_start', '৩০ সেকেন্ডের মধ্যে লুকান!', 'Hospital Alarm');
  }

  public stepRoom(
    roomId: string,
    dtMs: number,
    humans: Array<{ id: string; displayName: string; x: number; y: number; z: number; yaw: number; score: number; speed?: number }>
  ): boolean {
    const st = this.ensureState(roomId);
    if (humans.length === 0) return false;

    this.syncHumanRoster(roomId, humans);

    const dtSec = Math.min(0.25, Math.max(0.02, dtMs / 1000));
    const now = Date.now();
    let majorChange = false;

    // Track real displacement of every human so walking/running props are ALWAYS detected
    for (const h of humans) {
      const prev = st.prevEntityPos[h.id];
      const movedDist = prev ? Math.hypot(h.x - prev.x, h.z - prev.z) : 0;
      const isMovingNow = movedDist > 0.14 || Number(h.speed || 0) > 0.35;
      st.prevEntityPos[h.id] = {
        x: h.x,
        y: h.y,
        z: h.z,
        movedAt: isMovingNow ? now : prev?.movedAt || 0,
      };
    }

    // Expire outdated radar pings cleanly
    for (const [uid, ping] of Object.entries(st.radarPings)) {
      if (ping && now >= ping.expiresAt) {
        st.radarPings[uid] = null;
      }
    }

    this.stepNpcs(st, dtSec, now, humans);

    st.subTickAccumMs += dtMs;
    if (st.subTickAccumMs >= 1000) {
      st.subTickAccumMs -= 1000;
      st.phaseTimer = Math.max(0, st.phaseTimer - 1);

      if (st.matchPhase === 'starting' && st.phaseTimer <= 0) {
        this.assignBalancedRolesAndBeginHide(st, humans);
        majorChange = true;
      } else if (st.matchPhase === 'hiding' && st.phaseTimer <= 0) {
        st.matchPhase = 'seeking';
        st.phaseTimer = HOSPITAL_SEEK_SECONDS;
        let seekerSlot = 0;
        st.npcs.forEach((npc) => {
          if (npc.role === 'seeker') {
            npc.recentPatrolIds = [];
            const patrolTarget = pickSeekerPatrolWaypoint(npc, seekerSlot, true);
            npc.pathQueue = computePath('f1_door_out', patrolTarget.id);
            npc.targetWaypointId = 'f1_door_out';
            npc.scanCooldownUntil = now + 2400;
            npc.aiPauseUntil = 0;
            // Stagger AI radar availability so Seekers MUST genuinely search room-by-room first
            st.radarCooldownUntil[npc.id] = now + HOSPITAL_SCAN_COOLDOWN_MS + seekerSlot * 9500;
            seekerSlot++;
          } else if (npc.role === 'hider' && !npc.morphedProp && !npc.caught) {
            const spot = WAYPOINT_MAP.get(npc.assignedSpotId);
            npc.morphedProp = npc.desiredProp;
            npc.yaw = spot?.naturalYaw ?? 0;
            npc.propLocked = true;
            st.morphedProps[npc.id] = npc.morphedProp;
            st.propLocked[npc.id] = true;
          }
        });
        this.pushEvent(st, 'doors_open', 'দরজা খুলে গেছে!', 'Security Doors');
        majorChange = true;
      } else if (st.matchPhase === 'seeking') {
        const aliveHiders = this.countAliveHiders(st, humans);
        if (aliveHiders === 0) {
          st.matchPhase = 'ended';
          st.phaseTimer = HOSPITAL_ENDED_SECONDS;
          st.winner = 'seekers';
          st.winnerReason = 'Seekers জয়ী!';
          this.pushEvent(st, 'round_ended', st.winnerReason, 'Match Result');
          majorChange = true;
        } else if (st.phaseTimer <= 0) {
          st.matchPhase = 'ended';
          st.phaseTimer = HOSPITAL_ENDED_SECONDS;
          st.winner = 'hiders';
          st.winnerReason = 'Hiders জয়ী!';
          for (const h of humans) {
            if (st.roles[h.id] === 'hider' && !st.caughtIds[h.id]) {
              h.score += 300;
            }
          }
          this.pushEvent(st, 'round_ended', st.winnerReason, 'Match Result');
          majorChange = true;
        }
      } else if (st.matchPhase === 'ended' && st.phaseTimer <= 0) {
        st.round += 1;
        this.startLobbyCountdown(roomId, humans);
        majorChange = true;
      }
    }

    return majorChange || st.matchPhase === 'hiding' || st.matchPhase === 'seeking';
  }

  private countAliveHiders(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string }>
  ): number {
    let alive = 0;
    for (const h of humans) {
      if (st.roles[h.id] === 'hider' && !st.caughtIds[h.id]) alive++;
    }
    for (const npc of st.npcs) {
      if (npc.role === 'hider' && !npc.caught) alive++;
    }
    return alive;
  }

  private isEntityMovingRecently(
    st: HospitalRoomEngineState,
    id: string,
    speed: number | undefined,
    now: number
  ): boolean {
    if (Number(speed || 0) > 0.35) return true;
    const prev = st.prevEntityPos[id];
    if (prev && now - prev.movedAt < 650) return true;
    return false;
  }

  private findVisibleChaseTarget(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string; x: number; y: number; z: number; speed?: number }>,
    seeker: HospitalNpcState,
    now: number
  ): { id: string; x: number; y: number; z: number; reason: 'human' | 'moving_prop' | 'morphed' } | null {
    const floorIdx = getHospitalFloorIndexFromY(seeker.y);
    type CandidateHit = { id: string; x: number; y: number; z: number; dist: number; reason: 'human' | 'moving_prop' | 'morphed' };
    let best: CandidateHit | null = null;

    const candidates: Array<{ id: string; x: number; y: number; z: number; morphed: HospitalPropKind | null; moving: boolean }> = [];
    for (const h of humans) {
      if (st.roles[h.id] !== 'hider' || st.caughtIds[h.id]) continue;
      candidates.push({
        id: h.id,
        x: h.x,
        y: h.y,
        z: h.z,
        morphed: st.morphedProps[h.id] ?? null,
        moving: this.isEntityMovingRecently(st, h.id, h.speed, now),
      });
    }
    for (const n of st.npcs) {
      if (n.role !== 'hider' || n.caught) continue;
      candidates.push({
        id: n.id,
        x: n.x,
        y: n.y,
        z: n.z,
        morphed: n.morphedProp,
        moving: n.speed > 0.35,
      });
    }

    const fwdX = Math.sin(seeker.yaw);
    const fwdZ = Math.cos(seeker.yaw);

    for (const c of candidates) {
      if (Math.abs(c.y - seeker.y) > 2.9) continue;
      const dx = c.x - seeker.x;
      const dz = c.z - seeker.z;
      const d = Math.hypot(dx, dz);
      const dot = d > 0.001 ? (fwdX * dx + fwdZ * dz) / d : 1;
      const inForwardCone = dot >= 0.25; // ~150 degree realistic forward field of view
      const inNarrowCone = dot >= 0.55;
      const justMorphed = Boolean(st.lastMorphAt[c.id] && now - st.lastMorphAt[c.id] < 1200);

      let reason: 'human' | 'moving_prop' | 'morphed' | null = null;
      if (!c.morphed && (d <= 2.8 || (inForwardCone && d <= 18.5))) {
        reason = 'human';
      } else if (c.moving && (d <= 2.8 || (inForwardCone && d <= 16.0))) {
        reason = 'moving_prop';
      } else if (justMorphed && inNarrowCone && d <= 10.5) {
        reason = 'morphed';
      }
      if (!reason) continue;
      if (!hasHospitalLineOfSight(floorIdx, seeker.x, seeker.z, c.x, c.z)) continue;
      if (!best || d < best.dist) {
        best = { id: c.id, x: c.x, y: c.y, z: c.z, dist: d, reason };
      }
    }

    return best ? { id: best.id, x: best.x, y: best.y, z: best.z, reason: best.reason } : null;
  }

  private getTargetLiveCoords(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string; x: number; y: number; z: number }>,
    targetId: string
  ): { x: number; y: number; z: number; caught: boolean } | null {
    const h = humans.find((u) => u.id === targetId);
    if (h) return { x: h.x, y: h.y, z: h.z, caught: Boolean(st.caughtIds[targetId]) };
    const n = st.npcs.find((u) => u.id === targetId);
    if (n) return { x: n.x, y: n.y, z: n.z, caught: n.caught };
    return null;
  }

  private stepNpcs(
    st: HospitalRoomEngineState,
    dt: number,
    now: number,
    humans: Array<{ id: string; displayName: string; x: number; y: number; z: number; yaw: number; score: number; speed?: number }>
  ): void {
    for (const npc of st.npcs) {
      if (npc.caught) {
        npc.speed = 0;
        continue;
      }

      if (st.matchPhase === 'starting' || st.matchPhase === 'waiting' || st.matchPhase === 'ended') {
        npc.speed = 0;
        continue;
      }

      if (st.matchPhase === 'hiding' && npc.role === 'seeker') {
        const paceX = Math.sin(now * 0.0012 + npc.id.length) * 5.5;
        const dx = paceX - npc.x;
        const dz = 22.0 - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.35) {
          const step = Math.min(dist, 2.8 * dt);
          npc.x += (dx / dist) * step;
          npc.z += (dz / dist) * step;
          npc.yaw = Math.atan2(dx, dz);
          npc.speed = 2.8;
        } else {
          npc.yaw = Math.PI;
          npc.speed = 0;
        }
        continue;
      }

      if (npc.role === 'hider') {
        const isPanicking = Boolean(st.panicSpeedUntil[npc.id] && now < st.panicSpeedUntil[npc.id]);
        if (npc.morphedProp && st.matchPhase === 'seeking') {
          // Pro Hiders stay STILL unless an exposed Seeker is right on top of them AND already locking/punching
          if (isPanicking) {
            npc.morphedProp = null;
            npc.propLocked = false;
            st.morphedProps[npc.id] = null;
            st.propLocked[npc.id] = false;
          } else {
            npc.speed = 0;
            continue;
          }
        }

        const moveSpeed = isPanicking ? 15.6 : st.matchPhase === 'hiding' ? 11.4 : 10.4;
        const arrived = this.advanceNpcAlongPath(npc, moveSpeed, dt);
        if (arrived && !npc.morphedProp) {
          const spot = WAYPOINT_MAP.get(npc.assignedSpotId);
          npc.morphedProp = npc.desiredProp;
          npc.propLocked = true;
          npc.yaw = spot?.naturalYaw ?? Math.floor(Math.random() * 4) * (Math.PI / 2);
          npc.speed = 0;
          st.morphedProps[npc.id] = npc.morphedProp;
          st.propLocked[npc.id] = true;
        }
        continue;
      }

      if (npc.role === 'seeker' && st.matchPhase === 'seeking') {
        if (st.stunnedUntil[npc.id] && now < st.stunnedUntil[npc.id]) {
          npc.speed = 0;
          continue;
        }

        // 1. REAL VISION & MOTION SENSOR: Spot un-morphed humans, moving props, or recent morphs!
        const spotted = this.findVisibleChaseTarget(st, humans, npc, now);
        if (spotted) {
          npc.chaseTargetId = spotted.id;
          npc.chaseLastX = spotted.x;
          npc.chaseLastY = spotted.y;
          npc.chaseLastZ = spotted.z;
          npc.chaseExpiresAt = now + 4500;
        }

        // 2. ACTIVE CHASE MODE: Sprint straight at spotted Hider and punch!
        if (npc.chaseTargetId && now < npc.chaseExpiresAt) {
          const live = this.getTargetLiveCoords(st, humans, npc.chaseTargetId);
          if (!live || live.caught) {
            npc.chaseTargetId = null;
          } else {
            const floorIdx = getHospitalFloorIndexFromY(npc.y);
            const sameFloor = Math.abs(live.y - npc.y) < 2.9;
            const canSeeNow = sameFloor && hasHospitalLineOfSight(floorIdx, npc.x, npc.z, live.x, live.z);
            if (canSeeNow) {
              npc.chaseLastX = live.x;
              npc.chaseLastY = live.y;
              npc.chaseLastZ = live.z;
            }

            const dx = npc.chaseLastX - npc.x;
            const dz = npc.chaseLastZ - npc.z;
            const dist = Math.hypot(dx, dz);

            if (sameFloor && dist > 1.2) {
              const chaseSpeed = 12.6;
              const step = Math.min(dist, chaseSpeed * dt);
              npc.x += (dx / dist) * step;
              npc.z += (dz / dist) * step;
              const posTmp = { x: npc.x, y: npc.y, z: npc.z };
              resolveHospitalCollisions(posTmp, 0.65, { preventReentryHolding: false });
              npc.x = posTmp.x;
              npc.z = posTmp.z;
              npc.y = resolveHospitalFloorY(npc.x, npc.z, npc.y);
              npc.yaw = Math.atan2(dx, dz);
              npc.speed = chaseSpeed;
            } else if (!sameFloor) {
              const curWp = findNearestWaypointId(npc.x, npc.y, npc.z);
              const targetWp = findNearestWaypointId(live.x, live.y, live.z);
              if (npc.pathQueue.length === 0) {
                npc.pathQueue = computePath(curWp, targetWp);
                npc.targetWaypointId = npc.pathQueue[0] || targetWp;
              }
              this.advanceNpcAlongPath(npc, 11.8, dt);
            }

            if (sameFloor && dist <= 4.1 && now >= npc.scanCooldownUntil) {
              npc.scanCooldownUntil = now + 1050;
              const res = this.applyHiderPunch(st, humans, npc.chaseTargetId, npc.displayName, now);
              if (res !== 'ignored') {
                npc.score += res === 'eliminated' ? 250 : 100;
                if (res === 'eliminated') npc.chaseTargetId = null;
              }
            }
            continue;
          }
        }

        // 3. REALISTIC ROOM-BY-ROOM PATROL & STAGGERED WING RADAR SEARCH
        if (npc.aiPauseUntil > now) {
          // Briefly look around the room before moving to the next room
          npc.speed = 0;
          npc.yaw += 2.4 * dt;
        } else {
          const arrived = this.advanceNpcAlongPath(npc, 9.2, dt);
          if (arrived || npc.pathQueue.length === 0) {
            const curWp = findNearestWaypointId(npc.x, npc.y, npc.z);
            let nextPatrol = pickSeekerPatrolWaypoint(npc, 0, false);

            // Only after the staggered 30s+ search cooldown can AI trigger a regional radar sweep
            if (st.radarCooldownUntil[npc.id] && now >= st.radarCooldownUntil[npc.id]) {
              st.radarCooldownUntil[npc.id] = now + HOSPITAL_SCAN_COOLDOWN_MS + Math.floor(Math.random() * 8000);
              const ping = this.findNearestAliveHiderGlobal(st, humans, npc.x, npc.y, npc.z);
              if (ping) {
                const pingFloor = getHospitalFloorIndexFromY(ping.y);
                // Pick a nearby room/corridor on that floor (6-14m away if possible) so Seekers search that area
                const areaCandidates = PATROL_WAYPOINTS.filter((w) => {
                  if (w.floor !== pingFloor || w.id === 'f1_door_out') return false;
                  const distToPing = Math.hypot(w.x - ping.x, w.z - ping.z);
                  return distToPing >= 3.5 && distToPing <= 15.0;
                });
                if (areaCandidates.length > 0) {
                  nextPatrol = areaCandidates[Math.floor(Math.random() * areaCandidates.length)];
                } else {
                  const pingWpId = findNearestWaypointId(ping.x, ping.y, ping.z);
                  const wpObj = WAYPOINT_MAP.get(pingWpId);
                  if (wpObj) nextPatrol = wpObj;
                }
              }
            } else {
              // Brief glance around room on waypoint arrival
              npc.aiPauseUntil = now + 450 + Math.random() * 450;
            }

            npc.pathQueue = computePath(curWp, nextPatrol.id);
            npc.targetWaypointId = npc.pathQueue[0] || nextPatrol.id;
          }
        }

        // Only punch un-morphed/moving targets at range, or spy-check a stationary prop when brushing right beside it
        if (now >= npc.scanCooldownUntil) {
          npc.scanCooldownUntil = now + 2200 + Math.random() * 1200;
          const victim = this.findDetectableHiderInRange(st, humans, npc.x, npc.y, npc.z, 3.8, now);
          if (victim) {
            const allowPunch = victim.isStillProp
              ? victim.dist <= 2.35 && Math.random() < 0.24
              : Math.random() < 0.94;
            if (allowPunch) {
              const res = this.applyHiderPunch(st, humans, victim.id, npc.displayName, now);
              if (res !== 'ignored') {
                npc.score += res === 'eliminated' ? 250 : 100;
              }
            }
          }
        }
      }
    }
  }

  private advanceNpcAlongPath(npc: HospitalNpcState, speed: number, dt: number): boolean {
    const wp = WAYPOINT_MAP.get(npc.targetWaypointId);
    if (!wp) return true;

    const dx = wp.x - npc.x;
    const dz = wp.z - npc.z;
    const flatDist = Math.hypot(dx, dz);

    if (flatDist < 0.75) {
      if (npc.pathQueue.length > 0) {
        if (npc.pathQueue[0] === npc.targetWaypointId) {
          npc.pathQueue.shift();
        }
        const next = npc.pathQueue.shift();
        if (next) {
          npc.targetWaypointId = next;
          return false;
        }
      }
      npc.speed = 0;
      return true;
    }

    const step = Math.min(flatDist, speed * dt);
    npc.x += (dx / flatDist) * step;
    npc.z += (dz / flatDist) * step;
    const targetY = resolveHospitalFloorY(npc.x, npc.z, wp.y);
    npc.y += (targetY - npc.y) * Math.min(1, dt * 10);
    npc.yaw = Math.atan2(dx, dz);
    npc.speed = speed;
    npc.grounded = true;
    return false;
  }

  private findDetectableHiderInRange(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string; x: number; y: number; z: number; speed?: number }>,
    x: number,
    y: number,
    z: number,
    maxDist: number,
    now: number
  ): { id: string; isStillProp: boolean; dist: number } | null {
    const floorIdx = getHospitalFloorIndexFromY(y);
    let best: { id: string; dist: number; isStillProp: boolean } | null = null;
    for (const h of humans) {
      if (st.roles[h.id] !== 'hider' || st.caughtIds[h.id]) continue;
      if (Math.abs(h.y - y) > 2.6) continue;
      const d = Math.hypot(h.x - x, h.z - z);
      if (d <= maxDist && (!best || d < best.dist)) {
        if (!hasHospitalLineOfSight(floorIdx, x, z, h.x, h.z)) continue;
        const moving = this.isEntityMovingRecently(st, h.id, h.speed, now);
        const isStill = Boolean(st.morphedProps[h.id]) && !moving;
        best = { id: h.id, dist: d, isStillProp: isStill };
      }
    }
    for (const n of st.npcs) {
      if (n.role !== 'hider' || n.caught) continue;
      if (Math.abs(n.y - y) > 2.6) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d <= maxDist && (!best || d < best.dist)) {
        if (!hasHospitalLineOfSight(floorIdx, x, z, n.x, n.z)) continue;
        const isStill = Boolean(n.morphedProp) && n.speed < 0.35;
        best = { id: n.id, dist: d, isStillProp: isStill };
      }
    }
    return best ? { id: best.id, isStillProp: best.isStillProp, dist: best.dist } : null;
  }

  /**
   * 3-Life Prop Hunt Punch Rule:
   * - Deducts 1 life (respecting brief invulnerability window)
   * - Hits 1 & 2 turn Hider back into human form + grant 3s escape sprint so they can flee to another floor/wing!
   * - Hit 3 eliminates the Hider cleanly!
   */
  private applyHiderPunch(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string; displayName: string }>,
    victimId: string,
    seekerName: string,
    now: number
  ): 'ignored' | 'revealed' | 'eliminated' {
    if (st.caughtIds[victimId]) return 'ignored';
    if (st.invulnUntil[victimId] && now < st.invulnUntil[victimId]) return 'ignored';

    const curLives = st.hiderLives[victimId] ?? HOSPITAL_MAX_HIDER_LIVES;
    const nextLives = Math.max(0, curLives - 1);
    st.hiderLives[victimId] = nextLives;
    st.invulnUntil[victimId] = now + 2600;
    st.morphedProps[victimId] = null;
    st.propLocked[victimId] = false;

    const victimNpc = st.npcs.find((n) => n.id === victimId);
    let victimName = 'Player';
    if (victimNpc) {
      victimNpc.lives = nextLives;
      victimNpc.morphedProp = null;
      victimNpc.propLocked = false;
      victimName = victimNpc.displayName;
    } else {
      const h = humans.find((u) => u.id === victimId);
      if (h) victimName = h.displayName;
    }

    if (nextLives <= 0) {
      st.caughtIds[victimId] = true;
      if (victimNpc) {
        victimNpc.caught = true;
        victimNpc.speed = 0;
      }
      this.pushEvent(st, 'hider_caught', `${victimName} আউট!`, seekerName);
      return 'eliminated';
    }

    // Still has lives left: turn back into human + grant panic sprint to flee to another floor & re-morph!
    st.panicSpeedUntil[victimId] = now + HOSPITAL_PANIC_BURST_MS;
    if (victimNpc) {
      const curFloor = getHospitalFloorIndexFromY(victimNpc.y);
      const curWp = findNearestWaypointId(victimNpc.x, victimNpc.y, victimNpc.z);
      const nextSpot = this.pickFreeHidingSpot(st, victimNpc.id, curFloor);
      victimNpc.assignedSpotId = nextSpot.id;
      victimNpc.desiredProp = pickNonDuplicatePropForSpot(nextSpot);
      victimNpc.pathQueue = computePath(curWp, nextSpot.id);
      victimNpc.targetWaypointId = victimNpc.pathQueue[0] || nextSpot.id;
      victimNpc.aiPauseUntil = now + 4500;
    }

    this.pushEvent(st, 'hider_revealed', `${victimName} ধরা খেয়ে পালাচ্ছে!`, seekerName);
    return 'revealed';
  }

  private findNearestAliveHiderGlobal(
    st: HospitalRoomEngineState,
    humans: Array<{ id: string; x: number; y: number; z: number }>,
    fromX: number,
    fromY: number,
    fromZ: number
  ): { x: number; y: number; z: number; floorNum: number } | null {
    let best: { x: number; y: number; z: number; dist: number } | null = null;
    for (const h of humans) {
      if (st.roles[h.id] !== 'hider' || st.caughtIds[h.id]) continue;
      const d = Math.hypot(h.x - fromX, (h.y - fromY) * 1.4, h.z - fromZ);
      if (!best || d < best.dist) {
        best = { x: h.x, y: h.y, z: h.z, dist: d };
      }
    }
    for (const n of st.npcs) {
      if (n.role !== 'hider' || n.caught) continue;
      const d = Math.hypot(n.x - fromX, (n.y - fromY) * 1.4, n.z - fromZ);
      if (!best || d < best.dist) {
        best = { x: n.x, y: n.y, z: n.z, dist: d };
      }
    }
    if (!best) return null;
    return {
      x: Number(best.x.toFixed(2)),
      y: Number(best.y.toFixed(2)),
      z: Number(best.z.toFixed(2)),
      floorNum: getHospitalFloorIndexFromY(best.y) + 1,
    };
  }

  public handlePlayerAction(
    roomId: string,
    userId: string,
    actionType: string,
    data: Record<string, any>,
    humans: Array<{ id: string; displayName: string; x: number; y: number; z: number; yaw: number; score: number }>
  ): boolean {
    const st = this.ensureState(roomId);
    const role = st.roles[userId];
    const actor = humans.find((h) => h.id === userId);
    if (!actor || !role) return false;

    if (actionType === 'morph_prop') {
      if (role !== 'hider' || st.caughtIds[userId]) return false;
      const rawKind = data.propKind ? String(data.propKind) : null;
      st.lastMorphAt[userId] = Date.now();
      if (!rawKind || rawKind === 'human') {
        st.morphedProps[userId] = null;
        st.propLocked[userId] = false;
        return true;
      }
      const valid = HOSPITAL_PROP_CATALOG.some((p) => p.kind === rawKind);
      if (!valid) return false;
      st.morphedProps[userId] = rawKind as HospitalPropKind;
      return true;
    }

    if (actionType === 'toggle_prop_lock') {
      if (role !== 'hider' || st.caughtIds[userId] || !st.morphedProps[userId]) return false;
      st.propLocked[userId] = !st.propLocked[userId];
      return true;
    }

    if (actionType === 'taunt_whistle') {
      if (role !== 'hider' || st.caughtIds[userId] || st.matchPhase !== 'seeking') return false;
      actor.score += 75;
      this.pushEvent(st, 'taunt', `${actor.displayName} হুইসেল!`, actor.displayName);
      return true;
    }

    // Seeker Melee Punch (short cooldown, hits Hider for 1 of 3 lives & turns them human to run)
    if (actionType === 'seeker_punch' || actionType === 'seeker_scan') {
      if (role !== 'seeker' || st.matchPhase !== 'seeking') return false;
      const now = Date.now();
      if (st.stunnedUntil[userId] && now < st.stunnedUntil[userId]) return false;
      if (st.punchCooldownUntil[userId] && now < st.punchCooldownUntil[userId]) return false;
      st.punchCooldownUntil[userId] = now + HOSPITAL_PUNCH_COOLDOWN_MS;

      const aimX = typeof data.aimX === 'number' ? data.aimX : actor.x + Math.sin(actor.yaw) * 2.2;
      const aimZ = typeof data.aimZ === 'number' ? data.aimZ : actor.z + Math.cos(actor.yaw) * 2.2;

      const hitHuman = humans.find(
        (h) =>
          h.id !== userId &&
          st.roles[h.id] === 'hider' &&
          !st.caughtIds[h.id] &&
          Math.abs(h.y - actor.y) < 2.8 &&
          (Math.hypot(h.x - actor.x, h.z - actor.z) <= 4.1 ||
            Math.hypot(h.x - aimX, h.z - aimZ) <= 3.1)
      );

      const hitNpc = !hitHuman
        ? st.npcs.find(
            (n) =>
              n.role === 'hider' &&
              !n.caught &&
              Math.abs(n.y - actor.y) < 2.8 &&
              (Math.hypot(n.x - actor.x, n.z - actor.z) <= 4.1 ||
                Math.hypot(n.x - aimX, n.z - aimZ) <= 3.1)
          )
        : undefined;

      const victimId = hitHuman?.id || hitNpc?.id;
      if (victimId) {
        const res = this.applyHiderPunch(st, humans, victimId, actor.displayName, now);
        if (res === 'eliminated') {
          actor.score += 250;
        } else if (res === 'revealed') {
          actor.score += 100;
        }

        if (this.countAliveHiders(st, humans) === 0) {
          st.matchPhase = 'ended';
          st.phaseTimer = HOSPITAL_ENDED_SECONDS;
          st.winner = 'seekers';
          st.winnerReason = 'Seekers জয়ী!';
          this.pushEvent(st, 'round_ended', st.winnerReason, 'Match Result');
        }
        return true;
      }

      // Light penalty on decoy miss
      const nextHp = Math.max(0, (st.hunterHp[userId] ?? 100) - 8);
      st.hunterHp[userId] = nextHp;
      if (nextHp <= 0) {
        st.stunnedUntil[userId] = now + 2800;
        st.hunterHp[userId] = 60;
      }
      return true;
    }

    // Seeker 30-Second Building Radar Scan (Scans all 3 floors and points toward nearest Hider)
    if (actionType === 'seeker_radar_scan') {
      if (role !== 'seeker' || st.matchPhase !== 'seeking') return false;
      const now = Date.now();
      const cooldownUntil = st.radarCooldownUntil[userId] || 0;
      if (now < cooldownUntil) return false;

      st.radarCooldownUntil[userId] = now + HOSPITAL_SCAN_COOLDOWN_MS;
      const target = this.findNearestAliveHiderGlobal(st, humans, actor.x, actor.y, actor.z);
      if (target) {
        st.radarPings[userId] = {
          ...target,
          expiresAt: now + 6000,
        };
      } else {
        st.radarPings[userId] = null;
      }
      return true;
    }

    if (actionType === 'ready_next_round' && st.matchPhase === 'ended') {
      st.round += 1;
      this.startLobbyCountdown(roomId, humans);
      return true;
    }

    return false;
  }

  public getPublicState(
    roomId: string,
    humans: Array<{ id: string }>
  ): HospitalPublicState {
    const st = this.ensureState(roomId);
    const totalParticipants = humans.length + st.npcs.length;

    let aliveHiders = 0;
    let totalHiders = 0;
    let activeSeekers = 0;
    for (const h of humans) {
      if (st.roles[h.id] === 'hider') {
        totalHiders++;
        if (!st.caughtIds[h.id]) aliveHiders++;
      } else if (st.roles[h.id] === 'seeker') {
        activeSeekers++;
      }
    }
    for (const n of st.npcs) {
      if (n.role === 'hider') {
        totalHiders++;
        if (!n.caught) aliveHiders++;
      } else {
        activeSeekers++;
      }
    }

    return {
      matchPhase: st.matchPhase,
      phaseTimer: st.phaseTimer,
      doorOpen: st.matchPhase === 'seeking' || st.matchPhase === 'ended',
      round: st.round,
      winner: st.winner,
      winnerReason: st.winnerReason,
      humanCount: humans.length,
      npcCount: st.npcs.length,
      totalParticipants,
      aliveHiders,
      totalHiders: Math.max(4, totalHiders),
      activeSeekers: Math.max(4, activeSeekers),
      roles: { ...st.roles },
      morphedProps: { ...st.morphedProps },
      propLocked: { ...st.propLocked },
      caughtIds: { ...st.caughtIds },
      hiderLives: { ...st.hiderLives },
      panicSpeedUntil: { ...st.panicSpeedUntil },
      hunterHp: { ...st.hunterHp },
      stunnedUntil: { ...st.stunnedUntil },
      radarCooldownUntil: { ...st.radarCooldownUntil },
      radarPings: { ...st.radarPings },
      npcs: st.npcs.map((n) => ({
        id: n.id,
        displayName: n.displayName,
        role: n.role,
        x: Number(n.x.toFixed(2)),
        y: Number(n.y.toFixed(2)),
        z: Number(n.z.toFixed(2)),
        yaw: Number(n.yaw.toFixed(2)),
        speed: Number(n.speed.toFixed(2)),
        grounded: n.grounded,
        morphedProp: n.morphedProp,
        propLocked: n.propLocked,
        caught: n.caught,
        lives: n.lives,
        hp: n.hp,
        score: n.score,
        avatarConfig: n.avatarConfig,
      })),
      lastEvent: st.lastEvent,
    };
  }
}

export const hospitalPropHuntManager = new HospitalPropHuntRoomManager();

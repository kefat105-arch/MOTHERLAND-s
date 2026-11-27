import * as THREE from 'three';
import squidGameImg from '../../../assets/images/squid_game_hero_1795100843775.jpg';
import towerObbyImg from '../../../assets/images/tower_obby_hero_1795100847823.jpg';
import skyCitadelImg from '../../../assets/images/sky_citadel_hero_1795264747421.jpg';
import cyberVelocityImg from '../../../assets/images/cyber_velocity_hero_1795264748473.jpg';
import horrorHospitalImg from '../../../assets/images/horror_hospital_hero_1795326427407.jpg';
import portalPlayGamesImg from '../../../assets/images/portal_play_games_1795264747806.jpg';
import portalCreateGameImg from '../../../assets/images/portal_create_game_1795264747306.jpg';
import type { GameCatalogEntry, RobloxAvatarConfig } from '../../../types';
import type { CustomGameDefinition, RobloxWorldId, SquidStageId, WorldController } from './types';
import { createCustomUserGameWorld } from './worlds/customGameWorld';
import { createHorrorHospitalWorld } from './worlds/horrorHospitalWorld';
import { createSquidGameWorld } from './worlds/squidGameWorld';
import {
  createCyberVelocityWorld,
  createSkyCitadelWorld,
} from './worlds/ultraWorlds';
import { createViralWorldById } from './worlds/viralWorlds';

export const PORTAL_PLAY_THUMBNAIL = portalPlayGamesImg;
export const CUSTOM_GAME_THUMBNAIL = portalCreateGameImg;

export interface RobloxRegisteredWorld {
  id: RobloxWorldId;
  thumbnail: string;
  entry: GameCatalogEntry;
}

export const ROBLOX_WORLD_REGISTRY: RobloxRegisteredWorld[] = [
  {
    id: 'horror_hospital',
    thumbnail: horrorHospitalImg,
    entry: {
      id: 'horror_hospital',
      name: 'BLACKWOOD HOSPITAL: PROP HUNT 3D',
      subtitle: '৩ তলা ভৌতিক হাসপাতাল, ৮ প্লেয়ার (৪v৪ + স্মার্ট AI) ও যেকোনো রূপ ধারণ!',
      tagline: '8 Players (4 Hiders vs 4 Seekers) · 30s Hide · 3-Floor Hospital · Morph Any Prop',
      description:
        'ভয়ংকর অন্ধকার ৩ তলা হাসপাতালে ৮ জন প্লেয়ার (রিয়েল প্লেয়ার + স্মার্ট AI) একসাথে নামবেন! ৩০ সেকেন্ডে বেড, চেয়ার, হুইলচেয়ার বা যন্ত্রের রূপ নিয়ে লুকান; Seekers ৩০ সেকেন্ড পর দরজা খুলে খুঁজতে বের হবে।',
      category: 'horror',
      badge: '8P PROP HUNT',
      status: 'playable',
      maxPlayersPerRoom: 8,
      playersLabel: '8 Players (4v4 · Auto AI Fill)',
      difficulty: 'Prop Hunt Horror',
      estimatedSession: '15–45 Mins',
      features: [
        '3-Story Dark Scary Hospital',
        '30s Sealed Room + 3-Life Hunt',
        '30s Building Radar Scan',
      ],
    },
  },
  {
    id: 'squid_game',
    thumbnail: squidGameImg,
    entry: {
      id: 'squid_game',
      name: 'SQUID GAME: SEASON 1 ARENA',
      subtitle: 'স্কুইড গেম সিজন ১ — ২৫ প্লেয়ার সারভাইভাল কমপ্লেক্স',
      tagline: 'Red Light · Dalgona · Tug of War · Marbles · 18-Step Glass Bridge · Squid Court',
      description:
        'সিজন ১-এর ৬টি পূর্ণাঙ্গ খেলার বিশাল ৩ডি কমপ্লেক্স—রেড লাইট গ্রিন লাইট, ডালগোনা, টাগ-অফ-ওয়ার, মার্বেল, ১৮-ধাপের গ্লাস ব্রিজ ও ফাইনাল স্কুইড কোর্ট! প্রতি সার্ভারে ২৫ জন একসাথে খেলবেন।',
      category: 'survival',
      badge: '25-Player · Season 1',
      status: 'playable',
      maxPlayersPerRoom: 25,
      playersLabel: '25 Players / Server',
      difficulty: 'Season 1 Survival',
      estimatedSession: '30–60 Mins',
      seasonsSummary: [
        'Dormitory Hub + Red Light, Green Light (96m Courtyard & Giant Doll)',
        'Dalgona Honeycomb Playground + Tug of War High Steel Tower',
        'Hanok Marbles Village + 18-Step Tempered Glass Bridge + Squid Court Finale',
      ],
      features: ['25 Players / Server', 'Season 1 Complete 6 Games', 'Voice + Chat + 1P/3P'],
    },
  },
  {
    id: 'cyber_velocity',
    thumbnail: cyberVelocityImg,
    entry: {
      id: 'cyber_velocity',
      name: 'CYBER VELOCITY 2099: NEON CIRCUIT',
      subtitle: 'ফিউচারিস্টিক হোভার সুপারকার, নিয়ন হাইওয়ে ও ২৫ প্লেয়ার রেস',
      tagline: 'Hover Supercar · Rain-Slick Asphalt · Rooftop Checkpoints · 25/Server',
      description:
        'বৃষ্টির পর ঝকঝকে সাইবার অ্যাসফল্ট হাইওয়েতে নিজের নিয়ন হোভার সুপারকার চালান বা স্প্রিন্ট করুন! স্কাইট্রি ও আলোকিত টাওয়ার পেরিয়ে সার্কিট চেকপয়েন্ট জয় করুন।',
      category: 'action',
      badge: 'ULTRA PRO MAX · CAR 3D',
      status: 'playable',
      maxPlayersPerRoom: 25,
      playersLabel: '25 Players / Server',
      difficulty: 'High-Speed Circuit',
      estimatedSession: '30–60 Mins',
      features: ['Driveable Hovercar', 'Wet Asphalt Reflections', '25 Players / Server'],
    },
  },
  {
    id: 'sky_citadel',
    thumbnail: skyCitadelImg,
    entry: {
      id: 'sky_citadel',
      name: 'AETHER SKY CITADEL: ULTRA 3D',
      subtitle: 'শ্বেতপাথর ও সোনালি ভাসমান প্রাসাদ, ক্রিস্টাল ও ২৫ প্লেয়ার',
      tagline: 'Marble Sky Sanctums · Sculpted Stone Arches · Bounce Pads · 25/Server',
      description:
        'ভেইনড শ্বেতপাথর ও খোদাই করা প্রাচীন আর্চওয়ে দিয়ে তৈরি আকাশচুম্বী ভাসমান প্রাসাদ! ক্রিস্টাল শার্ড ও রিলিক সংগ্রহ করে মুভিং স্কাই-ব্রিজ পার হয়ে সোনালি এলিভেটেড বিজয় পোর্টালে পৌঁছান।',
      category: 'obby',
      badge: 'ULTRA PRO MAX · 3D',
      status: 'playable',
      maxPlayersPerRoom: 25,
      playersLabel: '25 Players / Server',
      difficulty: 'Sky Parkour',
      estimatedSession: '30–60 Mins',
      features: ['PBR Veined Marble', 'Crystal Sanctums', '25 Players / Server'],
    },
  },
  {
    id: 'tower_obby',
    thumbnail: towerObbyImg,
    entry: {
      id: 'tower_obby',
      name: 'MEGA TOWER OF OBBY: 40 STAGES',
      subtitle: '৪০ স্টেজের আকাশচুম্বী ৩ডি পার্কোর ও ২৫ প্লেয়ার রেস',
      tagline: '40 Sky Stages · Spinning Windmills · Laser Mazes · Space Summit',
      description:
        '৪০ স্টেজের বিশাল স্কাই-টু-স্পেস মেগা অব্বি! কনভেয়র ব্রিজ, ঘূর্ণায়মান উইন্ডমিল, নিয়ন গ্লাস, বাউন্স টাওয়ার ও লেজার গোলকধাঁধা পেরিয়ে ২৫ জন প্লেয়ার একসাথে শীর্ষে উঠুন।',
      category: 'obby',
      badge: '25-Player 40-Stage',
      status: 'playable',
      maxPlayersPerRoom: 25,
      playersLabel: '25 Players / Server',
      difficulty: '40-Stage Expedition',
      estimatedSession: '30–50 Mins',
      features: ['40 Checkpoint Stages', 'Live 25-Player Climb', 'Space Summit Crown'],
    },
  },
];

export const ROBLOX_WORLD_ID_SET = new Set<string>(ROBLOX_WORLD_REGISTRY.map((w) => w.id));

export function isRegisteredRobloxWorld(id: string): id is RobloxWorldId {
  return ROBLOX_WORLD_ID_SET.has(id);
}

export function getRobloxWorldMeta(id: string): RobloxRegisteredWorld | undefined {
  return ROBLOX_WORLD_REGISTRY.find((w) => w.id === id);
}

export function createUnifiedRobloxWorld(
  worldId: RobloxWorldId | string,
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  initialAvatar: RobloxAvatarConfig,
  initialSquidStage: SquidStageId = 's1_red_light',
  customGameDef?: CustomGameDefinition
): WorldController {
  if (worldId.startsWith('custom_') && customGameDef) {
    return createCustomUserGameWorld(customGameDef, scene, isSoftwareGl, maxAnisotropy, initialAvatar);
  }
  if (worldId === 'horror_hospital') {
    return createHorrorHospitalWorld(scene, isSoftwareGl, maxAnisotropy, initialAvatar);
  }
  if (worldId === 'squid_game') {
    return createSquidGameWorld(scene, isSoftwareGl, maxAnisotropy, initialSquidStage);
  }
  if (worldId === 'sky_citadel') {
    return createSkyCitadelWorld(scene, isSoftwareGl, maxAnisotropy, initialAvatar);
  }
  if (worldId === 'cyber_velocity') {
    return createCyberVelocityWorld(scene, isSoftwareGl, maxAnisotropy, initialAvatar);
  }
  return createViralWorldById(
    'tower_obby',
    scene,
    isSoftwareGl,
    maxAnisotropy,
    initialAvatar
  );
}

import type { GameCenterCatalogItem } from '../types/gameCenter';

export const REFERENCE_GAMES_CATALOG: GameCenterCatalogItem[] = [
  {
    id: 'whos_the_spy',
    title: "Who's The Spy",
    bnTitle: 'কে গুপ্তচর?',
    subtitle: 'Secret word deduction & bluffing',
    category: 'deduction',
    minPlayers: 3,
    maxPlayers: 10,
    accentGradient: 'from-rose-500 via-red-500 to-amber-500',
    cardBg: '#FFF1F2',
    badge: 'POPULAR',
    modes: [
      {
        id: 'classic_word',
        label: "Mode A: Who's The Spy (Secret Word)",
        description: 'Villagers share a secret word while the Spy gets a related word. If caught, Spy gets 1 final word guess!',
      },
      {
        id: 'wordless_spy',
        label: 'Mode B: Wordless Spy (No Word)',
        description: 'Villagers share a secret word; the Spy gets NO word at all! If caught, Spy picks from candidate words to steal the win.',
      },
    ],
    rules: [
      'Each player secretly views their card on the server without others seeing.',
      'Give turn-based clues describing your word without revealing it directly.',
      'Discuss & vote to eliminate the suspected Spy.',
      'If Spy is caught, Spy gets one final guess to identify the secret word; if right, Spy steals the win!',
    ],
  },
  {
    id: 'tricksters_cafe',
    title: "Trickster's Cafe",
    bnTitle: 'ট্রিকস্টার ক্যাফে',
    subtitle: 'Strategy cards & hidden cafe traps',
    category: 'cards',
    minPlayers: 2,
    maxPlayers: 6,
    accentGradient: 'from-amber-600 via-orange-500 to-yellow-500',
    cardBg: '#FFFBEB',
    badge: 'STRATEGY',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'standard_traps',
        label: 'Classic Cafe Duel',
        description: 'Serve orders, set hidden coffee traps, and protect your tips across 4 fast rounds.',
      },
      {
        id: 'high_stakes',
        label: 'High-Stakes Rush',
        description: 'Double tip multipliers and aggressive swap cards every round.',
      },
    ],
    rules: [
      'Server deals 4 Cafe Cards per round privately to each player.',
      'Choose a face-down card to play and optionally target an opponent with a Trap or Swap.',
      'Espresso Boost grants +30★, Double Tip boosts +45★, Shield Apron blocks traps, Poisoned Tart drains -25★.',
      'Highest Cafe Stars after 4 rounds wins the match & coin reward!',
    ],
  },
  {
    id: 'space_werewolf',
    title: 'Space Werewolf',
    bnTitle: 'স্পেস ওয়্যারউলফ',
    subtitle: 'Cosmic station social deduction',
    category: 'deduction',
    minPlayers: 4,
    maxPlayers: 10,
    accentGradient: 'from-indigo-600 via-violet-600 to-cyan-500',
    cardBg: '#EEF2FF',
    badge: 'SCI-FI',
    modes: [
      {
        id: 'station_classic',
        label: 'Orbital Station',
        description: 'Crewmates, Space Werewolf, Medic & Scanner battle across Night & Emergency Meeting phases.',
      },
      {
        id: 'blitz_station',
        label: 'Rapid Airlock',
        description: 'Faster 25-second meetings and quick airlock ejections.',
      },
    ],
    rules: [
      'Server secretly assigns Space Werewolf, Medic, Scanner, and Crewmates.',
      'During Night Cycle, Werewolves target a crewmate, Medic shields one ally, and Scanner inspects.',
      'During Emergency Meeting, discuss clues and vote who to eject out of the airlock.',
      'Crewmates win when Werewolves are ejected; Werewolves win when they equal Crewmate numbers.',
    ],
  },
  {
    id: 'mic_grab',
    title: 'Mic Grab',
    bnTitle: 'মাইক গ্র্যাব',
    subtitle: 'Live singing stage & reaction votes',
    category: 'music',
    minPlayers: 2,
    maxPlayers: 8,
    accentGradient: 'from-fuchsia-600 via-pink-500 to-purple-600',
    cardBg: '#FDF4FF',
    badge: 'LIVE VOICE',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'quick_play',
        label: 'Quick Play',
        description: 'Auto-match into an open singing lounge featuring both Bangla & English backing tracks!',
      },
      {
        id: 'bangla_songs',
        label: 'Bangla Songs',
        description: 'Singing room with Bangla acoustic & folk-pop backing melodies and live lyrics cues.',
      },
      {
        id: 'english_songs',
        label: 'English Songs',
        description: 'Singing room with English pop & acoustic backing rhythms and spotlight mic turns.',
      },
    ],
    rules: [
      'Enter the Singing Waiting Room directly, choose Ready, and test Speaker & Microphone controls.',
      'When the match starts, a song lyric prompt & WebAudio backing track begin playing.',
      'Grab the mic or take your spotlight turn to sing live over WebRTC audio.',
      'Audience members send Emoji Reactions & 1–5 Star cheers; highest star total wins!',
    ],
  },
  {
    id: 'hide_and_seek',
    title: 'Hide and Seek',
    bnTitle: 'লুকোচুরি',
    subtitle: 'Stealth arena + 3D Horror Prop Hunt',
    category: 'party',
    minPlayers: 2,
    maxPlayers: 8,
    accentGradient: 'from-emerald-600 via-teal-500 to-cyan-500',
    cardBg: '#ECFDF5',
    badge: '2D + 3D',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'arena_2d',
        label: 'Stealth Grid Arena',
        description: 'Multiplayer 2D stealth room: Hiders camouflage in bushes/crates while Seeker hunts with flashlight.',
      },
      {
        id: 'horror_3d_link',
        label: '3D Horror Hospital Prop Hunt',
        description: 'Launch the full 3-floor Blackwood Horror Hospital 3D Prop Hunt (4v4 + Voice)!',
      },
    ],
    rules: [
      'Hiders get 15 seconds to hide inside crates, bushes, or dark corners.',
      'Seeker leaves base after countdown and scans within flashlight radius.',
      'Hiders can sprint or freeze to stay hidden until the round timer ends.',
      'Hiders win if at least 1 survives; Seeker wins by tagging every Hider.',
    ],
  },
  {
    id: 'oh_my_card',
    title: 'Oh My Card',
    bnTitle: 'ওহ মাই কার্ড',
    subtitle: 'Fast color & action card table',
    category: 'cards',
    minPlayers: 2,
    maxPlayers: 6,
    accentGradient: 'from-sky-500 via-blue-600 to-indigo-600',
    cardBg: '#EFF6FF',
    badge: 'CARD TABLE',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'classic_deck',
        label: 'Classic Action Deck',
        description: 'Match color or rank, play Skip/Reverse/+2/Wild cards, and empty your hand first!',
      },
      {
        id: 'turbo_deck',
        label: 'Turbo +4 Stack',
        description: 'Fast-paced 5-card starting hand with wild +4 swings.',
      },
    ],
    rules: [
      'Each player starts with 7 private cards dealt by the server.',
      'On your turn, play a card matching the active color, symbol, or a Wild card.',
      'No playable card? Draw 1 card from the center deck.',
      'Empty your hand completely to win the round and earn coins!',
    ],
  },
  {
    id: 'jackaroo',
    title: 'Jackaroo',
    bnTitle: 'জ্যাকারু',
    subtitle: '4-seat tactical marble & card board',
    category: 'board',
    minPlayers: 2,
    maxPlayers: 4,
    accentGradient: 'from-amber-700 via-yellow-600 to-orange-600',
    cardBg: '#FEFCE8',
    badge: 'CLASSIC BOARD',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'duel_1v1',
        label: '1v1 Tactician',
        description: 'Two players race 4 marbles each around the 48-tile ring into Safe Home.',
      },
      {
        id: 'team_2v2',
        label: '2v2 Royal Table',
        description: 'Four seats in two opposing teams—race every team marble home first!',
      },
    ],
    rules: [
      'Play Ace (A) or King (K) to deploy a marble from Base onto your Start space.',
      'Number cards advance marbles clockwise; Card 4 moves backward 4 spaces.',
      'Card J (Jack) swaps one of your active marbles with an opponent marble!',
      'First player/team to bring all marbles safely into their 4-slot Home Lane wins.',
    ],
  },
  {
    id: 'guess_my_drawing',
    title: 'Guess My Drawing',
    bnTitle: 'আঁকা ও অনুমান',
    subtitle: 'Live canvas sketching & word guessing',
    category: 'drawing',
    minPlayers: 2,
    maxPlayers: 8,
    accentGradient: 'from-orange-500 via-amber-500 to-cyan-500',
    cardBg: '#FFF7ED',
    badge: 'CREATIVE',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'party_sketch',
        label: 'Party Sketch Relay',
        description: 'Players rotate as Artist; draw the secret word live while everyone guesses in chat!',
      },
      {
        id: 'free_sketch',
        label: 'Solo Sketch Studio',
        description: 'Practice timed word sketching and build your drawing speed streak.',
      },
    ],
    rules: [
      'The active Artist chooses 1 of 3 secret words offered by the server.',
      'Strokes stream in real time via WebSocket to every player in the room.',
      'Guessers type answers—the server validates matches secretly and awards faster guessers more points.',
      'Rotate through rounds; highest total score takes the podium!',
    ],
  },
  {
    id: 'carrom',
    title: 'Carrom',
    bnTitle: 'ক্যারম',
    subtitle: 'Smooth physics striker & Queen board',
    category: 'board',
    minPlayers: 2,
    maxPlayers: 4,
    accentGradient: 'from-emerald-700 via-green-600 to-amber-500',
    cardBg: '#F0FDF4',
    badge: 'PHYSICS 2D',
    supportsSoloPractice: true,
    modes: [
      {
        id: 'freestyle_2p',
        label: '1v1 Classic Carrom',
        description: 'Online multiplayer turn-synced Carrom: clear coins & cover the Red Queen!',
      },
      {
        id: 'pass_and_play',
        label: 'Local 2P Pass & Play',
        description: 'Challenge a friend sitting next to you on the same screen or practice solo shots.',
      },
    ],
    rules: [
      'Slide your Striker horizontally along your baseline, then pull back to aim & set shot power.',
      'Pocket White Coins (Player 1) or Black Coins (Player 2) to keep your turn.',
      'Pocket the Red Queen (3 pts) and cover it with your own coin on the next shot!',
      'Pocketing the Striker incurs a foul penalty returning one pocketed coin.',
    ],
  },
];

export const REFERENCE_GAME_MAP = new Map<string, GameCenterCatalogItem>(
  REFERENCE_GAMES_CATALOG.map((g) => [g.id, g])
);

export function getReferenceGameById(gameId: string): GameCenterCatalogItem | undefined {
  return REFERENCE_GAME_MAP.get(gameId);
}

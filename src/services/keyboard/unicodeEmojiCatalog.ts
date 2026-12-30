import {
  FIRE_EMOJI_CATALOG,
  FIRE_EMOJI_CATEGORIES,
  type FireEmojiItem,
  type FireEmojiCategory,
} from '../../data/fireEmojiCatalog';

export type UnicodeEmojiCategory =
  | 'Smileys'
  | 'Gestures'
  | 'Love'
  | 'Nature'
  | 'Food'
  | 'Activities'
  | 'Travel'
  | 'Objects'
  | 'Symbols'
  | 'Flags';

export interface UnicodeEmojiEntry {
  char: string;
  name: string;
  category: UnicodeEmojiCategory;
  keywords: string[];
}

export const UNICODE_EMOJI_CATEGORIES: Array<{
  id: UnicodeEmojiCategory;
  icon: string;
  label: string;
}> = [
  { id: 'Smileys', icon: '😀', label: 'Smileys' },
  { id: 'Gestures', icon: '👍', label: 'Hands' },
  { id: 'Love', icon: '❤️', label: 'Hearts' },
  { id: 'Nature', icon: '🐯', label: 'Nature' },
  { id: 'Food', icon: '🍕', label: 'Food' },
  { id: 'Activities', icon: '⚽', label: 'Sports' },
  { id: 'Travel', icon: '🚀', label: 'Travel' },
  { id: 'Objects', icon: '💎', label: 'Objects' },
  { id: 'Symbols', icon: '✨', label: 'Symbols' },
  { id: 'Flags', icon: '🇧🇩', label: 'Flags' },
];

const RAW_UNICODE_EMOJIS: Array<[UnicodeEmojiCategory, string, string, string[]]> = [
  // Smileys
  ['Smileys', '😀', 'Grinning Face', ['happy', 'smile', 'joy']],
  ['Smileys', '😃', 'Grinning Big Eyes', ['happy', 'smile']],
  ['Smileys', '😄', 'Grinning Smiling Eyes', ['laugh', 'happy']],
  ['Smileys', '😁', 'Beaming Face', ['grin', 'happy']],
  ['Smileys', '😆', 'Squinting Laugh', ['haha', 'lol']],
  ['Smileys', '😅', 'Grinning Sweat', ['phew', 'relief']],
  ['Smileys', '🤣', 'Rolling Laughing', ['rofl', 'lol', 'haha']],
  ['Smileys', '😂', 'Tears of Joy', ['laugh', 'cry', 'lol']],
  ['Smileys', '🙂', 'Slightly Smiling', ['calm', 'nice']],
  ['Smileys', '🙃', 'Upside Down', ['silly', 'fun']],
  ['Smileys', '😉', 'Winking Face', ['wink', 'flirt']],
  ['Smileys', '😊', 'Smiling Blush', ['blush', 'warm', 'cute']],
  ['Smileys', '😇', 'Smiling Halo', ['angel', 'innocent']],
  ['Smileys', '🥰', 'Smiling Hearts', ['love', 'adore', 'crush']],
  ['Smileys', '😍', 'Heart Eyes', ['love', 'crush', 'amazing']],
  ['Smileys', '🤩', 'Star Struck', ['wow', 'star', 'excited']],
  ['Smileys', '😘', 'Blowing Kiss', ['kiss', 'love', 'mwah']],
  ['Smileys', '😗', 'Kissing Face', ['kiss']],
  ['Smileys', '😚', 'Kissing Closed Eyes', ['kiss', 'sweet']],
  ['Smileys', '😋', 'Yum Face', ['yummy', 'delicious']],
  ['Smileys', '😛', 'Tongue Out', ['silly', 'tease']],
  ['Smileys', '😜', 'Wink Tongue', ['crazy', 'fun']],
  ['Smileys', '🤪', 'Zany Face', ['goofy', 'wild']],
  ['Smileys', '🤨', 'Raised Eyebrow', ['sus', 'hmm']],
  ['Smileys', '🧐', 'Monocle Face', ['inspect', 'smart']],
  ['Smileys', '🤓', 'Nerd Face', ['nerd', 'glasses', 'study']],
  ['Smileys', '😎', 'Cool Sunglasses', ['cool', 'swag', 'chill']],
  ['Smileys', '🥳', 'Partying Face', ['party', 'birthday', 'celebrate']],
  ['Smileys', '😏', 'Smirking Face', ['smirk', 'confident']],
  ['Smileys', '😒', 'Unamused Face', ['meh', 'annoyed']],
  ['Smileys', '😞', 'Disappointed', ['sad']],
  ['Smileys', '😔', 'Pensive Face', ['sad', 'sorry']],
  ['Smileys', '😟', 'Worried Face', ['worried']],
  ['Smileys', '😕', 'Confused Face', ['confused']],
  ['Smileys', '🙁', 'Slightly Frowning', ['sad']],
  ['Smileys', '😣', 'Persevering', ['struggle']],
  ['Smileys', '😫', 'Tired Face', ['tired']],
  ['Smileys', '🥺', 'Pleading Eyes', ['please', 'cute', 'aww']],
  ['Smileys', '😢', 'Crying Face', ['cry', 'sad', 'tear']],
  ['Smileys', '😭', 'Loudly Crying', ['sob', 'sad', 'tears']],
  ['Smileys', '😤', 'Triumph Steam', ['hmph', 'determined']],
  ['Smileys', '😠', 'Angry Face', ['angry', 'mad']],
  ['Smileys', '😡', 'Enraged Red', ['rage', 'furious']],
  ['Smileys', '🤬', 'Symbols Mouth', ['angry', 'mad']],
  ['Smileys', '🤯', 'Exploding Head', ['mind blown', 'wow']],
  ['Smileys', '😳', 'Flushed Face', ['shy', 'shocked']],
  ['Smileys', '🥵', 'Hot Face', ['hot', 'spicy']],
  ['Smileys', '🥶', 'Cold Face', ['cold', 'freeze']],
  ['Smileys', '😱', 'Fear Scream', ['shock', 'omg']],
  ['Smileys', '😨', 'Fearful', ['scared']],
  ['Smileys', '😰', 'Anxious Sweat', ['nervous']],
  ['Smileys', '🤗', 'Hugging Face', ['hug', 'care']],
  ['Smileys', '🤔', 'Thinking Face', ['think', 'hmm', 'idea']],
  ['Smileys', '🤭', 'Hand Over Mouth', ['oops', 'giggle']],
  ['Smileys', '🤫', 'Shushing Face', ['quiet', 'secret']],
  ['Smileys', '🤐', 'Zipper Mouth', ['secret']],
  ['Smileys', '😴', 'Sleeping Face', ['sleep', 'zzz', 'goodnight']],
  ['Smileys', '😪', 'Sleepy Face', ['tired']],
  ['Smileys', '🤤', 'Drooling Face', ['yummy', 'hungry']],
  ['Smileys', '🤒', 'Thermometer Sick', ['sick', 'fever']],
  ['Smileys', '🤕', 'Bandage Face', ['hurt']],
  ['Smileys', '🤢', 'Nauseated', ['sick']],
  ['Smileys', '🤧', 'Sneezing', ['cold']],
  ['Smileys', '🫠', 'Melting Face', ['melt', 'awkward']],
  ['Smileys', '🫡', 'Saluting Face', ['salute', 'respect']],
  ['Smileys', '🥹', 'Holding Back Tears', ['touched', 'proud', 'aww']],
  ['Smileys', '😈', 'Smiling Horns', ['devil', 'naughty']],
  ['Smileys', '👻', 'Ghost', ['ghost', 'boo']],
  ['Smileys', '💀', 'Skull', ['dead', 'laugh']],
  ['Smileys', '🤖', 'Robot', ['ai', 'bot', 'tech']],

  // Gestures
  ['Gestures', '👍', 'Thumbs Up', ['like', 'yes', 'ok', 'good']],
  ['Gestures', '👎', 'Thumbs Down', ['dislike', 'no']],
  ['Gestures', '👌', 'OK Hand', ['ok', 'perfect']],
  ['Gestures', '✌️', 'Victory Peace', ['peace', 'two']],
  ['Gestures', '🤞', 'Crossed Fingers', ['luck', 'hope']],
  ['Gestures', '🤟', 'Love-You Gesture', ['love', 'rock']],
  ['Gestures', '🤘', 'Sign of Horns', ['rock', 'music']],
  ['Gestures', '🤙', 'Call Me Hand', ['call', 'chill']],
  ['Gestures', '👋', 'Waving Hand', ['hi', 'hello', 'bye']],
  ['Gestures', '🤚', 'Raised Back Hand', ['stop', 'hi']],
  ['Gestures', '🖐️', 'Hand Fingers Splayed', ['five', 'hi']],
  ['Gestures', '✋', 'Raised Hand', ['stop', 'high five']],
  ['Gestures', '👏', 'Clapping Hands', ['clap', 'bravo', 'congrats']],
  ['Gestures', '🙌', 'Raising Hands', ['hooray', 'celebrate', 'yay']],
  ['Gestures', '🫶', 'Heart Hands', ['love', 'care', 'support']],
  ['Gestures', '🤝', 'Handshake', ['deal', 'agree', 'friends']],
  ['Gestures', '🙏', 'Folded Hands', ['thanks', 'please', 'dua', 'pray']],
  ['Gestures', '🤲', 'Palms Up Together', ['dua', 'pray']],
  ['Gestures', '💪', 'Flexed Biceps', ['strong', 'muscle', 'win']],
  ['Gestures', '👊', 'Oncoming Fist', ['fist bump', 'bro']],
  ['Gestures', '✊', 'Raised Fist', ['power', 'solidarity']],
  ['Gestures', '👆', 'Pointing Up', ['up', 'this']],
  ['Gestures', '👇', 'Pointing Down', ['down']],
  ['Gestures', '👉', 'Pointing Right', ['right']],
  ['Gestures', '👈', 'Pointing Left', ['left']],
  ['Gestures', '✍️', 'Writing Hand', ['write', 'note']],

  // Love
  ['Love', '❤️', 'Red Heart', ['love', 'heart']],
  ['Love', '🧡', 'Orange Heart', ['love', 'fire', 'warm']],
  ['Love', '💛', 'Yellow Heart', ['love', 'gold']],
  ['Love', '💚', 'Green Heart', ['love', 'bangladesh', 'nature']],
  ['Love', '💙', 'Blue Heart', ['love', 'blue']],
  ['Love', '💜', 'Purple Heart', ['love', 'purple']],
  ['Love', '🖤', 'Black Heart', ['love', 'dark']],
  ['Love', '🤍', 'White Heart', ['love', 'pure']],
  ['Love', '🤎', 'Brown Heart', ['love']],
  ['Love', '🩷', 'Pink Heart', ['love', 'cute']],
  ['Love', '🩵', 'Light Blue Heart', ['love', 'glass']],
  ['Love', '💔', 'Broken Heart', ['sad', 'heartbreak']],
  ['Love', '❤️‍🔥', 'Heart on Fire', ['fire', 'passion', 'love']],
  ['Love', '💕', 'Two Hearts', ['love', 'sweet']],
  ['Love', '💞', 'Revolving Hearts', ['love']],
  ['Love', '💓', 'Beating Heart', ['heartbeat', 'love']],
  ['Love', '💗', 'Growing Heart', ['love']],
  ['Love', '💖', 'Sparkling Heart', ['love', 'sparkle']],
  ['Love', '💘', 'Heart with Arrow', ['cupid', 'love']],
  ['Love', '💝', 'Heart with Ribbon', ['gift', 'love']],
  ['Love', '💋', 'Kiss Mark', ['kiss', 'love']],
  ['Love', '💐', 'Bouquet', ['flower', 'gift']],
  ['Love', '🌹', 'Rose', ['rose', 'flower', 'love']],

  // Nature
  ['Nature', '🔥', 'Fire', ['fire', 'lit', 'hot', 'flame']],
  ['Nature', '✨', 'Sparkles', ['sparkle', 'magic', 'shine']],
  ['Nature', '🌟', 'Glowing Star', ['star', 'top']],
  ['Nature', '⭐', 'Star', ['star']],
  ['Nature', '💫', 'Dizzy Star', ['star', 'wow']],
  ['Nature', '☀️', 'Sun', ['sun', 'morning']],
  ['Nature', '🌙', 'Crescent Moon', ['moon', 'night', 'eid']],
  ['Nature', '🌈', 'Rainbow', ['rainbow', 'color']],
  ['Nature', '⚡', 'High Voltage', ['lightning', 'fast', 'power']],
  ['Nature', '❄️', 'Snowflake', ['ice', 'glass', 'cold', 'frost']],
  ['Nature', '💧', 'Droplet', ['water', 'rain']],
  ['Nature', '🌊', 'Water Wave', ['wave', 'ocean', 'sea']],
  ['Nature', '🌸', 'Cherry Blossom', ['flower', 'spring']],
  ['Nature', '🌺', 'Hibiscus', ['flower', 'joba']],
  ['Nature', '🌻', 'Sunflower', ['flower', 'sun']],
  ['Nature', '🌴', 'Palm Tree', ['beach', 'tree']],
  ['Nature', '🌿', 'Herb Leaf', ['nature', 'green']],
  ['Nature', '🐯', 'Tiger Face', ['tiger', 'bengal']],
  ['Nature', '🦁', 'Lion', ['lion', 'king']],
  ['Nature', '🐱', 'Cat Face', ['cat', 'kitty']],
  ['Nature', '🐶', 'Dog Face', ['dog', 'puppy']],
  ['Nature', '🐼', 'Panda', ['panda', 'cute']],
  ['Nature', '🦋', 'Butterfly', ['butterfly', 'nature']],
  ['Nature', '🦅', 'Eagle', ['eagle', 'fly']],

  // Food
  ['Food', '🍕', 'Pizza', ['pizza', 'food']],
  ['Food', '🍔', 'Burger', ['burger', 'food']],
  ['Food', '🍟', 'Fries', ['fries', 'snack']],
  ['Food', '🌮', 'Taco', ['taco', 'food']],
  ['Food', '🍜', 'Steaming Bowl', ['noodles', 'ramen', 'hot']],
  ['Food', '🍛', 'Curry Rice', ['biryani', 'rice', 'curry']],
  ['Food', '🍣', 'Sushi', ['sushi']],
  ['Food', '🥟', 'Dumpling', ['samosa', 'momo']],
  ['Food', '🥭', 'Mango', ['mango', 'fruit']],
  ['Food', '🍉', 'Watermelon', ['watermelon', 'fruit']],
  ['Food', '🍓', 'Strawberry', ['strawberry', 'fruit']],
  ['Food', '🍎', 'Red Apple', ['apple', 'fruit']],
  ['Food', '🍌', 'Banana', ['banana', 'fruit']],
  ['Food', '🍰', 'Shortcake', ['cake', 'birthday']],
  ['Food', '🎂', 'Birthday Cake', ['birthday', 'cake', 'party']],
  ['Food', '🍩', 'Doughnut', ['donut', 'sweet']],
  ['Food', '🍪', 'Cookie', ['cookie', 'snack']],
  ['Food', '🍫', 'Chocolate Bar', ['chocolate', 'sweet']],
  ['Food', '🍦', 'Soft Ice Cream', ['ice cream']],
  ['Food', '☕', 'Hot Beverage', ['tea', 'cha', 'coffee']],
  ['Food', '🧋', 'Bubble Tea', ['boba', 'tea']],
  ['Food', '🥤', 'Cup with Straw', ['soda', 'juice']],

  // Activities
  ['Activities', '⚽', 'Soccer Ball', ['football', 'soccer']],
  ['Activities', '🏏', 'Cricket Game', ['cricket', 'bat']],
  ['Activities', '🏀', 'Basketball', ['basketball']],
  ['Activities', '🎮', 'Video Game', ['game', 'gaming']],
  ['Activities', '🏆', 'Trophy', ['trophy', 'winner']],
  ['Activities', '🥇', 'Gold Medal', ['gold', '1st', 'win']],
  ['Activities', '🎉', 'Party Popper', ['party', 'congrats', 'win']],
  ['Activities', '🎊', 'Confetti Ball', ['party', 'celebrate']],
  ['Activities', '🎈', 'Balloon', ['balloon', 'birthday']],
  ['Activities', '🎁', 'Wrapped Gift', ['gift', 'present']],
  ['Activities', '🎬', 'Clapper Board', ['movie', 'cinema', 'video']],
  ['Activities', '🎵', 'Musical Note', ['music', 'song']],
  ['Activities', '🎶', 'Musical Notes', ['music', 'song']],
  ['Activities', '🎤', 'Microphone', ['mic', 'sing']],
  ['Activities', '🎧', 'Headphone', ['audio', 'music']],
  ['Activities', '🎸', 'Guitar', ['guitar', 'music']],
  ['Activities', '🎨', 'Artist Palette', ['art', 'design']],

  // Travel
  ['Travel', '🚀', 'Rocket', ['rocket', 'boost', 'space']],
  ['Travel', '✈️', 'Airplane', ['plane', 'flight', 'travel']],
  ['Travel', '🚗', 'Automobile', ['car', 'drive']],
  ['Travel', '🏍️', 'Motorcycle', ['bike', 'ride']],
  ['Travel', '🚲', 'Bicycle', ['bicycle']],
  ['Travel', '🚆', 'Train', ['train', 'metro']],
  ['Travel', '⛵', 'Sailboat', ['boat', 'river']],
  ['Travel', '🌍', 'Globe Europe-Africa', ['world', 'earth', 'global']],
  ['Travel', '🌎', 'Globe Americas', ['world', 'earth']],
  ['Travel', '🌏', 'Globe Asia-Australia', ['world', 'asia']],
  ['Travel', '🏔️', 'Snow Mountain', ['mountain', 'hill']],
  ['Travel', '🏖️', 'Beach Umbrella', ['beach', 'vacation']],

  // Objects
  ['Objects', '💎', 'Gem Stone', ['diamond', 'gem']],
  ['Objects', '👑', 'Crown', ['crown', 'king', 'queen']],
  ['Objects', '📱', 'Mobile Phone', ['phone', 'mobile', 'app']],
  ['Objects', '💻', 'Laptop', ['laptop', 'code', 'tech']],
  ['Objects', '⌨️', 'Keyboard', ['keyboard', 'type']],
  ['Objects', '📷', 'Camera', ['camera', 'photo']],
  ['Objects', '💡', 'Light Bulb', ['idea', 'bright']],
  ['Objects', '📚', 'Books', ['book', 'study', 'read']],
  ['Objects', '🔑', 'Key', ['key', 'unlock']],
  ['Objects', '🔒', 'Locked', ['lock', 'secure']],
  ['Objects', '🛡️', 'Shield', ['shield', 'safe']],
  ['Objects', '⏰', 'Alarm Clock', ['time', 'clock']],
  ['Objects', '💰', 'Money Bag', ['money', 'cash']],
  ['Objects', '🔔', 'Bell', ['bell', 'notify']],

  // Symbols
  ['Symbols', '✅', 'Check Mark Button', ['check', 'done', 'yes']],
  ['Symbols', '❌', 'Cross Mark', ['no', 'close', 'wrong']],
  ['Symbols', '💯', 'Hundred Points', ['100', 'perfect', 'real']],
  ['Symbols', '‼️', 'Double Exclamation', ['alert', 'wow']],
  ['Symbols', '❓', 'Question Mark', ['question', 'what']],
  ['Symbols', '💥', 'Collision', ['boom', 'bang']],
  ['Symbols', '💬', 'Speech Balloon', ['chat', 'comment']],
  ['Symbols', '🗯️', 'Right Anger Bubble', ['shout']],
  ['Symbols', '♾️', 'Infinity', ['forever', 'infinite']],
  ['Symbols', '☪️', 'Star and Crescent', ['islam', 'moon']],
  ['Symbols', '🕉️', 'Om', ['om']],
  ['Symbols', '☮️', 'Peace Symbol', ['peace']],

  // Flags (All major regions & countries)
  ['Flags', '🇧🇩', 'Bangladesh', ['bangladesh', 'bd', 'dhaka']],
  ['Flags', '🇮🇳', 'India', ['india', 'in']],
  ['Flags', '🇵🇰', 'Pakistan', ['pakistan', 'pk']],
  ['Flags', '🇺🇸', 'United States', ['usa', 'us', 'america']],
  ['Flags', '🇬🇧', 'United Kingdom', ['uk', 'gb', 'britain']],
  ['Flags', '🇸🇦', 'Saudi Arabia', ['saudi', 'ksa']],
  ['Flags', '🇦🇪', 'United Arab Emirates', ['uae', 'dubai']],
  ['Flags', '🇶🇦', 'Qatar', ['qatar']],
  ['Flags', '🇰🇼', 'Kuwait', ['kuwait']],
  ['Flags', '🇹🇷', 'Turkey', ['turkey', 'turkiye']],
  ['Flags', '🇪🇬', 'Egypt', ['egypt']],
  ['Flags', '🇮🇷', 'Iran', ['iran']],
  ['Flags', '🇲🇾', 'Malaysia', ['malaysia']],
  ['Flags', '🇮🇩', 'Indonesia', ['indonesia']],
  ['Flags', '🇸🇬', 'Singapore', ['singapore']],
  ['Flags', '🇯🇵', 'Japan', ['japan']],
  ['Flags', '🇰🇷', 'South Korea', ['korea']],
  ['Flags', '🇨🇳', 'China', ['china']],
  ['Flags', '🇹🇭', 'Thailand', ['thailand']],
  ['Flags', '🇻🇳', 'Vietnam', ['vietnam']],
  ['Flags', '🇵🇭', 'Philippines', ['philippines']],
  ['Flags', '🇳🇵', 'Nepal', ['nepal']],
  ['Flags', '🇱🇰', 'Sri Lanka', ['sri lanka']],
  ['Flags', '🇨🇦', 'Canada', ['canada']],
  ['Flags', '🇦🇺', 'Australia', ['australia']],
  ['Flags', '🇩🇪', 'Germany', ['germany']],
  ['Flags', '🇫🇷', 'France', ['france']],
  ['Flags', '🇪🇸', 'Spain', ['spain']],
  ['Flags', '🇮🇹', 'Italy', ['italy']],
  ['Flags', '🇧🇷', 'Brazil', ['brazil']],
  ['Flags', '🇵🇹', 'Portugal', ['portugal']],
  ['Flags', '🇷🇺', 'Russia', ['russia']],
  ['Flags', '🇺🇦', 'Ukraine', ['ukraine']],
  ['Flags', '🇵🇱', 'Poland', ['poland']],
  ['Flags', '🇳🇱', 'Netherlands', ['netherlands']],
  ['Flags', '🇸🇪', 'Sweden', ['sweden']],
  ['Flags', '🇬🇷', 'Greece', ['greece']],
  ['Flags', '🇲🇽', 'Mexico', ['mexico']],
  ['Flags', '🇦🇷', 'Argentina', ['argentina']],
  ['Flags', '🇿🇦', 'South Africa', ['south africa']],
  ['Flags', '🇳🇬', 'Nigeria', ['nigeria']],
  ['Flags', '🇰🇪', 'Kenya', ['kenya']],
  ['Flags', '🇪🇹', 'Ethiopia', ['ethiopia']],
  ['Flags', '🇵🇸', 'Palestine', ['palestine']],
];

export const UNICODE_EMOJI_CATALOG: UnicodeEmojiEntry[] = RAW_UNICODE_EMOJIS.map(
  ([category, char, name, keywords]) => ({
    category,
    char,
    name,
    keywords,
  })
);

export { FIRE_EMOJI_CATALOG, FIRE_EMOJI_CATEGORIES };
export type { FireEmojiItem, FireEmojiCategory };

const RECENT_KEYBOARD_EMOJIS_KEY = 'motherland_keyboard_recent_emojis_v1';

export interface RecentEmojiItem {
  kind: 'fire' | 'unicode';
  value: string; // emoji id for fire, char for unicode
}

export function getRecentKeyboardEmojis(): RecentEmojiItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEYBOARD_EMOJIS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && (x.kind === 'fire' || x.kind === 'unicode') && typeof x.value === 'string')
      .slice(0, 24);
  } catch {
    return [];
  }
}

export function pushRecentKeyboardEmoji(item: RecentEmojiItem): RecentEmojiItem[] {
  const existing = getRecentKeyboardEmojis();
  const next = [
    item,
    ...existing.filter((x) => !(x.kind === item.kind && x.value === item.value)),
  ].slice(0, 24);
  try {
    localStorage.setItem(RECENT_KEYBOARD_EMOJIS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

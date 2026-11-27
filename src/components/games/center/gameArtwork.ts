import whosTheSpyImg from '../../../assets/images/game_whos_the_spy_1795363148455.jpg';
import trickstersCafeImg from '../../../assets/images/game_tricksters_cafe_1795363148261.jpg';
import spaceWerewolfImg from '../../../assets/images/game_space_werewolf_1795363148444.jpg';
import micGrabImg from '../../../assets/images/game_mic_grab_1795363148389.jpg';
import hideAndSeekImg from '../../../assets/images/game_hide_and_seek_1795363148109.jpg';
import ohMyCardImg from '../../../assets/images/game_oh_my_card_1795363148327.jpg';
import jackarooImg from '../../../assets/images/game_jackaroo_1795363148267.jpg';
import guessDrawingImg from '../../../assets/images/game_guess_drawing_1795363147982.jpg';
import carromImg from '../../../assets/images/game_carrom_1795363148325.jpg';

export const REFERENCE_GAME_ARTWORK: Record<string, string> = {
  whos_the_spy: whosTheSpyImg,
  tricksters_cafe: trickstersCafeImg,
  space_werewolf: spaceWerewolfImg,
  mic_grab: micGrabImg,
  hide_and_seek: hideAndSeekImg,
  oh_my_card: ohMyCardImg,
  jackaroo: jackarooImg,
  guess_my_drawing: guessDrawingImg,
  carrom: carromImg,
};

export const REFERENCE_GAME_CARD_COLORS: Record<
  string,
  { bg: string; border: string; badge: string; button: string }
> = {
  whos_the_spy: {
    bg: 'from-[#FF6B6B] to-[#EE5253]',
    border: 'border-rose-200',
    badge: 'bg-rose-600 text-white',
    button: 'bg-rose-600 hover:bg-rose-500 text-white',
  },
  tricksters_cafe: {
    bg: 'from-[#F59E0B] to-[#D97706]',
    border: 'border-amber-200',
    badge: 'bg-amber-600 text-white',
    button: 'bg-amber-600 hover:bg-amber-500 text-white',
  },
  space_werewolf: {
    bg: 'from-[#6366F1] to-[#4338CA]',
    border: 'border-indigo-200',
    badge: 'bg-indigo-600 text-white',
    button: 'bg-indigo-600 hover:bg-indigo-500 text-white',
  },
  mic_grab: {
    bg: 'from-[#EC4899] to-[#9333EA]',
    border: 'border-fuchsia-200',
    badge: 'bg-fuchsia-600 text-white',
    button: 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white',
  },
  hide_and_seek: {
    bg: 'from-[#10B981] to-[#0D9488]',
    border: 'border-emerald-200',
    badge: 'bg-emerald-600 text-white',
    button: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  },
  oh_my_card: {
    bg: 'from-[#0EA5E9] to-[#2563EB]',
    border: 'border-sky-200',
    badge: 'bg-sky-600 text-white',
    button: 'bg-sky-600 hover:bg-sky-500 text-white',
  },
  jackaroo: {
    bg: 'from-[#D97706] to-[#B45309]',
    border: 'border-yellow-200',
    badge: 'bg-amber-700 text-white',
    button: 'bg-amber-700 hover:bg-amber-600 text-white',
  },
  guess_my_drawing: {
    bg: 'from-[#FB923C] to-[#06B6D4]',
    border: 'border-orange-200',
    badge: 'bg-orange-500 text-white',
    button: 'bg-orange-500 hover:bg-orange-400 text-white',
  },
  carrom: {
    bg: 'from-[#059669] to-[#B45309]',
    border: 'border-teal-200',
    badge: 'bg-emerald-700 text-white',
    button: 'bg-emerald-700 hover:bg-emerald-600 text-white',
  },
};

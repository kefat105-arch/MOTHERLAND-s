import type { ClassLevelId, TeacherPersonaId } from '../data/smartclassCurriculum';

export type BoardStepType = 'heading' | 'text' | 'bullet' | 'formula' | 'code' | 'diagram' | 'note';

export type BoardAnimationMode =
  | 'none'
  | 'projectile'
  | 'force_motion'
  | 'pendulum'
  | 'wave'
  | 'atom'
  | 'circuit'
  | 'solar'
  | 'optics'
  | 'photosynthesis'
  | 'geometry_build'
  | 'fraction_visual'
  | 'custom_animate';

export type BoardSide = 'auto' | 'left' | 'right' | 'both' | 'full';

export type TeacherMood = 'happy' | 'encouraging' | 'explaining' | 'strict' | 'scolding' | 'angry';

export type StageZone = 'left' | 'right' | 'edge_left' | 'edge_right' | 'center';
export type StagePosture = 'stand' | 'crouch';

export interface SmartBoardPayload {
  action?: 'append' | 'replace' | 'clear';
  title?: string;
  boardSide?: BoardSide;
  steps?: Array<{
    type: BoardStepType;
    text: string;
    color?: string;
  }>;
  diagramType?: string;
  artPrompt?: string;
  animationMode?: BoardAnimationMode;
  copyableContent?: string;
  copyableTitle?: string;
}

export interface MapOverlayPayload {
  action?: 'search' | 'route' | 'satellite' | '3d' | 'zoom_in' | 'zoom_out' | 'set_zoom' | 'my_location' | 'close';
  query?: string;
  origin?: string;
  destination?: string;
  travelMode?: 'DRIVE' | 'WALK' | 'TRANSIT' | 'TWO_WHEELER';
  zoom?: number;
  tilt?: number;
  mapType?: 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
}

export interface YouTubeOverlayPayload {
  action?: 'search' | 'play' | 'shorts' | 'full_app' | 'close';
  query?: string;
  videoId?: string;
  mode?: 'clean' | 'shorts' | 'full_app';
}

export interface ImageOverlayPayload {
  action?: 'search' | 'show' | 'move' | 'resize' | 'next' | 'prev' | 'close';
  query?: string;
  position?: 'left' | 'right' | 'center' | 'top' | 'bottom';
  size?: 'small' | 'medium' | 'large' | 'smaller' | 'larger' | 'reset';
  deltaX?: number;
  deltaY?: number;
}

export interface GoogleOverlayPayload {
  action?:
    | 'home'
    | 'search'
    | 'open_result'
    | 'site_search'
    | 'scroll'
    | 'switch_language'
    | 'back'
    | 'close';
  query?: string;
  url?: string;
  resultIndex?: number;
  siteHost?: string;
  language?: 'en' | 'bn';
  direction?: 'up' | 'down';
}

export interface CopyCardPayload {
  title: string;
  content: string;
}

export type ActiveBoardOverlay =
  | { type: 'none' }
  | { type: 'google'; payload: GoogleOverlayPayload }
  | { type: 'youtube'; payload: YouTubeOverlayPayload }
  | { type: 'map'; payload: MapOverlayPayload }
  | { type: 'image'; payload: ImageOverlayPayload }
  | { type: 'copy'; payload: CopyCardPayload };

export interface ClassroomTranscriptItem {
  id: string;
  sender: 'student' | 'madam' | 'system';
  text: string;
  timestamp: number;
}

export interface SmartClassConfig {
  personaId: TeacherPersonaId;
  classLevel: ClassLevelId;
  subject: string;
  strictMode: boolean;
  youtubeApiKey?: string;
}

export interface StartGameOptions {
  startAtLogin?: boolean;
}

export interface AudioConfig {
  on: boolean;
  music: number;
  sfx: number;
}

export interface PlayerSnapshot {
  active: boolean;
  zone: number;
  x: number;
  y: number;
  dir: 'u' | 'd' | 's';
  flip: boolean;
  moving: boolean;
  swing: number;
  vx: number;
  vy: number;
  name: string;
  cls: string;
  lvl: number;
  skin: number;
  hair: number;
  style: number;
  up: number;
  side: '' | 'hell' | 'heaven';
  eq: Record<string, string>;
}

export interface RemotePlayerState {
  uid: string;
  name: string;
  cls: string;
  lvl: number;
  zone: number;
  x: number;
  y: number;
  dir: 'u' | 'd' | 's';
  flip: boolean;
  moving: boolean;
  swing: number;
  vx: number;
  vy: number;
  skin: number;
  hair: number;
  style: number;
  up: number;
  side: '' | 'hell' | 'heaven';
  eq: Record<string, string>;
}

export interface BotChatMessage {
  id: string;
  uid: string;
  name: string;
  cls: string;
  lvl: number;
  zone: number;
  channel: 'world' | 'zone';
  text: string;
  createdAtMs: number;
}

export interface OnlineHooks {
  onSave?: (slots: (Record<string, unknown> | null)[]) => void;
  onImmediateAction?: () => void;
  onZoneChange?: (zone: number) => void;
  onSelectToggle?: (inSelect: boolean) => void;
  onOpenAccount?: () => void;
  onBotChat?: (msg: BotChatMessage) => void;
  getAccountLabel?: () => string;
}

export interface BotSummary {
  id: string;
  name: string;
  cls: string;
  lvl: number;
  zone: number;
  zoneName: string;
  activity: string;
  side: string;
}

export interface GameApi {
  destroy: () => void;
  unlockAudio: () => void;
  toggleAudio: () => boolean;
  setMusicVol: (v: number) => void;
  setSfxVol: (v: number) => void;
  getAudioCfg: () => AudioConfig;
  enterSelect: () => void;
  getSlotsSnapshot: () => (Record<string, unknown> | null)[];
  applyCloudSlots: (slots: (Record<string, unknown> | null)[]) => void;
  setOnlineHooks: (hooks: OnlineHooks) => void;
  getPlayerState: () => PlayerSnapshot;
  setRemotePlayers: (players: RemotePlayerState[]) => void;
  getBotsInZoneCount: (zone: number) => number;
  getTotalBotsCount: () => number;
  getBotsSummary: () => BotSummary[];
  getZoneName: (zone: number) => string;
  showToast: (text: string, color?: string) => void;
}

export function startGame(opts?: StartGameOptions): GameApi;

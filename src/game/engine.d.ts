export interface StartGameOptions {
  startAtLogin?: boolean;
}

export interface AudioConfig {
  on: boolean;
  music: number;
  sfx: number;
}

export interface GameApi {
  destroy: () => void;
  unlockAudio: () => void;
  toggleAudio: () => boolean;
  setMusicVol: (v: number) => void;
  setSfxVol: (v: number) => void;
  getAudioCfg: () => AudioConfig;
  enterSelect: () => void;
}

export function startGame(opts?: StartGameOptions): GameApi;


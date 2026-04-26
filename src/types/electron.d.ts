export interface ElectronAPI {
  selectLibraryFile: () => Promise<string | null>
  loadLibrary: (filePath: string) => Promise<LibraryLoadResult>
  startGame: (config: GameConfig) => Promise<any>
  gameAction: (action: string, payload?: any) => Promise<any>
  endGame: () => Promise<void>
  getServerInfo: () => Promise<{ url: string; port: number } | null>
  getHallOfFame: () => Promise<HallOfFameEntry[]>
  openExternal: (url: string) => Promise<void>
  onGameState: (callback: (state: any) => void) => () => void
  onLibraryAutoLoaded: (callback: (data: any) => void) => () => void
  onGameEnded: (callback: () => void) => () => void
  onDrinkBreak: (callback: (data: any) => void) => () => void
  onTunnelReady: (callback: (url: string) => void) => () => void
}

export interface LibraryLoadResult {
  songs: MatchedSong[]
  total: number
  categories: string[]
  libraryName: string
  errors: string[]
}

export interface MatchedSong {
  id: string
  title: string
  artist: string
  categories: string[]
  filePath: string
}

export interface GameConfig {
  category: string
  cardSize?: number
  numSongs?: number
  winPattern?: string
  wrongMarkPenalty?: boolean
  hintLevel?: string
  teamMode?: boolean
  autoAdvance?: boolean
  theme?: string
}

export interface HallOfFameEntry {
  name: string
  avatar: string
  date: string
  category: string
  winPattern: string
  songNumber: number
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}

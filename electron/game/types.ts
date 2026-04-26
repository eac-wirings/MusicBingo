export interface Song {
  id: string
  title: string
  artist: string
  year?: number
  categories: string[]
  clip_start_ms: number
  title_sung_ms?: number
  clip_end_ms: number
  common_filenames?: string[]
  isrc?: string
  title_in_lyrics?: boolean
  notes?: string
  // Added at runtime after library scan or library file load
  filePath?: string
}

export interface MatchedSong extends Song {
  filePath: string
}

// library.json schema types
export interface LibraryFile {
  name?: string
  version?: number
  categories: Record<string, LibraryCategory>
}

export interface LibraryCategory {
  folder: string
  songs: LibrarySong[]
}

export interface LibrarySong {
  id: string
  title: string
  artist: string
  year?: number
  filename: string
  clip_start_ms: number
  clip_end_ms: number
  title_sung_ms?: number
}

export interface Player {
  id: string
  name: string
  avatar: string // emoji avatar
  card: BingoCard
  marks: Set<string> // song IDs that have been marked
  connected: boolean
  joinedAt: number
}

export interface BingoCard {
  grid: (string | 'FREE')[][] // 5x5 array of song IDs or 'FREE'
  size: number
}

export type WinPattern = 'single_line' | 'double_line' | 'four_corners' | 't_shape' | 'x_shape' | 'postage_stamp' | 'blackout'

export type HintLevel = 'none' | 'decade' | 'category' | 'both'

export interface GameConfig {
  category: string
  cardSize: number // 3, 4, or 5
  numSongs: number
  markWindowSeconds: number
  winPattern: WinPattern
  wrongMarkPenalty: boolean
  hintLevel: HintLevel
  teamMode: boolean
  autoAdvance: boolean
  theme: string
}

export type GameStatus = 'lobby' | 'playing' | 'revealing' | 'between_songs' | 'pending_verification' | 'game_over'

export interface GameState {
  status: GameStatus
  gameId: string
  config: GameConfig
  playlist: MatchedSong[]
  currentSongIndex: number
  currentSong: MatchedSong | null
  revealed: boolean
  players: PlayerPublic[]
  revealedSongIds: string[]
  winner: PlayerPublic | null
  pendingWinnerName: string | null
  leaderboard: LeaderboardEntry[]
}

export interface PlayerPublic {
  id: string
  name: string
  avatar: string
  markCount: number
  connected: boolean
  score: number
}

// Leaderboard entry
export interface LeaderboardEntry {
  id: string
  name: string
  avatar: string
  score: number
  wins: number
  marks: number
}

// Hall of Fame record (persisted to disk)
export interface HallOfFameEntry {
  name: string
  avatar: string
  date: string
  category: string
  winPattern: WinPattern
  songNumber: number
}

// Social feed event
export interface FeedEvent {
  id: string
  text: string
  timestamp: number
}

// WebSocket message types
export type ServerMessage =
  | { type: 'game_state'; state: GameState }
  | { type: 'song_playing'; songIndex: number; totalSongs: number; artist: string; title: string; clipDurationMs: number }
  | { type: 'song_reveal'; songId: string; title: string; artist: string }
  | { type: 'mark_confirmed'; songId: string; success: boolean; reason?: string }
  | { type: 'player_joined'; name: string; playerCount: number }
  | { type: 'player_marked'; playerName: string; songTitle: string }
  | { type: 'game_over'; winnerName: string; winnerId: string }
  | { type: 'card_data'; card: BingoCard; songs: { id: string; title: string; artist: string }[] }
  | { type: 'feed_event'; event: FeedEvent }
  | { type: 'reveal_stat'; songTitle: string; playersWithSong: number; playerCount: number; playersMarked: number }
  | { type: 'pending_win'; playerName: string }
  | { type: 'near_miss'; playerNames: string[] }
  | { type: 'streak'; playerName: string; count: number }
  | { type: 'skip_alert'; voteCount: number; playerCount: number }
  | { type: 'hint'; decade: string | null; category: string | null }
  | { type: 'artwork'; songId: string; dataUrl: string | null }
  | { type: 'penalty'; songId: string; removedSongId: string }
  | { type: 'available_avatars'; avatars: string[] }
  | { type: 'auto_reveal' }
  | { type: 'auto_next' }
  | { type: 'waiting'; message: string }
  | { type: 'wrong_answer'; playerName: string; playerAvatar: string }
  | { type: 'drink_break'; playerName: string; playerAvatar: string; action: string }

export type ClientMessage =
  | { type: 'join'; name: string }
  | { type: 'join_team'; teamName: string; name: string }
  | { type: 'mark_square'; songId: string }
  | { type: 'skip_vote'; vote: boolean }
  | { type: 'ping' }

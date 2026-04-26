import { EventEmitter } from 'node:events'
import { v4 as uuid } from 'uuid'
import { generateCard, generateUniqueCards } from './cards'
import { checkWinPattern, marksToWin } from './patterns'
import type {
  MatchedSong, Player, GameConfig, GameState, GameStatus, PlayerPublic, FeedEvent, LeaderboardEntry
} from './types'

const AVATARS = [
  '\u{1F981}', '\u{1F3B8}', '\u{1F525}', '\u{2B50}', '\u{1F3B5}', '\u{1F3A4}', '\u{1F3B6}', '\u{1F3B9}',
  '\u{1F680}', '\u{1F308}', '\u{26A1}', '\u{1F3AF}', '\u{1F48E}', '\u{1F451}', '\u{1F3C6}', '\u{1F369}',
  '\u{1F335}', '\u{1F40D}', '\u{1F987}', '\u{1F43B}', '\u{1F98A}', '\u{1F427}', '\u{1F99C}', '\u{1F984}',
  '\u{1F996}', '\u{1F419}', '\u{1F40B}', '\u{1F98B}', '\u{1F33B}', '\u{1F30E}',
]

export class GameEngine extends EventEmitter {
  private gameId: string
  private config: GameConfig
  private playlist: MatchedSong[]
  private players: Map<string, Player> = new Map()
  private status: GameStatus = 'lobby'
  private currentSongIndex: number = -1
  private revealed: boolean = false
  private revealedSongIds: string[] = []
  private winner: Player | null = null
  private pendingWinner: Player | null = null
  private feedCounter: number = 0

  // Streak tracking: playerId -> consecutive mark count
  private streaks: Map<string, number> = new Map()
  // Track who marked during the current song reveal
  private markedThisRound: Set<string> = new Set()

  // Skip voting
  private skipVotes: Set<string> = new Set()

  // Team mode: teamName -> playerId[] (first member is the card owner)
  private teams: Map<string, string[]> = new Map()

  // Avatars: track which are taken
  private takenAvatars: Set<string> = new Set()

  // Leaderboard: session-level scores
  private scores: Map<string, { score: number; wins: number; marks: number }> = new Map()

  // Auto-advance timer
  private autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null
  private paused: boolean = false
  private pausedAt: number = 0
  private timerRemaining: number = 0

  // Pre-generated unique card pool
  private cardPool: import('./types').BingoCard[] = []
  private cardPoolIndex: number = 0

  private static readonly MAX_PLAYLIST_SONGS = 48

  constructor(config: GameConfig, songs: MatchedSong[]) {
    super()
    this.gameId = uuid().slice(0, 8)
    this.config = config
    // Cap playlist at 48 songs
    const limit = Math.min(songs.length, GameEngine.MAX_PLAYLIST_SONGS)
    this.playlist = this.shuffle(songs).slice(0, limit)
    this.generateCardPool()
    console.log(`Game ${this.gameId} created with ${this.playlist.length} songs, ${this.cardPool.length} unique cards, pattern: ${config.winPattern}`)
  }

  private generateCardPool(): void {
    // Pre-generate a pool of unique cards (enough for a large crowd)
    const poolSize = Math.min(100, this.getMaxUniqueCards())
    this.cardPool = generateUniqueCards(this.playlist, poolSize, this.config.cardSize)
    this.cardPoolIndex = 0
  }

  private getMaxUniqueCards(): number {
    // Rough upper bound on unique cards possible from playlist
    // With 48 songs choosing 24, this is C(48,24) — effectively unlimited
    return 100
  }

  private takeCard(): import('./types').BingoCard {
    if (this.cardPoolIndex < this.cardPool.length) {
      return this.cardPool[this.cardPoolIndex++]
    }
    // Pool exhausted — generate one more unique card
    const card = generateCard(this.playlist, this.config.cardSize)
    return card
  }

  private shuffle<T>(array: T[]): T[] {
    const arr = [...array]
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr
  }

  private emitFeed(text: string): void {
    const event: FeedEvent = {
      id: `feed-${++this.feedCounter}`,
      text,
      timestamp: Date.now(),
    }
    this.emit('feed_event', event)
  }

  getAvailableAvatars(): string[] {
    return AVATARS.filter(a => !this.takenAvatars.has(a))
  }

  addPlayer(name: string, avatar?: string): Player {
    const id = uuid().slice(0, 8)
    const card = this.takeCard()

    // Assign avatar: use requested if available, otherwise pick random available
    let assignedAvatar = '\u{1F3B5}' // fallback
    if (avatar && !this.takenAvatars.has(avatar)) {
      assignedAvatar = avatar
    } else {
      const available = this.getAvailableAvatars()
      if (available.length > 0) {
        assignedAvatar = available[Math.floor(Math.random() * available.length)]
      }
    }
    this.takenAvatars.add(assignedAvatar)

    const player: Player = {
      id,
      name,
      avatar: assignedAvatar,
      card,
      marks: new Set(),
      connected: true,
      joinedAt: Date.now(),
    }
    this.players.set(id, player)
    this.streaks.set(id, 0)
    this.scores.set(id, { score: 0, wins: 0, marks: 0 })

    this.emit('player_joined', {
      name: player.name,
      playerCount: this.players.size,
    })
    this.emitFeed(`${player.avatar} ${player.name} joined the game`)
    this.emitStateUpdate()

    return player
  }

  joinTeam(teamName: string, playerName: string, avatar?: string): Player {
    // Check if team already exists
    const existingTeam = this.teams.get(teamName)
    if (existingTeam && existingTeam.length > 0) {
      // Add to existing team — share the first member's card
      const ownerId = existingTeam[0]
      const owner = this.players.get(ownerId)!
      const id = uuid().slice(0, 8)

      // Assign avatar
      let assignedAvatar = '\u{1F3B5}'
      if (avatar && !this.takenAvatars.has(avatar)) {
        assignedAvatar = avatar
      } else {
        const available = this.getAvailableAvatars()
        if (available.length > 0) {
          assignedAvatar = available[Math.floor(Math.random() * available.length)]
        }
      }
      this.takenAvatars.add(assignedAvatar)

      const player: Player = {
        id,
        name: playerName,
        avatar: assignedAvatar,
        card: owner.card, // shared card reference
        marks: owner.marks, // shared marks reference
        connected: true,
        joinedAt: Date.now(),
      }
      this.players.set(id, player)
      this.scores.set(id, { score: 0, wins: 0, marks: 0 })
      existingTeam.push(id)

      this.emit('player_joined', { name: playerName, playerCount: this.players.size })
      this.emitFeed(`${assignedAvatar} ${playerName} joined team ${teamName}`)
      this.emitStateUpdate()
      return player
    } else {
      // Create new team — first member gets a fresh card
      const player = this.addPlayer(playerName, avatar)
      this.teams.set(teamName, [player.id])
      return player
    }
  }

  removePlayer(playerId: string): void {
    const player = this.players.get(playerId)
    if (player) {
      player.connected = false
      this.emitStateUpdate()
    }
  }

  reconnectPlayer(playerId: string): void {
    const player = this.players.get(playerId)
    if (player) {
      player.connected = true
      this.emitStateUpdate()
    }
  }

  start(): void {
    if (this.status !== 'lobby') return
    if (this.players.size === 0) return

    this.currentSongIndex = -1
    this.revealedSongIds = []
    this.winner = null
    this.pendingWinner = null
    this.streaks.clear()
    for (const id of this.players.keys()) this.streaks.set(id, 0)
    this.advanceToNextSong()
  }

  advanceToNextSong(): void {
    // Process streaks: players who had the song on their card but didn't mark lose their streak
    this.processStreakBreaks()

    this.currentSongIndex++
    this.skipVotes.clear()
    this.markedThisRound.clear()

    if (this.currentSongIndex >= this.playlist.length) {
      this.status = 'game_over'
      this.emitStateUpdate()
      return
    }

    this.status = 'playing'
    this.revealed = false

    const song = this.playlist[this.currentSongIndex]
    this.emit('song_playing', {
      songIndex: this.currentSongIndex,
      totalSongs: this.playlist.length,
      song,
    })

    // Auto-advance: reveal 2s before clip ends so answer shows while music still plays
    if (this.config.autoAdvance) {
      if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
      const clipDurationMs = (song.clip_end_ms || 30000) - (song.clip_start_ms || 0)
      const revealAt = Math.max(clipDurationMs - 2000, 5000)
      this.autoAdvanceTimer = setTimeout(() => {
        if (this.status === 'playing' && !this.revealed) {
          this.emit('auto_reveal')
          this.revealCurrentSong()
        }
      }, revealAt)
    }

    // Send hint if enabled
    if (this.config.hintLevel !== 'none') {
      const hint: { decade: string | null; category: string | null } = { decade: null, category: null }
      if ((this.config.hintLevel === 'decade' || this.config.hintLevel === 'both') && song.year) {
        const decade = Math.floor(song.year / 10) * 10
        hint.decade = `${decade}s`
      }
      if (this.config.hintLevel === 'category' || this.config.hintLevel === 'both') {
        hint.category = this.config.category
      }
      this.emit('hint', hint)
    }

    this.emitStateUpdate()
  }

  private processStreakBreaks(): void {
    if (this.currentSongIndex < 0) return
    const song = this.playlist[this.currentSongIndex]

    for (const [playerId, player] of this.players) {
      // Only break streak if song was on their card and they didn't mark it
      const onCard = player.card.grid.flat().includes(song.id)
      if (onCard && !this.markedThisRound.has(playerId)) {
        const prevStreak = this.streaks.get(playerId) || 0
        if (prevStreak > 0) {
          this.streaks.set(playerId, 0)
        }
      }
    }
  }

  revealCurrentSong(): void {
    if (this.status !== 'playing') return

    const song = this.playlist[this.currentSongIndex]
    this.revealed = true
    this.revealedSongIds.push(song.id)
    this.status = 'revealing'

    this.emit('song_reveal', {
      songId: song.id,
      title: song.title,
      artist: song.artist,
    })

    // Calculate how many players have this song on their card
    let playersWithSong = 0
    let playersMarked = 0
    for (const player of this.players.values()) {
      const onCard = player.card.grid.flat().includes(song.id)
      if (onCard) {
        playersWithSong++
        if (player.marks.has(song.id)) playersMarked++
      }
    }

    this.emit('reveal_stat', {
      songTitle: song.title,
      playersWithSong,
      playerCount: this.players.size,
      playersMarked,
    })

    this.emitFeed(`${song.artist} — ${song.title}`)

    // Auto-advance: 2s reveal (matches remaining audio), then next song immediately
    if (this.config.autoAdvance) {
      if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
      this.autoAdvanceTimer = setTimeout(() => {
        if (this.status === 'revealing') {
          this.emit('auto_next')
          this.advanceToNextSong()
        }
      }, 2000)
    }

    this.emitStateUpdate()
  }

  markSquare(playerId: string, songId: string): { success: boolean; reason?: string } {
    const player = this.players.get(playerId)
    if (!player) return { success: false, reason: 'Player not found' }
    if (this.status !== 'revealing' && this.status !== 'playing' && this.status !== 'pending_verification') {
      return { success: false, reason: 'Not in marking phase' }
    }

    // Check if song is on the player's card
    const onCard = player.card.grid.flat().includes(songId)
    if (!onCard) return { success: false, reason: 'Song not on your card' }

    // Check if already marked
    if (player.marks.has(songId)) return { success: false, reason: 'Already marked' }

    // Allow marking the current song (playing or revealed) + all previously revealed songs
    const currentSong = this.currentSongIndex >= 0 ? this.playlist[this.currentSongIndex] : null
    const isCurrentSong = currentSong && currentSong.id === songId
    const isRevealed = this.revealedSongIds.includes(songId)

    // Block wrong marks: song is not the current song and hasn't been revealed
    if (!isCurrentSong && !isRevealed) {
      const wrongMessages = [
        'Nice try! 😂',
        'Not that one! 🙈',
        'Nope! 🎵',
        'Swing and a miss! ⚾',
        'Wrong song! 🤦',
        'Wishful thinking! 💭',
        'Not yet! 👀',
        'Patience! 😅',
      ]
      const msg = wrongMessages[Math.floor(Math.random() * wrongMessages.length)]
      this.emit('wrong_answer', { playerId, playerName: player.name, playerAvatar: player.avatar })
      this.emitFeed(`${player.avatar} ${player.name} guessed wrong! ${msg}`)

      // Optional penalty: also remove a previous mark
      if (this.config.wrongMarkPenalty) {
        const markedArray = Array.from(player.marks)
        if (markedArray.length > 0) {
          const randomIdx = Math.floor(Math.random() * markedArray.length)
          const removedSongId = markedArray[randomIdx]
          player.marks.delete(removedSongId)
          this.emit('penalty', { playerId, songId, removedSongId })
          this.emitFeed(`${player.avatar} ${player.name} lost a mark! 💀`)
          this.emitStateUpdate()
        }
      }

      return { success: false, reason: msg }
    }

    // Mark it
    player.marks.add(songId)
    this.markedThisRound.add(playerId)

    // Scoring: +1 for mark, +2 bonus for first-to-mark this round
    const playerScore = this.scores.get(playerId)
    if (playerScore) {
      playerScore.marks++
      playerScore.score += 1
      if (this.markedThisRound.size === 1) {
        // First player to mark this round
        playerScore.score += 2
      }
    }

    const song = this.playlist.find(s => s.id === songId)
    this.emit('player_marked', {
      playerName: player.name,
      songTitle: song?.title || songId,
    })
    this.emitFeed(`${player.avatar} ${player.name} marked ${song?.title || songId}`)

    // Update streak
    const prevStreak = this.streaks.get(playerId) || 0
    const newStreak = prevStreak + 1
    this.streaks.set(playerId, newStreak)
    if (newStreak >= 3) {
      this.emit('streak', { playerName: player.name, count: newStreak })
      this.emitFeed(`${player.avatar} ${player.name} is on a ${newStreak}-song streak!`)
    }

    // Check for win
    const winResult = checkWinPattern(this.config.winPattern, player.card, player.marks)
    if (winResult) {
      this.pendingWinner = player
      this.status = 'pending_verification'
      this.emit('pending_win', {
        playerName: player.name,
        playerId: player.id,
      })
      this.emitFeed(`${player.avatar} ${player.name} called BINGO!`)
      this.emitStateUpdate()
      return { success: true }
    }

    // Check for near-miss on all players
    this.checkNearMisses()

    this.emitStateUpdate()
    return { success: true }
  }

  private checkNearMisses(): void {
    const nearMissPlayers: string[] = []
    for (const player of this.players.values()) {
      const remaining = marksToWin(this.config.winPattern, player.card, player.marks)
      if (remaining === 1) {
        nearMissPlayers.push(player.name)
      }
    }
    if (nearMissPlayers.length > 0) {
      this.emit('near_miss', { playerNames: nearMissPlayers })
      if (nearMissPlayers.length === 1) {
        this.emitFeed(`${nearMissPlayers[0]} needs ONE MORE!`)
      } else {
        this.emitFeed(`${nearMissPlayers.join(' and ')} each need ONE MORE!`)
      }
    }
  }

  unmarkSquare(playerId: string, songId: string): { success: boolean } {
    const player = this.players.get(playerId)
    if (!player) return { success: false }
    player.marks.delete(songId)
    this.emitStateUpdate()
    return { success: true }
  }

  // Skip voting
  addSkipVote(playerId: string): void {
    this.skipVotes.add(playerId)
    const activePlayerCount = Array.from(this.players.values()).filter(p => p.connected).length
    const voteCount = this.skipVotes.size
    const threshold = Math.ceil(activePlayerCount * 0.5)

    if (voteCount >= threshold) {
      this.emit('skip_alert', { voteCount, playerCount: activePlayerCount })
    }
  }

  removeSkipVote(playerId: string): void {
    this.skipVotes.delete(playerId)
  }

  getSkipVoteCount(): number {
    return this.skipVotes.size
  }

  confirmWin(): void {
    if (this.status !== 'pending_verification' || !this.pendingWinner) return

    this.winner = this.pendingWinner
    this.status = 'game_over'

    // Win scoring: +10 points
    const winnerScore = this.scores.get(this.winner.id)
    if (winnerScore) {
      winnerScore.score += 10
      winnerScore.wins++
    }

    // Clear auto-advance timer
    if (this.autoAdvanceTimer) {
      clearTimeout(this.autoAdvanceTimer)
      this.autoAdvanceTimer = null
    }

    this.emit('game_over', {
      winnerName: this.winner.name,
      winnerId: this.winner.id,
    })
    this.emitFeed(`${this.winner.avatar} ${this.winner.name} wins!`)
    this.pendingWinner = null
    this.emitStateUpdate()
  }

  denyWin(): void {
    if (this.status !== 'pending_verification') return

    const name = this.pendingWinner?.name || 'Player'
    this.pendingWinner = null
    this.status = 'revealing'
    this.emitFeed(`${name}'s bingo was not confirmed`)
    this.emitStateUpdate()
  }

  private checkForWin(player: Player): boolean {
    return checkWinPattern(this.config.winPattern, player.card, player.marks)
  }

  getState(): GameState {
    const currentSong = this.currentSongIndex >= 0 && this.currentSongIndex < this.playlist.length
      ? this.playlist[this.currentSongIndex]
      : null

    return {
      status: this.status,
      gameId: this.gameId,
      config: this.config,
      playlist: this.playlist,
      currentSongIndex: this.currentSongIndex,
      currentSong: this.revealed ? currentSong : null,
      revealed: this.revealed,
      players: this.getPlayersPublic(),
      revealedSongIds: this.revealedSongIds,
      winner: this.winner ? {
        id: this.winner.id,
        name: this.winner.name,
        avatar: this.winner.avatar,
        markCount: this.winner.marks.size,
        connected: this.winner.connected,
        score: this.scores.get(this.winner.id)?.score || 0,
      } : null,
      pendingWinnerName: this.pendingWinner?.name || null,
      leaderboard: this.getLeaderboard(),
    }
  }

  getPlayer(playerId: string): Player | undefined {
    return this.players.get(playerId)
  }

  getPlayersPublic(): PlayerPublic[] {
    return Array.from(this.players.values()).map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      markCount: p.marks.size,
      connected: p.connected,
      score: this.scores.get(p.id)?.score || 0,
    }))
  }

  getLeaderboard(): LeaderboardEntry[] {
    return Array.from(this.players.values())
      .map(p => {
        const s = this.scores.get(p.id) || { score: 0, wins: 0, marks: 0 }
        return {
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          score: s.score,
          wins: s.wins,
          marks: s.marks,
        }
      })
      .sort((a, b) => b.score - a.score)
  }

  getPlaylist(): MatchedSong[] {
    return this.playlist
  }

  getSongLookup(): Map<string, { title: string; artist: string }> {
    const lookup = new Map<string, { title: string; artist: string }>()
    for (const song of this.playlist) {
      lookup.set(song.id, { title: song.title, artist: song.artist })
    }
    return lookup
  }

  resetForNewRound(): void {
    this.status = 'lobby'
    this.currentSongIndex = -1
    this.revealed = false
    this.revealedSongIds = []
    this.winner = null
    this.pendingWinner = null
    this.streaks.clear()
    this.skipVotes.clear()
    this.markedThisRound.clear()
    // Re-shuffle playlist and regenerate card pool
    this.playlist = this.shuffle(this.playlist)
    this.generateCardPool()
    // Reset player marks and assign new unique cards
    for (const player of this.players.values()) {
      player.marks = new Set()
      player.card = this.takeCard()
      this.streaks.set(player.id, 0)
    }
    // Re-share cards for team members
    for (const memberIds of this.teams.values()) {
      if (memberIds.length > 1) {
        const owner = this.players.get(memberIds[0])
        if (owner) {
          for (let i = 1; i < memberIds.length; i++) {
            const member = this.players.get(memberIds[i])
            if (member) {
              member.card = owner.card
              member.marks = owner.marks
            }
          }
        }
      }
    }
    this.emitStateUpdate()
  }

  pause(): void {
    if (this.paused) return
    this.paused = true
    this.pausedAt = Date.now()
    // Clear the auto-advance timer but remember how much time was left
    if (this.autoAdvanceTimer) {
      clearTimeout(this.autoAdvanceTimer)
      this.autoAdvanceTimer = null
    }
    console.log('Game paused')
  }

  resume(): void {
    if (!this.paused) return
    this.paused = false
    console.log('Game resumed')

    // Re-setup auto-advance timer for the current song (fresh timer)
    if (this.config.autoAdvance && this.currentSongIndex >= 0 && this.currentSongIndex < this.playlist.length) {
      const song = this.playlist[this.currentSongIndex]
      const clipDurationMs = (song.clip_end_ms || 30000) - (song.clip_start_ms || 0)

      if (this.status === 'playing' && !this.revealed) {
        // Song will replay from start — schedule reveal at clipDuration - 2s
        const revealAt = Math.max(clipDurationMs - 2000, 5000)
        if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
        this.autoAdvanceTimer = setTimeout(() => {
          if (this.status === 'playing' && !this.revealed) {
            this.emit('auto_reveal')
            this.revealCurrentSong()
          }
        }, revealAt)
      } else if (this.status === 'revealing') {
        // Was in reveal state — schedule next song in 2s
        if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
        this.autoAdvanceTimer = setTimeout(() => {
          if (this.status === 'revealing') {
            this.emit('auto_next')
            this.advanceToNextSong()
          }
        }, 2000)
      }

      // Re-emit song_playing so the renderer picks up and plays audio
      this.emit('song_playing', {
        songIndex: this.currentSongIndex,
        totalSongs: this.playlist.length,
        song,
      })
    }

    this.emitStateUpdate()
  }

  clearTimers(): void {
    if (this.autoAdvanceTimer) {
      clearTimeout(this.autoAdvanceTimer)
      this.autoAdvanceTimer = null
    }
  }

  private emitStateUpdate(): void {
    this.emit('state_update', this.getState())
  }
}

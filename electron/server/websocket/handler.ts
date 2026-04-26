import { WebSocketServer, WebSocket } from 'ws'
import type { Server } from 'node:http'
import type { GameEngine } from '../../game/engine'
import type { ClientMessage, ServerMessage } from '../../game/types'

interface ConnectedClient {
  ws: WebSocket
  playerId: string | null
}

export class WebSocketHandler {
  private wss: WebSocketServer
  private clients: Set<ConnectedClient> = new Set()
  private engine: GameEngine | null = null

  constructor(server: Server) {
    this.wss = new WebSocketServer({ server })

    this.wss.on('connection', (ws, req) => {
      const url = new URL(req.url || '', 'http://localhost')
      const playerId = url.searchParams.get('playerId')

      const client: ConnectedClient = { ws, playerId }
      this.clients.add(client)

      console.log(`WebSocket client connected (playerId: ${playerId})`)

      if (playerId && this.engine) {
        this.engine.reconnectPlayer(playerId)
        // Send current game state and card data
        this.sendToClient(client, { type: 'game_state', state: this.engine.getState() })

        const player = this.engine.getPlayer(playerId)
        if (player) {
          const songLookup = this.engine.getSongLookup()
          const songs = player.card.grid.flat()
            .filter(id => id !== 'FREE')
            .map(id => {
              const info = songLookup.get(id)
              return { id, title: info?.title || '', artist: info?.artist || '' }
            })
          this.sendToClient(client, {
            type: 'card_data',
            card: player.card,
            songs,
          })
        }
      }

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString()) as ClientMessage
          this.handleMessage(client, msg)
        } catch (err) {
          console.error('Invalid WebSocket message:', err)
        }
      })

      ws.on('close', () => {
        this.clients.delete(client)
        if (client.playerId && this.engine) {
          this.engine.removePlayer(client.playerId)
        }
        console.log(`WebSocket client disconnected (playerId: ${client.playerId})`)
      })

      ws.on('pong', () => {
        // Client is alive
      })
    })

    // Heartbeat
    setInterval(() => {
      for (const client of this.clients) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping()
        }
      }
    }, 30000)
  }

  setEngine(engine: GameEngine | null): void {
    this.engine = engine
    if (!engine) return

    // Broadcast initial state to any already-connected clients (e.g. projection)
    this.broadcast({ type: 'game_state', state: engine.getState() })

    engine.on('state_update', (state) => {
      this.broadcast({ type: 'game_state', state })
    })

    engine.on('song_playing', ({ songIndex, totalSongs, song }) => {
      const clipDurationMs = (song.clip_end_ms || 30000) - (song.clip_start_ms || 0)
      this.broadcast({ type: 'song_playing', songIndex, totalSongs, artist: song.artist, title: song.title, clipDurationMs })
    })

    engine.on('song_reveal', ({ songId, title, artist }) => {
      this.broadcast({ type: 'song_reveal', songId, title, artist })
    })

    engine.on('player_joined', ({ name, playerCount }) => {
      this.broadcast({ type: 'player_joined', name, playerCount })
    })

    engine.on('player_marked', ({ playerName, songTitle }) => {
      this.broadcast({ type: 'player_marked', playerName, songTitle })
    })

    engine.on('game_over', ({ winnerName, winnerId }) => {
      this.broadcast({ type: 'game_over', winnerName, winnerId })
    })

    engine.on('feed_event', (event) => {
      this.broadcast({ type: 'feed_event', event })
    })

    engine.on('reveal_stat', ({ songTitle, playersWithSong, playerCount, playersMarked }) => {
      this.broadcast({ type: 'reveal_stat', songTitle, playersWithSong, playerCount, playersMarked })
    })

    engine.on('pending_win', ({ playerName }) => {
      this.broadcast({ type: 'pending_win', playerName })
    })

    engine.on('near_miss', ({ playerNames }) => {
      this.broadcast({ type: 'near_miss', playerNames })
    })

    engine.on('streak', ({ playerName, count }) => {
      this.broadcast({ type: 'streak', playerName, count })
    })

    engine.on('skip_alert', ({ voteCount, playerCount }) => {
      this.broadcast({ type: 'skip_alert', voteCount, playerCount })
    })

    engine.on('hint', ({ decade, category }) => {
      this.broadcast({ type: 'hint', decade, category })
    })

    engine.on('auto_reveal', () => {
      this.broadcast({ type: 'auto_reveal' })
    })

    engine.on('auto_next', () => {
      this.broadcast({ type: 'auto_next' })
    })

    engine.on('wrong_answer', ({ playerId, playerName, playerAvatar }) => {
      this.broadcast({ type: 'wrong_answer', playerName, playerAvatar })
    })

    engine.on('penalty', ({ playerId, songId, removedSongId }) => {
      // Send penalty only to the affected player
      for (const client of this.clients) {
        if (client.playerId === playerId) {
          this.sendToClient(client, { type: 'penalty', songId, removedSongId })
        }
      }
    })
  }

  private handleMessage(client: ConnectedClient, msg: ClientMessage): void {
    if (!this.engine) return

    switch (msg.type) {
      case 'mark_square': {
        if (!client.playerId) return
        const result = this.engine.markSquare(client.playerId, msg.songId)
        this.sendToClient(client, {
          type: 'mark_confirmed',
          songId: msg.songId,
          success: result.success,
          reason: result.reason,
        })
        break
      }
      case 'skip_vote': {
        if (!client.playerId) return
        if (msg.vote) {
          this.engine.addSkipVote(client.playerId)
        } else {
          this.engine.removeSkipVote(client.playerId)
        }
        break
      }
      case 'ping':
        // No-op, connection stays alive
        break
    }
  }

  private sendToClient(client: ConnectedClient, msg: ServerMessage): void {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify(msg))
    }
  }

  broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg)
    for (const client of this.clients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(data)
      }
    }
  }

  close(): void {
    this.wss.close()
  }
}

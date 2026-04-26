import { Router } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { GameEngine } from '../../game/engine'
import type { MatchedSong } from '../../game/types'
import { loadHallOfFame, saveHallOfFameEntry } from '../../game/hallOfFame'
import { getLocalIP, getWebSocketHandler, notifyDrinkBreak, getPublicUrl } from '../index'
import { getMatchedSongs, getLibraryInfo, isLibraryLoaded } from '../libraryStore'

const PORT = 3939

export function createApiRouter(
  getEngine: () => GameEngine | null,
  setEngine: (engine: GameEngine | null) => void
): Router {
  const router = Router()

  // ---- General endpoints ----

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  router.get('/server-info', (_req, res) => {
    const pub = getPublicUrl()
    const ip = getLocalIP()
    const localUrl = `http://${ip}:${PORT}`
    res.json({
      url: pub || localUrl,
      localUrl,
      publicUrl: pub,
      ip,
      port: PORT,
    })
  })

  router.get('/game', (_req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }
    const state = engine.getState()
    res.json({
      status: state.status,
      gameId: state.gameId,
      playerCount: state.players.length,
      currentSongIndex: state.currentSongIndex,
      totalSongs: state.playlist.length,
      revealed: state.revealed,
      currentSong: state.currentSong
        ? { id: state.currentSong.id, title: state.currentSong.title, artist: state.currentSong.artist }
        : null,
    })
  })

  // ---- Library endpoints ----

  router.get('/library', (_req, res) => {
    if (!isLibraryLoaded()) {
      res.status(404).json({ error: 'Library not loaded yet' })
      return
    }
    const info = getLibraryInfo()!
    const songs = getMatchedSongs()
    // Build category details with song counts
    const categoryDetails = info.categories.map(cat => ({
      name: cat,
      songCount: songs.filter(s => s.categories.includes(cat)).length,
    }))
    res.json({
      name: info.name,
      categories: categoryDetails,
      totalSongs: songs.length,
      errors: info.errors,
    })
  })

  // ---- Host control endpoints ----

  router.post('/host/start-game', (req, res) => {
    if (!isLibraryLoaded()) {
      res.status(400).json({ error: 'Library not loaded' })
      return
    }
    const config = req.body
    if (!config.category) {
      res.status(400).json({ error: 'Category is required' })
      return
    }

    const allSongs = getMatchedSongs()
    const songsForCategory = allSongs.filter(s => s.categories.includes(config.category))
    if (songsForCategory.length === 0) {
      res.status(400).json({ error: 'No songs found for category' })
      return
    }

    const engine = new GameEngine(
      {
        category: config.category,
        numSongs: config.numSongs || Math.min(songsForCategory.length, 48),
        cardSize: config.cardSize || 5,
        markWindowSeconds: 8,
        winPattern: config.winPattern || 'single_line',
        wrongMarkPenalty: config.wrongMarkPenalty || false,
        hintLevel: config.hintLevel || 'none',
        teamMode: config.teamMode || false,
        autoAdvance: config.autoAdvance !== false, // default true
        theme: config.theme || 'default',
      },
      songsForCategory,
    )

    // Save to hall of fame on confirmed win
    engine.on('game_over', ({ winnerName, winnerId }: { winnerName: string; winnerId: string }) => {
      const player = engine.getPlayer(winnerId)
      if (player) {
        const state = engine.getState()
        saveHallOfFameEntry({
          name: winnerName,
          avatar: player.avatar,
          date: new Date().toISOString(),
          category: config.category,
          winPattern: config.winPattern || 'single_line',
          songNumber: state.currentSongIndex + 1,
        })
      }
    })

    setEngine(engine)
    res.json(engine.getState())
  })

  router.post('/host/game-action', (req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }

    const { action } = req.body
    switch (action) {
      case 'start':
        engine.start()
        break
      case 'next-song':
        engine.advanceToNextSong()
        break
      case 'reveal':
        engine.revealCurrentSong()
        break
      case 'confirm-win':
        engine.confirmWin()
        break
      case 'deny-win':
        engine.denyWin()
        break
      case 'new-round':
        engine.resetForNewRound()
        break
      case 'pause':
        engine.pause()
        break
      case 'resume':
        engine.resume()
        break
      default:
        res.status(400).json({ error: 'Unknown action' })
        return
    }
    res.json(engine.getState())
  })

  router.post('/host/drink-break', (_req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }

    const players = engine.getPlayersPublic()
    if (players.length === 0) {
      res.status(400).json({ error: 'No players' })
      return
    }

    // Pause the engine so auto-advance stops
    engine.pause()

    const chosen = players[Math.floor(Math.random() * players.length)]
    const actions = [
      'Go take the drink!',
      'Tell another player to take the drink!',
    ]
    const action = actions[Math.floor(Math.random() * actions.length)]

    // Broadcast drink break to all clients
    const wsHandler = getWebSocketHandler()
    if (wsHandler) {
      wsHandler.broadcast({
        type: 'drink_break',
        playerName: chosen.name,
        playerAvatar: chosen.avatar,
        action,
      })
    }

    const drinkData = { playerName: chosen.name, playerAvatar: chosen.avatar, action }

    // Notify Electron renderer to stop music and play drink.mp3
    notifyDrinkBreak(drinkData)

    res.json(drinkData)
  })

  router.post('/host/end-game', (_req, res) => {
    // Clear timers before destroying the engine
    const engine = getEngine()
    if (engine) {
      engine.clearTimers()
    }
    const wsHandler = getWebSocketHandler()
    if (wsHandler) {
      wsHandler.broadcast({ type: 'waiting', message: 'Setting up next game...' })
    }
    setEngine(null)
    res.json({ ok: true })
  })

  router.get('/host/game-state', (_req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }
    res.json(engine.getState())
  })

  // ---- Player endpoints ----

  router.post('/join', (req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }

    const { name, avatar } = req.body
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      res.status(400).json({ error: 'Name is required' })
      return
    }

    const player = engine.addPlayer(name.trim(), avatar)
    const songLookup = engine.getSongLookup()
    const songs = player.card.grid.flat()
      .filter(id => id !== 'FREE')
      .map(id => {
        const info = songLookup.get(id)
        return { id, title: info?.title || '', artist: info?.artist || '' }
      })

    res.json({
      playerId: player.id,
      avatar: player.avatar,
      card: player.card,
      songs,
    })
  })

  router.get('/qr', async (req, res) => {
    const data = req.query.data as string
    if (!data) {
      res.status(400).json({ error: 'data parameter required' })
      return
    }
    try {
      const QRCode = await import('qrcode')
      const buffer = await QRCode.toBuffer(data, {
        width: 350,
        margin: 2,
        color: { dark: '#f5a623', light: '#0d0d1a' },
      })
      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' })
      res.send(buffer)
    } catch (err) {
      res.status(500).json({ error: 'Failed to generate QR code' })
    }
  })

  router.get('/hall-of-fame', (_req, res) => {
    res.json(loadHallOfFame())
  })

  router.get('/avatars', (_req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }
    res.json({ avatars: engine.getAvailableAvatars() })
  })

  router.get('/audio/:songId', (req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }

    const song = engine.getPlaylist().find(s => s.id === req.params.songId)
    if (!song || !song.filePath) {
      res.status(404).json({ error: 'Song not found' })
      return
    }

    const filePath = song.filePath
    const stat = fs.statSync(filePath)
    const ext = path.extname(filePath).toLowerCase()
    const mimeTypes: Record<string, string> = {
      '.mp3': 'audio/mpeg',
      '.m4a': 'audio/mp4',
      '.flac': 'audio/flac',
      '.aac': 'audio/aac',
    }

    res.set({
      'Content-Type': mimeTypes[ext] || 'audio/mpeg',
      'Content-Length': stat.size.toString(),
      'Accept-Ranges': 'bytes',
    })

    const range = req.headers.range
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-')
      const start = parseInt(parts[0], 10)
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1
      const chunkSize = end - start + 1

      res.status(206)
      res.set({
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': chunkSize.toString(),
      })
      fs.createReadStream(filePath, { start, end }).pipe(res)
    } else {
      fs.createReadStream(filePath).pipe(res)
    }
  })

  // Serve static audio files from the music folder (e.g. drink.mp3)
  router.get('/audio-file/:filename', (req, res) => {
    const filename = req.params.filename
    // Look in common locations
    const candidates = [
      path.join(__dirname, '../../music', filename),
      path.join(process.cwd(), 'music', filename),
    ]
    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase()
        const mimeTypes: Record<string, string> = {
          '.mp3': 'audio/mpeg',
          '.m4a': 'audio/mp4',
          '.wav': 'audio/wav',
          '.ogg': 'audio/ogg',
        }
        res.set({ 'Content-Type': mimeTypes[ext] || 'audio/mpeg' })
        fs.createReadStream(filePath).pipe(res)
        return
      }
    }
    res.status(404).json({ error: 'File not found' })
  })

  router.get('/artwork/:songId', async (req, res) => {
    const engine = getEngine()
    if (!engine) {
      res.status(404).json({ error: 'No active game' })
      return
    }

    const song = engine.getPlaylist().find(s => s.id === req.params.songId)
    if (!song || !song.filePath) {
      res.status(404).json({ error: 'Song not found' })
      return
    }

    try {
      const { parseFile } = await import('music-metadata')
      const metadata = await parseFile(song.filePath)
      const picture = metadata.common.picture?.[0]

      if (picture) {
        res.set({
          'Content-Type': picture.format,
          'Content-Length': picture.data.length.toString(),
          'Cache-Control': 'public, max-age=86400',
        })
        res.send(picture.data)
      } else {
        res.status(404).json({ error: 'No artwork found' })
      }
    } catch {
      res.status(500).json({ error: 'Failed to extract artwork' })
    }
  })

  return router
}

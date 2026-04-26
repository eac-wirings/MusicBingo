#!/usr/bin/env tsx
/**
 * Music Bingo — Standalone Server (no Electron needed)
 *
 * Runs on any machine with Node.js: Raspberry Pi, Linux, Mac, Windows
 *
 * Usage:
 *   npm run server
 *   # or
 *   npx tsx standalone.ts [path/to/library.json]
 *
 * Audio playback uses mpv (install it):
 *   Raspberry Pi / Linux:  sudo apt install mpv
 *   Mac:                   brew install mpv
 *   Windows:               winget install mpv
 */

import express from 'express'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { WebSocketServer, WebSocket } from 'ws'
import QRCode from 'qrcode'

import { GameEngine } from './electron/game/engine'
import { loadLibraryFile } from './electron/game/songs'
import { loadHallOfFame, saveHallOfFameEntry } from './electron/game/hallOfFame'
import type { MatchedSong, GameState } from './electron/game/types'

const PORT = 3939

// ---- Network ----
function getLocalIP(): string {
  const interfaces = os.networkInterfaces()
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]!) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address
    }
  }
  return 'localhost'
}

// ---- Audio player ----
let currentAudioProc: ChildProcess | null = null

function findPlayer(): string | null {
  const players = process.platform === 'win32' ? ['mpv', 'ffplay'] : ['mpv', 'ffplay', 'aplay']
  const which = process.platform === 'win32' ? 'where' : 'which'
  for (const p of players) {
    try { if (spawnSync(which, [p], { stdio: 'pipe' }).status === 0) return p } catch {}
  }
  return null
}

const audioPlayer = findPlayer()

function playClip(filePath: string, startMs: number, endMs: number) {
  stopAudio()
  if (!audioPlayer) return

  const startSec = startMs / 1000
  const duration = (endMs - startMs) / 1000

  let args: string[] = []
  if (audioPlayer === 'mpv') {
    args = ['--no-video', `--start=${startSec}`, `--length=${duration}`, filePath]
  } else if (audioPlayer === 'ffplay') {
    args = ['-nodisp', '-autoexit', '-ss', String(startSec), '-t', String(duration), filePath]
  }

  currentAudioProc = spawn(audioPlayer, args, { stdio: 'ignore' })
  currentAudioProc.on('exit', () => { currentAudioProc = null })
  currentAudioProc.on('error', (err) => console.warn('Audio error:', err.message))
}

function stopAudio() {
  if (currentAudioProc) { currentAudioProc.kill(); currentAudioProc = null }
}

// ---- Load library ----
const libPath = process.argv[2] || (() => {
  const candidates = [
    path.join(process.cwd(), 'music/library.json'),
    path.join(__dirname, 'music/library.json'),
  ]
  for (const p of candidates) if (fs.existsSync(p)) return p
  console.error('No library.json found. Usage: npx tsx standalone.ts path/to/library.json')
  process.exit(1)
})()

console.log(`Loading library: ${libPath}`)
const libResult = loadLibraryFile(libPath)
const matchedSongs = libResult.songs
console.log(`Loaded: ${matchedSongs.length} songs, ${libResult.categories.length} categories`)
if (libResult.errors.length > 0) console.warn(`${libResult.errors.length} missing files`)
if (!audioPlayer) console.warn('WARNING: No audio player found! Install mpv: sudo apt install mpv')
else console.log(`Audio player: ${audioPlayer}`)

// ---- State ----
let publicUrl: string | null = null
let gameEngine: GameEngine | null = null
let lastSongIndex = -1

// ---- WebSocket ----
interface Client { ws: WebSocket; playerId: string | null }
const clients = new Set<Client>()

function broadcast(msg: any) {
  const data = JSON.stringify(msg)
  for (const c of clients) if (c.ws.readyState === WebSocket.OPEN) c.ws.send(data)
}

function sendToClient(client: Client, msg: any) {
  if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(msg))
}

function setGameEngine(engine: GameEngine | null) {
  gameEngine = engine
  lastSongIndex = -1
  if (!engine) return

  // Broadcast initial state
  broadcast({ type: 'game_state', state: engine.getState() })

  engine.on('state_update', (state: GameState) => {
    broadcast({ type: 'game_state', state })
    // Auto-play audio when song changes
    if ((state.status === 'playing' || state.status === 'revealing') && state.currentSongIndex !== lastSongIndex) {
      lastSongIndex = state.currentSongIndex
      const song = state.playlist[state.currentSongIndex]
      if (song?.filePath) {
        playClip(song.filePath, song.clip_start_ms, song.clip_end_ms)
      }
    }
    if (state.status === 'game_over') stopAudio()
  })

  engine.on('song_playing', ({ songIndex, totalSongs, song }: any) => {
    const clipDurationMs = (song.clip_end_ms || 30000) - (song.clip_start_ms || 0)
    broadcast({ type: 'song_playing', songIndex, totalSongs, artist: song.artist, title: song.title, clipDurationMs })
  })

  engine.on('song_reveal', ({ songId, title, artist }: any) => {
    broadcast({ type: 'song_reveal', songId, title, artist })
  })

  engine.on('player_joined', ({ name, playerCount }: any) => broadcast({ type: 'player_joined', name, playerCount }))
  engine.on('player_marked', ({ playerName, songTitle }: any) => broadcast({ type: 'player_marked', playerName, songTitle }))
  engine.on('game_over', ({ winnerName, winnerId }: any) => broadcast({ type: 'game_over', winnerName, winnerId }))
  engine.on('feed_event', (event: any) => broadcast({ type: 'feed_event', event }))
  engine.on('reveal_stat', (data: any) => broadcast({ type: 'reveal_stat', ...data }))
  engine.on('pending_win', ({ playerName }: any) => broadcast({ type: 'pending_win', playerName }))
  engine.on('near_miss', ({ playerNames }: any) => broadcast({ type: 'near_miss', playerNames }))
  engine.on('streak', ({ playerName, count }: any) => broadcast({ type: 'streak', playerName, count }))
  engine.on('hint', ({ decade, category }: any) => broadcast({ type: 'hint', decade, category }))
  engine.on('auto_reveal', () => broadcast({ type: 'auto_reveal' }))
  engine.on('auto_next', () => broadcast({ type: 'auto_next' }))

  engine.on('wrong_answer', ({ playerName, playerAvatar }: any) => {
    broadcast({ type: 'wrong_answer', playerName, playerAvatar })
  })

  engine.on('penalty', ({ playerId, songId, removedSongId }: any) => {
    for (const client of clients) {
      if (client.playerId === playerId) sendToClient(client, { type: 'penalty', songId, removedSongId })
    }
  })
}

// ---- Express ----
const app = express()

app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (_req.method === 'OPTIONS') { res.sendStatus(204); return }
  next()
})
app.use(express.json())

app.use(express.static(path.join(__dirname, 'player'), { etag: false, maxAge: 0 }))
app.use('/host', express.static(path.join(__dirname, 'host'), { etag: false, maxAge: 0 }))
app.use('/projection', express.static(path.join(__dirname, 'projection'), { etag: false, maxAge: 0 }))

// --- API ---
const ip = getLocalIP()

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))

app.get('/api/server-info', (_req, res) => {
  const localUrl = `http://${ip}:${PORT}`
  res.json({ url: publicUrl || localUrl, localUrl, publicUrl, ip, port: PORT })
})

app.get('/api/library', (_req, res) => {
  const cats = libResult.categories.map(c => ({ name: c, songCount: matchedSongs.filter(s => s.categories.includes(c)).length }))
  res.json({ name: libResult.libraryName, categories: cats, totalSongs: matchedSongs.length, errors: libResult.errors })
})

app.get('/api/game', (_req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No active game' }); return }
  const s = gameEngine.getState()
  res.json({ status: s.status, gameId: s.gameId, playerCount: s.players.length, currentSongIndex: s.currentSongIndex, totalSongs: s.playlist.length, revealed: s.revealed, currentSong: s.currentSong ? { id: s.currentSong.id, title: s.currentSong.title, artist: s.currentSong.artist } : null })
})

app.post('/api/host/start-game', (req, res) => {
  const config = req.body
  if (!config.category) { res.status(400).json({ error: 'Category required' }); return }
  const songsForCat = matchedSongs.filter(s => s.categories.includes(config.category))
  if (songsForCat.length === 0) { res.status(400).json({ error: 'No songs' }); return }

  const engine = new GameEngine({
    category: config.category,
    numSongs: config.numSongs || Math.min(songsForCat.length, 48),
    cardSize: config.cardSize || 5,
    markWindowSeconds: 8,
    winPattern: config.winPattern || 'single_line',
    wrongMarkPenalty: config.wrongMarkPenalty || false,
    hintLevel: config.hintLevel || 'none',
    teamMode: config.teamMode || false,
    autoAdvance: config.autoAdvance !== false,
    theme: config.theme || 'default',
  }, songsForCat)

  engine.on('game_over', ({ winnerName, winnerId }: any) => {
    const player = engine.getPlayer(winnerId)
    if (player) {
      saveHallOfFameEntry({
        name: winnerName, avatar: player.avatar, date: new Date().toISOString(),
        category: config.category, winPattern: config.winPattern || 'single_line',
        songNumber: engine.getState().currentSongIndex + 1,
      })
    }
  })

  setGameEngine(engine)
  res.json(engine.getState())
})

app.post('/api/host/game-action', (req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  const { action } = req.body
  switch (action) {
    case 'start': gameEngine.start(); break
    case 'next-song': gameEngine.advanceToNextSong(); break
    case 'reveal': gameEngine.revealCurrentSong(); break
    case 'confirm-win': gameEngine.confirmWin(); break
    case 'deny-win': gameEngine.denyWin(); break
    case 'new-round': gameEngine.resetForNewRound(); break
    case 'pause': gameEngine.pause(); break
    case 'resume': gameEngine.resume(); break
    default: res.status(400).json({ error: 'Unknown action' }); return
  }
  res.json(gameEngine.getState())
})

app.post('/api/host/drink-break', (_req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  gameEngine.pause()
  stopAudio()

  const players = gameEngine.getPlayersPublic()
  if (players.length === 0) { res.status(400).json({ error: 'No players' }); return }
  const chosen = players[Math.floor(Math.random() * players.length)]
  const action = Math.random() < 0.5 ? 'Go take the drink!' : 'Tell another player to take the drink!'

  broadcast({ type: 'drink_break', playerName: chosen.name, playerAvatar: chosen.avatar, action })

  // Play drink.mp3
  const drinkPath = path.join(path.dirname(libPath), 'drink.mp3')
  if (fs.existsSync(drinkPath) && audioPlayer) {
    const proc = spawn(audioPlayer, audioPlayer === 'mpv' ? ['--no-video', drinkPath] : ['-nodisp', '-autoexit', drinkPath], { stdio: 'ignore' })
    proc.on('error', () => {})
  }

  res.json({ playerName: chosen.name, playerAvatar: chosen.avatar, action })
})

app.post('/api/host/end-game', (_req, res) => {
  if (gameEngine) gameEngine.clearTimers()
  stopAudio()
  broadcast({ type: 'waiting', message: 'Setting up next game...' })
  gameEngine = null
  lastSongIndex = -1
  res.json({ ok: true })
})

app.get('/api/host/game-state', (_req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  res.json(gameEngine.getState())
})

app.post('/api/join', (req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  const { name, avatar } = req.body
  if (!name?.trim()) { res.status(400).json({ error: 'Name required' }); return }
  const player = gameEngine.addPlayer(name.trim(), avatar)
  const lookup = gameEngine.getSongLookup()
  const songs = player.card.grid.flat().filter(id => id !== 'FREE').map(id => {
    const info = lookup.get(id); return { id, title: info?.title || '', artist: info?.artist || '' }
  })
  res.json({ playerId: player.id, avatar: player.avatar, card: player.card, songs })
})

app.get('/api/avatars', (_req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  res.json({ avatars: gameEngine.getAvailableAvatars() })
})

app.get('/api/hall-of-fame', (_req, res) => res.json(loadHallOfFame()))

app.get('/api/qr', async (req, res) => {
  const data = req.query.data as string
  if (!data) { res.status(400).json({ error: 'data required' }); return }
  try {
    const buffer = await QRCode.toBuffer(data, { width: 350, margin: 2, color: { dark: '#f5a623', light: '#0d0d1a' } })
    res.set({ 'Content-Type': 'image/png' }).send(buffer)
  } catch { res.status(500).json({ error: 'QR failed' }) }
})

app.get('/api/audio/:songId', (req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  const song = gameEngine.getPlaylist().find(s => s.id === req.params.songId)
  if (!song?.filePath) { res.status(404).json({ error: 'Not found' }); return }
  const stat = fs.statSync(song.filePath)
  const ext = path.extname(song.filePath).toLowerCase()
  const mime: Record<string, string> = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' }
  res.set({ 'Content-Type': mime[ext] || 'audio/mpeg', 'Content-Length': stat.size.toString(), 'Accept-Ranges': 'bytes' })
  const range = req.headers.range
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-')
    const start = parseInt(parts[0], 10)
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1
    res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': (end - start + 1).toString() })
    fs.createReadStream(song.filePath, { start, end }).pipe(res)
  } else fs.createReadStream(song.filePath).pipe(res)
})

app.get('/api/audio-file/:filename', (req, res) => {
  const filePath = path.join(path.dirname(libPath), req.params.filename)
  if (!fs.existsSync(filePath)) { res.status(404).json({ error: 'Not found' }); return }
  res.set({ 'Content-Type': 'audio/mpeg' })
  fs.createReadStream(filePath).pipe(res)
})

app.get('/api/artwork/:songId', async (req, res) => {
  if (!gameEngine) { res.status(404).json({ error: 'No game' }); return }
  const song = gameEngine.getPlaylist().find(s => s.id === req.params.songId)
  if (!song?.filePath) { res.status(404).json({ error: 'Not found' }); return }
  try {
    const { parseFile } = await import('music-metadata')
    const metadata = await parseFile(song.filePath)
    const pic = metadata.common.picture?.[0]
    if (pic) { res.set({ 'Content-Type': pic.format }).send(pic.data) }
    else res.status(404).json({ error: 'No artwork' })
  } catch { res.status(500).json({ error: 'Failed' }) }
})

// ---- WebSocket handler ----
const server = http.createServer(app)
const wss = new WebSocketServer({ server })

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const playerId = url.searchParams.get('playerId')
  const client: Client = { ws, playerId }
  clients.add(client)
  console.log(`Client connected: ${playerId || 'host/projection'}`)

  if (playerId && gameEngine) {
    sendToClient(client, { type: 'game_state', state: gameEngine.getState() })
    const player = gameEngine.getPlayer(playerId)
    if (player) {
      const lookup = gameEngine.getSongLookup()
      const songs = player.card.grid.flat().filter(id => id !== 'FREE').map(id => {
        const info = lookup.get(id); return { id, title: info?.title || '', artist: info?.artist || '' }
      })
      sendToClient(client, { type: 'card_data', card: player.card, songs })
    }
  }

  ws.on('message', (raw) => {
    if (!gameEngine) return
    try {
      const msg = JSON.parse(raw.toString())
      if (msg.type === 'mark_square' && client.playerId) {
        const result = gameEngine.markSquare(client.playerId, msg.songId)
        sendToClient(client, { type: 'mark_confirmed', songId: msg.songId, ...result })
      }
    } catch {}
  })

  ws.on('close', () => {
    clients.delete(client)
    if (playerId && gameEngine) gameEngine.removePlayer(playerId)
  })
})

// ---- Start ----
server.listen(PORT, '0.0.0.0', async () => {
  const localUrl = `http://${ip}:${PORT}`
  console.log('')
  console.log('='.repeat(50))
  console.log('  MUSIC BINGO SERVER')
  console.log('='.repeat(50))
  console.log(`  Local:  ${localUrl}`)
  console.log(`  Host:   ${localUrl}/host/`)
  console.log('')

  try {
    const qr = await QRCode.toString(`${localUrl}/host/`, { type: 'terminal', small: true })
    console.log('  Scan to host:')
    console.log(qr)
  } catch {}

  // Start tunnel
  try {
    const lt = (await import('localtunnel')).default
    const t = await lt({ port: PORT })
    publicUrl = t.url
    console.log(`  Public: ${publicUrl}`)
    console.log(`  Host:   ${publicUrl}/host/`)
    console.log('')
    try {
      const qr = await QRCode.toString(`${publicUrl}/host/`, { type: 'terminal', small: true })
      console.log('  Scan to host (public):')
      console.log(qr)
    } catch {}
    t.on('close', () => { publicUrl = null })
  } catch {
    console.log('  (No tunnel — local WiFi only)')
  }

  console.log('='.repeat(50))
  console.log('  Waiting for host to connect from phone...')
  console.log('  Press Ctrl+C to stop')
  console.log('')
})

process.on('SIGINT', () => {
  console.log('\nShutting down...')
  stopAudio()
  if (gameEngine) gameEngine.clearTimers()
  server.close()
  process.exit(0)
})

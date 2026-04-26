import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { loadLibraryFile } from './game/songs'
import { GameEngine } from './game/engine'
import { startServer, setGameEngine, getLocalIP, stopServer, getWebSocketHandler, onGameEngineChanged, onDrinkBreak, setPublicUrl } from './server/index'
import { loadHallOfFame, saveHallOfFameEntry } from './game/hallOfFame'
import { setLibraryData, getMatchedSongs } from './server/libraryStore'
import type { MatchedSong, HallOfFameEntry } from './game/types'

process.env.DIST_ELECTRON = path.join(__dirname)
process.env.DIST = path.join(process.env.DIST_ELECTRON, '../dist')
process.env.VITE_PUBLIC = process.env.VITE_DEV_SERVER_URL
  ? path.join(process.env.DIST_ELECTRON, '../public')
  : process.env.DIST

let mainWindow: BrowserWindow | null = null
let gameEngine: GameEngine | null = null
let serverInfo: { url: string; port: number } | null = null
let tunnel: any = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 600,
    title: 'Music Bingo - Audio Player',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(process.env.DIST!, 'index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

// IPC Handlers — library loading still requires Electron (filesystem access)
ipcMain.handle('select-library-file', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    title: 'Select your library.json file',
    filters: [{ name: 'Library File', extensions: ['json'] }],
  })
  if (result.canceled) return null
  return result.filePaths[0]
})

ipcMain.handle('load-library', async (_event, filePath: string) => {
  const result = loadLibraryFile(filePath)

  // Store in shared library store so API can access it
  setLibraryData(result.songs, {
    name: result.libraryName,
    categories: result.categories,
    errors: result.errors,
  })

  return {
    songs: result.songs.map(s => ({
      id: s.id,
      title: s.title,
      artist: s.artist,
      categories: s.categories,
      filePath: s.filePath,
    })),
    total: result.songs.length,
    categories: result.categories,
    libraryName: result.libraryName,
    errors: result.errors,
  }
})

// Keep IPC game control for backward compatibility (Electron UI can still control)
ipcMain.handle('start-game', async (_event, config: {
  category: string
  numSongs?: number
  cardSize?: number
  winPattern?: string
  wrongMarkPenalty?: boolean
  hintLevel?: string
  teamMode?: boolean
  autoAdvance?: boolean
  theme?: string
}) => {
  const matchedSongs = getMatchedSongs()
  const songsForCategory = matchedSongs.filter(s => s.categories.includes(config.category))
  const numSongs = config.numSongs || Math.min(songsForCategory.length, 50)
  const cardSize = config.cardSize || 5

  gameEngine = new GameEngine(
    {
      category: config.category,
      numSongs,
      cardSize,
      markWindowSeconds: 8,
      winPattern: (config.winPattern as any) || 'single_line',
      wrongMarkPenalty: config.wrongMarkPenalty || false,
      hintLevel: (config.hintLevel as any) || 'none',
      teamMode: config.teamMode || false,
      autoAdvance: config.autoAdvance || false,
      theme: config.theme || 'default',
    },
    songsForCategory,
  )

  // Forward game state to renderer
  gameEngine.on('state_update', (state) => {
    mainWindow?.webContents.send('game-state', state)
  })

  // Save to hall of fame on confirmed win
  gameEngine.on('game_over', ({ winnerName, winnerId }) => {
    const player = gameEngine?.getPlayer(winnerId)
    if (player) {
      const state = gameEngine!.getState()
      saveHallOfFameEntry({
        name: winnerName,
        avatar: player.avatar,
        date: new Date().toISOString(),
        category: config.category,
        winPattern: (config.winPattern as any) || 'single_line',
        songNumber: state.currentSongIndex + 1,
      })
    }
  })

  setGameEngine(gameEngine)

  return gameEngine.getState()
})

ipcMain.handle('get-hall-of-fame', async () => {
  return loadHallOfFame()
})

ipcMain.handle('game-action', async (_event, action: string, payload?: any) => {
  if (!gameEngine) return { error: 'No active game' }

  switch (action) {
    case 'start':
      gameEngine.start()
      return gameEngine.getState()
    case 'next-song':
      gameEngine.advanceToNextSong()
      return gameEngine.getState()
    case 'reveal':
      gameEngine.revealCurrentSong()
      return gameEngine.getState()
    case 'confirm-win':
      gameEngine.confirmWin()
      return gameEngine.getState()
    case 'deny-win':
      gameEngine.denyWin()
      return gameEngine.getState()
    case 'new-round':
      gameEngine.resetForNewRound()
      return gameEngine.getState()
    case 'get-state':
      return gameEngine.getState()
    default:
      return { error: 'Unknown action' }
  }
})

ipcMain.handle('end-game', async () => {
  const wsHandler = getWebSocketHandler()
  if (wsHandler) {
    wsHandler.broadcast({ type: 'waiting', message: 'Setting up next game... hang tight!' })
  }
  gameEngine = null
  setGameEngine(null)
})

ipcMain.handle('get-server-info', async () => {
  return serverInfo
})

ipcMain.handle('open-external', async (_event, url: string) => {
  await shell.openExternal(url)
})

async function startTunnel(port: number) {
  try {
    const localtunnel = (await import('localtunnel')).default
    tunnel = await localtunnel({ port })

    const url = tunnel.url
    setPublicUrl(url)
    console.log(`Tunnel established: ${url}`)
    mainWindow?.webContents.send('tunnel-ready', url)

    tunnel.on('close', () => {
      console.log('Tunnel closed')
      tunnel = null
    })

    tunnel.on('error', (err: Error) => {
      console.warn('Tunnel error:', err.message)
    })
  } catch (err) {
    console.warn('Could not start tunnel, running in local-only mode:', err)
  }
}

function tryAutoLoadLibrary() {
  // Look for library.json in common locations relative to the app
  const candidates = [
    path.join(__dirname, '../music/library.json'),        // dev: project-root/music/
    path.join(process.cwd(), 'music/library.json'),       // cwd/music/
    path.join(app.getPath('home'), 'Music/library.json'), // ~/Music/
  ]

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        console.log(`Auto-loading library from: ${filePath}`)
        const result = loadLibraryFile(filePath)
        setLibraryData(result.songs, {
          name: result.libraryName,
          categories: result.categories,
          errors: result.errors,
        })
        // Notify renderer that library is loaded
        mainWindow?.webContents.send('library-auto-loaded', {
          path: filePath,
          libraryName: result.libraryName,
          total: result.songs.length,
          categories: result.categories,
          errors: result.errors,
        })
        console.log(`Library loaded: ${result.songs.length} songs, ${result.categories.length} categories`)
        return true
      }
    } catch (err) {
      console.warn(`Failed to auto-load library from ${filePath}:`, err)
    }
  }
  return false
}

app.whenReady().then(() => {
  // Start Express server
  serverInfo = startServer()
  console.log(`Server started at ${serverInfo.url}`)

  // When game engine changes (e.g. from host phone API), forward state to renderer
  onGameEngineChanged((engine) => {
    gameEngine = engine
    if (engine) {
      engine.on('state_update', (state) => {
        mainWindow?.webContents.send('game-state', state)
      })
    } else {
      // Engine cleared — tell renderer to stop audio
      mainWindow?.webContents.send('game-ended')
    }
  })

  // When drink break is triggered, tell renderer to stop music and play drink.mp3
  onDrinkBreak((data) => {
    mainWindow?.webContents.send('drink-break', data)
  })

  createWindow()

  // After renderer is ready, auto-load library and start tunnel
  mainWindow?.webContents.on('did-finish-load', () => {
    tryAutoLoadLibrary()
    // Start tunnel — renderer is now listening for 'tunnel-ready'
    startTunnel(serverInfo!.port)
  })
})

app.on('window-all-closed', () => {
  // Close the tunnel
  if (tunnel) {
    tunnel.close()
    tunnel = null
  }
  stopServer()
  app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

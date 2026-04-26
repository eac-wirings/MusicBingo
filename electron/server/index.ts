import express from 'express'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createApiRouter } from './routes/api'
import { WebSocketHandler } from './websocket/handler'
import type { GameEngine } from '../game/engine'

const PORT = 3939

let server: http.Server | null = null
let wsHandler: WebSocketHandler | null = null
let currentEngine: GameEngine | null = null
let engineChangeCallback: ((engine: GameEngine | null) => void) | null = null
let drinkBreakCallback: ((data: any) => void) | null = null
let publicUrl: string | null = null

export function getLocalIP(): string {
  const interfaces = os.networkInterfaces()
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]!) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address
      }
    }
  }
  return 'localhost'
}

export function onGameEngineChanged(cb: (engine: GameEngine | null) => void): void {
  engineChangeCallback = cb
}

export function onDrinkBreak(cb: (data: any) => void): void {
  drinkBreakCallback = cb
}

export function notifyDrinkBreak(data: any): void {
  drinkBreakCallback?.(data)
}

export function setPublicUrl(url: string): void {
  publicUrl = url
  console.log(`Public URL set: ${url}`)
}

export function getPublicUrl(): string | null {
  return publicUrl
}

export function startServer(): { url: string; port: number } {
  const app = express()

  // CORS — allow Vite dev server and Electron renderer to access API
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (_req.method === 'OPTIONS') {
      res.sendStatus(204)
      return
    }
    next()
  })

  app.use(express.json())

  // Serve player client files
  const playerDir = path.join(__dirname, '../player')
  app.use(express.static(playerDir, { etag: false, maxAge: 0 }))
  console.log(`Serving player files from: ${playerDir}`)

  // Serve host control panel
  const hostDir = path.join(__dirname, '../host')
  app.use('/host', express.static(hostDir, { etag: false, maxAge: 0 }))
  console.log(`Serving host files from: ${hostDir}`)

  // Serve projection display
  const projectionDir = path.join(__dirname, '../projection')
  app.use('/projection', express.static(projectionDir, { etag: false, maxAge: 0 }))

  // API routes
  app.use('/api', createApiRouter(() => currentEngine, setGameEngine))

  // Create HTTP server
  server = http.createServer(app)

  // Create WebSocket handler
  wsHandler = new WebSocketHandler(server)

  // Start listening
  const localIP = getLocalIP()
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://${localIP}:${PORT}`)
  })

  return { url: `http://${localIP}:${PORT}`, port: PORT }
}

export function setGameEngine(engine: GameEngine | null): void {
  currentEngine = engine
  wsHandler?.setEngine(engine)
  engineChangeCallback?.(engine)
}

export function getGameEngine(): GameEngine | null {
  return currentEngine
}

export function getWebSocketHandler(): WebSocketHandler | null {
  return wsHandler
}

export function stopServer(): void {
  wsHandler?.close()
  server?.close()
  server = null
  wsHandler = null
  currentEngine = null
}

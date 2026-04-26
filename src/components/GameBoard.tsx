import { useEffect, useState, useRef, useCallback } from 'react'
import QRDisplay from './QRDisplay'
import PlayerList from './PlayerList'
import NowPlaying from './NowPlaying'
import { AudioEngine } from '../audio/AudioEngine'
import type { ClipInfo } from '../audio/AudioEngine'

interface GameBoardProps {
  onBackToSetup: () => void
}

interface GameState {
  status: string
  gameId: string
  config: { category: string; numSongs: number; cardSize: number; markWindowSeconds: number }
  currentSongIndex: number
  revealed: boolean
  currentSong: { id: string; title: string; artist: string } | null
  players: { id: string; name: string; markCount: number; connected: boolean }[]
  playlist: { id: string; clip_start_ms: number; clip_end_ms: number }[]
  winner: { id: string; name: string } | null
  pendingWinnerName?: string
}

function GameBoard({ onBackToSetup }: GameBoardProps) {
  const [gameState, setGameState] = useState<GameState | null>(null)
  const [serverUrl, setServerUrl] = useState<string | null>(null)
  const [lanUrl, setLanUrl] = useState<string | null>(null)
  const audioEngineRef = useRef<AudioEngine | null>(null)
  const lastPlayedSongIndex = useRef<number>(-1)

  // Initialize audio engine
  useEffect(() => {
    const engine = new AudioEngine()
    audioEngineRef.current = engine

    return () => {
      engine.destroy()
      audioEngineRef.current = null
    }
  }, [])

  useEffect(() => {
    window.api.getServerInfo().then(info => {
      if (info) {
        // Use localhost for audio fetching (same machine)
        const url = `http://localhost:${info.port}`
        console.log(`[GameBoard] Server URL: ${url}`)
        setServerUrl(url)
        // Store LAN URL for projection/QR
        setLanUrl(info.url)
      }
    })

    window.api.gameAction('get-state').then(state => {
      if (state && !state.error) setGameState(state)
    })

    const unsub = window.api.onGameState((state) => {
      setGameState(state)
    })

    return unsub
  }, [])

  // Play clip when song changes
  useEffect(() => {
    if (!gameState || !serverUrl || !audioEngineRef.current) return
    if (gameState.status !== 'playing' && gameState.status !== 'revealing') return

    const idx = gameState.currentSongIndex
    if (idx === lastPlayedSongIndex.current) return
    if (idx < 0 || idx >= gameState.playlist.length) return

    lastPlayedSongIndex.current = idx
    const song = gameState.playlist[idx]
    const engine = audioEngineRef.current

    const clip: ClipInfo = {
      songId: song.id,
      url: `${serverUrl}/api/audio/${song.id}`,
      clipStartMs: song.clip_start_ms,
      clipEndMs: song.clip_end_ms,
    }

    // Build next clip info for preloading
    let nextClip: ClipInfo | undefined
    if (idx + 1 < gameState.playlist.length) {
      const next = gameState.playlist[idx + 1]
      nextClip = {
        songId: next.id,
        url: `${serverUrl}/api/audio/${next.id}`,
        clipStartMs: next.clip_start_ms,
        clipEndMs: next.clip_end_ms,
      }
    }

    console.log(`[GameBoard] Playing clip for song ${song.id} from ${clip.url}`)
    engine.playClip(clip, nextClip).catch(err => {
      console.error('[GameBoard] Failed to play clip:', err)
    })
  }, [gameState?.currentSongIndex, gameState?.status, serverUrl])

  // Stop audio on game over or back to lobby
  useEffect(() => {
    if (!gameState) return
    if (gameState.status === 'game_over' || gameState.status === 'lobby') {
      audioEngineRef.current?.stop()
      lastPlayedSongIndex.current = -1
    }
  }, [gameState?.status])

  const handleStartGame = async () => {
    // Resume audio context on user gesture (Chromium autoplay policy)
    if (audioEngineRef.current) {
      await audioEngineRef.current.resumeContext()
    }
    await window.api.gameAction('start')
  }

  const handleReveal = async () => {
    await audioEngineRef.current?.resumeContext()
    await window.api.gameAction('reveal')
  }

  const handleNextSong = async () => {
    await audioEngineRef.current?.resumeContext()
    await window.api.gameAction('next-song')
  }

  const handleConfirmWin = async () => {
    await window.api.gameAction('confirm-win')
  }

  const handleDenyWin = async () => {
    await window.api.gameAction('deny-win')
  }

  const handleNewRound = async () => {
    audioEngineRef.current?.stop()
    lastPlayedSongIndex.current = -1
    await window.api.gameAction('new-round')
  }

  const handleExit = useCallback(() => {
    audioEngineRef.current?.stop()
    onBackToSetup()
  }, [onBackToSetup])

  if (!gameState) {
    return <div className="app"><p>Loading game...</p></div>
  }

  const isLobby = gameState.status === 'lobby'
  const isPlaying = gameState.status === 'playing' || gameState.status === 'revealing'
  const isPendingVerification = gameState.status === 'pending_verification'
  const isGameOver = gameState.status === 'game_over'

  return (
    <div className="game-board">
      <header className="game-board-header">
        <h1>Music Bingo</h1>
        <span className="game-id">Game #{gameState.gameId}</span>
        <button className="btn btn-small btn-projection" onClick={() => {
          if (lanUrl) window.api.openExternal(`${lanUrl}/projection`)
        }}>Open Projection</button>
        <button className="btn btn-small" onClick={handleExit}>Exit</button>
      </header>

      <div className="game-board-layout">
        <aside className="game-sidebar">
          <PlayerList players={gameState.players} />
        </aside>

        <main className="game-main">
          {isLobby && (
            <div className="lobby-view">
              <QRDisplay playerCount={gameState.players.length} />
              {gameState.players.length > 0 && (
                <button className="btn btn-start" onClick={handleStartGame}>
                  Start Game ({gameState.players.length} player{gameState.players.length !== 1 ? 's' : ''})
                </button>
              )}
            </div>
          )}

          {isPlaying && (
            <NowPlaying
              songIndex={gameState.currentSongIndex}
              totalSongs={gameState.playlist.length}
              revealed={gameState.revealed}
              currentSong={gameState.currentSong}
              audioEngine={audioEngineRef.current}
              onReveal={handleReveal}
              onNextSong={handleNextSong}
            />
          )}

          {isPendingVerification && (
            <div className="pending-verification-view">
              <h2 className="pending-announce">BINGO?!</h2>
              <p className="pending-player-name">{gameState.pendingWinnerName} called BINGO!</p>
              <p className="pending-instructions">Verify the card before confirming.</p>
              <div className="pending-actions">
                <button className="btn btn-confirm-win" onClick={handleConfirmWin}>
                  Confirm Win
                </button>
                <button className="btn btn-deny-win" onClick={handleDenyWin}>
                  Deny — Keep Playing
                </button>
              </div>
            </div>
          )}

          {isGameOver && (
            <div className="game-over-view">
              {gameState.winner ? (
                <>
                  <h2 className="winner-announce">BINGO!</h2>
                  <p className="winner-name">{gameState.winner.name} wins!</p>
                </>
              ) : (
                <h2>Game Over</h2>
              )}
              <div className="game-over-actions">
                <button className="btn btn-start" onClick={handleNewRound}>
                  New Round
                </button>
                <button className="btn btn-primary" onClick={handleExit}>
                  Back to Setup
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default GameBoard

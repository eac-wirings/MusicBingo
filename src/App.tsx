import { useState, useEffect, useRef, useCallback } from 'react'
import { AudioEngine, type ClipInfo } from './audio/AudioEngine'

interface LibraryState {
  path: string
  name: string
  songCount: number
  categories: string[]
  errors: string[]
}

function App() {
  const [library, setLibrary] = useState<LibraryState | null>(null)
  const [loading, setLoading] = useState(false)
  const [serverUrl, setServerUrl] = useState<string | null>(null)
  const [hostUrl, setHostUrl] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [gameStatus, setGameStatus] = useState<string>('No game')
  const [songInfo, setSongInfo] = useState<string>('')

  const audioEngineRef = useRef<AudioEngine | null>(null)
  const lastPlayedSongIndex = useRef(-1)

  // Init audio engine and get server info
  useEffect(() => {
    audioEngineRef.current = new AudioEngine()

    window.api.getServerInfo().then((info: any) => {
      if (info) {
        // Use localhost for audio (same machine)
        setServerUrl(`http://localhost:${info.port}`)
        setHostUrl(`${info.url}/host/`)
        generateQR(`${info.url}/host/`)
      }
    })

    return () => {
      audioEngineRef.current?.destroy()
    }
  }, [])

  // Listen for tunnel ready — update QR with public URL
  useEffect(() => {
    const unsub = window.api.onTunnelReady((url: string) => {
      setHostUrl(`${url}/host/`)
      generateQR(`${url}/host/`)
    })
    return unsub
  }, [])

  // Listen for auto-loaded library
  useEffect(() => {
    const unsub = window.api.onLibraryAutoLoaded((data: any) => {
      setLibrary({
        path: data.path,
        name: data.libraryName,
        songCount: data.total,
        categories: data.categories,
        errors: data.errors,
      })
    })
    return unsub
  }, [])

  // Listen for drink break — stop music, play drink.mp3
  useEffect(() => {
    const unsub = window.api.onDrinkBreak((data: any) => {
      // Stop current song
      audioEngineRef.current?.stop()
      lastPlayedSongIndex.current = -1
      setGameStatus('DRINK BREAK!')
      setSongInfo(`${data.playerAvatar} ${data.playerName} — ${data.action}`)

      // Play drink.mp3 from the music folder
      if (serverUrl) {
        const drinkAudio = new Audio(`${serverUrl}/api/audio-file/drink.mp3`)
        drinkAudio.play().catch(() => {})
      }
    })
    return unsub
  }, [serverUrl])

  // Listen for game ended (host phone hit Exit)
  useEffect(() => {
    const unsub = window.api.onGameEnded(() => {
      audioEngineRef.current?.stop()
      lastPlayedSongIndex.current = -1
      setGameStatus('No game')
      setSongInfo('')
    })
    return unsub
  }, [])

  // Listen for game state changes (from host phone or IPC)
  useEffect(() => {
    const unsub = window.api.onGameState((state: any) => {
      handleGameState(state)
    })
    return unsub
  }, [serverUrl])

  const handleGameState = useCallback((state: any) => {
    if (!state || !state.status) return

    setGameStatus(state.status)

    // Play audio when song index changes
    if (state.status === 'playing' || state.status === 'revealing') {
      const idx = state.currentSongIndex
      if (idx !== lastPlayedSongIndex.current && idx >= 0 && idx < state.playlist.length) {
        lastPlayedSongIndex.current = idx
        const song = state.playlist[idx]
        setSongInfo(`Song ${idx + 1}/${state.playlist.length}: ${song.title} - ${song.artist}`)

        if (serverUrl && audioEngineRef.current) {
          const clip: ClipInfo = {
            songId: song.id,
            url: `${serverUrl}/api/audio/${song.id}`,
            clipStartMs: song.clip_start_ms,
            clipEndMs: song.clip_end_ms,
          }

          let nextClip: ClipInfo | undefined
          if (idx + 1 < state.playlist.length) {
            const next = state.playlist[idx + 1]
            nextClip = {
              songId: next.id,
              url: `${serverUrl}/api/audio/${next.id}`,
              clipStartMs: next.clip_start_ms,
              clipEndMs: next.clip_end_ms,
            }
          }

          audioEngineRef.current.playClip(clip, nextClip).catch(err => {
            console.error('Failed to play clip:', err)
          })
        }
      }
    }

    if (state.status === 'game_over' || state.status === 'lobby') {
      if (state.status === 'game_over') {
        setSongInfo('Game Over!')
      } else {
        setSongInfo('')
      }
      if (state.status === 'lobby' && lastPlayedSongIndex.current !== -1) {
        audioEngineRef.current?.stop()
        lastPlayedSongIndex.current = -1
      }
    }
  }, [serverUrl])

  const generateQR = async (url: string) => {
    try {
      const QRCode = await import('qrcode')
      const dataUrl = await QRCode.toDataURL(url, {
        width: 300,
        margin: 2,
        color: { dark: '#f5a623', light: '#0d0d1a' },
      })
      setQrDataUrl(dataUrl)
    } catch (err) {
      console.error('QR generation failed:', err)
    }
  }

  const handleSelectLibrary = async () => {
    const filePath = await window.api.selectLibraryFile()
    if (!filePath) return

    setLoading(true)
    try {
      const result = await window.api.loadLibrary(filePath)
      setLibrary({
        path: filePath,
        name: result.libraryName,
        songCount: result.total,
        categories: result.categories,
        errors: result.errors,
      })
    } catch (err) {
      console.error('Failed to load library:', err)
    }
    setLoading(false)
  }

  const handleResumeAudio = async () => {
    await audioEngineRef.current?.resumeContext()
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      background: '#1a1a2e',
      color: '#e0e0e0',
      fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif',
      padding: '40px 24px',
      textAlign: 'center',
    }}>
      <h1 style={{ fontSize: '2.5rem', color: '#f5a623', marginBottom: '8px' }}>
        Music Bingo
      </h1>
      <p style={{ color: '#888', marginBottom: '32px' }}>Audio Player</p>

      {!library ? (
        <>
          <p style={{ color: '#888', marginBottom: '16px' }}>
            Load your music library to get started
          </p>
          <button
            onClick={handleSelectLibrary}
            disabled={loading}
            style={{
              padding: '16px 32px',
              fontSize: '1.1rem',
              fontWeight: 700,
              border: 'none',
              borderRadius: '12px',
              background: '#f5a623',
              color: '#1a1a2e',
              cursor: loading ? 'wait' : 'pointer',
              opacity: loading ? 0.5 : 1,
            }}
          >
            {loading ? 'Loading...' : 'Select library.json'}
          </button>
        </>
      ) : (
        <>
          <div style={{
            background: '#16213e',
            borderRadius: '12px',
            padding: '16px 24px',
            marginBottom: '24px',
            width: '100%',
            maxWidth: '400px',
          }}>
            <p style={{ color: '#4ade80', fontWeight: 600, marginBottom: '4px' }}>
              {library.name}
            </p>
            <p style={{ color: '#888', fontSize: '0.85rem' }}>
              {library.songCount} songs across {library.categories.length} categories
            </p>
            {library.errors.length > 0 && (
              <p style={{ color: '#f87171', fontSize: '0.75rem', marginTop: '4px' }}>
                {library.errors.length} missing files
              </p>
            )}
          </div>

          {qrDataUrl && (
            <>
              <p style={{ color: '#888', marginBottom: '12px' }}>
                Scan with your phone to host the game
              </p>
              <img
                src={qrDataUrl}
                alt="Host QR Code"
                style={{ width: '300px', height: '300px', borderRadius: '16px', marginBottom: '12px' }}
              />
              <p style={{ fontFamily: 'monospace', color: '#f5a623', fontSize: '1rem', marginBottom: '24px' }}>
                {hostUrl}
              </p>
            </>
          )}

          <button
            onClick={handleResumeAudio}
            style={{
              padding: '12px 24px',
              fontSize: '0.9rem',
              fontWeight: 600,
              border: '2px solid #333',
              borderRadius: '10px',
              background: '#16213e',
              color: '#4ade80',
              cursor: 'pointer',
              marginBottom: '16px',
            }}
          >
            Enable Audio
          </button>

          <div style={{
            background: '#16213e',
            borderRadius: '10px',
            padding: '12px 20px',
            width: '100%',
            maxWidth: '400px',
          }}>
            <p style={{ color: '#888', fontSize: '0.85rem' }}>
              Status: <span style={{ color: '#f5a623' }}>{gameStatus}</span>
            </p>
            {songInfo && (
              <p style={{ color: '#e0e0e0', fontSize: '0.9rem', marginTop: '4px' }}>
                {songInfo}
              </p>
            )}
          </div>

          <button
            onClick={handleSelectLibrary}
            style={{
              marginTop: '16px',
              padding: '8px 16px',
              fontSize: '0.8rem',
              border: '1px solid #333',
              borderRadius: '8px',
              background: 'transparent',
              color: '#888',
              cursor: 'pointer',
            }}
          >
            Change Library
          </button>
        </>
      )}
    </div>
  )
}

export default App

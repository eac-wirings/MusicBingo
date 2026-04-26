import { useEffect, useState, useCallback } from 'react'
import type { AudioEngine, TransitionStyle } from '../audio/AudioEngine'

interface NowPlayingProps {
  songIndex: number
  totalSongs: number
  revealed: boolean
  currentSong: { id: string; title: string; artist: string } | null
  audioEngine: AudioEngine | null
  onReveal: () => void
  onNextSong: () => void
}

function NowPlaying({ songIndex, totalSongs, revealed, currentSong, audioEngine, onReveal, onNextSong }: NowPlayingProps) {
  const [elapsed, setElapsed] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const [transitionStyle, setTransitionStyle] = useState<TransitionStyle>('crossfade')

  useEffect(() => {
    if (!audioEngine) return
    audioEngine.onProgress = (e, t) => {
      setElapsed(e)
      setDuration(t)
    }
    return () => {
      audioEngine.onProgress = null
    }
  }, [audioEngine])

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value)
    setVolume(v)
    audioEngine?.setVolume(v)
  }, [audioEngine])

  const handleTransitionChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const style = e.target.value as TransitionStyle
    setTransitionStyle(style)
    audioEngine?.setTransitionStyle(style)
  }, [audioEngine])

  const remaining = Math.max(0, duration - elapsed)
  const progressPct = duration > 0 ? (elapsed / duration) * 100 : 0

  const formatTime = (seconds: number) => {
    const s = Math.floor(seconds)
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}:${sec.toString().padStart(2, '0')}`
  }

  return (
    <div className="now-playing-host">
      <div className="song-progress">
        Song {songIndex + 1} of {totalSongs}
      </div>

      {!revealed && (
        <div className="song-mystery">
          <p className="listening">Now Playing...</p>
          <div className="clip-countdown">
            <div className="countdown-time">{formatTime(remaining)}</div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="countdown-elapsed">{formatTime(elapsed)} / {formatTime(duration)}</div>
          </div>
        </div>
      )}

      {revealed && currentSong && (
        <div className="song-revealed">
          <p className="revealed-title">{currentSong.title}</p>
          <p className="revealed-artist">{currentSong.artist}</p>
        </div>
      )}

      <div className="audio-controls">
        <label className="volume-control">
          <span className="volume-icon">{volume === 0 ? '\u{1F507}' : volume < 0.5 ? '\u{1F509}' : '\u{1F50A}'}</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={handleVolumeChange}
            className="volume-slider"
          />
        </label>
        <label className="transition-control">
          <span>Transition:</span>
          <select value={transitionStyle} onChange={handleTransitionChange} className="transition-select">
            <option value="crossfade">Crossfade</option>
            <option value="stinger">Stinger</option>
            <option value="cut">Hard Cut</option>
          </select>
        </label>
      </div>

      <div className="host-controls">
        {!revealed && (
          <button className="btn btn-reveal" onClick={onReveal}>
            Reveal Song
          </button>
        )}
        {revealed && (
          <button className="btn btn-next" onClick={onNextSong}>
            Next Song
          </button>
        )}
      </div>
    </div>
  )
}

export default NowPlaying

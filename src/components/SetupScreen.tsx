import { useState } from 'react'
import type { MatchedSong } from '../types/electron'

type WinPattern = 'single_line' | 'double_line' | 'four_corners' | 't_shape' | 'x_shape' | 'postage_stamp' | 'blackout'
type HintLevel = 'none' | 'decade' | 'category' | 'both'

type Theme = 'default' | 'pub_night' | 'retro_arcade' | 'clean_modern' | 'holiday' | 'neon_night'

interface LibraryState {
  path: string
  name: string
  songs: MatchedSong[]
  categories: string[]
  errors: string[]
}

interface SetupScreenProps {
  onStartGame: (config: {
    category: string
    songs: MatchedSong[]
    winPattern: WinPattern
    wrongMarkPenalty: boolean
    hintLevel: HintLevel
    teamMode: boolean
    autoAdvance: boolean
    theme: Theme
  }) => void
  library: LibraryState | null
  onLibraryLoaded: (lib: LibraryState) => void
}

const WIN_PATTERNS: { value: WinPattern; label: string; desc: string }[] = [
  { value: 'single_line', label: 'Single Line', desc: 'Any row, column, or diagonal' },
  { value: 'double_line', label: 'Double Line', desc: 'Two complete lines' },
  { value: 'four_corners', label: 'Four Corners', desc: 'All four corner squares' },
  { value: 't_shape', label: 'T-Shape', desc: 'Top row + middle column' },
  { value: 'x_shape', label: 'X-Shape', desc: 'Both diagonals' },
  { value: 'postage_stamp', label: 'Postage Stamp', desc: 'Any 2x2 block' },
  { value: 'blackout', label: 'Blackout', desc: 'All squares' },
]

const THEMES: { value: Theme; label: string; bg: string; accent: string; text: string }[] = [
  { value: 'default', label: 'Default', bg: '#1a1a2e', accent: '#f5a623', text: '#e0e0e0' },
  { value: 'pub_night', label: 'Pub Night', bg: '#1a0f0a', accent: '#d4a044', text: '#e8d5b5' },
  { value: 'retro_arcade', label: 'Retro Arcade', bg: '#0a0a1e', accent: '#00ff88', text: '#00ff88' },
  { value: 'clean_modern', label: 'Clean Modern', bg: '#f0f0f0', accent: '#2563eb', text: '#333333' },
  { value: 'holiday', label: 'Holiday', bg: '#0a1a0a', accent: '#ef4444', text: '#22c55e' },
  { value: 'neon_night', label: 'Neon Night', bg: '#050510', accent: '#ff00ff', text: '#00ffff' },
]

const CROWD_PRESETS: { label: string; desc: string; winPattern: WinPattern; hintLevel: HintLevel; wrongMarkPenalty: boolean }[] = [
  { label: 'Small (2-8)', desc: 'Single line, no hints, casual', winPattern: 'single_line', hintLevel: 'none', wrongMarkPenalty: false },
  { label: 'Party (9-20)', desc: 'Single line + decade hints', winPattern: 'single_line', hintLevel: 'decade', wrongMarkPenalty: false },
  { label: 'Big Event (20-50)', desc: 'Double line + hints + penalty', winPattern: 'double_line', hintLevel: 'both', wrongMarkPenalty: true },
  { label: 'Mega (50+)', desc: 'Blackout + all hints + penalty', winPattern: 'blackout', hintLevel: 'both', wrongMarkPenalty: true },
]

function SetupScreen({ onStartGame, library, onLibraryLoaded }: SetupScreenProps) {
  const [libraryPath, setLibraryPath] = useState<string | null>(library?.path || null)
  const [libraryName, setLibraryName] = useState(library?.name || '')
  const [loading, setLoading] = useState(false)
  const [songs, setSongs] = useState<MatchedSong[]>(library?.songs || [])
  const [categories, setCategories] = useState<string[]>(library?.categories || [])
  const [selectedCategory, setSelectedCategory] = useState<string>(library?.categories?.[0] || '')
  const [errors, setErrors] = useState<string[]>(library?.errors || [])

  // Game options
  const [winPattern, setWinPattern] = useState<WinPattern>('single_line')
  const [wrongMarkPenalty, setWrongMarkPenalty] = useState(false)
  const [hintLevel, setHintLevel] = useState<HintLevel>('none')
  const [teamMode, setTeamMode] = useState(false)
  const [autoAdvance, setAutoAdvance] = useState(true)
  const [theme, setTheme] = useState<Theme>('default')
  const [showSetlist, setShowSetlist] = useState(false)
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)

  const handleSelectLibrary = async () => {
    const filePath = await window.api.selectLibraryFile()
    if (!filePath) return

    setLibraryPath(filePath)
    setLoading(true)
    setErrors([])

    try {
      const result = await window.api.loadLibrary(filePath)
      setSongs(result.songs)
      setCategories(result.categories)
      setLibraryName(result.libraryName)
      setErrors(result.errors)
      if (result.categories.length > 0) {
        setSelectedCategory(result.categories[0])
      }
      onLibraryLoaded({
        path: filePath,
        name: result.libraryName,
        songs: result.songs,
        categories: result.categories,
        errors: result.errors,
      })
    } catch (err) {
      console.error('Failed to load library:', err)
      setErrors(['Failed to load library file. Make sure it is valid JSON.'])
    } finally {
      setLoading(false)
    }
  }

  const songsInCategory = selectedCategory
    ? songs.filter(s => s.categories.includes(selectedCategory))
    : songs

  const canStart = songsInCategory.length >= 10

  const handleStart = () => {
    onStartGame({
      category: selectedCategory,
      songs: songsInCategory,
      winPattern,
      wrongMarkPenalty,
      hintLevel,
      teamMode,
      autoAdvance,
      theme,
    })
  }

  const applyCrowdPreset = (preset: typeof CROWD_PRESETS[number]) => {
    setWinPattern(preset.winPattern)
    setHintLevel(preset.hintLevel)
    setWrongMarkPenalty(preset.wrongMarkPenalty)
    setSelectedPreset(preset.label)
  }

  const applyTheme = (t: Theme) => {
    setTheme(t)
    // Apply theme to host body so the user sees the change immediately
    document.body.className = t !== 'default' ? `theme-${t}` : ''
  }

  const handleOpenProjection = async () => {
    const info = await window.api.getServerInfo()
    if (info?.url) {
      window.api.openExternal(`${info.url}/projection`)
    }
  }

  return (
    <div className="setup-screen">
      <div className="setup-header-row">
        <div>
          <h1>Music Bingo</h1>
          <p className="subtitle">Host Setup</p>
        </div>
        <button className="btn btn-small btn-projection" onClick={handleOpenProjection}>Open Projection</button>
      </div>

      <section className="setup-section">
        <h2>1. Load Music Library</h2>
        <button className="btn btn-primary" onClick={handleSelectLibrary} disabled={loading}>
          {loading ? 'Loading...' : libraryPath ? 'Change Library' : 'Select library.json'}
        </button>
        {libraryPath && (
          <p className="folder-path">{libraryPath}</p>
        )}
        {songs.length > 0 && (
          <p className="match-count">
            {libraryName} — {songs.length} songs across {categories.length} categories
          </p>
        )}
        {errors.length > 0 && (
          <div style={{ marginTop: 8 }}>
            {errors.map((err, i) => (
              <p key={i} className="warning">{err}</p>
            ))}
          </div>
        )}
      </section>

      {categories.length > 0 && (
        <section className="setup-section">
          <h2>2. Choose Category</h2>
          <div className="category-grid">
            {categories.map(cat => {
              const count = songs.filter(s => s.categories.includes(cat)).length
              return (
                <button
                  key={cat}
                  className={`btn btn-category ${selectedCategory === cat ? 'active' : ''}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                  <span className="song-count">{count} songs</span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {selectedCategory && (
        <section className="setup-section">
          <h2>3. Game Options</h2>
          <div className="options-grid">
            <div className="option-group">
              <label className="option-label">Win Pattern</label>
              <select
                className="option-select"
                value={winPattern}
                onChange={e => setWinPattern(e.target.value as WinPattern)}
              >
                {WIN_PATTERNS.map(p => (
                  <option key={p.value} value={p.value}>{p.label} — {p.desc}</option>
                ))}
              </select>
            </div>

            <div className="option-group">
              <label className="option-label">Hints</label>
              <select
                className="option-select"
                value={hintLevel}
                onChange={e => setHintLevel(e.target.value as HintLevel)}
              >
                <option value="none">No Hints</option>
                <option value="decade">Decade Only (e.g. 1980s)</option>
                <option value="category">Category Only</option>
                <option value="both">Decade + Category</option>
              </select>
            </div>

            <div className="option-group">
              <label className="option-toggle">
                <input
                  type="checkbox"
                  checked={wrongMarkPenalty}
                  onChange={e => setWrongMarkPenalty(e.target.checked)}
                />
                <span>Wrong Mark Penalty</span>
              </label>
              <p className="option-desc">Marking an unrevealed song removes a random mark</p>
            </div>

            <div className="option-group">
              <label className="option-toggle">
                <input
                  type="checkbox"
                  checked={teamMode}
                  onChange={e => setTeamMode(e.target.checked)}
                />
                <span>Team Mode</span>
              </label>
              <p className="option-desc">Players can form teams with shared cards</p>
            </div>

            <div className="option-group">
              <label className="option-toggle">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={e => setAutoAdvance(e.target.checked)}
                />
                <span>Auto-Advance</span>
              </label>
              <p className="option-desc">Automatically reveal and advance songs</p>
            </div>

            <div className="option-group">
              <label className="option-label">Visual Theme (TV projection)</label>
              <div className="theme-grid">
                {THEMES.map(t => (
                  <button
                    key={t.value}
                    className={`theme-card ${theme === t.value ? 'active' : ''}`}
                    style={{ background: t.bg }}
                    onClick={() => applyTheme(t.value)}
                  >
                    <span className="theme-accent" style={{ color: t.accent }}>{t.label}</span>
                    <span className="theme-sample" style={{ color: t.text }}>Aa</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="option-group">
              <label className="option-label">Crowd Size Presets</label>
              <div className="preset-grid">
                {CROWD_PRESETS.map(p => (
                  <button
                    key={p.label}
                    className={`btn btn-preset ${selectedPreset === p.label ? 'active' : ''}`}
                    onClick={() => applyCrowdPreset(p)}
                  >
                    <span className="preset-label">{p.label}</span>
                    <span className="preset-desc">{p.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {selectedCategory && songsInCategory.length > 0 && (
        <section className="setup-section">
          <h2>4. Setlist Preview</h2>
          <button
            className="btn btn-secondary"
            onClick={() => setShowSetlist(!showSetlist)}
          >
            {showSetlist ? 'Hide Setlist' : `Show Setlist (${songsInCategory.length} songs)`}
          </button>
          {showSetlist && (
            <div className="setlist-preview">
              {songsInCategory.map((song, i) => (
                <div key={song.id} className="setlist-item">
                  <span className="setlist-num">{i + 1}</span>
                  <span className="setlist-title">{song.title}</span>
                  <span className="setlist-artist">{song.artist}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {selectedCategory && (
        <section className="setup-section">
          <h2>5. Start Game</h2>
          <p>{songsInCategory.length} songs available in {selectedCategory}</p>
          {!canStart && (
            <p className="warning">Need at least 10 songs to start a game</p>
          )}
          <button
            className="btn btn-start"
            onClick={handleStart}
            disabled={!canStart}
          >
            Start Game
          </button>
        </section>
      )}
    </div>
  )
}

export default SetupScreen

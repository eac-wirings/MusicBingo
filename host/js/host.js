// ---- State ----
let selectedCategory = null
let winPattern = 'single_line'
let autoAdvance = true
let randomDrink = true
let gameState = null
let ws = null
let drinkTimer = null
let drinkBreakActive = false

const WIN_PATTERNS = [
  { value: 'single_line', label: 'Line' },
  { value: 'double_line', label: '2 Lines' },
  { value: 'four_corners', label: 'Corners' },
  { value: 'postage_stamp', label: 'Stamp' },
  { value: 'blackout', label: 'Blackout' },
]

// ---- Screens ----
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'))
  document.getElementById(`screen-${name}`).classList.add('active')
}

// ---- Loading: wait for library ----
async function init() {
  const loadingMsg = document.getElementById('loading-msg')

  // Poll until library is loaded on the laptop
  while (true) {
    try {
      const res = await fetch('/api/library')
      if (res.ok) {
        const data = await res.json()
        buildSetupScreen(data)
        showScreen('setup')
        return
      }
    } catch {}
    loadingMsg.textContent = 'Waiting for library to load on laptop...'
    await new Promise(r => setTimeout(r, 2000))
  }
}

// ---- Setup Screen ----
function buildSetupScreen(library) {
  document.getElementById('library-name').textContent = `${library.name} - ${library.totalSongs} songs`

  // Category buttons
  const catList = document.getElementById('category-list')
  catList.innerHTML = ''
  for (const cat of library.categories) {
    const btn = document.createElement('button')
    btn.className = 'category-btn'
    btn.innerHTML = `${cat.name}<span class="cat-count">${cat.songCount} songs</span>`
    btn.addEventListener('click', () => selectCategory(cat.name, cat.songCount))
    catList.appendChild(btn)
  }

  // Win pattern buttons
  const patternBtns = document.getElementById('pattern-btns')
  patternBtns.innerHTML = ''
  for (const p of WIN_PATTERNS) {
    const btn = document.createElement('button')
    btn.className = `btn-option${p.value === winPattern ? ' selected' : ''}`
    btn.textContent = p.label
    btn.addEventListener('click', () => {
      winPattern = p.value
      patternBtns.querySelectorAll('.btn-option').forEach(b => b.classList.remove('selected'))
      btn.classList.add('selected')
    })
    patternBtns.appendChild(btn)
  }

  // Auto-advance
  document.getElementById('auto-advance').addEventListener('change', (e) => {
    autoAdvance = e.target.checked
  })

  // Random drink
  document.getElementById('random-drink').addEventListener('change', (e) => {
    randomDrink = e.target.checked
  })

  // Start game button
  document.getElementById('btn-start-game').addEventListener('click', startGame)
}

function selectCategory(name, songCount) {
  selectedCategory = name
  document.querySelectorAll('.category-btn').forEach(b => b.classList.remove('selected'))
  event.currentTarget.classList.add('selected')

  document.getElementById('config-section').style.display = 'block'
  document.getElementById('song-count').textContent = `${Math.min(songCount, 48)} songs will be used`
}

async function startGame() {
  if (!selectedCategory) return

  try {
    const res = await fetch('/api/host/start-game', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: selectedCategory,
        winPattern,
        autoAdvance,
        cardSize: 5,
      }),
    })

    if (!res.ok) {
      const err = await res.json()
      alert(err.error || 'Failed to start game')
      return
    }

    gameState = await res.json()
    showScreen('game')
    connectWebSocket()
    updateGameUI()
  } catch (err) {
    alert('Failed to connect to server')
  }
}

// ---- Game Screen ----
function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  ws = new WebSocket(`${protocol}//${location.host}?role=host`)

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.type === 'game_state') {
      gameState = msg.state
      updateGameUI()
    }
  }

  ws.onclose = () => {
    setTimeout(connectWebSocket, 2000)
  }
}

function updateGameUI() {
  if (!gameState) return

  document.getElementById('game-id').textContent = `Game #${gameState.gameId}`

  // If drink break is active, don't update the normal UI
  if (drinkBreakActive) return

  // Hide all sections
  document.getElementById('game-lobby').style.display = 'none'
  document.getElementById('game-playing').style.display = 'none'
  document.getElementById('game-pending').style.display = 'none'
  document.getElementById('game-over').style.display = 'none'
  document.getElementById('game-drink').style.display = 'none'

  switch (gameState.status) {
    case 'lobby':
      document.getElementById('game-lobby').style.display = 'block'
      document.getElementById('game-status').textContent = 'Lobby'
      document.getElementById('player-count').textContent = `${gameState.players.length} players`
      generatePlayerQR()
      if (gameState.players.length > 0) {
        document.getElementById('btn-start-playing').style.display = 'block'
      }
      break

    case 'playing': {
      document.getElementById('game-playing').style.display = 'block'
      document.getElementById('game-status').textContent = `Song ${gameState.currentSongIndex + 1} / ${gameState.playlist.length}`
      // Always show current song to host
      const playingSong = gameState.playlist[gameState.currentSongIndex]
      if (playingSong) {
        document.getElementById('revealed-song').style.display = 'block'
        document.getElementById('revealed-title').textContent = playingSong.title
        document.getElementById('revealed-artist').textContent = playingSong.artist
      }
      document.getElementById('btn-reveal').style.display = 'inline-block'
      document.getElementById('btn-next').style.display = 'none'
      updatePlayerBadges()
      break
    }

    case 'revealing':
      document.getElementById('game-playing').style.display = 'block'
      document.getElementById('game-status').textContent = `Song ${gameState.currentSongIndex + 1} / ${gameState.playlist.length}`
      if (gameState.currentSong) {
        document.getElementById('revealed-song').style.display = 'block'
        document.getElementById('revealed-title').textContent = gameState.currentSong.title
        document.getElementById('revealed-artist').textContent = gameState.currentSong.artist
      }
      document.getElementById('btn-reveal').style.display = 'none'
      document.getElementById('btn-next').style.display = 'inline-block'
      updatePlayerBadges()
      break

    case 'pending_verification':
      document.getElementById('game-pending').style.display = 'block'
      document.getElementById('game-status').textContent = 'BINGO Called!'
      document.getElementById('pending-player').textContent = gameState.pendingWinnerName || 'Unknown'
      break

    case 'game_over':
      document.getElementById('game-over').style.display = 'block'
      document.getElementById('game-status').textContent = 'Game Over'
      if (gameState.winner) {
        document.getElementById('winner-name').textContent = `${gameState.winner.avatar || ''} ${gameState.winner.name} wins!`
      }
      break
  }
}

function updatePlayerBadges() {
  const container = document.getElementById('players-ingame')
  container.innerHTML = ''
  // Sort by mark count descending
  const sorted = [...gameState.players].sort((a, b) => b.markCount - a.markCount)
  for (const p of sorted) {
    const badge = document.createElement('span')
    badge.className = 'player-badge'
    badge.innerHTML = `${p.avatar} ${p.name} <span class="mark-count">${p.markCount}</span>`
    container.appendChild(badge)
  }
}

async function generatePlayerQR() {
  try {
    const res = await fetch('/api/server-info')
    if (!res.ok) return
    const info = await res.json()
    const joinUrl = info.url

    document.getElementById('player-url').textContent = joinUrl
    const img = document.getElementById('player-qr')
    img.src = `/api/qr?data=${encodeURIComponent(joinUrl)}`
    img.style.display = 'block'
  } catch {}
}

async function gameAction(action) {
  try {
    const res = await fetch('/api/host/game-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    })
    if (res.ok) {
      gameState = await res.json()
      updateGameUI()
    }
  } catch (err) {
    console.error('Game action failed:', err)
  }
}

async function endGame() {
  try {
    await fetch('/api/host/end-game', { method: 'POST' })
    // Go back to setup
    selectedCategory = null
    gameState = null
    if (ws) { ws.close(); ws = null }
    init()
  } catch {}
}

// ---- Drink Break ----
function scheduleDrinkBreak() {
  if (!randomDrink) return
  if (drinkTimer) clearTimeout(drinkTimer)

  // Random time within first 5 minutes (30s - 300s)
  const delayMs = (30 + Math.floor(Math.random() * 270)) * 1000
  console.log(`Drink break scheduled in ${Math.round(delayMs / 1000)}s`)

  drinkTimer = setTimeout(async () => {
    if (!gameState || gameState.status === 'game_over' || gameState.status === 'lobby') return
    await triggerDrinkBreak()
  }, delayMs)
}

async function triggerDrinkBreak() {
  try {
    const res = await fetch('/api/host/drink-break', { method: 'POST' })
    if (!res.ok) return
    const data = await res.json()

    drinkBreakActive = true

    // Hide all game sections, show drink
    document.getElementById('game-lobby').style.display = 'none'
    document.getElementById('game-playing').style.display = 'none'
    document.getElementById('game-pending').style.display = 'none'
    document.getElementById('game-over').style.display = 'none'
    document.getElementById('game-drink').style.display = 'block'

    document.getElementById('game-status').textContent = 'DRINK BREAK!'
    document.getElementById('drink-player').textContent = `${data.playerAvatar} ${data.playerName}`
    document.getElementById('drink-action').textContent = data.action
  } catch (err) {
    console.error('Drink break failed:', err)
  }
}

async function resumeFromDrink() {
  drinkBreakActive = false
  document.getElementById('game-drink').style.display = 'none'
  // Resume the engine (restarts auto-advance and re-emits state so audio replays)
  await gameAction('resume')
}

// ---- Wire up buttons ----
document.getElementById('btn-start-playing').addEventListener('click', () => {
  gameAction('start')
  scheduleDrinkBreak()
})
document.getElementById('btn-reveal').addEventListener('click', () => gameAction('reveal'))
document.getElementById('btn-next').addEventListener('click', () => gameAction('next-song'))
document.getElementById('btn-confirm').addEventListener('click', () => gameAction('confirm-win'))
document.getElementById('btn-deny').addEventListener('click', () => gameAction('deny-win'))
document.getElementById('btn-new-round').addEventListener('click', () => {
  gameAction('new-round')
  scheduleDrinkBreak()
})
document.getElementById('btn-end-game').addEventListener('click', endGame)
document.getElementById('btn-exit').addEventListener('click', endGame)
document.getElementById('btn-resume-game').addEventListener('click', resumeFromDrink)

// ---- Start ----
init()

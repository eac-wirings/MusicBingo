// Load player data from session
const playerId = sessionStorage.getItem('playerId')
const playerName = sessionStorage.getItem('playerName')
const cardData = JSON.parse(sessionStorage.getItem('card') || 'null')
const songsData = JSON.parse(sessionStorage.getItem('songs') || '[]')

if (!playerId || !cardData) {
  window.location.href = 'index.html'
}

// Build song lookup
const songLookup = {}
for (const s of songsData) {
  songLookup[s.id] = s
}

const playerAvatar = sessionStorage.getItem('playerAvatar') || ''

// Display player name with avatar
document.getElementById('player-name-display').textContent = `${playerAvatar} ${playerName}`

// Track marks locally
const localMarks = new Set()

// Render bingo card
function renderCard() {
  const container = document.getElementById('bingo-card')
  container.innerHTML = ''
  container.style.gridTemplateColumns = `repeat(${cardData.size}, 1fr)`
  container.style.gridTemplateRows = `repeat(${cardData.size}, 1fr)`

  for (let r = 0; r < cardData.size; r++) {
    for (let c = 0; c < cardData.size; c++) {
      const cellId = cardData.grid[r][c]
      const cell = document.createElement('button')
      cell.className = 'card-cell'
      cell.dataset.songId = cellId
      cell.dataset.row = r
      cell.dataset.col = c

      if (cellId === 'FREE') {
        cell.textContent = 'FREE'
        cell.classList.add('free', 'marked')
      } else {
        const song = songLookup[cellId]
        if (song) {
          const titleEl = document.createElement('span')
          titleEl.className = 'cell-title'
          titleEl.textContent = song.title
          cell.appendChild(titleEl)

          const artistEl = document.createElement('span')
          artistEl.className = 'cell-artist'
          artistEl.textContent = song.artist
          cell.appendChild(artistEl)
        }

        if (localMarks.has(cellId)) {
          cell.classList.add('marked')
        }

        cell.addEventListener('click', () => handleCellTap(cellId, cell))
      }

      container.appendChild(cell)
    }
  }
}

function handleCellTap(songId, cellElement) {
  if (localMarks.has(songId)) {
    // Unmark locally (optimistic)
    localMarks.delete(songId)
    cellElement.classList.remove('marked')
  } else {
    // Mark locally (optimistic) and send to server
    localMarks.add(songId)
    cellElement.classList.add('marked')
    window.bingoWs.markSquare(songId)
  }
}

// Connect WebSocket
window.bingoWs = new BingoWebSocket(playerId)

const connectionDot = document.getElementById('connection-dot')
const gameStatus = document.getElementById('game-status')
const winOverlay = document.getElementById('win-overlay')
const winMessage = document.getElementById('win-message')

window.bingoWs.on('connected', () => {
  connectionDot.className = 'connection-dot connected'
})

window.bingoWs.on('disconnected', () => {
  connectionDot.className = 'connection-dot disconnected'
})

window.bingoWs.on('game_state', (msg) => {
  const state = msg.state
  switch (state.status) {
    case 'lobby':
      gameStatus.textContent = `${state.players.length} players`
      break
    case 'playing':
      gameStatus.textContent = `Song ${state.currentSongIndex + 1} of ${state.playlist.length}`
      break
    case 'revealing':
      gameStatus.textContent = 'Mark your card!'
      break
    case 'pending_verification':
      gameStatus.textContent = 'BINGO called!'
      break
    case 'game_over':
      gameStatus.textContent = 'Game Over!'
      break
  }
})

window.bingoWs.on('song_playing', (msg) => {
  gameStatus.textContent = `Song ${msg.songIndex + 1} of ${msg.totalSongs}`
})

window.bingoWs.on('song_reveal', (msg) => {
  gameStatus.textContent = 'Mark your card!'
  // Highlight the revealed song on the card if present
  const cells = document.querySelectorAll('.card-cell')
  cells.forEach(cell => {
    cell.classList.remove('revealed')
    if (cell.dataset.songId === msg.songId) {
      cell.classList.add('revealed')
    }
  })
})

window.bingoWs.on('penalty', (msg) => {
  // Server removed a mark due to wrong mark penalty
  localMarks.delete(msg.removedSongId)
  const cell = document.querySelector(`[data-song-id="${msg.removedSongId}"]`)
  if (cell) {
    cell.classList.remove('marked')
    cell.classList.add('penalty-flash')
    setTimeout(() => cell.classList.remove('penalty-flash'), 1000)
  }
})

window.bingoWs.on('mark_confirmed', (msg) => {
  if (!msg.success) {
    // Revert optimistic mark
    localMarks.delete(msg.songId)
    const cell = document.querySelector(`[data-song-id="${msg.songId}"]`)
    if (cell) {
      cell.classList.remove('marked')
      cell.classList.add('wrong-flash')
      setTimeout(() => cell.classList.remove('wrong-flash'), 800)
    }
    if (msg.reason) {
      showWrongToast(msg.reason)
    }
  }
})

window.bingoWs.on('game_over', (msg) => {
  if (msg.winnerId === playerId) {
    winMessage.textContent = 'You got BINGO!'
  } else {
    winMessage.textContent = `${msg.winnerName} got BINGO!`
  }
  winOverlay.style.display = 'flex'
})

// Update card data if server sends it (on reconnect)
window.bingoWs.on('card_data', (msg) => {
  Object.assign(cardData, msg.card)
  for (const s of msg.songs) {
    songLookup[s.id] = s
  }
  renderCard()
})

// Drink break overlay — stays for 30 seconds
function showDrinkOverlay(chosenName, chosenAvatar, action) {
  // Remove existing overlay if any
  const existing = document.querySelector('.drink-overlay')
  if (existing) existing.remove()

  const isMe = chosenName === playerName

  const overlay = document.createElement('div')
  overlay.className = 'drink-overlay'
  overlay.innerHTML = `
    <div class="drink-overlay-content">
      <div class="drink-emoji">${isMe ? '🍺' : '🎉'}</div>
      <h2 class="drink-overlay-title">DRINK BREAK!</h2>
      <p class="drink-overlay-player">${chosenAvatar} ${chosenName}</p>
      <p class="drink-overlay-action">${isMe ? action : `${chosenName}: ${action}`}</p>
    </div>
  `
  document.body.appendChild(overlay)

  // Remove after 30 seconds
  setTimeout(() => {
    overlay.classList.add('drink-fading')
    setTimeout(() => overlay.remove(), 500)
  }, 30000)
}

// Wrong answer toast
function showWrongToast(message) {
  const existing = document.querySelector('.wrong-toast')
  if (existing) existing.remove()

  const toast = document.createElement('div')
  toast.className = 'wrong-toast'
  toast.textContent = message
  document.body.appendChild(toast)

  setTimeout(() => {
    toast.classList.add('fading')
    setTimeout(() => toast.remove(), 400)
  }, 2500)
}

// Drink break — show full-screen overlay for 30 seconds
window.bingoWs.on('drink_break', (msg) => {
  showDrinkOverlay(msg.playerName, msg.playerAvatar, msg.action)
})

// Waiting screen — host ended game
const waitingOverlay = document.getElementById('waiting-overlay')

window.bingoWs.on('waiting', (msg) => {
  waitingOverlay.style.display = 'flex'
  sessionStorage.removeItem('playerId')
  sessionStorage.removeItem('playerName')
  sessionStorage.removeItem('playerAvatar')
  sessionStorage.removeItem('card')
  sessionStorage.removeItem('songs')
  const pollForGame = setInterval(async () => {
    try {
      const res = await fetch('/api/game')
      if (res.ok) {
        clearInterval(pollForGame)
        window.location.href = 'index.html'
      }
    } catch {}
  }, 2000)
})

// Initial render
renderCard()

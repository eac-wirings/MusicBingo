const form = document.getElementById('join-form')
const nameInput = document.getElementById('player-name')
const joinBtn = document.getElementById('join-btn')
const errorMsg = document.getElementById('error-msg')
const statusMsg = document.getElementById('status-msg')
const avatarPicker = document.getElementById('avatar-picker')
const avatarGrid = document.getElementById('avatar-grid')
const selectedAvatarInput = document.getElementById('selected-avatar')

let selectedAvatar = ''

// Check if already joined
const existingPlayerId = sessionStorage.getItem('playerId')
if (existingPlayerId) {
  window.location.href = 'game.html'
}

// Load available avatars when name is entered
nameInput.addEventListener('input', () => {
  if (nameInput.value.trim().length > 0 && avatarGrid.children.length === 0) {
    loadAvatars()
  }
})

async function loadAvatars() {
  try {
    const res = await fetch('/api/avatars')
    if (!res.ok) return
    const data = await res.json()
    if (data.avatars && data.avatars.length > 0) {
      avatarGrid.innerHTML = ''
      for (const emoji of data.avatars) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'avatar-btn'
        btn.textContent = emoji
        btn.addEventListener('click', () => {
          document.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('selected'))
          btn.classList.add('selected')
          selectedAvatar = emoji
          selectedAvatarInput.value = emoji
        })
        avatarGrid.appendChild(btn)
      }
      avatarPicker.style.display = 'block'
    }
  } catch {
    // Avatars are optional, continue without
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()

  const name = nameInput.value.trim()
  if (!name) return

  joinBtn.disabled = true
  joinBtn.textContent = 'Joining...'
  errorMsg.style.display = 'none'

  try {
    const body = { name }
    if (selectedAvatar) body.avatar = selectedAvatar

    const res = await fetch('/api/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      const data = await res.json()
      throw new Error(data.error || 'Failed to join')
    }

    const data = await res.json()

    // Store player data in session
    sessionStorage.setItem('playerId', data.playerId)
    sessionStorage.setItem('playerName', name)
    sessionStorage.setItem('playerAvatar', data.avatar || '')
    sessionStorage.setItem('card', JSON.stringify(data.card))
    sessionStorage.setItem('songs', JSON.stringify(data.songs))

    // Navigate to game
    window.location.href = 'game.html'
  } catch (err) {
    errorMsg.textContent = err.message || 'Could not join the game. Is the host running?'
    errorMsg.style.display = 'block'
    joinBtn.disabled = false
    joinBtn.textContent = 'Join Game'
  }
})

// Check if a game is active
async function checkGame() {
  try {
    const res = await fetch('/api/health')
    if (res.ok) {
      statusMsg.textContent = 'Game server is running. Enter your name to join!'
      loadAvatars()
    }
  } catch {
    statusMsg.textContent = 'Waiting for game to start...'
  }
}

checkGame()

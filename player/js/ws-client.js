class BingoWebSocket {
  constructor(playerId) {
    this.playerId = playerId
    this.ws = null
    this.listeners = {}
    this.reconnectDelay = 1000
    this.maxReconnectDelay = 30000
    this.connected = false
    this.connect()
  }

  connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${protocol}//${location.host}?playerId=${this.playerId}`

    this.ws = new WebSocket(url)

    this.ws.onopen = () => {
      console.log('WebSocket connected')
      this.connected = true
      this.reconnectDelay = 1000
      this.emit('connected')
    }

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data)
        this.emit(msg.type, msg)
      } catch (err) {
        console.error('Invalid message:', err)
      }
    }

    this.ws.onclose = () => {
      console.log('WebSocket disconnected')
      this.connected = false
      this.emit('disconnected')
      this.scheduleReconnect()
    }

    this.ws.onerror = (err) => {
      console.error('WebSocket error:', err)
    }
  }

  scheduleReconnect() {
    setTimeout(() => {
      console.log(`Reconnecting (delay: ${this.reconnectDelay}ms)...`)
      this.connect()
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay)
    }, this.reconnectDelay)
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg))
    }
  }

  markSquare(songId) {
    this.send({ type: 'mark_square', songId })
  }

  on(event, callback) {
    if (!this.listeners[event]) {
      this.listeners[event] = []
    }
    this.listeners[event].push(callback)
  }

  emit(event, data) {
    const callbacks = this.listeners[event] || []
    for (const cb of callbacks) {
      cb(data)
    }
  }
}

// Keep-alive ping every 25 seconds
setInterval(() => {
  if (window.bingoWs && window.bingoWs.connected) {
    window.bingoWs.send({ type: 'ping' })
  }
}, 25000)

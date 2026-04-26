export type TransitionStyle = 'crossfade' | 'stinger' | 'cut'

export interface ClipInfo {
  songId: string
  url: string
  clipStartMs: number
  clipEndMs: number
}

interface PlayingClip {
  source: AudioBufferSourceNode
  gain: GainNode
  songId: string
  startTime: number // audioContext.currentTime when this clip started
  clipStartMs: number
  clipEndMs: number
  duration: number // clip duration in seconds
}

export class AudioEngine {
  private ctx: AudioContext
  private masterGain: GainNode
  private currentClip: PlayingClip | null = null
  private nextBuffer: { buffer: AudioBuffer; clip: ClipInfo } | null = null
  private preloadTimer: number | null = null
  private transitionStyle: TransitionStyle = 'crossfade'
  private crossfadeDuration: number = 0.8 // seconds — snappy transition
  private stingerBuffer: AudioBuffer | null = null

  // Callbacks
  onProgress: ((elapsed: number, total: number) => void) | null = null
  onClipEnded: (() => void) | null = null

  private progressInterval: number | null = null
  private bufferCache = new Map<string, AudioBuffer>()

  constructor() {
    this.ctx = new AudioContext()
    this.masterGain = this.ctx.createGain()
    this.masterGain.connect(this.ctx.destination)
  }

  async resumeContext(): Promise<void> {
    if (this.ctx.state === 'suspended') {
      console.log('[AudioEngine] Resuming suspended AudioContext...')
      await this.ctx.resume()
      console.log(`[AudioEngine] AudioContext state: ${this.ctx.state}`)
    }
  }

  setVolume(value: number): void {
    // value 0-1
    this.masterGain.gain.setValueAtTime(
      Math.max(0.0001, value),
      this.ctx.currentTime,
    )
  }

  getVolume(): number {
    return this.masterGain.gain.value
  }

  setTransitionStyle(style: TransitionStyle): void {
    this.transitionStyle = style
  }

  setCrossfadeDuration(seconds: number): void {
    this.crossfadeDuration = seconds
  }

  async loadStinger(url: string): Promise<void> {
    try {
      const response = await fetch(url)
      const arrayBuffer = await response.arrayBuffer()
      this.stingerBuffer = await this.ctx.decodeAudioData(arrayBuffer)
    } catch (err) {
      console.warn('Failed to load stinger audio:', err)
    }
  }

  private async fetchAndDecode(url: string): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(url)
    if (cached) return cached

    console.log(`[AudioEngine] Fetching: ${url}`)
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Failed to fetch audio: ${response.status} ${response.statusText}`)
    }
    const arrayBuffer = await response.arrayBuffer()
    console.log(`[AudioEngine] Decoding ${arrayBuffer.byteLength} bytes...`)
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer)
    console.log(`[AudioEngine] Decoded: ${audioBuffer.duration.toFixed(1)}s, ${audioBuffer.sampleRate}Hz`)
    this.bufferCache.set(url, audioBuffer)
    return audioBuffer
  }

  async preloadClip(clip: ClipInfo): Promise<void> {
    try {
      const buffer = await this.fetchAndDecode(clip.url)
      this.nextBuffer = { buffer, clip }
    } catch (err) {
      console.warn(`Failed to preload clip ${clip.songId}:`, err)
      this.nextBuffer = null
    }
  }

  async playClip(clip: ClipInfo, nextClip?: ClipInfo): Promise<void> {
    // Resume context if suspended (autoplay policy)
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume()
    }

    let buffer: AudioBuffer

    // Use preloaded buffer if available for this clip
    if (this.nextBuffer && this.nextBuffer.clip.songId === clip.songId) {
      buffer = this.nextBuffer.buffer
      this.nextBuffer = null
    } else {
      buffer = await this.fetchAndDecode(clip.url)
    }

    const clipStartSec = clip.clipStartMs / 1000
    const clipEndSec = clip.clipEndMs / 1000
    const clipDuration = clipEndSec - clipStartSec

    // Create source and gain
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(1, this.ctx.currentTime)
    source.connect(gain)
    gain.connect(this.masterGain)

    const now = this.ctx.currentTime

    // Handle transition from previous clip
    if (this.currentClip) {
      const prevGain = this.currentClip.gain

      switch (this.transitionStyle) {
        case 'crossfade': {
          // Equal-power crossfade: old clip fades out, new clip fades in
          const fadeTime = this.crossfadeDuration
          prevGain.gain.setValueAtTime(prevGain.gain.value, now)
          prevGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeTime)
          // New clip fades in
          gain.gain.setValueAtTime(0.0001, now)
          gain.gain.exponentialRampToValueAtTime(1, now + fadeTime)
          // Stop old source after fade
          this.currentClip.source.stop(now + fadeTime + 0.1)
          break
        }
        case 'stinger': {
          // Play stinger SFX, cut old clip, start new after stinger
          if (this.stingerBuffer) {
            const stingerSource = this.ctx.createBufferSource()
            stingerSource.buffer = this.stingerBuffer
            stingerSource.connect(this.masterGain)
            stingerSource.start(now)
          }
          // Quick fade out old clip
          prevGain.gain.setValueAtTime(prevGain.gain.value, now)
          prevGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3)
          this.currentClip.source.stop(now + 0.4)
          // Slight delay on new clip
          gain.gain.setValueAtTime(0.0001, now)
          gain.gain.exponentialRampToValueAtTime(1, now + 0.5)
          break
        }
        case 'cut':
        default: {
          // Hard cut
          this.currentClip.source.stop(now)
          break
        }
      }
    }

    // Start the new clip
    source.start(0, clipStartSec, clipDuration)

    this.currentClip = {
      source,
      gain,
      songId: clip.songId,
      startTime: now,
      clipStartMs: clip.clipStartMs,
      clipEndMs: clip.clipEndMs,
      duration: clipDuration,
    }

    // Set up ended callback
    source.onended = () => {
      if (this.currentClip?.source === source) {
        this.stopProgressTracking()
        this.onClipEnded?.()
      }
    }

    // Start progress tracking
    this.startProgressTracking()

    // Schedule preload of next clip 5 seconds before this clip ends
    if (nextClip) {
      const preloadDelay = Math.max(0, (clipDuration - 5)) * 1000
      this.preloadTimer = window.setTimeout(() => {
        this.preloadClip(nextClip)
      }, preloadDelay)
    }
  }

  private startProgressTracking(): void {
    this.stopProgressTracking()
    this.progressInterval = window.setInterval(() => {
      if (!this.currentClip) return
      const elapsed = this.ctx.currentTime - this.currentClip.startTime
      const total = this.currentClip.duration
      this.onProgress?.(Math.min(elapsed, total), total)
    }, 100)
  }

  private stopProgressTracking(): void {
    if (this.progressInterval !== null) {
      clearInterval(this.progressInterval)
      this.progressInterval = null
    }
  }

  getProgress(): { elapsed: number; total: number } | null {
    if (!this.currentClip) return null
    const elapsed = this.ctx.currentTime - this.currentClip.startTime
    return {
      elapsed: Math.min(elapsed, this.currentClip.duration),
      total: this.currentClip.duration,
    }
  }

  stop(): void {
    if (this.preloadTimer !== null) {
      clearTimeout(this.preloadTimer)
      this.preloadTimer = null
    }
    this.stopProgressTracking()

    if (this.currentClip) {
      try {
        this.currentClip.source.stop()
      } catch {
        // Already stopped
      }
      this.currentClip = null
    }
  }

  destroy(): void {
    this.stop()
    this.bufferCache.clear()
    this.nextBuffer = null
    this.ctx.close()
  }
}

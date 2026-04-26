import type { BingoCard, MatchedSong } from './types'

function shuffle<T>(array: T[]): T[] {
  const arr = [...array]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function generateCard(playlist: MatchedSong[], size: number = 5): BingoCard {
  const cellCount = size * size
  const hasFreeSpace = true // all sizes get a free space
  const actualNeed = hasFreeSpace ? cellCount - 1 : cellCount

  if (playlist.length < actualNeed) {
    throw new Error(`Need at least ${actualNeed} songs, got ${playlist.length}`)
  }

  // Pick random songs from playlist
  const selected = shuffle(playlist).slice(0, actualNeed)
  const songIds = selected.map(s => s.id)

  // Build grid
  const grid: (string | 'FREE')[][] = []
  let songIndex = 0
  const centerRow = Math.floor(size / 2)
  const centerCol = Math.floor(size / 2)

  for (let r = 0; r < size; r++) {
    const row: (string | 'FREE')[] = []
    for (let c = 0; c < size; c++) {
      if (hasFreeSpace && r === centerRow && c === centerCol) {
        row.push('FREE')
      } else {
        row.push(songIds[songIndex++])
      }
    }
    grid.push(row)
  }

  return { grid, size }
}

export function generateUniqueCards(
  playlist: MatchedSong[],
  count: number,
  size: number = 5
): BingoCard[] {
  const cards: BingoCard[] = []
  const seen = new Set<string>()

  for (let i = 0; i < count; i++) {
    let card: BingoCard
    let key: string
    let attempts = 0

    do {
      card = generateCard(playlist, size)
      key = card.grid.flat().join(',')
      attempts++
    } while (seen.has(key) && attempts < 100)

    seen.add(key)
    cards.push(card)
  }

  return cards
}

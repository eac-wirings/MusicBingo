import type { BingoCard, WinPattern } from './types'

type IsMarked = (r: number, c: number) => boolean

function makeIsMarked(card: BingoCard, marks: Set<string>): IsMarked {
  return (r: number, c: number) => {
    const cell = card.grid[r][c]
    return cell === 'FREE' || marks.has(cell)
  }
}

function checkSingleLine(size: number, isMarked: IsMarked): boolean {
  // Rows
  for (let r = 0; r < size; r++) {
    let complete = true
    for (let c = 0; c < size; c++) {
      if (!isMarked(r, c)) { complete = false; break }
    }
    if (complete) return true
  }
  // Columns
  for (let c = 0; c < size; c++) {
    let complete = true
    for (let r = 0; r < size; r++) {
      if (!isMarked(r, c)) { complete = false; break }
    }
    if (complete) return true
  }
  // Diagonals
  let diag1 = true, diag2 = true
  for (let i = 0; i < size; i++) {
    if (!isMarked(i, i)) diag1 = false
    if (!isMarked(i, size - 1 - i)) diag2 = false
  }
  return diag1 || diag2
}

function countCompletedLines(size: number, isMarked: IsMarked): number {
  let count = 0
  // Rows
  for (let r = 0; r < size; r++) {
    let complete = true
    for (let c = 0; c < size; c++) {
      if (!isMarked(r, c)) { complete = false; break }
    }
    if (complete) count++
  }
  // Columns
  for (let c = 0; c < size; c++) {
    let complete = true
    for (let r = 0; r < size; r++) {
      if (!isMarked(r, c)) { complete = false; break }
    }
    if (complete) count++
  }
  // Diagonals
  let diag1 = true, diag2 = true
  for (let i = 0; i < size; i++) {
    if (!isMarked(i, i)) diag1 = false
    if (!isMarked(i, size - 1 - i)) diag2 = false
  }
  if (diag1) count++
  if (diag2) count++
  return count
}

function checkFourCorners(size: number, isMarked: IsMarked): boolean {
  return isMarked(0, 0) && isMarked(0, size - 1) && isMarked(size - 1, 0) && isMarked(size - 1, size - 1)
}

function checkTShape(size: number, isMarked: IsMarked): boolean {
  // Top row + middle column
  const midCol = Math.floor(size / 2)
  for (let c = 0; c < size; c++) {
    if (!isMarked(0, c)) return false
  }
  for (let r = 1; r < size; r++) {
    if (!isMarked(r, midCol)) return false
  }
  return true
}

function checkXShape(size: number, isMarked: IsMarked): boolean {
  // Both diagonals
  for (let i = 0; i < size; i++) {
    if (!isMarked(i, i)) return false
    if (!isMarked(i, size - 1 - i)) return false
  }
  return true
}

function checkPostageStamp(size: number, isMarked: IsMarked): boolean {
  // Any 2x2 block
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      if (isMarked(r, c) && isMarked(r, c + 1) && isMarked(r + 1, c) && isMarked(r + 1, c + 1)) {
        return true
      }
    }
  }
  return false
}

function checkBlackout(size: number, isMarked: IsMarked): boolean {
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isMarked(r, c)) return false
    }
  }
  return true
}

export function checkWinPattern(pattern: WinPattern, card: BingoCard, marks: Set<string>): boolean {
  const { size } = card
  const isMarked = makeIsMarked(card, marks)

  switch (pattern) {
    case 'single_line': return checkSingleLine(size, isMarked)
    case 'double_line': return countCompletedLines(size, isMarked) >= 2
    case 'four_corners': return checkFourCorners(size, isMarked)
    case 't_shape': return checkTShape(size, isMarked)
    case 'x_shape': return checkXShape(size, isMarked)
    case 'postage_stamp': return checkPostageStamp(size, isMarked)
    case 'blackout': return checkBlackout(size, isMarked)
  }
}

/**
 * Returns the number of marks still needed to win.
 * Returns 0 if already winning, 1 if near-miss, etc.
 */
export function marksToWin(pattern: WinPattern, card: BingoCard, marks: Set<string>): number {
  const { size } = card
  const isMarked = makeIsMarked(card, marks)

  switch (pattern) {
    case 'single_line': return marksToSingleLine(size, isMarked)
    case 'double_line': return marksToDoubleLine(size, isMarked)
    case 'four_corners': return marksToFourCorners(size, isMarked)
    case 't_shape': return marksToTShape(size, isMarked)
    case 'x_shape': return marksToXShape(size, isMarked)
    case 'postage_stamp': return marksToPostageStamp(size, isMarked)
    case 'blackout': return marksToBlackout(size, isMarked)
  }
}

function marksToSingleLine(size: number, isMarked: IsMarked): number {
  let minMissing = size + 1
  // Rows
  for (let r = 0; r < size; r++) {
    let missing = 0
    for (let c = 0; c < size; c++) if (!isMarked(r, c)) missing++
    minMissing = Math.min(minMissing, missing)
  }
  // Columns
  for (let c = 0; c < size; c++) {
    let missing = 0
    for (let r = 0; r < size; r++) if (!isMarked(r, c)) missing++
    minMissing = Math.min(minMissing, missing)
  }
  // Diagonals
  let d1 = 0, d2 = 0
  for (let i = 0; i < size; i++) {
    if (!isMarked(i, i)) d1++
    if (!isMarked(i, size - 1 - i)) d2++
  }
  minMissing = Math.min(minMissing, d1, d2)
  return minMissing
}

function marksToDoubleLine(size: number, isMarked: IsMarked): number {
  // Collect missing counts for all lines, take two smallest
  const missing: number[] = []
  for (let r = 0; r < size; r++) {
    let m = 0
    for (let c = 0; c < size; c++) if (!isMarked(r, c)) m++
    missing.push(m)
  }
  for (let c = 0; c < size; c++) {
    let m = 0
    for (let r = 0; r < size; r++) if (!isMarked(r, c)) m++
    missing.push(m)
  }
  let d1 = 0, d2 = 0
  for (let i = 0; i < size; i++) {
    if (!isMarked(i, i)) d1++
    if (!isMarked(i, size - 1 - i)) d2++
  }
  missing.push(d1, d2)
  missing.sort((a, b) => a - b)
  return missing[0] + missing[1]
}

function marksToFourCorners(size: number, isMarked: IsMarked): number {
  let m = 0
  if (!isMarked(0, 0)) m++
  if (!isMarked(0, size - 1)) m++
  if (!isMarked(size - 1, 0)) m++
  if (!isMarked(size - 1, size - 1)) m++
  return m
}

function marksToTShape(size: number, isMarked: IsMarked): number {
  const midCol = Math.floor(size / 2)
  let m = 0
  for (let c = 0; c < size; c++) if (!isMarked(0, c)) m++
  for (let r = 1; r < size; r++) if (!isMarked(r, midCol)) m++
  return m
}

function marksToXShape(size: number, isMarked: IsMarked): number {
  let m = 0
  const counted = new Set<string>()
  for (let i = 0; i < size; i++) {
    const k1 = `${i},${i}`
    if (!isMarked(i, i) && !counted.has(k1)) { m++; counted.add(k1) }
    const k2 = `${i},${size - 1 - i}`
    if (!isMarked(i, size - 1 - i) && !counted.has(k2)) { m++; counted.add(k2) }
  }
  return m
}

function marksToPostageStamp(size: number, isMarked: IsMarked): number {
  let minMissing = 5
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      let m = 0
      if (!isMarked(r, c)) m++
      if (!isMarked(r, c + 1)) m++
      if (!isMarked(r + 1, c)) m++
      if (!isMarked(r + 1, c + 1)) m++
      minMissing = Math.min(minMissing, m)
    }
  }
  return minMissing
}

function marksToBlackout(size: number, isMarked: IsMarked): number {
  let m = 0
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isMarked(r, c)) m++
    }
  }
  return m
}

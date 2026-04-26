import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { HallOfFameEntry } from './types'

function getHofPath(): string {
  const userDataPath = app.getPath('userData')
  return path.join(userDataPath, 'hall-of-fame.json')
}

export function loadHallOfFame(): HallOfFameEntry[] {
  try {
    const filePath = getHofPath()
    if (!fs.existsSync(filePath)) return []
    const data = fs.readFileSync(filePath, 'utf-8')
    return JSON.parse(data)
  } catch {
    return []
  }
}

export function saveHallOfFameEntry(entry: HallOfFameEntry): HallOfFameEntry[] {
  const entries = loadHallOfFame()
  entries.unshift(entry) // newest first
  // Keep last 100 entries
  const trimmed = entries.slice(0, 100)
  const filePath = getHofPath()
  fs.writeFileSync(filePath, JSON.stringify(trimmed, null, 2), 'utf-8')
  return trimmed
}

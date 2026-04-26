import fs from 'node:fs'
import path from 'node:path'
import type { Song, MatchedSong, LibraryFile } from './types'

let songDatabase: Song[] = []

export function loadSongDatabase(): Song[] {
  // In dev: __dirname is dist-electron/, data is at ../data/
  const possiblePaths = [
    path.join(__dirname, '../data/songs.json'),
    path.join(process.resourcesPath || '', 'data/songs.json'),
  ]

  for (const p of possiblePaths) {
    try {
      const raw = fs.readFileSync(p, 'utf-8')
      songDatabase = JSON.parse(raw) as Song[]
      console.log(`Loaded ${songDatabase.length} songs from database`)
      return songDatabase
    } catch {
      // Try next path
    }
  }

  console.warn('Could not load song database from any path')
  return []
}

export function getSongDatabase(): Song[] {
  return songDatabase
}

export function getCategories(): string[] {
  const cats = new Set<string>()
  for (const song of songDatabase) {
    for (const cat of song.categories) {
      cats.add(cat)
    }
  }
  return Array.from(cats).sort()
}

export function getSongsByCategory(category: string): Song[] {
  return songDatabase.filter(s => s.categories.includes(category))
}

export interface LibraryLoadResult {
  songs: MatchedSong[]
  categories: string[]
  libraryName: string
  errors: string[]
}

export function loadLibraryFile(filePath: string): LibraryLoadResult {
  const raw = fs.readFileSync(filePath, 'utf-8')
  const library = JSON.parse(raw) as LibraryFile

  const baseDir = path.dirname(filePath)
  const songs: MatchedSong[] = []
  const categories: string[] = []
  const errors: string[] = []
  const seenIds = new Set<string>()

  for (const [categoryName, category] of Object.entries(library.categories)) {
    categories.push(categoryName)
    const folderPath = path.join(baseDir, category.folder)

    for (const libSong of category.songs) {
      const audioPath = path.join(folderPath, libSong.filename)

      // Check file exists
      if (!fs.existsSync(audioPath)) {
        errors.push(`Missing file: ${category.folder}/${libSong.filename}`)
        continue
      }

      if (seenIds.has(libSong.id)) {
        // Song already loaded from another category — just add this category
        const existing = songs.find(s => s.id === libSong.id)
        if (existing && !existing.categories.includes(categoryName)) {
          existing.categories.push(categoryName)
        }
        continue
      }

      seenIds.add(libSong.id)
      songs.push({
        id: libSong.id,
        title: libSong.title,
        artist: libSong.artist,
        year: libSong.year,
        categories: [categoryName],
        clip_start_ms: libSong.clip_start_ms,
        clip_end_ms: libSong.clip_end_ms,
        title_sung_ms: libSong.title_sung_ms,
        filePath: audioPath,
      })
    }
  }

  console.log(`Loaded ${songs.length} songs across ${categories.length} categories from library file`)
  if (errors.length > 0) {
    console.warn(`Library load warnings:\n  ${errors.join('\n  ')}`)
  }

  return {
    songs,
    categories: categories.sort(),
    libraryName: library.name || 'Music Bingo Library',
    errors,
  }
}

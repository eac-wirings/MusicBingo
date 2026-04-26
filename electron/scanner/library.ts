import fs from 'node:fs'
import path from 'node:path'
import type { Song, MatchedSong } from '../game/types'

const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.flac', '.aac'])

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/['']/g, "'")
    .replace(/[""]/g, '"')
    .replace(/[^a-z0-9\s']/g, '')
    .replace(/\b(the|a|an)\b/g, '')
    .replace(/\b(feat|ft|featuring)\b.*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function findAudioFiles(dir: string): Promise<string[]> {
  const results: string[] = []
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      // Skip hidden dirs and node_modules
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      try {
        const subResults = await findAudioFiles(fullPath)
        results.push(...subResults)
      } catch {
        // Permission denied, skip
      }
    } else if (AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      results.push(fullPath)
    }
  }

  return results
}

export async function scanMusicLibrary(
  folderPath: string,
  songDatabase: Song[],
  onProgress?: (scanned: number, total: number) => void
): Promise<MatchedSong[]> {
  console.log(`Scanning music library at: ${folderPath}`)

  // Find all audio files
  const audioFiles = await findAudioFiles(folderPath)
  console.log(`Found ${audioFiles.length} audio files`)

  const matched: MatchedSong[] = []
  const { parseFile } = await import('music-metadata')

  for (let i = 0; i < audioFiles.length; i++) {
    const filePath = audioFiles[i]
    onProgress?.(i + 1, audioFiles.length)

    try {
      const metadata = await parseFile(filePath, { skipCovers: true, duration: false })
      const fileTitle = metadata.common.title || ''
      const fileArtist = metadata.common.artist || ''

      // Try ID3 tag match
      if (fileTitle && fileArtist) {
        const normalTitle = normalize(fileTitle)
        const normalArtist = normalize(fileArtist)

        for (const song of songDatabase) {
          if (song.filePath) continue // Already matched

          const dbTitle = normalize(song.title)
          const dbArtist = normalize(song.artist)

          if (normalTitle.includes(dbTitle) || dbTitle.includes(normalTitle)) {
            if (normalArtist.includes(dbArtist) || dbArtist.includes(normalArtist)) {
              const matchedSong: MatchedSong = { ...song, filePath }
              matched.push(matchedSong)
              song.filePath = filePath // Mark as matched to avoid duplicates
              break
            }
          }
        }
      }

      // Fallback: try filename match
      if (!matched.find(m => m.filePath === filePath)) {
        const fileName = normalize(path.basename(filePath, path.extname(filePath)))
        for (const song of songDatabase) {
          if (song.filePath) continue

          // Check common_filenames
          if (song.common_filenames) {
            for (const cf of song.common_filenames) {
              if (fileName.includes(normalize(cf))) {
                const matchedSong: MatchedSong = { ...song, filePath }
                matched.push(matchedSong)
                song.filePath = filePath
                break
              }
            }
          }

          if (song.filePath) break

          // Check title + artist in filename
          const dbTitle = normalize(song.title)
          const dbArtist = normalize(song.artist)
          if (fileName.includes(dbTitle) && fileName.includes(dbArtist)) {
            const matchedSong: MatchedSong = { ...song, filePath }
            matched.push(matchedSong)
            song.filePath = filePath
            break
          }
        }
      }
    } catch {
      // Could not parse file metadata, skip
    }
  }

  console.log(`Matched ${matched.length} of ${audioFiles.length} files to ${songDatabase.length} database entries`)

  // Reset filePath on database songs (it was used as a flag during matching)
  for (const song of songDatabase) {
    delete song.filePath
  }

  return matched
}

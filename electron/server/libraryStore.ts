import type { MatchedSong } from '../game/types'

let matchedSongs: MatchedSong[] = []
let libraryInfo: { name: string; categories: string[]; errors: string[] } | null = null

export function setLibraryData(
  songs: MatchedSong[],
  info: { name: string; categories: string[]; errors: string[] }
): void {
  matchedSongs = songs
  libraryInfo = info
}

export function getMatchedSongs(): MatchedSong[] {
  return matchedSongs
}

export function getLibraryInfo() {
  return libraryInfo
}

export function isLibraryLoaded(): boolean {
  return matchedSongs.length > 0
}

import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('api', {
  selectLibraryFile: () => ipcRenderer.invoke('select-library-file'),
  loadLibrary: (filePath: string) => ipcRenderer.invoke('load-library', filePath),
  startGame: (config: any) => ipcRenderer.invoke('start-game', config),
  gameAction: (action: string, payload?: any) => ipcRenderer.invoke('game-action', action, payload),
  endGame: () => ipcRenderer.invoke('end-game'),
  getServerInfo: () => ipcRenderer.invoke('get-server-info'),
  getHallOfFame: () => ipcRenderer.invoke('get-hall-of-fame'),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  onGameState: (callback: (state: any) => void) => {
    ipcRenderer.on('game-state', (_event, state) => callback(state))
    return () => { ipcRenderer.removeAllListeners('game-state') }
  },
  onLibraryAutoLoaded: (callback: (data: any) => void) => {
    ipcRenderer.on('library-auto-loaded', (_event, data) => callback(data))
    return () => { ipcRenderer.removeAllListeners('library-auto-loaded') }
  },
  onGameEnded: (callback: () => void) => {
    ipcRenderer.on('game-ended', () => callback())
    return () => { ipcRenderer.removeAllListeners('game-ended') }
  },
  onDrinkBreak: (callback: (data: any) => void) => {
    ipcRenderer.on('drink-break', (_event, data) => callback(data))
    return () => { ipcRenderer.removeAllListeners('drink-break') }
  },
  onTunnelReady: (callback: (url: string) => void) => {
    ipcRenderer.on('tunnel-ready', (_event, url) => callback(url))
    return () => { ipcRenderer.removeAllListeners('tunnel-ready') }
  },
})

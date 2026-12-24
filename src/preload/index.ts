import { contextBridge, ipcRenderer } from 'electron'
import { createApi } from './api'

contextBridge.exposeInMainWorld(
  'teka',
  createApi((channel, ...args) => ipcRenderer.invoke(channel, ...args)),
)

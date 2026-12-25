import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { createApi } from './api'

contextBridge.exposeInMainWorld(
  'teka',
  createApi({
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    getPathForFile: (file: Parameters<typeof webUtils.getPathForFile>[0]) =>
      webUtils.getPathForFile(file),
  }),
)

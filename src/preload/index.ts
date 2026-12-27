import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { createApi } from './api'

contextBridge.exposeInMainWorld(
  'teka',
  createApi({
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    subscribe: (channel, listener) => {
      // The event object stays here: it would give the page a way to the raw channel.
      const forward = (_event: IpcRendererEvent, payload: unknown) => listener(payload)
      ipcRenderer.on(channel, forward)
      return () => void ipcRenderer.removeListener(channel, forward)
    },
    getPathForFile: (file: Parameters<typeof webUtils.getPathForFile>[0]) =>
      webUtils.getPathForFile(file),
  }),
)

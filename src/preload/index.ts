import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('teka', {})

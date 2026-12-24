import type { TekaApi } from '../../shared/ipc'

declare global {
  interface Window {
    readonly teka: TekaApi
  }
}

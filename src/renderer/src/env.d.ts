import type { TekaApi } from '../../shared/ipc'

declare global {
  interface Window {
    teka: TekaApi<File>
  }
}

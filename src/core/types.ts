/** Domain types shared by the logic, main and the window. No runtime code and no Node imports. */

export type FolderProblem = 'not-a-folder' | 'missing' | 'no-access'

export interface OpenFolder {
  path: string
  name: string
}

export type FolderResult =
  ({ ok: true } & OpenFolder) | { ok: false; path: string; problem: FolderProblem }

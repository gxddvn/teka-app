import { compareNames } from './names'
import { fileType, type UploadRules } from './upload-rules'
import type { PlannedMessage, TopicFile } from './types'

interface FolderNode {
  files: TopicFile[]
  children: Map<string, FolderNode>
}

/**
 * The exact order of messages in one topic: files of the folder itself, then every subfolder
 * in depth, each under its caption. A folder without files of its own gets no caption.
 */
export function buildSequence(files: TopicFile[], rules: UploadRules): PlannedMessage[] {
  const root = createNode()
  for (const file of files) findNode(root, file.folder).files.push(file)

  const messages: PlannedMessage[] = []
  const visit = (node: FolderNode, folder: string[]) => {
    if (folder.length > 0 && node.files.length > 0) {
      messages.push({ kind: 'caption', folder, text: folderCaption(folder) })
    }
    // The sort is stable: equal names from a folder and a ZIP keep the order they came in.
    const sorted = node.files.toSorted((a, b) => compareNames(a.name, b.name))
    for (const file of sorted) {
      messages.push({ kind: 'file', file, type: fileType(file.name, rules) })
    }
    const children = [...node.children].sort(([a], [b]) => compareNames(a, b))
    for (const [name, child] of children) visit(child, [...folder, name])
  }
  visit(root, [])
  return messages
}

export function folderCaption(folder: string[]): string {
  return `📁 ${folder.join(' / ')}`
}

function findNode(root: FolderNode, folder: string[]): FolderNode {
  let node = root
  for (const name of folder) {
    let child = node.children.get(name)
    if (!child) {
      child = createNode()
      node.children.set(name, child)
    }
    node = child
  }
  return node
}

function createNode(): FolderNode {
  return { files: [], children: new Map() }
}

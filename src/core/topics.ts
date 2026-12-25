import { compareNames } from './names'
import { cleanTitle, shortenTitle } from './topic-title'
import type { ArchivedFile, RootArchive, ScannedFile, Topic, TopicFile } from './types'

export interface TopicsInput {
  rootName: string
  files: ScannedFile[]
  archives: RootArchive[]
}

/**
 * Turns the files into Telegram topics by the rules of plan v1:
 * - every first-level folder is a topic, deeper folders are not;
 * - a ZIP behaves as if its content lay in the root;
 * - files outside folders go to a topic named after the root folder or the ZIP;
 * - topics with the same name become one.
 */
export function buildTopics({ rootName, files, archives }: TopicsInput): Topic[] {
  const topics = new Map<string, TopicFile[]>()

  const add = (looseTitle: string, path: string[], file: Omit<TopicFile, 'folder' | 'name'>) => {
    const name = path.at(-1)
    if (name === undefined) return
    const [topicFolder, ...folder] = path.slice(0, -1)
    const key = cleanTitle(topicFolder ?? looseTitle)
    const entry = { folder, name, ...file }
    const existing = topics.get(key)
    if (existing) existing.push(entry)
    else topics.set(key, [entry])
  }

  for (const { path, size, modifiedAt, diskPath } of files) {
    add(rootName, path, { size, modifiedAt, source: { kind: 'disk', diskPath } })
  }

  for (const archive of archives) {
    const wrapper = hasSingleTopFolder(archive.files) ? 1 : 0
    for (const { path, size, modifiedAt, crc32 } of archive.files) {
      add(archiveTitle(archive.name), path.slice(wrapper), {
        size,
        modifiedAt,
        source: { kind: 'archive', archivePath: archive.diskPath, path, crc32 },
      })
    }
  }

  return withUniqueTitles([...topics].sort(([a], [b]) => compareNames(a, b)))
}

/** Archivers often wrap everything in one folder; then its subfolders are the first level. */
function hasSingleTopFolder(files: ArchivedFile[]): boolean {
  const top = files[0]?.path[0]
  return files.every(({ path }) => path.length > 1 && path[0] === top)
}

function archiveTitle(name: string): string {
  return name.replace(/\.zip$/i, '') || name
}

/** Two long names may look the same once shortened, but they are still different folders. */
function withUniqueTitles(topics: [name: string, files: TopicFile[]][]): Topic[] {
  const taken = new Set(topics.map(([name]) => name).filter((name) => shortenTitle(name) === name))
  return topics.map(([name, files]) => {
    let title = shortenTitle(name)
    if (title !== name) {
      for (let copy = 2; taken.has(title); copy += 1) title = shortenTitle(name, ` (${copy})`)
      taken.add(title)
    }
    return { title, files }
  })
}

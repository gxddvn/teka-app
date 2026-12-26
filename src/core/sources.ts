import { join, relative, sep } from 'node:path'
import { compareNames } from './names'
import { cleanTitle, shortenText, shortenTitle } from './topic-title'
import type { OpenFolder, ScannedFile, Source, Topic, TopicFile, UnpackedArchive } from './types'

export interface SourcesInput {
  root: OpenFolder
  files: ScannedFile[]
  archives: UnpackedArchive[]
}

/** A source whose topics do not have their final titles yet. */
interface Draft extends Omit<Source, 'topics'> {
  /** The name that the source gives to its own topic. */
  title: string
  topics: Map<string, TopicFile[]>
}

/** Longer names of archives are cut inside the brackets. */
const MAX_NOTE_LENGTH = 40

/**
 * Turns the files into Telegram topics, archives first and folders after them:
 * - a ZIP gives a topic with its own name for the files outside folders and, below it,
 *   a topic for every first-level folder;
 * - a folder of the root is one topic, deeper folders are not;
 * - loose files of the root go to a topic named after the root.
 */
export function buildSources({ root, files, archives }: SourcesInput): Source[] {
  const folders = new Map<string, Draft>()
  const draft = (kind: Draft['kind'], name: string, diskPath: string): Draft => ({
    kind,
    name,
    title: cleanTitle(name),
    diskPath,
    size: 0,
    modifiedAt: 0,
    topics: new Map(),
  })
  const loose = draft('loose', root.name, root.path)
  for (const file of files) {
    const [name = ''] = file.path
    if (file.path.length === 1) {
      addFile(loose, loose.title, [], file)
      continue
    }
    const [item = ''] = relative(root.path, file.diskPath).split(sep)
    const diskPath = join(root.path, item)
    let folder = folders.get(diskPath)
    if (!folder) {
      folder = draft('folder', name, diskPath)
      folders.set(diskPath, folder)
    }
    addFile(folder, folder.title, file.path.slice(1, -1), file)
  }
  const drafts = [...archives.map(draftArchive), ...folders.values(), loose]
  return nameTopics(drafts.filter(({ topics }) => topics.size > 0))
}

function draftArchive({ files, ...archive }: UnpackedArchive): Draft {
  const title = cleanTitle(archiveTitle(archive.name))
  const draft: Draft = { kind: 'archive', ...archive, title, topics: new Map() }
  const wrapper = hasSingleTopFolder(files) ? 1 : 0
  for (const file of files) {
    const [topicFolder, ...folder] = file.path.slice(wrapper, -1)
    addFile(draft, topicFolder === undefined ? title : cleanTitle(topicFolder), folder, file)
  }
  return draft
}

function addFile(
  { topics }: Draft,
  topic: string,
  folder: string[],
  { path, diskPath, size, modifiedAt }: ScannedFile,
): void {
  const file = { folder, name: path.at(-1) ?? '', diskPath, size, modifiedAt }
  const files = topics.get(topic)
  if (files) files.push(file)
  else topics.set(topic, [file])
}

/** Archivers often wrap everything in one folder; then its subfolders are the first level. */
function hasSingleTopFolder(files: ScannedFile[]): boolean {
  const top = files[0]?.path[0]
  return files.every(({ path }) => path.length > 1 && path[0] === top)
}

function archiveTitle(name: string): string {
  return name.replace(/\.zip$/i, '') || name
}

/**
 * Puts the own topic of every source first and gives titles to all of them. A folder of an
 * archive whose name occurs in another source too gets the name of its archive in brackets.
 */
function nameTopics(drafts: Draft[]): Source[] {
  const uses = Map.groupBy(
    drafts.flatMap(({ topics }) => [...topics.keys()]),
    (name) => name,
  )
  const taken = new Set<string>()
  // Two long names may look the same once shortened, but they are still different folders.
  const claim = (name: string, note = ''): string => {
    let title = shortenTitle(name, note)
    for (let copy = 2; taken.has(title); copy += 1) title = shortenTitle(name, `${note} (${copy})`)
    taken.add(title)
    return title
  }

  // Own topics keep their names; «Дача» and «Дача.zip» go to one topic, as they would one by one.
  const own = new Map<string, string>()
  for (const { title, topics } of drafts) {
    if (topics.has(title) && !own.has(title)) own.set(title, claim(title))
  }

  return drafts.map(({ title, topics, ...source }) => {
    const names = [...topics.keys()].sort(
      (a, b) => Number(b === title) - Number(a === title) || compareNames(a, b),
    )
    const note = ` (${shortenText(title, MAX_NOTE_LENGTH)})`
    const nameOf = (name: string) =>
      (name === title ? own.get(name) : undefined) ??
      claim(name, (uses.get(name)?.length ?? 0) > 1 ? note : '')
    const named = names.map<Topic>((name) => ({
      title: nameOf(name),
      files: topics.get(name) ?? [],
    }))
    return { ...source, topics: named }
  })
}

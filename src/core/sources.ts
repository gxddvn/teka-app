import { basename, join, relative, sep } from 'node:path'
import { compareNames } from './names'
import { cleanTitle, shortenText, shortenTitle } from './topic-title'
import type {
  OpenFolder,
  ScannedFile,
  Source,
  SourceKind,
  Topic,
  TopicFile,
  UnpackedArchive,
} from './types'

/** The title that a topic got in an earlier launch. */
export type KnownTitles = (source: SourceId, topicName: string) => string | undefined

/** What a source is known by from launch to launch. */
export interface SourceId {
  kind: SourceKind
  /** Exactly as on the disk. */
  name: string
}

export function sourceId({ kind, diskPath }: Pick<Source, 'kind' | 'diskPath'>): SourceId {
  return { kind, name: basename(diskPath) }
}

export interface SourcesInput {
  root: OpenFolder
  files: ScannedFile[]
  archives: UnpackedArchive[]
  /** Titles must not change in the middle: the topics are in the group already. */
  titles?: KnownTitles | undefined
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
export function buildSources({ root, files, archives, titles }: SourcesInput): Source[] {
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
      addFile(loose, loose.title, [], file, basename(file.diskPath))
      continue
    }
    const [item = ''] = relative(root.path, file.diskPath).split(sep)
    const diskPath = join(root.path, item)
    let folder = folders.get(diskPath)
    if (!folder) {
      folder = draft('folder', name, diskPath)
      folders.set(diskPath, folder)
    }
    // The journal keeps it, so it looks the same on every system.
    const place = relative(diskPath, file.diskPath).split(sep).join('/')
    addFile(folder, folder.title, file.path.slice(1, -1), file, place)
  }
  const drafts = [...archives.map(draftArchive), ...folders.values(), loose]
  return nameTopics(
    drafts.filter(({ topics }) => topics.size > 0),
    titles,
  )
}

function draftArchive({ files, ...archive }: UnpackedArchive): Draft {
  const title = cleanTitle(archiveTitle(archive.name))
  const draft: Draft = { kind: 'archive', ...archive, title, topics: new Map() }
  const wrapper = hasSingleTopFolder(files) ? 1 : 0
  const copies = new Map<string, number>()
  for (const file of files) {
    const [topicFolder, ...folder] = file.path.slice(wrapper, -1)
    const topic = topicFolder === undefined ? title : cleanTitle(topicFolder)
    const path = file.path.join('/')
    // A ZIP may hold the very same file twice.
    const key = `${path}//${String(file.crc32)}`
    const copy = (copies.get(key) ?? 0) + 1
    copies.set(key, copy)
    addFile(draft, topic, folder, file, copy === 1 ? path : `${path}//${copy}`)
  }
  return draft
}

function addFile(
  { topics }: Draft,
  topic: string,
  folder: string[],
  { path, ...onDisk }: ScannedFile,
  place: string,
): void {
  const file: TopicFile = { folder, name: path.at(-1) ?? '', ...onDisk, place }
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
function nameTopics(drafts: Draft[], titles?: KnownTitles): Source[] {
  const uses = Map.groupBy(
    drafts.flatMap(({ topics }) => [...topics.keys()]),
    (name) => name,
  )
  const knownTitle = (draft: Draft, name: string) => titles?.(sourceId(draft), name)
  const taken = new Set(
    drafts.flatMap((draft) =>
      [...draft.topics.keys()].flatMap((name) => knownTitle(draft, name) ?? []),
    ),
  )
  // Two long names may look the same once shortened, but they are still different folders.
  const claim = (name: string, note = ''): string => {
    let title = shortenTitle(name, note)
    for (let copy = 2; taken.has(title); copy += 1) title = shortenTitle(name, `${note} (${copy})`)
    taken.add(title)
    return title
  }

  // Own topics keep their names; «Дача» and «Дача.zip» go to one topic, as they would one by one.
  const own = new Map<string, string>()
  for (const draft of drafts) {
    const known = knownTitle(draft, draft.title)
    if (known !== undefined && !own.has(draft.title)) own.set(draft.title, known)
  }
  for (const { title, topics } of drafts) {
    if (topics.has(title) && !own.has(title)) own.set(title, claim(title))
  }

  return drafts.map((draft) => {
    const { title, topics, ...source } = draft
    const names = [...topics.keys()].sort(
      (a, b) => Number(b === title) - Number(a === title) || compareNames(a, b),
    )
    const note = ` (${shortenText(title, MAX_NOTE_LENGTH)})`
    const titleOf = (name: string) =>
      knownTitle(draft, name) ??
      (name === title ? own.get(name) : undefined) ??
      claim(name, (uses.get(name)?.length ?? 0) > 1 ? note : '')
    const named = names.map<Topic>((name) => ({
      name,
      title: titleOf(name),
      files: topics.get(name) ?? [],
    }))
    return { ...source, topics: named }
  })
}

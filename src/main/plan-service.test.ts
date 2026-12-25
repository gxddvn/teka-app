import { join } from 'node:path'
import { expect, test } from 'vitest'
import { checkRootFolder } from '../core/root-folder'
import { uploadRules } from '../core/upload-rules'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { PlanService } from './plan-service'

const service = (path: string | null) =>
  new PlanService({
    currentFolder: () => (path === null ? Promise.resolve(null) : checkRootFolder(path)),
    rules: () => uploadRules(),
  })

test('plans the open folder', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'Фото/a.jpg': 'x' })
  await expect(service(root).build()).resolves.toMatchObject({
    ok: true,
    plan: { topics: [{ title: 'Фото' }], fileCount: 1, messageCount: 2 },
  })
})

test('keeps the whole plan for the upload until the next one is started', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'Фото/a.jpg': 'x' })
  const plans = service(root)
  expect(plans.shown()).toBeNull()
  await plans.build()
  expect(plans.shown()).toMatchObject({ plan: { topics: [{ title: 'Фото' }] } })
  const next = plans.build()
  expect(plans.shown()).toBeNull()
  await next
  expect(plans.shown()).not.toBeNull()
})

test('nothing to plan without a folder', async () => {
  await expect(service(null).build()).resolves.toBeNull()
})

test('a folder that disappeared is a problem, not a crash', async () => {
  const path = join(await makeTempDir(), 'gone')
  await expect(service(path).build()).resolves.toEqual({ ok: false, path, problem: 'missing' })
})

test('a newer request cancels the older one', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'Фото/a.jpg': 'x' })
  const plans = service(root)
  const [first, second] = await Promise.all([plans.build(), plans.build()])
  expect(first).toBeNull()
  expect(second).toMatchObject({ ok: true })
})

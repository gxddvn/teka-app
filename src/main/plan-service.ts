import { planFolder, type FolderPlan } from '../core/plan-folder'
import { summarizePlan } from '../core/plan-summary'
import { checkRootFolder } from '../core/root-folder'
import type { FolderResult, PlanResult } from '../core/types'
import type { UploadRules } from '../core/upload-rules'

export interface PlanServiceDeps {
  currentFolder: () => Promise<FolderResult | null>
  rules: () => UploadRules
}

/** Builds the plan of the open folder. A newer request cancels the one that is still running. */
export class PlanService {
  private running: AbortController | null = null
  private latest: FolderPlan | null = null

  constructor(private readonly deps: PlanServiceDeps) {}

  /** The plan the window shows now; null while a new one is being built. */
  shown(): FolderPlan | null {
    return this.latest
  }

  /** Null when there is no open folder or a newer request took over. */
  async build(): Promise<PlanResult | null> {
    this.running?.abort()
    const controller = new AbortController()
    this.running = controller
    this.latest = null
    const { signal } = controller

    const folder = await this.deps.currentFolder()
    if (folder === null || signal.aborted) return null
    if (!folder.ok) return folder

    const rules = this.deps.rules()
    try {
      const plan = await planFolder(folder, rules, signal)
      // The scan may have ended just before the newer request.
      if (signal.aborted) return null
      this.latest = plan
      return { ok: true, plan: summarizePlan(plan, rules) }
    } catch (error) {
      if (signal.aborted) return null
      // The root may have disappeared during the scan.
      const now = await checkRootFolder(folder.path)
      if (!now.ok) return now
      throw error
    } finally {
      if (this.running === controller) this.running = null
    }
  }
}

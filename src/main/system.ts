import type { WorkServiceDeps } from './work-service'

/** What every system does in its own way. */
export type SystemParts = Pick<WorkServiceDeps, 'cloud' | 'makePreview' | 'makeThumbnail'>

/** Chosen once, at the start. The app for a Mac does not even have the libraries for Windows. */
export async function loadSystemParts(tempRoot: string): Promise<SystemParts> {
  if (process.platform === 'win32') {
    const [cloud, photos, videos, { takeVideoFrame }] = await Promise.all([
      import('./windows-cloud-files'),
      import('./photo-preview-windows'),
      import('./video-thumbnail-windows'),
      import('./video-frame'),
    ])
    return {
      cloud: cloud.windowsCloudFiles(),
      makePreview: photos.makePhotoPreviewOnWindows,
      makeThumbnail: (path) =>
        videos.makeVideoThumbnailOnWindows(path, { takeFrame: takeVideoFrame }),
    }
  }
  const [cloud, photos, videos] = await Promise.all([
    import('./cloud-files'),
    import('./photo-preview'),
    import('./video-thumbnail'),
  ])
  return {
    cloud: cloud.macCloudFiles(),
    makePreview: (path, signal) => photos.makePhotoPreview(path, tempRoot, signal),
    makeThumbnail: videos.makeVideoThumbnail,
  }
}

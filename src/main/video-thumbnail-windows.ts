import sharp from 'sharp'
import { THUMBNAIL_QUALITY, THUMBNAIL_SIDE } from './picture-limits'
import { runPowerShell, type RunPowerShell } from './powershell'

/**
 * Asks for the picture that Explorer shows. Electron can ask too, but it does so in the main thread
 * of the app, and the window would stand still while Windows looks for a frame.
 */
const ASK_EXPLORER = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
public static class Explorer {
  [StructLayout(LayoutKind.Sequential)] struct Size { public int Width; public int Height; }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IImageFactory { void GetImage(Size size, uint flags, out IntPtr bitmap); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, [MarshalAs(UnmanagedType.Interface)] out IImageFactory factory);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr bitmap);

  public static string Picture(string path, int side) {
    IImageFactory factory;
    var id = typeof(IImageFactory).GUID;
    SHCreateItemFromParsingName(path, IntPtr.Zero, ref id, out factory);
    IntPtr bitmap;
    // 8: only a picture of what is inside, never the icon of the program that opens it.
    factory.GetImage(new Size { Width = side, Height = side }, 8, out bitmap);
    try {
      using (var picture = Image.FromHbitmap(bitmap))
      using (var stream = new MemoryStream()) {
        picture.Save(stream, ImageFormat.Png);
        return Convert.ToBase64String(stream.ToArray());
      }
    } finally { DeleteObject(bitmap); }
  }
}
'@
[Explorer]::Picture($env:TEKA_FILE, ${THUMBNAIL_SIDE})`

const PATIENCE_MS = 30_000

export interface FrameMakers {
  /** `takeVideoFrame`: quick, and with the video card it knows what phones record. */
  takeFrame: (videoPath: string) => Promise<Uint8Array | null>
  run?: RunPowerShell
}

/** Null when neither Chromium nor Windows can make a picture, for example without a codec. */
export async function makeVideoThumbnailOnWindows(
  videoPath: string,
  { takeFrame, run = runPowerShell }: FrameMakers,
): Promise<Uint8Array | null> {
  try {
    const picture = (await takeFrame(videoPath)) ?? (await askExplorer(videoPath, run))
    const box = { width: THUMBNAIL_SIDE, height: THUMBNAIL_SIDE }
    return await sharp(picture)
      .resize({ ...box, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: THUMBNAIL_QUALITY })
      .toBuffer()
  } catch {
    return null
  }
}

async function askExplorer(videoPath: string, run: RunPowerShell): Promise<Buffer> {
  const env = { TEKA_FILE: videoPath }
  return Buffer.from(await run(ASK_EXPLORER, { env, timeout: PATIENCE_MS }), 'base64')
}

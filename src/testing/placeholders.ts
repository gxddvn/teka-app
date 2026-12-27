import { onTestFinished } from 'vitest'
import { runPowerShell } from '../main/powershell'

/**
 * The same calls that OneDrive makes. Folders and files get its mark, and some files
 * give away their bytes. Nobody plays the cloud itself, so no byte comes back.
 */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class Cloud {
  [StructLayout(LayoutKind.Sequential)]
  struct Registration {
    public uint Size;
    [MarshalAs(UnmanagedType.LPWStr)] public string Name;
    [MarshalAs(UnmanagedType.LPWStr)] public string Version;
    public IntPtr RootIdentity; public uint RootIdentityLength;
    public IntPtr FileIdentity; public uint FileIdentityLength;
    public Guid Id;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct Policies {
    public uint Size;
    public ushort Hydration; public ushort HydrationModifier;
    public ushort Population; public ushort PopulationModifier;
    public uint InSync; public uint HardLink; public uint Management;
  }
  [DllImport("cldapi.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void CfRegisterSyncRoot(string path, ref Registration registration, ref Policies policies, uint flags);
  [DllImport("cldapi.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void CfUnregisterSyncRoot(string path);
  [DllImport("cldapi.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void CfOpenFileWithOplock(string path, uint flags, out IntPtr handle);
  [DllImport("cldapi.dll", PreserveSig = false)]
  static extern void CfConvertToPlaceholder(IntPtr handle, byte[] identity, uint length, uint flags, IntPtr usn, IntPtr overlapped);
  [DllImport("cldapi.dll")]
  static extern void CfCloseHandle(IntPtr handle);

  public static void Register(string root) {
    var registration = new Registration { Name = "Teka test", Version = "1", Id = Guid.NewGuid() };
    registration.Size = (uint)Marshal.SizeOf(typeof(Registration));
    // The bytes come whole, and a folder never asks what is in it.
    var policies = new Policies { Hydration = 2, Population = 3 };
    policies.Size = (uint)Marshal.SizeOf(typeof(Policies));
    CfRegisterSyncRoot(root, ref registration, ref policies, 0);
  }
  public static void Unregister(string root) { CfUnregisterSyncRoot(root); }
  public static void Mark(string path, bool isEmptied) {
    IntPtr handle;
    CfOpenFileWithOplock(path, 1, out handle);
    try { CfConvertToPlaceholder(handle, new byte[] { 1 }, 1, isEmptied ? 3u : 1u, IntPtr.Zero, IntPtr.Zero); }
    finally { CfCloseHandle(handle); }
  }
}
'@
`

/** Hands the folder over to a made-up cloud. `emptied` are the files that lie only there. */
export async function giveToCloud(
  root: string,
  marked: string[],
  emptied: string[],
): Promise<void> {
  const env = {
    TEKA_ROOT: root,
    TEKA_MARKED: marked.join('|'),
    TEKA_EMPTIED: emptied.join('|'),
  }
  onTestFinished(async () => {
    await runPowerShell(`${SCRIPT}[Cloud]::Unregister($env:TEKA_ROOT)`, { env })
  })
  await runPowerShell(
    `${SCRIPT}
[Cloud]::Register($env:TEKA_ROOT)
foreach ($path in $env:TEKA_MARKED.Split('|')) { [Cloud]::Mark($path, $false) }
foreach ($path in $env:TEKA_EMPTIED.Split('|')) { [Cloud]::Mark($path, $true) }`,
    { env },
  )
}

using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace TrackpadBridge.Controllers
{
    public static class CommandExecutor
    {
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        public static void Launch(string target, string args = "")
        {
            try { Process.Start(new ProcessStartInfo { FileName = target, Arguments = args, UseShellExecute = true }); }
            catch (Exception ex) { Console.WriteLine($"Launch fail: {ex.Message}"); }
        }
    }
}

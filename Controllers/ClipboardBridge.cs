using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace TrackpadBridge.Controllers
{
    public static class ClipboardBridge
    {
        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool OpenClipboard(IntPtr hWndNewOwner);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool CloseClipboard();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EmptyClipboard();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetClipboardData(uint uFormat, IntPtr hMem);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalLock(IntPtr hMem);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GlobalUnlock(IntPtr hMem);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalFree(IntPtr hMem);

        private const uint CF_UNICODETEXT = 13;
        private const uint GMEM_MOVEABLE = 0x0002;

        public static void SetText(string text)
        {
            if (string.IsNullOrEmpty(text)) return;

            bool opened = false;
            for (int i = 0; i < 5; i++)
            {
                if (OpenClipboard(IntPtr.Zero)) { opened = true; break; }
                Thread.Sleep(10);
            }
            if (!opened) return; // never owned it — do not touch

            IntPtr hMem = IntPtr.Zero;
            try
            {
                // Must empty before setting, but only now that we own the clipboard.
                EmptyClipboard();
                byte[] bytes = Encoding.Unicode.GetBytes(text + "\0");
                hMem = GlobalAlloc(GMEM_MOVEABLE, (UIntPtr)bytes.Length);
                if (hMem == IntPtr.Zero) return; // allocation failed

                IntPtr pMem = GlobalLock(hMem);
                if (pMem == IntPtr.Zero) { GlobalFree(hMem); return; }

                Marshal.Copy(bytes, 0, pMem, bytes.Length);
                GlobalUnlock(hMem);

                // On success, ownership transfers to the system — do NOT GlobalFree.
                if (SetClipboardData(CF_UNICODETEXT, hMem) == IntPtr.Zero)
                    GlobalFree(hMem);
            }
            finally { CloseClipboard(); }
        }
    }
}

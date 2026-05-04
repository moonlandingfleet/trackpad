using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

namespace TrackpadBridge.Controllers
{
    public static class KeyboardController
    {
        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        private static extern short VkKeyScan(char ch);

        private const int INPUT_KEYBOARD = 1;
        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint KEYEVENTF_UNICODE = 0x0004;

        private static readonly Dictionary<string, ushort> NamedKeys = new(StringComparer.OrdinalIgnoreCase)
        {
            ["LControlKey"] = 0xA2, ["RControlKey"] = 0xA3,
            ["LShiftKey"] = 0xA0, ["RShiftKey"] = 0xA1,
            ["LMenu"] = 0xA4, ["RMenu"] = 0xA5,
            ["LWin"] = 0x5B, ["RWin"] = 0x5C,
            ["Return"] = 0x0D, ["Escape"] = 0x1B,
            ["Back"] = 0x08, ["Tab"] = 0x09,
            ["Space"] = 0x20, ["Delete"] = 0x2E,
            ["Left"] = 0x25, ["Up"] = 0x26,
            ["Right"] = 0x27, ["Down"] = 0x28,
            ["VolumeMute"] = 0xAD, ["VolumeDown"] = 0xAE, ["VolumeUp"] = 0xAF,
            ["MediaNextTrack"] = 0xB0, ["MediaPrevTrack"] = 0xB1,
            ["MediaPlayPause"] = 0xB3, ["MediaStop"] = 0xB2,
        };

        [StructLayout(LayoutKind.Sequential)]
        private struct INPUT { public int type; public KEYBDINPUT ki; }

        [StructLayout(LayoutKind.Sequential)]
        private struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

        public static void SendCombo(List<string> keyNames)
        {
            if (keyNames == null || keyNames.Count == 0) return;
            var inputs = new List<INPUT>();
            var vkCodes = keyNames.Select(GetVkCode).ToList();
            foreach (var vk in vkCodes) inputs.Add(CreateKeyInput(vk, false));
            for (int i = vkCodes.Count - 1; i >= 0; i--) inputs.Add(CreateKeyInput(vkCodes[i], true));
            Dispatch(inputs);
        }

        public static void SendText(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
            var inputs = new List<INPUT>();
            foreach (char c in text)
            {
                inputs.Add(new INPUT { type = INPUT_KEYBOARD, ki = new KEYBDINPUT { wScan = c, dwFlags = KEYEVENTF_UNICODE } });
                inputs.Add(new INPUT { type = INPUT_KEYBOARD, ki = new KEYBDINPUT { wScan = c, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } });
            }
            Dispatch(inputs);
        }

        private static ushort GetVkCode(string name)
        {
            if (NamedKeys.TryGetValue(name, out ushort vk)) return vk;
            if (name.Length == 1) { short vkScan = VkKeyScan(name[0]); if (vkScan != -1) return (ushort)(vkScan & 0xFF); }
            throw new ArgumentException($"Unknown key: {name}");
        }

        private static INPUT CreateKeyInput(ushort vk, bool keyUp)
        {
            uint flags = keyUp ? KEYEVENTF_KEYUP : 0;
            if (vk >= 0x5B && vk <= 0x5C) flags |= KEYEVENTF_EXTENDEDKEY;
            return new INPUT { type = INPUT_KEYBOARD, ki = new KEYBDINPUT { wVk = vk, dwFlags = flags } };
        }

        private static void Dispatch(List<INPUT> inputs)
        {
            SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }
    }
}

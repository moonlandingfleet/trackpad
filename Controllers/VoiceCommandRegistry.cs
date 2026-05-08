using System;
using System.Collections.Generic;
using System.Linq;

namespace TrackpadBridge.Controllers
{
    /// <summary>
    /// Voice command handler using a dictionary-based registry.
    /// Replaces the long if-else chain from Program.HandleVoiceCommand.
    /// </summary>
    public static class VoiceCommandRegistry
    {
        // Command pattern → action
        private static readonly Dictionary<string, Action<string>> _handlers;

        static VoiceCommandRegistry()
        {
            _handlers = new(StringComparer.OrdinalIgnoreCase)
            {
                // App launching (prefix) — validates before launching
                ["open "] = cmd => HandleOpenLaunch(cmd),
                ["launch "] = cmd => HandleOpenLaunch(cmd),

                // "type xxx" → send text
                ["type "] = cmd => KeyboardController.SendText(cmd.Substring(5)),

                // Clipboard shortcuts (Contains)
                ["copy"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "C" }),
                ["paste"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "V" }),
                ["cut"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "X" }),
                ["undo"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "Z" }),
                ["save"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "S" }),
                ["select all"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "A" }),

                // Tab navigation
                ["tab left"] = _ => KeyboardController.SendCombo(new List<string> { "LControlKey", "Tab" }),

                // Volume (Contains)
                ["volume up"] = _ => PressKey(VK_VOLUME_UP),
                ["volume down"] = _ => PressKey(VK_VOLUME_DOWN),
                ["mute"] = _ => PressKey(VK_VOLUME_MUTE),

                // Media (Contains)
                ["play"] = _ => PressKey(VK_MEDIA_PLAY_PAUSE),
                ["next"] = _ => PressKey(VK_MEDIA_NEXT_TRACK),
                ["prev"] = _ => PressKey(VK_MEDIA_PREV_TRACK),

                // System — Contains pattern for broad matching
                ["task"] = _ => PressWinTab(),
                ["action"] = _ => PressWinA(),

                // Exact-phrase/command mappings (also covered by above Contains in some cases)
                ["taskview"] = _ => PressWinTab(),
                ["task view"] = _ => PressWinTab(),
                ["shortcut"] = _ => PressWinTab(),
                ["win tab"] = _ => PressWinTab(),
                ["actioncenter"] = _ => PressWinA(),
                ["action center"] = _ => PressWinA(),
            };
        }

        /// <summary>
        /// Try to handle a voice command. Returns true if handled, false if should fall back to typing.
        /// </summary>
        public static bool TryHandle(string commandLower, string originalCommand)
        {
            if (string.IsNullOrWhiteSpace(commandLower))
                return false;

            // Special compound condition: "tab" AND "left" (any order)
            if (commandLower.Contains("tab") && commandLower.Contains("left"))
            {
                KeyboardController.SendCombo(new List<string> { "LControlKey", "Tab" });
                return true;
            }

            foreach (var kvp in _handlers)
            {
                string trigger = kvp.Key;

                if (trigger.EndsWith(" "))
                {
                    // Prefix (e.g., "type ") — exact prefix match
                    if (commandLower.StartsWith(trigger))
                    {
                        kvp.Value.Invoke(originalCommand);
                        return true;
                    }
                }
                else
                {
                    // Contains match (preserves original "contains" behavior)
                    if (commandLower.Contains(trigger))
                    {
                        kvp.Value.Invoke(originalCommand);
                        return true;
                    }
                }
            }

            return false; // Unrecognized → treat as text
        }

        /// <summary>
        /// Validate that a launch instruction is safe.
        /// Accepts only simple executable names (no paths, no command injection).
        /// </summary>
        public static bool IsSafeLaunch(string command)
        {
            if (!command.StartsWith("open ") && !command.StartsWith("launch "))
                return false;

            string target = command.Substring(5).Trim();
            if (string.IsNullOrEmpty(target))
                return false;

            // Reject any path separators or shell metacharacters
            foreach (char c in target)
            {
                if (c == '/' || c == '\\' || c == ':' || c == ';' || c == '&' || c == '|' || c == '$' || c == '`')
                    return false;
            }

            // Simple name with optional .exe is safe
            return true;
        }

        /// <summary>
        /// Execute a system command (taskview, actioncenter).
        /// </summary>
        public static void ExecuteSystem(string command)
        {
            switch (command)
            {
                case "taskview":
                    PressWinTab();
                    break;
                case "actioncenter":
                    PressWinA();
                    break;
                default:
                    // Unknown system command — no-op
                    break;
            }
        }

        // --- Internal helpers ---

        private static void HandleOpenLaunch(string command)
        {
            // Strip prefix "open " or "launch "
            string prefix = command.StartsWith("open ", StringComparison.OrdinalIgnoreCase) ? "open " : "launch ";
            string target = command.Substring(prefix.Length).Trim();

            if (string.IsNullOrEmpty(target))
                return;

            // Safety check: only allow simple executable names
            if (IsValidExecutableName(target))
            {
                CommandExecutor.Launch(target + ".exe");
            }
            else
            {
                Console.WriteLine($"Voice command rejected: unsafe target '{target}'");
            }
        }

        private static bool IsValidExecutableName(string target)
        {
            if (string.IsNullOrWhiteSpace(target))
                return false;

            // Allow only alphanumerics, dash, underscore — reject path separators, command metacharacters
            foreach (char c in target)
            {
                if (!char.IsLetterOrDigit(c) && c != '-' && c != '_' && c != ' ')
                    return false;
            }

            // Simple name with optional .exe is safe
            return true;
        }

        private static void PressKey(byte vk)
        {
            keybd_event(vk, 0, 0, UIntPtr.Zero);
            keybd_event(vk, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        }

        private static void PressWinTab()
        {
            keybd_event(VK_LWIN, 0, 0, UIntPtr.Zero);
            keybd_event(VK_TAB, 0, 0, UIntPtr.Zero);
            keybd_event(VK_TAB, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        }

        private static void PressWinA()
        {
            keybd_event(VK_LWIN, 0, 0, UIntPtr.Zero);
            keybd_event(VK_A, 0, 0, UIntPtr.Zero);
            keybd_event(VK_A, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        }

        // P/Invoke
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const byte VK_LWIN = 0x5B;
        private const byte VK_TAB = 0x09;
        private const byte VK_A = 0x41;
        private const byte VK_VOLUME_UP = 0xAF;
        private const byte VK_VOLUME_DOWN = 0xAE;
        private const byte VK_VOLUME_MUTE = 0xAD;
        private const byte VK_MEDIA_PLAY_PAUSE = 0xB3;
        private const byte VK_MEDIA_NEXT_TRACK = 0xB0;
        private const byte VK_MEDIA_PREV_TRACK = 0xB1;
    }
}

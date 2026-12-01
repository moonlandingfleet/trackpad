using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Text.Json;
using TrackpadBridge.Controllers;

namespace MouseController
{
    class Program
    {
        [DllImport("user32.dll")]
        static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
        
        [DllImport("user32.dll")]
        static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        private const uint MOUSEEVENTF_MOVE = 0x0001;
        private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
        private const uint MOUSEEVENTF_LEFTUP = 0x0004;
        private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
        private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
        private const uint MOUSEEVENTF_WHEEL = 0x0800;
        private const uint MOUSEEVENTF_HWHEEL = 0x1000; // Horizontal wheel tilt
        
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const byte VK_LWIN = 0x5B;
        private const byte VK_TAB = 0x09;
        private const byte VK_A = 0x41;

        private const double MASTER_SPEED = 1.0; // Sensitivity now comes fully from the client (CONFIG.SENSITIVITY); this stays 1:1
        private const double SCROLL_SPEED = 2.0; // Scroll smoothing multiplier
        private static double accumDx = 0;
        private static double accumDy = 0;
        private static double accumScroll = 0;
        private static double accumHScroll = 0;
        private static bool leftButtonHeld = false;
        // Using direct accumulators for minimal latency with subpixel precision

        static void Main(string[] args)
        {
            Console.WriteLine("MouseController started - JSON Protocol active");
            while (true)
            {
                string? line = Console.ReadLine();
                // ReadLine() returns null at EOF (parent process closed stdin) and
                // "" for a blank line. Conflating them busy-spins at 100% CPU once
                // the parent exits, because null is returned immediately forever.
                if (line == null) {
                    ReleaseHeldButton();
                    break;
                }
                if (line.Length == 0) continue;
                try
                {
                    using var doc = JsonDocument.Parse(line);
                    var root = doc.RootElement;
                    string type = Str(root, "type").ToLower();

                    switch (type)
                    {
                        case "move":
                            // Deltas arrive as fractional px (subpixel client
                            // deltas); the accumulator below converts the
                            // stream into whole-pixel mouse_event calls.
                            double fdx = GetNum(root, "dx");
                            double fdy = GetNum(root, "dy");
                            ApplyMove(fdx, fdy);
                            break;

                        case "click":
                            string button = Str(root, "button").ToLower();
                            Click(button == "left" ? MouseButtons.Left : MouseButtons.Right);
                            break;

                        case "mousedown":
                            if (Str(root, "button").ToLower() == "left" && !leftButtonHeld) {
                                mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
                                leftButtonHeld = true;
                            }
                            break;

                        case "mouseup":
                            ReleaseHeldButton();
                            break;

                        case "scroll":
                            int sdy = root.GetProperty("dy").GetInt32();
                            bool control = false;
                            if (root.TryGetProperty("control", out var ctrlEl))
                                control = ctrlEl.GetBoolean();

                            accumScroll += sdy * SCROLL_SPEED;
                            int scrollDelta = (int)accumScroll;
                            accumScroll -= scrollDelta;
                            if (scrollDelta != 0)
                            {
                                // Ctrl+scroll = zoom (pinch gestures arrive this way).
                                // try/finally guarantees Ctrl is released even if the
                                // injection throws — otherwise Windows keeps Ctrl "held".
                                if (control) keybd_event(0x11, 0, 0, UIntPtr.Zero); // VK_CONTROL down
                                try
                                {
                                    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, (uint)(scrollDelta * 45), UIntPtr.Zero);
                                }
                                finally
                                {
                                    if (control) keybd_event(0x11, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_CONTROL up
                                }
                            }
                            break;

                        case "hscroll":
                            int hdx = root.GetProperty("dx").GetInt32();
                            accumHScroll += hdx * SCROLL_SPEED;
                            int hScrollDelta = (int)accumHScroll;
                            accumHScroll -= hScrollDelta;
                            if (hScrollDelta != 0)
                            {
                                mouse_event(MOUSEEVENTF_HWHEEL, 0, 0, (uint)(hScrollDelta * 45), UIntPtr.Zero);
                            }
                            break;

                        case "system":
                            string sysCmd = Str(root, "command").ToLower();
                            VoiceCommandRegistry.ExecuteSystem(sysCmd);
                            break;

                        case "key":
                            var keys = new List<string>();
                            foreach (var k in root.GetProperty("keys").EnumerateArray()) keys.Add(k.GetString() ?? "");
                            KeyboardController.SendCombo(keys);
                            break;

                         case "text":
                              KeyboardController.SendText(Str(root, "text"));
                              break;

                        case "voice":
                            string intent = Str(root, "intent").ToLower();
                            string text = Str(root, "text");
                            if (intent == "dictate")
                            {
                                KeyboardController.SendText(text);
                            }
                            else
                            {
                                string cmdLower = text.Trim().ToLower();
                                if (!VoiceCommandRegistry.TryHandle(cmdLower, text))
                                {
                                    // Fallback: treat entire command as text to type
                                    KeyboardController.SendText(text);
                                }
                            }
                            break;

case "clipboard":
                              string action = Str(root, "action").ToLower();
                              if (action == "inject") {
                                  ClipboardBridge.SetText(Str(root, "content"));
                                  Thread.Sleep(50);
                                  KeyboardController.SendCombo(new List<string> { "LControlKey", "V" });
                              }
                              break;

                        case "command":
                            string app = Str(root, "target");
                            if (VoiceCommandRegistry.IsSafeLaunch("launch " + app))
                            {
                                CommandExecutor.Launch(app);
                            }
                            else
                            {
                                Console.WriteLine($"Command rejected: unsafe target '{app}'");
                            }
                            break;
                    }
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine($"Router error: {ex.Message}");
                }
            }
        }

        private static void ApplyMove(double dx, double dy)
        {
            // Direct accumulator for minimal latency - no LERP
            accumDx += dx * MASTER_SPEED;
            accumDy += dy * MASTER_SPEED;
            int moveX = (int)accumDx;
            int moveY = (int)accumDy;
            accumDx -= moveX;
            accumDy -= moveY;
            if (moveX != 0 || moveY != 0)
            {
                mouse_event(MOUSEEVENTF_MOVE, moveX, moveY, 0, UIntPtr.Zero);
            }
        }

        private static void ReleaseHeldButton()
        {
            if (!leftButtonHeld) return;
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
            leftButtonHeld = false;
        }

        private static void Click(MouseButtons button)
        {
            uint down = (button == MouseButtons.Left) ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_RIGHTDOWN;
            uint up = (button == MouseButtons.Left) ? MOUSEEVENTF_LEFTUP : MOUSEEVENTF_RIGHTUP;
            mouse_event(down, 0, 0, 0, UIntPtr.Zero);
            Thread.Sleep(10);
            mouse_event(up, 0, 0, 0, UIntPtr.Zero);
        }

        // JsonElement.GetString() returns null for non-string JSON values, and
        // GetProperty() throws when a field is missing. Str() collapses both
        // cases to "" so the router below has one safe, non-null accessor.
        static string Str(JsonElement root, string prop) =>
            root.TryGetProperty(prop, out var el) ? el.GetString() ?? "" : "";

        // Same defensive read for numbers: accepts fractional deltas and
        // collapses missing/non-numeric fields to 0 instead of throwing.
        static double GetNum(JsonElement root, string prop)
        {
            if (!root.TryGetProperty(prop, out var el)) return 0;
            return el.ValueKind switch
            {
                JsonValueKind.Number => el.GetDouble(),
                _ => 0,
            };
        }
    }
}

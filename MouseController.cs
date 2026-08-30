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

        private const double MASTER_SPEED = 2.5; // Increased for smoother, more responsive tracking
        private const double SCROLL_SPEED = 2.0; // Scroll smoothing multiplier
        private static double accumDx = 0;
        private static double accumDy = 0;
        private static double accumScroll = 0;
        private static double accumHScroll = 0;
        // Using direct accumulators for minimal latency with subpixel precision

        static void Main(string[] args)
        {
            Console.WriteLine("MouseController started - JSON Protocol active");
            while (true)
            {
                string line = Console.ReadLine();
                if (string.IsNullOrEmpty(line)) continue;
                try
                {
                    using var doc = JsonDocument.Parse(line);
                    var root = doc.RootElement;
                    string type = root.GetProperty("type").GetString().ToLower();

                    switch (type)
                    {
                        case "move":
                            int dx = root.GetProperty("dx").GetInt32();
                            int dy = root.GetProperty("dy").GetInt32();
                            ApplyMove(dx, dy);
                            break;

                        case "click":
                            string button = root.GetProperty("button").GetString().ToLower();
                            Click(button == "left" ? MouseButtons.Left : MouseButtons.Right);
                            break;

                        case "scroll":
                            int sdy = root.GetProperty("dy").GetInt32();
                            bool control = false;
                            if (root.TryGetProperty("control", out var ctrlEl))
                                control = ctrlEl.GetBoolean();
                            
                            if (control)
                            {
                                // Ctrl+scroll = zoom; hold Ctrl key while scrolling
                                keybd_event(0x11, 0, 0, UIntPtr.Zero); // VK_CONTROL down
                                accumScroll += sdy * SCROLL_SPEED;
                                int scrollDelta = (int)accumScroll;
                                accumScroll -= scrollDelta;
                                if (scrollDelta != 0)
                                {
                                    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, (uint)(scrollDelta * -45), UIntPtr.Zero);
                                }
                                keybd_event(0x11, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_CONTROL up
                            }
                            else
                            {
                                accumScroll += sdy * SCROLL_SPEED;
                                int scrollDelta = (int)accumScroll;
                                accumScroll -= scrollDelta;
                                if (scrollDelta != 0)
                                {
                                    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, (uint)(scrollDelta * -45), UIntPtr.Zero);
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
                            string sysCmd = root.GetProperty("command").GetString().ToLower();
                            VoiceCommandRegistry.ExecuteSystem(sysCmd);
                            break;

                        case "key":
                            var keys = new List<string>();
                            foreach (var k in root.GetProperty("keys").EnumerateArray()) keys.Add(k.GetString());
                            KeyboardController.SendCombo(keys);
                            break;

                         case "text":
                              KeyboardController.SendText(root.GetProperty("text").GetString());
                              break;

                        case "voice":
                            string intent = root.GetProperty("intent").GetString().ToLower();
                            string text = root.GetProperty("text").GetString();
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
                              string action = root.GetProperty("action").GetString().ToLower();
                              if (action == "inject") {
                                  ClipboardBridge.SetText(root.GetProperty("content").GetString());
                                  Thread.Sleep(50);
                                  KeyboardController.SendCombo(new List<string> { "LControlKey", "V" });
                              }
                              break;

                        case "command":
                            string app = root.GetProperty("target").GetString();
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

        private static void ApplyMove(int dx, int dy)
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

        private static void Click(MouseButtons button)
        {
            uint down = (button == MouseButtons.Left) ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_RIGHTDOWN;
            uint up = (button == MouseButtons.Left) ? MOUSEEVENTF_LEFTUP : MOUSEEVENTF_RIGHTUP;
            mouse_event(down, 0, 0, 0, UIntPtr.Zero);
            Thread.Sleep(10);
            mouse_event(up, 0, 0, 0, UIntPtr.Zero);
        }
    }
}

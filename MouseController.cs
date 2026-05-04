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
        
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const byte VK_LWIN = 0x5B;
        private const byte VK_TAB = 0x09;
        private const byte VK_A = 0x41;

        private const double MASTER_SPEED = 1.2; 
        private static double smoothDx = 0;
        private static double smoothDy = 0;
        private const double LERP_FACTOR = 0.65;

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
                            mouse_event(MOUSEEVENTF_WHEEL, 0, 0, (uint)(sdy * -45), UIntPtr.Zero);
                            break;

                        case "system":
                            string cmd = root.GetProperty("command").GetString().ToLower();
                            HandleSystemCommand(cmd);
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
                                  HandleVoiceCommand(text);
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
                            CommandExecutor.Launch(app);
                            break;
                    }
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine($"Router error: {ex.Message}");
                }
            }
        }

         private static void HandleSystemCommand(string type)
         {
             if (type == "taskview") {
                 keybd_event(VK_LWIN, 0, 0, UIntPtr.Zero);
                 keybd_event(VK_TAB, 0, 0, UIntPtr.Zero);
                 keybd_event(VK_TAB, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                 keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             } else if (type == "actioncenter") {
                 keybd_event(VK_LWIN, 0, 0, UIntPtr.Zero);
                 keybd_event(VK_A, 0, 0, UIntPtr.Zero);
                 keybd_event(VK_A, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                 keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
         }

         private static void HandleVoiceCommand(string command)
         {
             command = command.ToLower().Trim();
             
             // Fast-path regex intents
             if (command.StartsWith("open ") || command.StartsWith("launch "))
             {
                 string app = command.Replace("open ", "").Replace("launch ", "").Trim();
                 CommandExecutor.Launch(app + ".exe");
             }
             else if (command.StartsWith("type "))
             {
                 string text = command.Substring(5);
                 KeyboardController.SendText(text);
             }
             else if (command.Contains("copy") || command == "copy")
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "C" });
             }
             else if (command.Contains("paste") || command == "paste")
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "V" });
             }
             else if (command.Contains("cut") || command == "cut")
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "X" });
             }
             else if (command.Contains("undo") || command == "undo")
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "Z" });
             }
             else if (command.Contains("save") || command == "save")
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "S" });
             }
             else if (command.Contains("select all") || command == "select all")
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "A" });
             }
             else if (command.Contains("volume up") || command == "volume up")
             {
                 // VK_VOLUME_UP = 0xAF
                 keybd_event(0xAF, 0, 0, UIntPtr.Zero);
                 keybd_event(0xAF, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
             else if (command.Contains("volume down") || command == "volume down")
             {
                 // VK_VOLUME_DOWN = 0xAE
                 keybd_event(0xAE, 0, 0, UIntPtr.Zero);
                 keybd_event(0xAE, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
             else if (command.Contains("mute") || command == "mute")
             {
                 // VK_VOLUME_MUTE = 0xAD
                 keybd_event(0xAD, 0, 0, UIntPtr.Zero);
                 keybd_event(0xAD, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
             else if (command.Contains("play") || command == "play")
             {
                 // VK_MEDIA_PLAY_PAUSE = 0xB3
                 keybd_event(0xB3, 0, 0, UIntPtr.Zero);
                 keybd_event(0xB3, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
             else if (command.Contains("next") || command == "next")
             {
                 // VK_MEDIA_NEXT_TRACK = 0xB0
                 keybd_event(0xB0, 0, 0, UIntPtr.Zero);
                 keybd_event(0xB0, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
             else if (command.Contains("prev") || command == "prev")
             {
                 // VK_MEDIA_PREV_TRACK = 0xB1
                 keybd_event(0xB1, 0, 0, UIntPtr.Zero);
                 keybd_event(0xB1, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
             }
             else if (command.Contains("task") || command == "task view")
             {
                 HandleSystemCommand("taskview");
             }
             else if (command.Contains("action") || command == "action center")
             {
                 HandleSystemCommand("actioncenter");
             }
             else if (command.Contains("shortcut") || command.Contains("win tab"))
             {
                 HandleSystemCommand("taskview");
             }
             else if (command.Contains("tab") && command.Contains("left"))
             {
                 KeyboardController.SendCombo(new List<string> { "LControlKey", "Tab" });
             }
             else
             {
                 // Fallback: treat as text to type
                 KeyboardController.SendText(command);
             }
         }

        private static void ApplyMove(int dx, int dy)
        {
            smoothDx = (smoothDx * (1 - LERP_FACTOR)) + (dx * MASTER_SPEED * LERP_FACTOR);
            smoothDy = (smoothDy * (1 - LERP_FACTOR)) + (dy * MASTER_SPEED * LERP_FACTOR);
            if (Math.Abs(smoothDx) >= 1 || Math.Abs(smoothDy) >= 1) {
                mouse_event(MOUSEEVENTF_MOVE, (int)smoothDx, (int)smoothDy, 0, UIntPtr.Zero);
                smoothDx -= (int)smoothDx; smoothDy -= (int)smoothDy;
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

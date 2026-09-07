# Device tuning — applied 2026-09-07, with revert instructions

Hardware this was tuned FOR (not general defaults):
- PC:  Intel i7-3537U laptop, 16GB RAM, Win10 Pro 22H2 (19045), 1366x768,
      High Performance power plan
- Tablet: Samsung Galaxy Tab A7 Lite (SM-T500), Android 12, Helio P22T,
      3GB RAM, 1200x2000 @240dpi, USB-tethered via `adb reverse tcp:3333`

## 1. Pointer acceleration — BEFORE state (HKCU\Control Panel\Mouse)

    MouseSensitivity = 10        (unchanged — 10 = middle of 1..20, do not touch)
    MouseSpeed       = 1   <- revert to this
    MouseThreshold1  = 6   <- revert to this
    MouseThreshold2  = 10  <- revert to this

Applied: MouseSpeed/Threshold1/Threshold2 = 0 (linear response, no ballistics)
via SystemParametersInfo SPI_SETMOUSE so it took effect immediately.

To REVERT, either:
- Settings > Mouse > Additional mouse settings > Pointer Options >
  check "Enhance pointer precision", or
- reg add "HKCU\Control Panel\Mouse" /v MouseSpeed /t REG_SZ /d 1 /f
  reg add "HKCU\Control Panel\Mouse" /v MouseThreshold1 /t REG_SZ /d 6 /f
  reg add "HKCU\Control Panel\Mouse" /v MouseThreshold2 /t REG_SZ /d 10 /f
  then sign out/in (or toggle the checkbox in Settings).

## 2. USB selective suspend — BEFORE state

    Power plan: High performance (GUID 1d4437bd-54c8-4092-ac95-82f590b1d6b4)
    USB settings > USB selective suspend: Enabled (AC=1, DC=1)  <- revert to 1

Applied: AC=0 DC=0 via
  powercfg /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3
        48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0
  (same with /setdcvalueindex), then /setactive to commit.

To REVERT: set the value index back to 1 for both AC and DC and re-apply,
or Settings > Power > Advanced > USB settings > USB selective suspend: Enabled.

Per-hub "Allow the computer to turn off this device" (MSPower_DeviceEnable):
checked state varies per hub; the Samsung tablet entry (VID_04E8&PID_6860)
was already False ("do not power off") before tuning, and remains False.
Two hubs still allow power-off (USB3 ROOT_HUB30 and the MS dongle MI_00/01)
but WMI writes need admin; Device Manager > hub > Power Management can flip
those if they ever cause trouble. Not urgent: selective suspend (the actual
idle-stall mechanism) is now off at the plan level for all devices.

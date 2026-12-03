# AgriCare Android Phone Wi-Fi Call & SMS Gateway

Send **real SMS** and place **real cellular phone calls** using your own Android phone & SIM card on the same Wi-Fi or PC hotspot — **100% free, zero work email, zero cloud account**.

---

## Option A: Termux + Termux:API (Recommended, Free & Local)

1. Install **Termux** and **Termux:API** on your Android phone (from F-Droid or GitHub Releases).
2. Open Android **Settings → Apps → Termux:API → Permissions** and allow **Phone** and **SMS**.
3. Connect your phone to the same Wi-Fi or PC mobile hotspot.
4. Copy [`termux_gateway.py`](./termux_gateway.py) to your phone (or run `pkg install git` and clone/copy it) and start it in Termux:
   ```bash
   pkg update && pkg install -y python termux-api
   python termux_gateway.py
   ```
5. Termux will print your Webhook URL, e.g.:
   ```text
   http://192.168.137.45:8080/alert
   ```
6. Open **AgriCare → `IVR: ON` → Android Phone Wi-Fi Webhook**, paste that URL, click **Save & Test Connection** (and optionally add `ANDROID_GATEWAY_WEBHOOK_URL=http://192.168.137.45:8080/alert` to `backend_fastapi/.env`).

---

## Option B: MacroDroid (No Python on Phone)

1. Install **MacroDroid** on Android and create a new Macro:
   - **Trigger**: `Connectivity → Webhook (URL)` (MacroDroid gives you a webhook URL like `https://trigger.macrodroid.com/...`).
   - **Action 1**: `Messaging → Send SMS` (Phone number: `{lv=to}` or your fixed number, Text: `{lv=sms_text}` or detection alert text).
   - **Action 2**: `Phone → Make Call` (Number: your number).
2. Paste your MacroDroid Webhook URL into **AgriCare → `IVR: ON` → Android Phone Wi-Fi Webhook** (or `ANDROID_GATEWAY_WEBHOOK_URL` in `backend_fastapi/.env`).

# AgriCare ESP32-CAM Integration Guide

This directory contains the firmware and documentation to connect your **ESP32-CAM** module to **AgriCare** for real-time:
1. **Plant Disease Detection** (Local ONNX rice disease model & multi-crop AI models).
2. **Post-Harvest & Yield Quality Analysis** (Produce quality grading into Grade A/B/C, harvest readiness inspection, and physical damage/spoilage detection).

---

## 🛠️ Architecture Options

AgriCare supports two integration workflows:

### Workflow 1: Live Web Streaming & 1-Click Scan (Interactive Web App)
- **Firmware:** `Agricare_ESP32_StreamServer/Agricare_ESP32_StreamServer.ino`
- **How it works:**
  1. ESP32-CAM connects to your 2.4 GHz Wi-Fi and starts a video streaming server.
  2. In AgriCare (`DiseaseDetection` or `PostHarvest`), click the **📡 ESP32-CAM Wireless** tab.
  3. Enter your camera IP (printed in Arduino Serial Monitor, e.g., `192.168.1.50`).
  4. See the **live camera feed in your web browser**.
  5. Click **"📸 Capture & Diagnose Leaf"** or **"📸 Capture & Grade Quality"**.
  6. AgriCare's FastAPI server fetches the frame from `http://<ESP32_IP>/capture`, runs inference, and displays diagnosis and grading instantly.

---

### Workflow 2: Autonomous Edge Field Scanner (Direct Push / Hardware Button)
- **Firmware:** `Agricare_ESP32_PushScanner/Agricare_ESP32_PushScanner.ino`
- **How it works:**
  1. Point the camera at a crop or harvest in the field.
  2. Press a push button connected to **GPIO 13** (or type `c` in Serial Monitor).
  3. The ESP32 flashes the LED, takes a photo, and POSTs the image directly to AgriCare's backend at `http://<SERVER_IP>:8000/api/esp32/upload-scan`.
  4. The AI diagnosis and yield grade are printed directly to the Serial Monitor, and AgriCare's dashboard is updated!

---

## 🚀 Quick Setup Instructions

### 1. Arduino IDE Board & Library Setup
1. In Arduino IDE, open **Tools > Board > esp32 > AI Thinker ESP32-CAM** (or your respective board model).
2. Set **PSRAM** to **Enabled**.
3. Set **Upload Speed** to **115200** (or 921600).
4. Update `ssid` and `password` with your 2.4 GHz Wi-Fi credentials.
5. In `Agricare_ESP32_PushScanner.ino`, update `serverUrl` with your PC's IP address (find with `ipconfig` in Windows Terminal).

### 2. Start AgriCare Backend & Frontend
In Windows PowerShell / Terminal:

```powershell
# 1. Start FastAPI Backend (includes ESP32 router & ONNX models)
cd backend_fastapi
uvicorn main:app --reload --host 0.0.0.0 --port 8000

# 2. In a separate terminal, start React Frontend
cd frontend
npm run dev
```

### 3. Open AgriCare in Browser
1. Open `http://localhost:5173` (or your local network IP on mobile).
2. Go to **🧪 Plant Disease Expert** -> Click **📡 ESP32-CAM Wireless**.
3. Enter the ESP32 IP shown in Arduino Serial Monitor.
4. Click **Test Link** -> Then **Capture & Diagnose**!
5. Go to **🌾 Post-Harvest Dashboard** -> Click **📡 ESP32-CAM Wireless** to grade yield quality!

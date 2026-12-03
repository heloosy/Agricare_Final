#include <Arduino.h>
#include "esp_camera.h"
#include <WiFi.h>
#include <HTTPClient.h>

// ================================================================
// Camera Model Configuration
// ================================================================
#include "board_config.h"

// ================================================================
// Wi-Fi Credentials (2.4 GHz only)
// ================================================================
const char *ssid = "LOQ";
const char *password = "12345678...";

// ================================================================
// AgriCare Backend Server Address
// Replace with your PC's LAN IP (find with 'ipconfig' in command prompt)
// Example: "http://192.168.1.100:8000/api/esp32/upload-scan"
// ================================================================
const char *serverUrl = "http://192.168.1.100:8000/api/esp32/upload-scan";

// Selected Crop for AI Analysis
const char *targetCrop = "Rice";

// Optional physical trigger push button (connected between GPIO and GND)
#define TRIGGER_BUTTON_PIN 13 // Change pin as per your wiring, or leave floating
#define FLASH_LED_PIN 4       // ESP32-CAM onboard high-power flash LED (GPIO 4)

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n========================================================");
  Serial.println("   AgriCare Autonomous ESP32-CAM Field Scanner          ");
  Serial.println("========================================================");

  pinMode(TRIGGER_BUTTON_PIN, INPUT_PULLUP);
  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW); // Ensure flash is OFF initially

  // Camera Configuration
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_LATEST;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.jpeg_quality = 10;
  config.fb_count = 1;

  if (psramFound()) {
    config.frame_size = FRAMESIZE_SVGA; // 800x600 high clarity for AI models
  } else {
    config.frame_size = FRAMESIZE_VGA;
    config.fb_location = CAMERA_FB_IN_DRAM;
  }

  // Initialize camera
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("[Camera Init Failed]: Error 0x%x\n", err);
    return;
  }

  sensor_t *s = esp_camera_sensor_get();
  s->set_brightness(s, 1);
  s->set_contrast(s, 1);

  // Connect to Wi-Fi
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);
  Serial.print("Connecting to Wi-Fi: ");
  Serial.println(ssid);

  int retries = 0;
  while (WiFi.status() != WL_CONNECTED && retries < 30) {
    delay(500);
    Serial.print(".");
    retries++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n>>> Wi-Fi Connected! <<<");
    Serial.print("ESP32-CAM IP: ");
    Serial.println(WiFi.localIP());
    Serial.println("\nReady for scanning!");
    Serial.println("  -> Press the push button on GPIO 13, OR");
    Serial.println("  -> Type 'c' and press Enter in this Serial Monitor to capture!\n");
  } else {
    Serial.println("\nWi-Fi connection failed! Check credentials.");
  }
}

// Function to capture frame and POST to AgriCare FastAPI Backend
void captureAndUpload() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[Error] Wi-Fi not connected!");
    return;
  }

  Serial.println("\n--- Triggering Capture ---");
  // 1. Turn on Flash LED briefly for clean exposure
  digitalWrite(FLASH_LED_PIN, HIGH);
  delay(150); // allow sensor auto-exposure to stabilize

  // 2. Capture Frame
  camera_fb_t *fb = esp_camera_fb_get();
  digitalWrite(FLASH_LED_PIN, LOW); // Flash OFF

  if (!fb) {
    Serial.println("[Error] Camera capture failed!");
    return;
  }

  Serial.printf("Captured image size: %u bytes\n", fb->len);
  Serial.print("Sending to AgriCare Backend: ");
  Serial.println(serverUrl);

  // 3. Construct Multipart POST Request
  WiFiClient client;
  HTTPClient http;
  http.begin(client, serverUrl);

  String boundary = "----AgriCareESP32Boundary" + String(millis());
  http.addHeader("Content-Type", "multipart/form-data; boundary=" + boundary);

  // Form field: task
  String head = "--" + boundary + "\r\n";
  head += "Content-Disposition: form-data; name=\"task\"\r\n\r\n";
  head += "both\r\n";

  // Form field: crop
  head += "--" + boundary + "\r\n";
  head += "Content-Disposition: form-data; name=\"crop\"\r\n\r\n";
  head += String(targetCrop) + "\r\n";

  // File header
  head += "--" + boundary + "\r\n";
  head += "Content-Disposition: form-data; name=\"file\"; filename=\"field_scan.jpg\"\r\n";
  head += "Content-Type: image/jpeg\r\n\r\n";

  String tail = "\r\n--" + boundary + "--\r\n";

  size_t totalLen = head.length() + fb->len + tail.length();

  // Send payload
  uint8_t *payload = (uint8_t *)malloc(totalLen);
  if (!payload) {
    Serial.println("[Error] Out of memory allocating upload buffer!");
    esp_camera_fb_return(fb);
    http.end();
    return;
  }

  memcpy(payload, head.c_str(), head.length());
  memcpy(payload + head.length(), fb->buf, fb->len);
  memcpy(payload + head.length() + fb->len, tail.c_str(), tail.length());

  int httpCode = http.POST(payload, totalLen);
  free(payload);
  esp_camera_fb_return(fb);

  // 4. Handle Backend AI Response
  if (httpCode > 0) {
    Serial.printf(">>> HTTP Response Code: %d <<<\n", httpCode);
    String response = http.getString();
    Serial.println("----------------------------------------------");
    Serial.println("           AgriCare AI Diagnosis              ");
    Serial.println("----------------------------------------------");
    Serial.println(response);
    Serial.println("----------------------------------------------\n");
  } else {
    Serial.printf("[HTTP POST Failed]: Error %s\n", http.errorToString(httpCode).c_str());
  }

  http.end();
}

void loop() {
  // Check Serial command
  if (Serial.available()) {
    char ch = Serial.read();
    if (ch == 'c' || ch == 'C') {
      captureAndUpload();
    }
  }

  // Check physical push button (active LOW with internal pullup)
  if (digitalRead(TRIGGER_BUTTON_PIN) == LOW) {
    delay(50); // debounce
    if (digitalRead(TRIGGER_BUTTON_PIN) == LOW) {
      captureAndUpload();
      while (digitalRead(TRIGGER_BUTTON_PIN) == LOW) {
        delay(100);
      }
    }
  }

  delay(100);
}

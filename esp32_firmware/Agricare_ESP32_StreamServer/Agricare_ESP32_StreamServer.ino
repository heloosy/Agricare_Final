#include <Arduino.h>
#include "esp_camera.h"
#include <WiFi.h>

// ===========================
// Select camera model in board_config.h
// ===========================
#include "board_config.h"

// ===========================
// Your WiFi credentials (Must be 2.4 GHz)
// ===========================
const char *ssid = "LOQ";
const char *password = "12345678...";

void startCameraServer();
void setupLedFlash();

void setup() {
  Serial.begin(115200);
  Serial.setDebugOutput(true);
  delay(1000);
  Serial.println("\n==========================================");
  Serial.println("   AgriCare ESP32-CAM Vision Station      ");
  Serial.println("==========================================");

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
  config.frame_size = FRAMESIZE_UXGA; // UXGA maximum resolution for snapshot captures
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.jpeg_quality = 12;
  config.fb_count = 1;

  if (config.pixel_format == PIXFORMAT_JPEG) {
    if (psramFound()) {
      config.jpeg_quality = 10;
      config.fb_count = 2;
      config.grab_mode = CAMERA_GRAB_LATEST;
    } else {
      config.frame_size = FRAMESIZE_SVGA;
      config.fb_location = CAMERA_FB_IN_DRAM;
    }
  }

#if defined(LED_GPIO_NUM)
  setupLedFlash();
#endif

  // Initialize camera sensor
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x\n", err);
    return;
  }

  sensor_t *s = esp_camera_sensor_get();
  // SVGA (800x600) for high-FPS, crystal-clear real-time stream
  s->set_framesize(s, FRAMESIZE_SVGA);
  s->set_quality(s, 12);       // Lower compression overhead for 20+ FPS
  s->set_brightness(s, 1);     // Slight boost for indoor/plant illumination
  s->set_contrast(s, 1);
  s->set_saturation(s, 0);

  // Diagnostic Wi-Fi event listener
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
      Serial.printf("\n[WiFi Disconnected]: Reason %d. Reconnecting...\n", info.wifi_sta_disconnected.reason);
      WiFi.reconnect();
    }
  });

  // Configure Wi-Fi
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_19_5dBm);
  WiFi.begin(ssid, password);

  Serial.print("Connecting to Wi-Fi: ");
  Serial.println(ssid);
  int retries = 0;
  while (WiFi.status() != WL_CONNECTED && retries < 40) {
    delay(500);
    Serial.print(".");
    retries++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n>>> Wi-Fi Connected Successfully! <<<");
    startCameraServer();
    Serial.println("\n--------------------------------------------------");
    Serial.print("ESP32-CAM IP Address: ");
    Serial.println(WiFi.localIP());
    Serial.println("--------------------------------------------------");
    Serial.println("Enter this IP into AgriCare Web Application:");
    Serial.print("  -> Plant Disease Expert  : Select 'ESP32-CAM' tab and enter: ");
    Serial.println(WiFi.localIP());
    Serial.print("  -> Post-Harvest Dashboard: Select 'ESP32-CAM' tab and enter: ");
    Serial.println(WiFi.localIP());
    Serial.println("--------------------------------------------------\n");
  } else {
    Serial.printf("\nConnection failed! Final Status code: %d\n", WiFi.status());
    Serial.println("Tip: Ensure 'LOQ' is a 2.4 GHz network and credentials are exact.");
  }
}

void loop() {
  // Web server runs asynchronously in background tasks
  delay(10000);
}

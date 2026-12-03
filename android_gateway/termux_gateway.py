#!/usr/bin/env python3
"""
AgriCare Android Phone Wi-Fi Call & SMS Gateway (Termux + Termux:API)
100% Free, Zero Cloud Account, Zero Work Email.

Prerequisites on your Android phone:
  1. Install Termux and Termux:API (from F-Droid or GitHub releases).
  2. Grant Phone & SMS permissions to Termux:API in Android Settings.
  3. Inside Termux, run:
       pkg update && pkg install -y python termux-api
       python termux_gateway.py
"""

import json
import os
import shutil
import socket
import subprocess
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(os.getenv("AGRICARE_GATEWAY_PORT", "8080"))


def get_local_ip() -> str:
    """Finds the phone's Wi-Fi / hotspot LAN IP address."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def run_termux_cmd(args: list, timeout: int = 12) -> tuple[bool, str]:
    binary = shutil.which(args[0])
    if not binary:
        return False, f"'{args[0]}' not found. Run: pkg install termux-api (and install Termux:API app)."
    try:
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        if proc.returncode != 0:
            return False, (proc.stderr or proc.stdout or f"Exited {proc.returncode}").strip()
        out = (proc.stdout or proc.stderr or "OK").strip()
        if "not yet available on google play" in out.lower():
            return False, out
        return True, out
    except Exception as exc:
        return False, str(exc)


class AgriCareAndroidHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/") in ("", "/health"):
            self._send_json(200, {
                "status": "ok",
                "gateway": "AgriCare Android Termux Call+SMS",
                "has_sms_cli": bool(shutil.which("termux-sms-send")),
                "has_call_cli": bool(shutil.which("termux-telephony-call")),
            })
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        if self.path.rstrip("/") != "/alert":
            self._send_json(404, {"error": "Unknown endpoint; POST to /alert"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"success": False, "error": f"Invalid JSON: {exc}"})
            return

        to_number = str(data.get("to", "")).strip()
        send_sms = bool(data.get("send_sms", True))
        send_call = bool(data.get("send_call", True))
        sms_text = str(data.get("sms_text", "")).strip()
        voice_text = str(data.get("voice_text", "")).strip()

        if not to_number:
            self._send_json(400, {"success": False, "error": "Missing 'to' phone number"})
            return

        print(f"\n[AgriCare Alert] To: {to_number} | Call={send_call} | SMS={send_sms}")
        result = {"success": True, "to": to_number, "sms": None, "call": None}

        if send_sms and sms_text:
            ok, msg = run_termux_cmd(["termux-sms-send", "-n", to_number, sms_text])
            result["sms"] = {"sent": ok, "detail": msg}
            print(f"  -> SMS: {'SENT' if ok else 'FAILED'} ({msg})")

        if send_call:
            ok, msg = run_termux_cmd(["termux-telephony-call", to_number])
            result["call"] = {"placed": ok, "detail": msg}
            print(f"  -> Call: {'PLACED' if ok else 'FAILED'} ({msg})")
            if voice_text and shutil.which("termux-tts-speak"):
                try:
                    subprocess.Popen(["termux-tts-speak", voice_text])
                except Exception:
                    pass

        # Also fire a local high-priority notification + vibration if running on the user's own phone
        if shutil.which("termux-notification"):
            try:
                subprocess.Popen([
                    "termux-notification",
                    "--title", f"AgriCare Alert: {data.get('title', 'Farm Issue')}",
                    "--content", sms_text or voice_text or "Crop alert detected",
                    "--priority", "high",
                    "--sound",
                ])
            except Exception:
                pass
        if shutil.which("termux-vibrate"):
            try:
                subprocess.Popen(["termux-vibrate", "-d", "700"])
            except Exception:
                pass

        status_code = 200
        if (send_sms and result["sms"] and not result["sms"]["sent"]) and (
            send_call and result["call"] and not result["call"]["placed"]
        ):
            result["success"] = False
            status_code = 500

        self._send_json(status_code, result)

    def log_message(self, format, *args):
        # Keep Termux console output clean
        return


def main():
    ip = get_local_ip()
    server = HTTPServer(("0.0.0.0", PORT), AgriCareAndroidHandler)
    print("=" * 60)
    print("  AgriCare Android Phone Call & SMS Gateway Running")
    print("=" * 60)
    print(f"  Webhook URL : http://{ip}:{PORT}/alert")
    print(f"  Health Check: http://{ip}:{PORT}/health")
    print(f"  SMS Ready   : {bool(shutil.which('termux-sms-send'))}")
    print(f"  Call Ready  : {bool(shutil.which('termux-telephony-call'))}")
    print("\nPaste the Webhook URL above into AgriCare -> IVR Settings")
    print("or set ANDROID_GATEWAY_WEBHOOK_URL in backend_fastapi/.env")
    print("=" * 60)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nGateway stopped.")
        server.server_close()


if __name__ == "__main__":
    main()

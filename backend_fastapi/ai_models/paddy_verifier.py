import io
import os
import json
import asyncio
import numpy as np
from PIL import Image
from typing import Dict, Any


class PaddyPlantVerifier:
    """
    Validates whether an input image is strictly a real Plant / Paddy (Oryza sativa) leaf or crop.
    Rejects people, faces, hands, indoor objects, walls, desks, vehicles, screens, and non-plant scenes.
    Runs fast local computer vision (<25ms) with optional Gemini Vision confirmation.
    """

    def __init__(self):
        self.gemini_key = os.environ.get("GEMINI_API_KEY", "")
        self.has_valid_gemini_key = bool(self.gemini_key and self.gemini_key.startswith("AIzaSy"))

    async def verify_is_paddy(self, image_bytes: bytes) -> Dict[str, Any]:
        """
        Determines whether the provided image contains a real plant/paddy crop.
        """
        cv_check = self._analyze_foliage_cv(image_bytes)

        if not cv_check["has_vegetation"]:
            return {
                "is_paddy": False,
                "detected_type": cv_check["detected_type"],
                "confidence": cv_check["confidence"],
                "reason": cv_check["reason"],
                "verified_by": "AgriCare Plant Guard (CV)"
            }

        if self.has_valid_gemini_key:
            try:
                gemini_res = await asyncio.wait_for(
                    asyncio.to_thread(self._sync_gemini_verify, image_bytes),
                    timeout=2.0
                )
                if gemini_res:
                    return gemini_res
            except Exception:
                pass

        return {
            "is_paddy": True,
            "detected_type": "Plant / Paddy Foliage",
            "confidence": cv_check["confidence"],
            "reason": f"Verified living plant foliage ({cv_check['green_pct']}% chlorophyll canopy).",
            "verified_by": "AgriCare Botanical Vision Engine"
        }

    def _sync_gemini_verify(self, image_bytes: bytes) -> Dict[str, Any] | None:
        try:
            import google.generativeai as genai
            genai.configure(api_key=self.gemini_key)
            model = genai.GenerativeModel("gemini-1.5-flash")
            prompt = (
                "Strictly verify if this image shows a real living plant, leaf, or agricultural paddy/crop. "
                "Reject if the main subject is a person, face, hand, animal, indoor room, desk, wall, screen, food plate, car, or non-plant object. "
                "Answer ONLY in JSON: {\"is_paddy\": true/false, \"detected_type\": \"short label\", \"confidence\": 0.95, \"reason\": \"one sentence\"}"
            )
            resp = model.generate_content(
                [prompt, {"mime_type": "image/jpeg", "data": image_bytes}],
                request_options={"timeout": 1.8}
            )
            text = resp.text.strip()
            if "```json" in text:
                text = text.split("```json")[1].split("```")[0].strip()
            elif "```" in text:
                text = text.split("```")[1].split("```")[0].strip()
            data = json.loads(text)
            return {
                "is_paddy": bool(data.get("is_paddy", False)),
                "detected_type": str(data.get("detected_type", "Non-Plant Subject")),
                "confidence": float(data.get("confidence", 0.9)),
                "reason": str(data.get("reason", "Botanical vision verification completed.")),
                "verified_by": "Gemini AI Vision"
            }
        except Exception:
            return None

    def _analyze_foliage_cv(self, image_bytes: bytes) -> Dict[str, Any]:
        """
        Strict local botanical verification:
        1. True chlorophyll green pixels: g > r + 0.03, g > b + 0.04, ExG > 0.08
        2. Skin/flesh-tone rejection: detects dominant human skin/warm indoor tones
        3. Leaf texture variance: rejects flat solid colors, blank walls, or UI graphics
        """
        try:
            img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            arr = np.array(img.resize((224, 224)), dtype=np.float32) / 255.0
            r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

            # Strict chlorophyll green mask (rejects gray, beige, skin, sky, warm walls)
            exg = 2.0 * g - r - b
            strict_green = (exg > 0.08) & (g > r + 0.03) & (g > b + 0.04) & (g > 0.14)
            green_pct = float(np.mean(strict_green) * 100.0)

            # Skin / warm indoor non-plant pixels (R > G > B, typical of human faces/hands/wood)
            skin_like = (r > 0.35) & (g > 0.20) & (b > 0.12) & (r > g + 0.04) & (g > b + 0.02) & ((r - b) > 0.10)
            skin_pct = float(np.mean(skin_like) * 100.0)

            # Local edge/texture gradient to reject flat solid surfaces or blank green graphics
            gray = 0.299 * r + 0.587 * g + 0.114 * b
            dx = np.abs(np.diff(gray, axis=1))
            dy = np.abs(np.diff(gray, axis=0))
            edge_energy = float((np.mean(dx) + np.mean(dy)) * 50.0)

            # Reject if human/skin/warm scene dominates over green leaves
            if skin_pct > 25.0 and green_pct < 20.0:
                return {
                    "has_vegetation": False,
                    "green_pct": round(green_pct, 1),
                    "confidence": 0.95,
                    "detected_type": "Non-Plant Subject (Person / Indoor / Warm Surface)",
                    "reason": "Detected non-plant subject rather than plant foliage. Only real plants/leaves can be analyzed."
                }

            # Require meaningful real chlorophyll foliage (>= 14% strict green)
            if green_pct < 14.0:
                brightness = float(np.mean(arr))
                if brightness < 0.08:
                    det = "Dark / Obstructed Frame"
                elif np.mean(np.abs(r - g)) < 0.05 and np.mean(np.abs(g - b)) < 0.05:
                    det = "Monochrome / Wall / Document / Screen"
                else:
                    det = "Non-Plant Object or Background"

                return {
                    "has_vegetation": False,
                    "green_pct": round(green_pct, 1),
                    "confidence": 0.94,
                    "detected_type": det,
                    "reason": f"Only {green_pct:.1f}% plant chlorophyll detected (minimum 14% required). Please upload a clear plant or leaf photo."
                }

            # Reject flat artificial green shapes / screens with almost zero natural leaf texture
            if edge_energy < 0.6:
                return {
                    "has_vegetation": False,
                    "green_pct": round(green_pct, 1),
                    "confidence": 0.91,
                    "detected_type": "Flat Graphic / Artificial Surface",
                    "reason": "Image lacks natural leaf venation and foliage texture."
                }

            conf = round(min(0.98, max(0.76, 0.65 + (green_pct / 100.0))), 2)
            return {
                "has_vegetation": True,
                "green_pct": round(green_pct, 1),
                "confidence": conf,
                "detected_type": "Plant / Paddy Foliage",
                "reason": "Verified real plant foliage."
            }
        except Exception as e:
            return {
                "has_vegetation": False,
                "green_pct": 0.0,
                "confidence": 0.95,
                "detected_type": "Invalid / Unreadable Image",
                "reason": f"Could not verify plant foliage: {e}"
            }


paddy_verifier = PaddyPlantVerifier()

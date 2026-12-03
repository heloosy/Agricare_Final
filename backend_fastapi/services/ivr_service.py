import os
import re
import uuid
import time
import asyncio
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from xml.sax.saxutils import escape as xml_escape

import httpx
from db.mongo import get_database


DEFAULT_COUNTRY_CODE = os.getenv("IVR_DEFAULT_COUNTRY_CODE", "+91")

DEFAULT_TRIGGERS = {
    "disease": True,
    "esp32": True,
    "post_harvest": True,
    "weather_precare": True,
}

VALID_DELIVERY_MODES = ("both", "call_only", "sms_only")


def normalize_phone_digits(phone: Optional[str]) -> str:
    """Extracts clean digits from a phone string."""
    if not phone:
        return ""
    return re.sub(r"\D", "", str(phone))


def format_e164(phone: Optional[str], country_code: str = DEFAULT_COUNTRY_CODE) -> str:
    """Formats a phone number into E.164 (e.g. +919876543210)."""
    raw = str(phone or "").strip()
    if raw.startswith("+") and len(re.sub(r"\D", "", raw)) >= 10:
        return "+" + re.sub(r"\D", "", raw)

    digits = normalize_phone_digits(raw)
    if not digits:
        return ""

    cc = str(country_code or DEFAULT_COUNTRY_CODE).strip()
    if not cc.startswith("+"):
        cc = "+" + re.sub(r"\D", "", cc)
    cc_digits = re.sub(r"\D", "", cc)

    if len(digits) > 10 and digits.startswith(cc_digits):
        return f"+{digits}"
    if len(digits) == 10:
        return f"{cc}{digits}"
    return f"{cc}{digits}"


def _build_ivr_scripts(
    farmer_name: str,
    event_type: str,
    title: str,
    summary: str,
    details: str,
    treatment_steps: List[str],
    severity: str = "info",
) -> Dict[str, str]:
    """Builds natural spoken scripts and concise SMS body for Call + SMS alerts."""
    name_part = farmer_name.strip() if farmer_name else "Farmer"
    severity_prefix = (
        "Urgent AgriCare Alert." if severity in ("high", "critical", "warning") else "AgriCare Farm Update."
    )
    greeting = (
        f"Hello {name_part}. This is {severity_prefix} "
        f"{summary} "
        "Press 1 to hear full diagnosis and symptoms. "
        "Press 2 to hear recommended treatment and actions. "
        "Press 3 to repeat this update. "
        "Press 0 to acknowledge and end the call."
    )

    option_1 = (
        f"Diagnosis details for {title}. {details} "
        "Press 2 for treatment steps, 3 to repeat, or 0 to end the call."
    )

    clean_steps = [s.strip() for s in treatment_steps if s and str(s).strip()]
    steps_spoken = ". ".join(clean_steps[:4]) if clean_steps else "Continue regular crop monitoring."
    option_2 = (
        f"Recommended actions: {steps_spoken}. "
        "Press 1 for diagnosis details, 3 to repeat, or 0 to end the call."
    )

    option_3 = greeting
    option_0 = f"Thank you {name_part}. Your AgriCare alert has been acknowledged. Goodbye."

    first_action = clean_steps[0] if clean_steps else "Check AgriCare dashboard for details."
    sms_body = f"[AgriCare] {title}: {summary} Action: {first_action}"
    if len(sms_body) > 300:
        sms_body = sms_body[:297] + "..."

    return {
        "greeting": greeting,
        "1": option_1,
        "2": option_2,
        "3": option_3,
        "0": option_0,
        "sms": sms_body,
    }


class IVRService:
    """
    Multi-provider Call + SMS + IVR Alert Engine.
    Supports (in priority order when configured):
      1. ClickSend Voice + SMS (personal Gmail OK, no work email required)
      2. Plivo Voice + SMS (XML <GetDigits> IVR + SMS)
      3. Android Phone Webhook Gateway (free local SIM Call + SMS via MacroDroid / Termux)
      4. Android USB/Wi-Fi ADB Bridge (local SIM Call via connected Android phone)
      5. Twilio Programmable Voice + SMS (if configured)
      6. Built-in Interactive Call & SMS Simulator (always available with zero setup)
    """

    def __init__(self):
        self.subscribers: Dict[str, Dict[str, Any]] = {}
        self.active_phone: Optional[str] = None
        self.calls: Dict[str, Dict[str, Any]] = {}
        self.call_order: List[str] = []
        self._last_event_ts: Dict[str, float] = {}
        self.runtime_android_webhook_url: str = os.getenv("ANDROID_GATEWAY_WEBHOOK_URL", "").strip()
        self._mongo_available: bool = True

    def get_android_webhook_url(self) -> str:
        return (self.runtime_android_webhook_url or os.getenv("ANDROID_GATEWAY_WEBHOOK_URL", "")).strip()

    def set_android_webhook_url(self, url: Optional[str]) -> str:
        cleaned = (url or "").strip()
        self.runtime_android_webhook_url = cleaned
        return cleaned

    def get_provider_config(self) -> Dict[str, Any]:
        # 1. ClickSend (personal email supported, Call + SMS)
        cs_user = os.getenv("CLICKSEND_USERNAME", "").strip()
        cs_key = os.getenv("CLICKSEND_API_KEY", "").strip()
        cs_from = os.getenv("CLICKSEND_FROM_NUMBER", "").strip()

        # 2. Plivo (Call + SMS)
        plivo_id = os.getenv("PLIVO_AUTH_ID", "").strip()
        plivo_token = os.getenv("PLIVO_AUTH_TOKEN", "").strip()
        plivo_from = os.getenv("PLIVO_FROM_NUMBER", "").strip()

        # 3. Local Android Webhook (e.g. Termux / MacroDroid HTTP server on phone)
        android_webhook = self.get_android_webhook_url()

        # 4. Local Android ADB
        android_adb = os.getenv("LOCAL_ANDROID_ADB", "").strip().lower() in ("1", "true", "yes")

        # 5. Twilio
        tw_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
        tw_token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
        tw_from = os.getenv("TWILIO_PHONE_NUMBER", "").strip()

        public_base_url = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")

        if cs_user and cs_key:
            mode = "clicksend"
            label = "ClickSend Voice + SMS"
            configured = True
        elif plivo_id and plivo_token and plivo_from:
            mode = "plivo"
            label = "Plivo Voice + SMS"
            configured = True
        elif android_webhook:
            mode = "android_webhook"
            label = "Android SIM Gateway (Webhook)"
            configured = True
        elif android_adb:
            mode = "android_adb"
            label = "Android SIM Bridge (ADB)"
            configured = True
        elif tw_sid and tw_token and tw_from:
            mode = "twilio"
            label = "Twilio Voice + SMS"
            configured = True
        else:
            mode = "simulator"
            label = "Built-in Call & SMS Simulator"
            configured = False

        return {
            "configured": configured,
            "mode": mode,
            "label": label,
            "from_number": cs_from or plivo_from or tw_from or None,
            "public_base_url": public_base_url or None,
            "android_webhook_configured": bool(android_webhook),
            "android_webhook_url": android_webhook,
            "android_adb_enabled": android_adb,
        }

    # Backward-compatible alias
    def get_twilio_config(self) -> Dict[str, Any]:
        return self.get_provider_config()

    def _subscriber_key(self, phone: Optional[str]) -> str:
        digits = normalize_phone_digits(phone)
        if len(digits) > 10:
            return digits[-10:]
        return digits

    async def register_session(
        self,
        phone: str,
        name: str = "Farmer",
        crop: str = "Rice",
        location: str = "",
        country_code: Optional[str] = None,
        ivr_enabled: Optional[bool] = None,
        alert_mode: Optional[str] = None,
        delivery_mode: Optional[str] = None,
        triggers: Optional[Dict[str, bool]] = None,
        android_webhook_url: Optional[str] = None,
    ) -> Dict[str, Any]:
        key = self._subscriber_key(phone)
        if not key:
            raise ValueError("A valid phone number is required to register a Call & SMS session.")

        if android_webhook_url is not None and android_webhook_url.strip():
            self.set_android_webhook_url(android_webhook_url)

        existing = await self.get_subscriber(key)
        resolved_cc = country_code or (existing.get("country_code") if existing else DEFAULT_COUNTRY_CODE)
        e164 = format_e164(phone, resolved_cc)

        resolved_triggers = {**DEFAULT_TRIGGERS}
        if existing and isinstance(existing.get("triggers"), dict):
            resolved_triggers.update(existing["triggers"])
        if isinstance(triggers, dict):
            resolved_triggers.update(triggers)

        resolved_delivery = delivery_mode or (existing.get("delivery_mode", "both") if existing else "both")
        if resolved_delivery not in VALID_DELIVERY_MODES:
            resolved_delivery = "both"

        subscriber = {
            "phone_key": key,
            "phone": phone,
            "phone_e164": e164,
            "country_code": resolved_cc,
            "name": name or (existing.get("name") if existing else "Farmer"),
            "crop": crop or (existing.get("crop") if existing else "Rice"),
            "location": location or (existing.get("location") if existing else ""),
            "ivr_enabled": ivr_enabled if ivr_enabled is not None else (existing.get("ivr_enabled", True) if existing else True),
            "alert_mode": alert_mode or (existing.get("alert_mode", "alerts_only") if existing else "alerts_only"),
            "delivery_mode": resolved_delivery,
            "triggers": resolved_triggers,
            "is_logged_in": True,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        self.subscribers[key] = subscriber
        self.active_phone = key

        await self._persist_subscriber(subscriber)
        return subscriber

    async def logout_session(self, phone: Optional[str] = None) -> Dict[str, Any]:
        key = self._subscriber_key(phone) if phone else self.active_phone
        if key and key in self.subscribers:
            self.subscribers[key]["is_logged_in"] = False
            self.subscribers[key]["updated_at"] = datetime.now(timezone.utc).isoformat()
            await self._persist_subscriber(self.subscribers[key])
        if self.active_phone == key:
            self.active_phone = None
        return {"success": True, "logged_out_phone": key}

    async def get_subscriber(self, phone: Optional[str] = None) -> Optional[Dict[str, Any]]:
        key = self._subscriber_key(phone) if phone else self.active_phone
        if not key:
            return None

        if key in self.subscribers:
            return self.subscribers[key]

        db = get_database()
        if db is not None and self._mongo_available:
            try:
                doc = await asyncio.wait_for(db.ivr_subscribers.find_one({"phone_key": key}), timeout=1.5)
                if doc:
                    doc.pop("_id", None)
                    self.subscribers[key] = doc
                    return doc
            except Exception as e:
                self._mongo_available = False
                print(f"IVR Mongo disabled (using in-memory store): {e}")
        return None

    async def update_settings(
        self,
        phone: str,
        ivr_enabled: Optional[bool] = None,
        country_code: Optional[str] = None,
        alert_mode: Optional[str] = None,
        delivery_mode: Optional[str] = None,
        triggers: Optional[Dict[str, bool]] = None,
        name: Optional[str] = None,
        android_webhook_url: Optional[str] = None,
    ) -> Dict[str, Any]:
        if android_webhook_url is not None:
            self.set_android_webhook_url(android_webhook_url)
        key = self._subscriber_key(phone)
        sub = await self.get_subscriber(key)
        if not sub:
            return await self.register_session(
                phone=phone,
                name=name or "Farmer",
                country_code=country_code or DEFAULT_COUNTRY_CODE,
                ivr_enabled=ivr_enabled if ivr_enabled is not None else True,
                alert_mode=alert_mode or "alerts_only",
                delivery_mode=delivery_mode or "both",
                triggers=triggers,
            )

        if ivr_enabled is not None:
            sub["ivr_enabled"] = bool(ivr_enabled)
        if country_code:
            sub["country_code"] = country_code
            sub["phone_e164"] = format_e164(sub["phone"], country_code)
        if alert_mode in ("all_detections", "alerts_only"):
            sub["alert_mode"] = alert_mode
        if delivery_mode in VALID_DELIVERY_MODES:
            sub["delivery_mode"] = delivery_mode
        if isinstance(triggers, dict):
            sub["triggers"] = {**sub.get("triggers", DEFAULT_TRIGGERS), **triggers}
        if name:
            sub["name"] = name
        sub["updated_at"] = datetime.now(timezone.utc).isoformat()

        self.subscribers[key] = sub
        await self._persist_subscriber(sub)
        return sub

    async def _persist_subscriber(self, subscriber: Dict[str, Any]) -> None:
        db = get_database()
        if db is not None and self._mongo_available:
            try:
                await asyncio.wait_for(
                    db.ivr_subscribers.update_one(
                        {"phone_key": subscriber["phone_key"]},
                        {"$set": subscriber},
                        upsert=True,
                    ),
                    timeout=1.5,
                )
            except Exception as e:
                self._mongo_available = False
                print(f"IVR Mongo disabled (using in-memory store): {e}")

    async def _persist_call(self, call_record: Dict[str, Any]) -> None:
        db = get_database()
        if db is not None and self._mongo_available:
            try:
                await asyncio.wait_for(
                    db.ivr_calls.update_one(
                        {"call_id": call_record["call_id"]},
                        {"$set": call_record},
                        upsert=True,
                    ),
                    timeout=1.5,
                )
            except Exception as e:
                self._mongo_available = False
                print(f"IVR Mongo disabled (using in-memory store): {e}")

    def should_trigger(
        self,
        subscriber: Optional[Dict[str, Any]],
        category: str,
        is_alert: bool,
        force: bool = False,
    ) -> tuple[bool, str]:
        if not subscriber:
            return False, "No logged-in subscriber registered for Call & SMS notifications."
        if force:
            return True, "Forced/test alert."
        if not subscriber.get("is_logged_in", True):
            return False, "Subscriber session is logged out."
        if not subscriber.get("ivr_enabled", True):
            return False, "Call & SMS alerts are paused by user."

        triggers = subscriber.get("triggers", DEFAULT_TRIGGERS)
        if category in triggers and not triggers[category]:
            return False, f"Alert trigger disabled for '{category}'."

        alert_mode = subscriber.get("alert_mode", "alerts_only")
        if alert_mode == "alerts_only" and not is_alert:
            return False, "No issue detected; skipped Call/SMS (alerts_only mode)."

        return True, "Eligible for Call & SMS alert."

    async def trigger_detection_call(
        self,
        category: str,
        title: str,
        summary: str,
        details: str,
        treatment_steps: List[str],
        severity: str = "warning",
        is_alert: bool = True,
        phone: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
        force: bool = False,
        channel_override: Optional[str] = None,
        custom_sms_body: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Evaluates user preferences and dispatches Call and/or SMS updates
        via the configured provider (ClickSend, Plivo, Android SIM Gateway, ADB, Twilio, or Simulator).
        """
        subscriber = await self.get_subscriber(phone)
        eligible, reason = self.should_trigger(subscriber, category, is_alert, force=force)
        if not eligible:
            return {
                "dispatched": False,
                "reason": reason,
            }

        dedup_key = f"{subscriber['phone_key']}:{category}:{title}"
        now_ts = time.time()
        if not force and (now_ts - self._last_event_ts.get(dedup_key, 0.0) < 4.0):
            return {
                "dispatched": False,
                "reason": "Deduplicated rapid repeat event.",
            }
        self._last_event_ts[dedup_key] = now_ts

        call_id = f"ivr_{uuid.uuid4().hex[:12]}"
        scripts = _build_ivr_scripts(
            farmer_name=subscriber.get("name", "Farmer"),
            event_type=category,
            title=title,
            summary=summary,
            details=details,
            treatment_steps=treatment_steps,
            severity=severity,
        )
        if custom_sms_body:
            clean_sms = custom_sms_body.strip()
            scripts["sms"] = clean_sms[:317] + "..." if len(clean_sms) > 320 else clean_sms

        delivery_mode = (
            channel_override
            if channel_override in VALID_DELIVERY_MODES
            else subscriber.get("delivery_mode", "both")
        )
        send_call = delivery_mode in ("both", "call_only")
        send_sms = delivery_mode in ("both", "sms_only")

        provider_cfg = self.get_provider_config()
        provider = provider_cfg["mode"]
        provider_ref = None
        fallback_reason = None
        status = "ringing" if send_call else "sms_sent"
        sms_status = "pending" if send_sms else "disabled"

        if provider != "simulator":
            try:
                dispatch_info = await self._dispatch_external(
                    provider=provider,
                    call_id=call_id,
                    to_e164=subscriber["phone_e164"],
                    scripts=scripts,
                    provider_cfg=provider_cfg,
                    send_call=send_call,
                    send_sms=send_sms,
                    title=title,
                    severity=severity,
                )
                provider_ref = dispatch_info.get("call_ref") or dispatch_info.get("sms_ref")
                status = dispatch_info.get("call_status", "queued" if send_call else "sms_sent")
                sms_status = dispatch_info.get("sms_status", "sent" if send_sms else "disabled")
            except Exception as e:
                fallback_reason = str(e)
                print(f"{provider} dispatch error (falling back to simulator): {fallback_reason}")
                provider = "simulator"
                status = "ringing" if send_call else "sms_sent"
                sms_status = "simulated" if send_sms else "disabled"
        else:
            sms_status = "simulated" if send_sms else "disabled"

        call_record = {
            "call_id": call_id,
            "phone_key": subscriber["phone_key"],
            "to_number": subscriber["phone_e164"],
            "farmer_name": subscriber.get("name", "Farmer"),
            "provider": provider,
            "delivery_mode": delivery_mode,
            "call_enabled": send_call,
            "sms_enabled": send_sms,
            "sms_body": scripts["sms"] if send_sms else None,
            "sms_status": sms_status,
            "twilio_call_sid": provider_ref,
            "provider_ref": provider_ref,
            "twilio_fallback_reason": fallback_reason,
            "status": status,
            "acknowledged": not send_call,
            "category": category,
            "severity": severity,
            "is_alert": is_alert,
            "title": title,
            "summary": summary,
            "details": details,
            "treatment_steps": treatment_steps,
            "scripts": scripts,
            "current_prompt": scripts["greeting"],
            "dtmf_history": [],
            "metadata": metadata or {},
            "created_at": datetime.now(timezone.utc).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        self.calls[call_id] = call_record
        self.call_order.insert(0, call_id)
        if len(self.call_order) > 100:
            stale_id = self.call_order.pop()
            self.calls.pop(stale_id, None)

        await self._persist_call(call_record)

        return {
            "dispatched": True,
            "call_id": call_id,
            "provider": provider,
            "delivery_mode": delivery_mode,
            "to_number": subscriber["phone_e164"],
            "status": status,
            "sms_status": sms_status,
            "sms_body": call_record["sms_body"],
            "title": title,
            "twilio_call_sid": provider_ref,
            "fallback_reason": fallback_reason,
        }

    async def _dispatch_external(
        self,
        provider: str,
        call_id: str,
        to_e164: str,
        scripts: Dict[str, str],
        provider_cfg: Dict[str, Any],
        send_call: bool,
        send_sms: bool,
        title: str,
        severity: str,
    ) -> Dict[str, Any]:
        if provider == "clicksend":
            return await self._dispatch_clicksend(to_e164, scripts, send_call, send_sms)
        if provider == "plivo":
            return await self._dispatch_plivo(call_id, to_e164, scripts, provider_cfg, send_call, send_sms)
        if provider == "android_webhook":
            return await self._dispatch_android_webhook(call_id, to_e164, scripts, send_call, send_sms, title, severity)
        if provider == "android_adb":
            return await self._dispatch_android_adb(to_e164, scripts, send_call, send_sms)
        if provider == "twilio":
            return await self._dispatch_twilio(call_id, to_e164, scripts, provider_cfg, send_call, send_sms)
        raise RuntimeError(f"Unsupported provider: {provider}")

    async def _dispatch_clicksend(
        self,
        to_e164: str,
        scripts: Dict[str, str],
        send_call: bool,
        send_sms: bool,
    ) -> Dict[str, Any]:
        username = os.getenv("CLICKSEND_USERNAME", "").strip()
        api_key = os.getenv("CLICKSEND_API_KEY", "").strip()
        from_num = os.getenv("CLICKSEND_FROM_NUMBER", "").strip()
        result: Dict[str, Any] = {}

        async with httpx.AsyncClient(timeout=12.0) as client:
            if send_sms:
                sms_msg: Dict[str, Any] = {"source": "agricare", "to": to_e164, "body": scripts["sms"]}
                if from_num:
                    sms_msg["from"] = from_num
                r_sms = await client.post(
                    "https://rest.clicksend.com/v3/sms/send",
                    json={"messages": [sms_msg]},
                    auth=(username, api_key),
                )
                if r_sms.status_code >= 400:
                    raise RuntimeError(f"ClickSend SMS {r_sms.status_code}: {r_sms.text}")
                result["sms_status"] = "sent"
                result["sms_ref"] = r_sms.json().get("data", {}).get("messages", [{}])[0].get("message_id")

            if send_call:
                voice_msg: Dict[str, Any] = {
                    "to": to_e164,
                    "body": f"{scripts['greeting']} {scripts['2']}",
                    "voice": "female",
                    "lang": "en-in",
                    "machine_detection": 1,
                }
                if from_num:
                    voice_msg["from"] = from_num
                r_call = await client.post(
                    "https://rest.clicksend.com/v3/voice/send",
                    json={"messages": [voice_msg]},
                    auth=(username, api_key),
                )
                if r_call.status_code >= 400:
                    raise RuntimeError(f"ClickSend Voice {r_call.status_code}: {r_call.text}")
                result["call_status"] = "queued"
                result["call_ref"] = r_call.json().get("data", {}).get("messages", [{}])[0].get("message_id")

        return result

    async def _dispatch_plivo(
        self,
        call_id: str,
        to_e164: str,
        scripts: Dict[str, str],
        provider_cfg: Dict[str, Any],
        send_call: bool,
        send_sms: bool,
    ) -> Dict[str, Any]:
        auth_id = os.getenv("PLIVO_AUTH_ID", "").strip()
        auth_token = os.getenv("PLIVO_AUTH_TOKEN", "").strip()
        from_num = os.getenv("PLIVO_FROM_NUMBER", "").strip()
        public_base = provider_cfg.get("public_base_url")
        result: Dict[str, Any] = {}

        async with httpx.AsyncClient(timeout=12.0) as client:
            if send_sms:
                r_sms = await client.post(
                    f"https://api.plivo.com/v1/Account/{auth_id}/Message/",
                    json={"src": from_num, "dst": to_e164, "text": scripts["sms"]},
                    auth=(auth_id, auth_token),
                )
                if r_sms.status_code >= 400:
                    raise RuntimeError(f"Plivo SMS {r_sms.status_code}: {r_sms.text}")
                result["sms_status"] = "sent"
                result["sms_ref"] = (r_sms.json().get("message_uuid") or [None])[0]

            if send_call:
                if not public_base:
                    raise RuntimeError("Plivo Voice requires PUBLIC_BASE_URL for answer_url XML.")
                r_call = await client.post(
                    f"https://api.plivo.com/v1/Account/{auth_id}/Call/",
                    json={
                        "from": from_num,
                        "to": to_e164,
                        "answer_url": f"{public_base}/api/ivr/plivo-xml/{call_id}",
                        "answer_method": "POST",
                    },
                    auth=(auth_id, auth_token),
                )
                if r_call.status_code >= 400:
                    raise RuntimeError(f"Plivo Call {r_call.status_code}: {r_call.text}")
                result["call_status"] = "queued"
                result["call_ref"] = r_call.json().get("request_uuid")

        return result

    async def _dispatch_android_webhook(
        self,
        call_id: str,
        to_e164: str,
        scripts: Dict[str, str],
        send_call: bool,
        send_sms: bool,
        title: str,
        severity: str,
    ) -> Dict[str, Any]:
        webhook_url = self.get_android_webhook_url()
        if not webhook_url:
            raise RuntimeError("ANDROID_GATEWAY_WEBHOOK_URL is empty.")
        payload = {
            "call_id": call_id,
            "to": to_e164,
            "title": title,
            "severity": severity,
            "send_call": send_call,
            "send_sms": send_sms,
            "sms_text": scripts["sms"],
            "voice_text": scripts["greeting"],
            "treatment_text": scripts["2"],
        }
        async with httpx.AsyncClient(timeout=20.0) as client:
            if "macrodroid.com" in webhook_url.lower():
                resp = await client.post(
                    webhook_url,
                    params={
                        "to": to_e164,
                        "title": title,
                        "sms_text": scripts["sms"],
                        "send_call": str(send_call).lower(),
                        "send_sms": str(send_sms).lower(),
                    },
                    json=payload,
                )
            else:
                resp = await client.post(webhook_url, json=payload)
            if resp.status_code >= 400:
                raise RuntimeError(f"Android Webhook {resp.status_code}: {resp.text}")
            try:
                body = resp.json()
            except Exception:
                body = {}
            sms_info = body.get("sms") if isinstance(body, dict) else None
            call_info = body.get("call") if isinstance(body, dict) else None
            sms_ok = (sms_info or {}).get("sent", True) if send_sms else False
            call_ok = (call_info or {}).get("placed", True) if send_call else False
            if (send_sms or send_call) and not sms_ok and not call_ok and (sms_info or call_info):
                err_parts = []
                if sms_info and not sms_ok:
                    err_parts.append(f"SMS: {sms_info.get('detail', 'failed')}")
                if call_info and not call_ok:
                    err_parts.append(f"Call: {call_info.get('detail', 'failed')}")
                raise RuntimeError(" | ".join(err_parts))
        return {
            "call_status": "queued" if (send_call and call_ok) else ("failed" if send_call else "sms_sent"),
            "sms_status": "sent" if (send_sms and sms_ok) else ("failed" if send_sms else "disabled"),
            "call_ref": call_id,
        }

    async def ping_android_webhook(self, url_override: Optional[str] = None) -> Dict[str, Any]:
        target = (url_override or self.get_android_webhook_url()).strip()
        if not target:
            return {"reachable": False, "error": "Please enter your Android phone's webhook URL first."}
        health_url = target.rsplit("/alert", 1)[0].rstrip("/") + "/health" if target.endswith("/alert") else target
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(health_url)
                return {
                    "reachable": resp.status_code < 400,
                    "status_code": resp.status_code,
                    "tested_url": health_url,
                    "body": resp.text[:200],
                }
        except Exception as e:
            return {"reachable": False, "tested_url": health_url, "error": str(e)}

    async def _dispatch_android_adb(
        self,
        to_e164: str,
        scripts: Dict[str, str],
        send_call: bool,
        send_sms: bool,
    ) -> Dict[str, Any]:
        result: Dict[str, Any] = {}
        if send_call:
            proc = await asyncio.create_subprocess_exec(
                "adb", "shell", "am", "start", "-a", "android.intent.action.CALL", "-d", f"tel:{to_e164}",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, err = await asyncio.wait_for(proc.communicate(), timeout=6.0)
            if proc.returncode != 0:
                raise RuntimeError(f"ADB call failed: {err.decode(errors='ignore')}")
            result["call_status"] = "queued"

        if send_sms:
            safe_msg = scripts["sms"].replace('"', "'")
            proc_sms = await asyncio.create_subprocess_exec(
                "adb", "shell", "am", "start", "-a", "android.intent.action.SENDTO",
                "-d", f"smsto:{to_e164}", "--es", "sms_body", safe_msg, "--ez", "exit_on_sent", "true",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            await asyncio.wait_for(proc_sms.communicate(), timeout=6.0)
            result["sms_status"] = "sent" if proc_sms.returncode == 0 else "failed"

        return result

    async def _dispatch_twilio(
        self,
        call_id: str,
        to_e164: str,
        scripts: Dict[str, str],
        provider_cfg: Dict[str, Any],
        send_call: bool,
        send_sms: bool,
    ) -> Dict[str, Any]:
        sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
        token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
        from_number = os.getenv("TWILIO_PHONE_NUMBER", "").strip()
        public_base = provider_cfg.get("public_base_url")
        result: Dict[str, Any] = {}

        async with httpx.AsyncClient(timeout=10.0) as client:
            if send_sms:
                r_sms = await client.post(
                    f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                    data={"To": to_e164, "From": from_number, "Body": scripts["sms"]},
                    auth=(sid, token),
                )
                if r_sms.status_code >= 400:
                    raise RuntimeError(f"Twilio SMS {r_sms.status_code}: {r_sms.text}")
                result["sms_status"] = "sent"
                result["sms_ref"] = r_sms.json().get("sid", "")

            if send_call:
                form_data: Dict[str, str] = {"To": to_e164, "From": from_number}
                if public_base:
                    form_data["Url"] = f"{public_base}/api/ivr/twiml/{call_id}"
                    form_data["Method"] = "POST"
                    form_data["StatusCallback"] = f"{public_base}/api/ivr/twilio-status/{call_id}"
                    form_data["StatusCallbackMethod"] = "POST"
                else:
                    form_data["Twiml"] = self.build_twiml_xml(
                        call_id, scripts["greeting"], include_gather=False, extra_text=scripts["2"]
                    )
                r_call = await client.post(
                    f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Calls.json",
                    data=form_data,
                    auth=(sid, token),
                )
                if r_call.status_code >= 400:
                    raise RuntimeError(f"Twilio API {r_call.status_code}: {r_call.text}")
                result["call_status"] = "queued"
                result["call_ref"] = r_call.json().get("sid", "")

        return result

    def build_twiml_xml(
        self,
        call_id: str,
        prompt_text: str,
        include_gather: bool = True,
        extra_text: Optional[str] = None,
        hangup: bool = False,
    ) -> str:
        safe_prompt = xml_escape(prompt_text)
        voice_attrs = 'voice="Polly.Aditi" language="en-IN"'

        if hangup:
            return (
                '<?xml version="1.0" encoding="UTF-8"?>'
                "<Response>"
                f"<Say {voice_attrs}>{safe_prompt}</Say>"
                "<Hangup/>"
                "</Response>"
            )

        if include_gather:
            public_base = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")
            action_url = (
                f"{public_base}/api/ivr/twiml/{call_id}/gather"
                if public_base
                else f"/api/ivr/twiml/{call_id}/gather"
            )
            return (
                '<?xml version="1.0" encoding="UTF-8"?>'
                "<Response>"
                f'<Gather numDigits="1" action="{xml_escape(action_url)}" method="POST" timeout="8">'
                f"<Say {voice_attrs}>{safe_prompt}</Say>"
                "</Gather>"
                f"<Say {voice_attrs}>We did not receive any input. Thank you for using AgriCare.</Say>"
                "<Hangup/>"
                "</Response>"
            )

        extra_say = f"<Say {voice_attrs}>{xml_escape(extra_text)}</Say>" if extra_text else ""
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f"<Say {voice_attrs}>{safe_prompt}</Say>"
            f"{extra_say}"
            "<Hangup/>"
            "</Response>"
        )

    def build_plivo_xml(self, call_id: str, prompt_text: str, include_gather: bool = True, hangup: bool = False) -> str:
        safe_prompt = xml_escape(prompt_text)
        if hangup or not include_gather:
            return (
                '<?xml version="1.0" encoding="UTF-8"?>'
                "<Response>"
                f'<Speak language="en-IN">{safe_prompt}</Speak>'
                "<Hangup/>"
                "</Response>"
            )

        public_base = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")
        action_url = (
            f"{public_base}/api/ivr/plivo-xml/{call_id}/gather"
            if public_base
            else f"/api/ivr/plivo-xml/{call_id}/gather"
        )
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f'<GetDigits action="{xml_escape(action_url)}" method="POST" numDigits="1" timeout="8">'
            f'<Speak language="en-IN">{safe_prompt}</Speak>'
            "</GetDigits>"
            '<Speak language="en-IN">No input received. Goodbye.</Speak>'
            "<Hangup/>"
            "</Response>"
        )

    async def get_call(self, call_id: str) -> Optional[Dict[str, Any]]:
        if call_id in self.calls:
            return self.calls[call_id]
        db = get_database()
        if db is not None:
            try:
                doc = await db.ivr_calls.find_one({"call_id": call_id})
                if doc:
                    doc.pop("_id", None)
                    self.calls[call_id] = doc
                    return doc
            except Exception:
                pass
        return None

    async def handle_dtmf(self, call_id: str, digit: str) -> Dict[str, Any]:
        call = await self.get_call(call_id)
        if not call:
            raise KeyError("IVR call session not found.")

        digit_clean = str(digit or "").strip()[:1]
        scripts = call["scripts"]
        if digit_clean in ("greeting", "1", "2", "3", "0") and digit_clean in scripts:
            reply_text = scripts[digit_clean]
        else:
            reply_text = (
                "Invalid option. Press 1 for diagnosis, 2 for treatment, "
                "3 to repeat, or 0 to end the call."
            )

        ended = digit_clean == "0"
        call["status"] = "completed" if ended else "in-progress"
        if ended:
            call["acknowledged"] = True
        call["current_prompt"] = reply_text
        call["dtmf_history"].append({
            "digit": digit_clean,
            "response": reply_text,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        call["updated_at"] = datetime.now(timezone.utc).isoformat()
        await self._persist_call(call)

        return {
            "call_id": call_id,
            "digit": digit_clean,
            "spoken_response": reply_text,
            "ended": ended,
            "status": call["status"],
        }

    async def acknowledge_call(self, call_id: str, status: str = "completed") -> Dict[str, Any]:
        call = await self.get_call(call_id)
        if not call:
            raise KeyError("IVR call session not found.")
        call["acknowledged"] = True
        call["status"] = status
        call["updated_at"] = datetime.now(timezone.utc).isoformat()
        await self._persist_call(call)
        return call

    async def list_calls(self, phone: Optional[str] = None, limit: int = 25) -> List[Dict[str, Any]]:
        key = self._subscriber_key(phone) if phone else None
        items = []
        for cid in self.call_order:
            c = self.calls.get(cid)
            if not c:
                continue
            if key and c.get("phone_key") != key:
                continue
            items.append(c)
            if len(items) >= limit:
                break

        if not items:
            db = get_database()
            if db is not None:
                try:
                    query = {"phone_key": key} if key else {}
                    cursor = db.ivr_calls.find(query).sort("created_at", -1).limit(limit)
                    async for doc in cursor:
                        doc.pop("_id", None)
                        self.calls[doc["call_id"]] = doc
                        items.append(doc)
                except Exception:
                    pass
        return items

    async def get_pending_simulator_call(self, phone: Optional[str] = None) -> Optional[Dict[str, Any]]:
        key = self._subscriber_key(phone) if phone else self.active_phone
        if not key:
            return None
        for cid in self.call_order:
            c = self.calls.get(cid)
            if (
                c
                and c.get("phone_key") == key
                and c.get("provider") == "simulator"
                and c.get("call_enabled", True)
                and not c.get("acknowledged", False)
                and c.get("status") in ("ringing", "in-progress")
            ):
                return c
        return None

    async def fetch_quick_weather(self, lat: Optional[float] = None, lon: Optional[float] = None) -> str:
        """Fetches a concise 7-day weather snippet from Open-Meteo with a short 2.5s timeout."""
        target_lat = lat if lat is not None else 12.9716
        target_lon = lon if lon is not None else 77.5946
        try:
            url = (
                f"https://api.open-meteo.com/v1/forecast?latitude={target_lat}&longitude={target_lon}"
                "&daily=temperature_2m_max,precipitation_sum&timezone=auto"
            )
            async with httpx.AsyncClient(timeout=2.5) as client:
                resp = await client.get(url)
                if resp.status_code == 200:
                    daily = resp.json().get("daily", {})
                    temps = daily.get("temperature_2m_max") or []
                    rains = daily.get("precipitation_sum") or []
                    if temps and rains:
                        avg_max = round(sum(temps) / len(temps), 1)
                        rain_7d = round(sum(rains), 1)
                        if rain_7d > 25.0:
                            note = "Heavy rain ahead"
                        elif avg_max > 34.0:
                            note = "High heat ahead"
                        elif rain_7d > 5.0:
                            note = "Light-moderate rain"
                        else:
                            note = "Dry weather"
                        return f"{avg_max}C max, {rain_7d}mm 7d rain ({note})"
        except Exception:
            pass
        return "Weather sync active on dashboard"

    async def send_stage_sms_update(
        self,
        phone: Optional[str] = None,
        crop: str = "Rice",
        category: str = "weather_precare",
        completed_stage: Optional[str] = None,
        next_stage: Optional[str] = None,
        next_action: Optional[str] = None,
        weather_summary: Optional[str] = None,
        lat: Optional[float] = None,
        lon: Optional[float] = None,
        severity: str = "info",
        force: bool = False,
    ) -> Dict[str, Any]:
        """Sends an informative SMS covering what was done, what needs to be done next, and weather."""
        weather_text = (weather_summary or "").strip() or await self.fetch_quick_weather(lat, lon)

        parts = [f"[AgriCare {crop}]"]
        if completed_stage:
            parts.append(f"Done: {completed_stage.strip()}.")
        if next_stage or next_action:
            nxt = " - ".join([p.strip() for p in (next_stage, next_action) if p and p.strip()])
            parts.append(f"Next: {nxt}.")
        if weather_text:
            parts.append(f"Weather: {weather_text}.")

        sms_text = " ".join(parts)
        title = f"{crop}: {completed_stage or next_stage or 'Stage & Weather Update'}"
        summary_parts = []
        if completed_stage:
            summary_parts.append(f"Completed: {completed_stage}")
        if next_stage or next_action:
            summary_parts.append(f"Next: {next_stage or ''} {next_action or ''}".strip())
        summary_parts.append(f"Weather: {weather_text}")
        summary = ". ".join(summary_parts)

        # Map category to existing trigger keys
        mapped_cat = "post_harvest" if category == "post_harvest" else "weather_precare"
        return await self.trigger_detection_call(
            category=mapped_cat,
            title=title,
            summary=summary,
            details=summary,
            treatment_steps=[next_action or "Continue stage checklist on AgriCare."],
            severity=severity,
            is_alert=True,
            phone=phone,
            metadata={"source": "stage_sms", "crop": crop, "completed_stage": completed_stage, "next_stage": next_stage},
            force=force,
            channel_override="sms_only",
            custom_sms_body=sms_text,
        )


ivr_service = IVRService()

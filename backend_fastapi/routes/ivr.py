from fastapi import APIRouter, HTTPException, Form, Query
from fastapi.responses import Response
from pydantic import BaseModel
from typing import Optional, Dict, Any, List

from services.ivr_service import ivr_service

router = APIRouter()


class IVRSessionRegisterRequest(BaseModel):
    phone: str
    name: Optional[str] = "Farmer"
    crop: Optional[str] = "Rice"
    location: Optional[str] = ""
    country_code: Optional[str] = None
    ivr_enabled: Optional[bool] = None
    alert_mode: Optional[str] = None
    delivery_mode: Optional[str] = None
    triggers: Optional[Dict[str, bool]] = None
    android_webhook_url: Optional[str] = None


class IVRLogoutRequest(BaseModel):
    phone: Optional[str] = None


class IVRSettingsUpdateRequest(BaseModel):
    phone: str
    ivr_enabled: Optional[bool] = None
    country_code: Optional[str] = None
    alert_mode: Optional[str] = None
    delivery_mode: Optional[str] = None
    triggers: Optional[Dict[str, bool]] = None
    name: Optional[str] = None
    android_webhook_url: Optional[str] = None


class AndroidWebhookPingRequest(BaseModel):
    url: Optional[str] = None


class StageSMSRequest(BaseModel):
    phone: Optional[str] = None
    crop: str = "Rice"
    category: str = "weather_precare"
    completed_stage: Optional[str] = None
    next_stage: Optional[str] = None
    next_action: Optional[str] = None
    weather_summary: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    severity: str = "info"
    force: bool = False


class IVRTriggerRequest(BaseModel):
    phone: Optional[str] = None
    category: str = "disease"
    title: str = "AgriCare Detection Update"
    summary: str = "A detection update is ready for your crop."
    details: str = "No additional details provided."
    treatment_steps: List[str] = []
    severity: str = "warning"
    is_alert: bool = True
    force: bool = False
    metadata: Optional[Dict[str, Any]] = None


class DTMFInputRequest(BaseModel):
    digit: str


@router.get("/status")
async def get_ivr_status():
    """Returns Twilio configuration readiness and active IVR subscriber state."""
    twilio_cfg = ivr_service.get_twilio_config()
    active_sub = await ivr_service.get_subscriber()
    return {
        "success": True,
        "provider": twilio_cfg,
        "active_subscriber": active_sub,
    }


@router.post("/register-session")
async def register_ivr_session(payload: IVRSessionRegisterRequest):
    """Registers the logged-in user's phone number for real-time IVR detection updates."""
    try:
        sub = await ivr_service.register_session(
            phone=payload.phone,
            name=payload.name or "Farmer",
            crop=payload.crop or "Rice",
            location=payload.location or "",
            country_code=payload.country_code,
            ivr_enabled=payload.ivr_enabled,
            alert_mode=payload.alert_mode,
            delivery_mode=payload.delivery_mode,
            triggers=payload.triggers,
            android_webhook_url=payload.android_webhook_url,
        )
        return {
            "success": True,
            "subscriber": sub,
            "provider": ivr_service.get_twilio_config(),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/logout-session")
async def logout_ivr_session(payload: IVRLogoutRequest):
    """Marks the current user session as logged out for IVR alerts."""
    return await ivr_service.logout_session(payload.phone)


@router.get("/settings")
async def get_ivr_settings(phone: Optional[str] = Query(None)):
    """Gets IVR preferences for the given phone number or active logged-in user."""
    sub = await ivr_service.get_subscriber(phone)
    return {
        "success": True,
        "subscriber": sub,
        "provider": ivr_service.get_twilio_config(),
    }


@router.put("/settings")
async def update_ivr_settings(payload: IVRSettingsUpdateRequest):
    """Updates IVR preferences (enable/pause, country code, alert mode, triggers)."""
    sub = await ivr_service.update_settings(
        phone=payload.phone,
        ivr_enabled=payload.ivr_enabled,
        country_code=payload.country_code,
        alert_mode=payload.alert_mode,
        delivery_mode=payload.delivery_mode,
        triggers=payload.triggers,
        name=payload.name,
        android_webhook_url=payload.android_webhook_url,
    )
    return {
        "success": True,
        "subscriber": sub,
        "provider": ivr_service.get_twilio_config(),
    }


@router.post("/test-android-webhook")
async def test_android_webhook(payload: AndroidWebhookPingRequest):
    """Tests connectivity to the Android Phone Wi-Fi Gateway (/health)."""
    res = await ivr_service.ping_android_webhook(payload.url)
    return {"success": res.get("reachable", False), **res}


@router.post("/stage-sms")
async def send_stage_sms(payload: StageSMSRequest):
    """Sends a milestone SMS (what was done, what needs to be done next, and live weather)."""
    res = await ivr_service.send_stage_sms_update(
        phone=payload.phone,
        crop=payload.crop,
        category=payload.category,
        completed_stage=payload.completed_stage,
        next_stage=payload.next_stage,
        next_action=payload.next_action,
        weather_summary=payload.weather_summary,
        lat=payload.lat,
        lon=payload.lon,
        severity=payload.severity,
        force=payload.force,
    )
    return {"success": True, **res}


@router.post("/trigger")
async def trigger_ivr_call(payload: IVRTriggerRequest):
    """Triggers an IVR call (real Twilio call if configured, or interactive simulator fallback)."""
    res = await ivr_service.trigger_detection_call(
        category=payload.category,
        title=payload.title,
        summary=payload.summary,
        details=payload.details,
        treatment_steps=payload.treatment_steps,
        severity=payload.severity,
        is_alert=payload.is_alert,
        phone=payload.phone,
        metadata=payload.metadata,
        force=payload.force,
    )
    return {"success": True, **res}


@router.get("/calls")
async def list_ivr_calls(phone: Optional[str] = Query(None), limit: int = Query(25, ge=1, le=100)):
    """Lists recent IVR call logs."""
    calls = await ivr_service.list_calls(phone=phone, limit=limit)
    return {"success": True, "calls": calls}


@router.get("/calls/pending")
async def get_pending_ivr_call(phone: Optional[str] = Query(None)):
    """Returns the latest unacknowledged simulator call for live browser ringing/playback."""
    call = await ivr_service.get_pending_simulator_call(phone=phone)
    return {"success": True, "pending_call": call}


@router.post("/calls/{call_id}/dtmf")
async def send_simulator_dtmf(call_id: str, payload: DTMFInputRequest):
    """Handles interactive keypad input (1, 2, 3, 0) in the IVR Simulator."""
    try:
        res = await ivr_service.handle_dtmf(call_id, payload.digit)
        return {"success": True, **res}
    except KeyError:
        raise HTTPException(status_code=404, detail="IVR call session not found.")


@router.post("/calls/{call_id}/acknowledge")
async def acknowledge_ivr_call(call_id: str, status: str = Query("completed")):
    """Marks an IVR simulator call as answered/completed."""
    try:
        call = await ivr_service.acknowledge_call(call_id, status=status)
        return {"success": True, "call": call}
    except KeyError:
        raise HTTPException(status_code=404, detail="IVR call session not found.")


@router.api_route("/twiml/{call_id}", methods=["GET", "POST"])
async def serve_twiml_greeting(call_id: str):
    """Twilio Programmable Voice webhook returning interactive <Gather> TwiML."""
    call = await ivr_service.get_call(call_id)
    if not call:
        xml = ivr_service.build_twiml_xml(
            call_id,
            "Hello. Your AgriCare alert session has expired. Please check the AgriCare app.",
            include_gather=False,
            hangup=True,
        )
        return Response(content=xml, media_type="application/xml")

    xml = ivr_service.build_twiml_xml(call_id, call["scripts"]["greeting"], include_gather=True)
    return Response(content=xml, media_type="application/xml")


@router.post("/twiml/{call_id}/gather")
async def handle_twilio_gather(call_id: str, Digits: str = Form("")):
    """Twilio <Gather> webhook processing DTMF keypad digits pressed on the user's phone."""
    try:
        res = await ivr_service.handle_dtmf(call_id, Digits)
        ended = res.get("ended", False)
        xml = ivr_service.build_twiml_xml(
            call_id,
            res["spoken_response"],
            include_gather=not ended,
            hangup=ended,
        )
        return Response(content=xml, media_type="application/xml")
    except KeyError:
        xml = ivr_service.build_twiml_xml(
            call_id,
            "Session not found. Goodbye.",
            include_gather=False,
            hangup=True,
        )
        return Response(content=xml, media_type="application/xml")


@router.post("/twilio-status/{call_id}")
async def handle_twilio_status(call_id: str, CallStatus: str = Form("completed")):
    """Twilio status callback updating call lifecycle in call history."""
    call = await ivr_service.get_call(call_id)
    if call:
        is_done = CallStatus in ("completed", "busy", "failed", "no-answer", "canceled")
        await ivr_service.acknowledge_call(call_id, status=CallStatus)
        if not is_done:
            call["acknowledged"] = False
    return {"success": True}


@router.api_route("/plivo-xml/{call_id}", methods=["GET", "POST"])
async def serve_plivo_greeting(call_id: str):
    """Plivo Voice XML webhook returning interactive <GetDigits> IVR menu."""
    call = await ivr_service.get_call(call_id)
    if not call:
        xml = ivr_service.build_plivo_xml(
            call_id,
            "Hello. Your AgriCare alert session has expired. Goodbye.",
            include_gather=False,
            hangup=True,
        )
        return Response(content=xml, media_type="application/xml")

    xml = ivr_service.build_plivo_xml(call_id, call["scripts"]["greeting"], include_gather=True)
    return Response(content=xml, media_type="application/xml")


@router.post("/plivo-xml/{call_id}/gather")
async def handle_plivo_gather(call_id: str, Digits: str = Form("")):
    """Plivo <GetDigits> webhook processing keypad digits from the user's phone."""
    try:
        res = await ivr_service.handle_dtmf(call_id, Digits)
        ended = res.get("ended", False)
        xml = ivr_service.build_plivo_xml(
            call_id,
            res["spoken_response"],
            include_gather=not ended,
            hangup=ended,
        )
        return Response(content=xml, media_type="application/xml")
    except KeyError:
        xml = ivr_service.build_plivo_xml(
            call_id,
            "Session not found. Goodbye.",
            include_gather=False,
            hangup=True,
        )
        return Response(content=xml, media_type="application/xml")


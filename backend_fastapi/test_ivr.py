import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from routes import ivr


async def run_ivr_tests():
    # 1. Check IVR status (simulator mode by default)
    status = await ivr.get_ivr_status()
    assert status["success"] is True
    assert status["provider"]["mode"] in ("simulator", "twilio")

    # 2. Register logged-in session with 10-digit Indian phone number
    reg = await ivr.register_ivr_session(
        ivr.IVRSessionRegisterRequest(
            phone="9876543210",
            name="Ravi",
            crop="Rice",
            location="Palakkad, Kerala",
        )
    )
    assert reg["success"] is True
    sub = reg["subscriber"]
    assert sub["phone_e164"] == "+919876543210"
    assert sub["ivr_enabled"] is True

    # 3. Trigger an IVR detection call
    trig = await ivr.trigger_ivr_call(
        ivr.IVRTriggerRequest(
            phone="9876543210",
            category="disease",
            title="Leaf Blast (92%)",
            summary="Leaf Blast detected in Rice with 92 percent confidence.",
            details="Spindle-shaped lesions with gray centers.",
            treatment_steps=["Apply Tricyclazole 75 WP."],
            severity="high",
            is_alert=True,
            force=True,
        )
    )
    assert trig["dispatched"] is True
    call_id = trig["call_id"]
    assert trig["to_number"] == "+919876543210"
    assert trig["delivery_mode"] == "both"
    assert "[AgriCare]" in (trig.get("sms_body") or "")

    # 4. Verify pending simulator call appears for logged-in number
    pending = await ivr.get_pending_ivr_call(phone="9876543210")
    assert pending["pending_call"]["call_id"] == call_id

    # 5. Verify TwiML XML endpoint
    twiml_resp = await ivr.serve_twiml_greeting(call_id)
    assert twiml_resp.status_code == 200
    assert "application/xml" in twiml_resp.media_type
    twiml_text = twiml_resp.body.decode("utf-8")
    assert "<Gather" in twiml_text
    assert "Leaf Blast" in twiml_text

    # 6. Test interactive DTMF keypad (1 -> 2 -> 0)
    r1 = await ivr.send_simulator_dtmf(call_id, ivr.DTMFInputRequest(digit="1"))
    assert "Spindle-shaped lesions" in r1["spoken_response"]
    assert r1["ended"] is False

    r2 = await ivr.send_simulator_dtmf(call_id, ivr.DTMFInputRequest(digit="2"))
    assert "Tricyclazole" in r2["spoken_response"]

    r0 = await ivr.send_simulator_dtmf(call_id, ivr.DTMFInputRequest(digit="0"))
    assert r0["ended"] is True

    # 7. Verify pending call is now cleared
    pending_after = await ivr.get_pending_ivr_call(phone="9876543210")
    assert pending_after["pending_call"] is None

    # 8. Test settings update (alerts_only skips healthy non-alert scan)
    upd = await ivr.update_ivr_settings(
        ivr.IVRSettingsUpdateRequest(
            phone="9876543210",
            country_code="+1",
            alert_mode="alerts_only",
        )
    )
    assert upd["subscriber"]["phone_e164"] == "+19876543210"

    r_skip = await ivr.trigger_ivr_call(
        ivr.IVRTriggerRequest(
            phone="9876543210",
            category="disease",
            title="Healthy",
            summary="Healthy crop",
            details="No lesions",
            treatment_steps=[],
            severity="info",
            is_alert=False,
        )
    )
    assert r_skip["dispatched"] is False

    # 9. Test Twilio Gather webhook XML response
    trig2 = await ivr.trigger_ivr_call(
        ivr.IVRTriggerRequest(
            phone="9876543210",
            category="post_harvest",
            title="Damage Alert",
            summary="Damage found",
            details="Grain cracks detected",
            treatment_steps=["Sort damaged grains"],
            severity="high",
            is_alert=True,
            force=True,
        )
    )
    call_id_2 = trig2["call_id"]
    gather_resp = await ivr.handle_twilio_gather(call_id_2, Digits="2")
    assert gather_resp.status_code == 200
    assert "Sort damaged grains" in gather_resp.body.decode("utf-8")

    # 9b. Test Plivo XML endpoint & SMS-only delivery mode
    plivo_resp = await ivr.serve_plivo_greeting(call_id_2)
    assert plivo_resp.status_code == 200
    assert "<GetDigits" in plivo_resp.body.decode("utf-8")

    await ivr.update_ivr_settings(
        ivr.IVRSettingsUpdateRequest(phone="9876543210", delivery_mode="sms_only")
    )
    trig_sms = await ivr.trigger_ivr_call(
        ivr.IVRTriggerRequest(
            phone="9876543210",
            category="disease",
            title="Tungro Alert",
            summary="Tungro detected",
            details="Yellow-orange leaves",
            treatment_steps=["Control green leafhoppers"],
            severity="high",
            is_alert=True,
            force=True,
        )
    )
    assert trig_sms["dispatched"] is True
    assert trig_sms["delivery_mode"] == "sms_only"
    assert trig_sms["status"] == "sms_sent"
    assert "Tungro" in trig_sms["sms_body"]

    # 9c. Test milestone stage + weather SMS endpoint
    stage_sms = await ivr.send_stage_sms(
        ivr.StageSMSRequest(
            phone="9876543210",
            crop="Rice",
            category="weather_precare",
            completed_stage="Stage 1: Land Prep",
            next_stage="Stage 2: Transplanting",
            next_action="Transplant 20-25 day seedlings",
            weather_summary="31C max, 12mm 7d rain (Light-moderate rain)",
        )
    )
    assert stage_sms["dispatched"] is True
    assert stage_sms["delivery_mode"] == "sms_only"
    assert "Done: Stage 1: Land Prep" in stage_sms["sms_body"]
    assert "Next: Stage 2: Transplanting" in stage_sms["sms_body"]
    assert "Weather: 31C max" in stage_sms["sms_body"]

    # 10. Test logout blocks further automatic calls
    out = await ivr.logout_ivr_session(ivr.IVRLogoutRequest(phone="9876543210"))
    assert out["success"] is True

    r_after = await ivr.trigger_ivr_call(
        ivr.IVRTriggerRequest(
            phone="9876543210",
            category="disease",
            title="Brown Spot",
            summary="Brown Spot detected",
            details="Oval spots",
            treatment_steps=["Spray Mancozeb."],
            severity="high",
            is_alert=True,
        )
    )
    assert r_after["dispatched"] is False

    print("ALL 10 IVR TESTS PASSED!", flush=True)


if __name__ == "__main__":
    asyncio.run(run_ivr_tests())

from fastapi import APIRouter, HTTPException, UploadFile, File, Form
from services.post_harvest_service import post_harvest_service
from services.ivr_service import ivr_service
from typing import Optional

router = APIRouter()

# --- Field Validation Endpoint ---

@router.post("/validate-field")
async def validate_field(file: UploadFile = File(...), crop: str = Form(None)):
    """Validate if uploaded image is from an agricultural field."""
    image_bytes = await file.read()
    res = await post_harvest_service.validate_agricultural_field(image_bytes, crop)
    return res

# --- Image Based Endpoints ---

@router.post("/check-readiness")
async def check_readiness(crop: str = Form(...), file: UploadFile = File(...), phone: Optional[str] = Form(None)):
    image_bytes = await file.read()
    res = await post_harvest_service.check_readiness(image_bytes, crop)
    status_val = str(res.get("status", "Analyzed"))
    has_issue = any(k in status_val.lower() for k in ("not ready", "immature", "overripe", "overdue", "delay", "spoil", "damage"))
    res["ivr_notification"] = await ivr_service.trigger_detection_call(
        category="post_harvest",
        title=f"{crop} Harvest Readiness: {status_val}",
        summary=f"Post-harvest readiness check for {crop}: {status_val}.",
        details=str(res.get("recommendation", "Check dashboard for harvest timing.")),
        treatment_steps=[str(res.get("recommendation", "Follow optimal harvest schedule."))],
        severity="warning" if has_issue else "info",
        is_alert=has_issue,
        phone=phone,
        metadata={"source": "post_harvest_readiness", "crop": crop},
    )
    return res

@router.post("/grade-quality")
async def grade_quality(crop: str = Form(...), file: UploadFile = File(...), phone: Optional[str] = Form(None)):
    image_bytes = await file.read()
    res = await post_harvest_service.grade_quality(image_bytes, crop)
    grade = res.get("grade", "Grade A")
    is_low_grade = "c" in str(grade).lower()
    res["ivr_notification"] = await ivr_service.trigger_detection_call(
        category="post_harvest",
        title=f"{crop} Quality Grade: {grade}",
        summary=f"Post-harvest quality grading for {crop} completed: {grade}. Market value estimate is {res.get('market_value_estimate', 'Standard')}.",
        details=str(res.get("rationale", "Visual kernel and produce grading complete.")),
        treatment_steps=[f"Estimated market tier: {res.get('market_value_estimate', 'Standard')}. Proceed with recommended storage and sorting."],
        severity="warning" if is_low_grade else "info",
        is_alert=is_low_grade,
        phone=phone,
        metadata={"source": "post_harvest_grade", "crop": crop, "grade": grade},
    )
    return res

@router.post("/detect-damage")
async def detect_damage(crop: str = Form(...), file: UploadFile = File(...), phone: Optional[str] = Form(None)):
    image_bytes = await file.read()
    res = await post_harvest_service.detect_damage(image_bytes, crop)
    damage_found = bool(res.get("damage_found", False))
    defects = res.get("defects", [])
    res["ivr_notification"] = await ivr_service.trigger_detection_call(
        category="post_harvest",
        title=f"{crop} Damage Check: {'Damage Found' if damage_found else 'No Damage'}",
        summary=f"Post-harvest damage detection for {crop}: {'Physical damage detected' if damage_found else 'No significant physical damage detected'}.",
        details=", ".join(defects) if isinstance(defects, list) and defects else "Inspection complete.",
        treatment_steps=[str(res.get("action", "Sort damaged produce before storage."))],
        severity="high" if damage_found else "info",
        is_alert=damage_found,
        phone=phone,
        metadata={"source": "post_harvest_damage", "crop": crop, "damage_found": damage_found},
    )
    return res

@router.post("/detect-spoilage")
async def detect_spoilage(crop: str = Form(...), file: UploadFile = File(...), phone: Optional[str] = Form(None)):
    image_bytes = await file.read()
    res = await post_harvest_service.detect_spoilage(image_bytes, crop)
    spoilage_found = bool(res.get("spoilage_detected", res.get("spoilage_found", False)))
    res["ivr_notification"] = await ivr_service.trigger_detection_call(
        category="post_harvest",
        title=f"{crop} Spoilage Check: {'Spoilage Alert' if spoilage_found else 'Fresh'}",
        summary=f"Post-harvest spoilage detection for {crop}: {'Spoilage indicators found' if spoilage_found else 'Produce appears fresh'}.",
        details=str(res.get("details", res.get("recommendation", "Spoilage inspection completed."))),
        treatment_steps=[str(res.get("action", res.get("recommendation", "Isolate affected produce and dry to safe moisture.")))],
        severity="high" if spoilage_found else "info",
        is_alert=spoilage_found,
        phone=phone,
        metadata={"source": "post_harvest_spoilage", "crop": crop, "spoilage_found": spoilage_found},
    )
    return res

@router.post("/detect-phase")
async def detect_phase(crop: str = Form(...), file: UploadFile = File(...), phone: Optional[str] = Form(None)):
    image_bytes = await file.read()
    res = await post_harvest_service.detect_current_phase(image_bytes, crop)
    phase = res.get("phase", res.get("detected_phase", "Analyzed"))
    res["ivr_notification"] = await ivr_service.trigger_detection_call(
        category="post_harvest",
        title=f"{crop} Phase: {phase}",
        summary=f"Post-harvest phase detection for {crop} identified phase: {phase}.",
        details=str(res.get("recommendation", "Follow phase-specific handling guidance.")),
        treatment_steps=[str(res.get("recommendation", "Proceed to next post-harvest stage."))],
        severity="info",
        is_alert=False,
        phone=phone,
        metadata={"source": "post_harvest_phase", "crop": crop, "phase": phase},
    )
    return res

# --- Text/Recommendation Based Endpoints ---

@router.get("/harvesting-guidance")
async def harvesting_guidance(crop: str):
    return await post_harvest_service.get_harvesting_guidance(crop)

@router.get("/cleaning-sorting")
async def cleaning_sorting(crop: str):
    return await post_harvest_service.get_cleaning_sorting_guidance(crop)

@router.get("/drying-curing")
async def drying_curing(crop: str):
    return await post_harvest_service.get_drying_curing_guidance(crop)

@router.get("/storage-specs")
async def storage_specs(crop: str):
    return await post_harvest_service.get_storage_recommendation(crop)

@router.get("/packaging-guidance")
async def packaging_guidance(crop: str):
    return await post_harvest_service.get_packaging_guidance(crop)

@router.get("/transport-guidance")
async def transport_guidance(crop: str):
    return await post_harvest_service.get_transport_guidance(crop)

@router.get("/shelf-life")
async def shelf_life(crop: str, condition: str = "ambient"):
    return await post_harvest_service.predict_shelf_life(crop, condition)

@router.get("/market-decision")
async def market_decision(crop: str, grade: str = "Grade A"):
    return await post_harvest_service.get_market_decision(crop, grade)

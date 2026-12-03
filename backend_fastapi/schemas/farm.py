from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime

class FarmCreateSchema(BaseModel):
    farmer_name: str = Field(..., example="Ramesh Kumar")
    location: str = Field(..., example="Punjab, India")
    land_area_acres: float = Field(..., gt=0, example=5.5)
    primary_crop: str = Field(..., example="Wheat")
    soil_ph: Optional[float] = Field(default=6.5, ge=0, le=14)
    nitrogen: float = Field(..., example=90.0)
    phosphorus: float = Field(..., example=42.0)
    potassium: float = Field(..., example=43.0)

class FarmResponseSchema(FarmCreateSchema):
    id: str
    created_at: datetime

class FarmProfileCreate(BaseModel):
    full_name: Optional[str] = None
    phone_number: Optional[str] = None
    location: Optional[str] = None
    land_area: Optional[float] = None
    soil_type: Optional[str] = None
    irrigation_system: Optional[str] = None
    crop_type: Optional[str] = None

class ProfileResponse(BaseModel):
    success: bool
    farm_profile_id: str

class RecommendationInput(BaseModel):
    farm_profile_id: str

class CropSelectionInput(BaseModel):
    farm_profile_id: str
    selected_crop: str

class AssistantQueryInput(BaseModel):
    farm_profile_id: Optional[str] = None
    query_text: str
    lang: Optional[str] = None

class AssistantResponse(BaseModel):
    detected_intent: str
    response: str
    spoken_summary: str
    data: Optional[dict] = None
# ai_agent/tools.py
"""
Autonomous Tool Suite for AgriCare AI Agent.
Provides standalone tools for SoilGrids perception, Crop suitability,
PreCare cultivation planning, Disease diagnostics, and Market auction intelligence.
"""

import urllib.request
import json
import math
from typing import Dict, Any, List, Optional

def determine_soil_texture(sand: float, silt: float, clay: float) -> str:
    """Determines USDA Soil Texture Class from particle percentages."""
    if silt + 1.5 * clay < 15:
        return "Sand"
    elif silt + 2 * clay < 30:
        return "Loamy Sand"
    elif (clay >= 7 and clay < 20 and sand > 52 and silt + 2 * clay >= 30) or (clay < 7 and silt < 50 and silt + 2 * clay >= 30):
        return "Sandy Loam"
    elif clay >= 8 and clay < 27 and silt >= 28 and silt < 50 and sand <= 52:
        return "Loam"
    elif (silt >= 50 and clay >= 12 and clay < 27) or (silt >= 50 and silt < 80 and clay < 12):
        return "Silt Loam"
    elif silt >= 80 and clay < 12:
        return "Silt"
    elif clay >= 20 and clay < 35 and silt < 28 and sand > 45:
        return "Sandy Clay Loam"
    elif clay >= 27 and clay < 40 and sand >= 20 and sand <= 45:
        return "Clay Loam"
    elif clay >= 27 and clay < 40 and sand < 20:
        return "Silty Clay Loam"
    elif clay >= 35 and sand > 45:
        return "Sandy Clay"
    elif clay >= 40 and silt >= 40:
        return "Silty Clay"
    elif clay >= 40:
        return "Clay"
    return "Loam"


class SoilGridsTool:
    """Tool 1: Queries ISRIC SoilGrids REST API v2.0 for real-time soil properties."""
    
    name = "soilgrids_analyzer"
    description = "Queries SoilGrids REST API v2.0 for soil texture, pH, organic carbon, and WRB classification."

    @staticmethod
    def execute(lat: float, lon: float) -> Dict[str, Any]:
        result = {
            "latitude": lat,
            "longitude": lon,
            "formattedAddress": f"{lat:.4f}°N, {lon:.4f}°E",
            "wrbClass": "Luvisols / Agricultural Soil",
            "textureClass": "Clay Loam",
            "clay": 30.0,
            "sand": 40.0,
            "silt": 30.0,
            "ph": 6.5,
            "soc": 15.0,
            "nitrogen": 1.5,
            "source": "ISRIC SoilGrids REST API v2.0"
        }

        # Reverse geocoding
        try:
            req = urllib.request.Request(
                f"https://api.bigdatacloud.net/data/reverse-geocode-client?latitude={lat}&longitude={lon}&localityLanguage=en",
                headers={'User-Agent': 'Mozilla/5.0'}
            )
            with urllib.request.urlopen(req, timeout=8) as response:
                if response.status == 200:
                    geo_data = json.loads(response.read().decode())
                    city = geo_data.get("city") or geo_data.get("locality") or ""
                    state = geo_data.get("principalSubdivision") or ""
                    country = geo_data.get("countryName") or ""
                    parts = [p for p in [city, state, country] if p]
                    if parts:
                        result["formattedAddress"] = ", ".join(parts)
        except Exception as e:
            print(f"[SoilGridsTool] Reverse geocode note: {e}")

        # Query SoilGrids v2.0 Properties
        try:
            prop_url = f"https://rest.isric.org/soilgrids/v2.0/properties/query?lon={lon}&lat={lat}&property=clay&property=sand&property=silt&property=phh2o&property=soc&property=nitrogen&value=mean"
            req = urllib.request.Request(prop_url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=10) as response:
                if response.status == 200:
                    p_data = json.loads(response.read().decode())
                    layers = p_data.get("properties", {}).get("layers", [])
                    extracted = {}
                    for layer in layers:
                        name = layer.get("name")
                        d_factor = layer.get("unit_measure", {}).get("d_factor", 1)
                        depths = layer.get("depths", [])
                        valid = [d.get("values", {}).get("mean") for d in depths[:3] if d.get("values", {}).get("mean") is not None]
                        if valid:
                            avg = sum(valid) / len(valid)
                            extracted[name] = avg / d_factor if d_factor else avg

                    if "clay" in extracted: result["clay"] = round(extracted["clay"], 1)
                    if "sand" in extracted: result["sand"] = round(extracted["sand"], 1)
                    if "silt" in extracted: result["silt"] = round(extracted["silt"], 1)
                    if "phh2o" in extracted: result["ph"] = round(extracted["phh2o"], 1)
                    if "soc" in extracted: result["soc"] = round(extracted["soc"], 1)
                    if "nitrogen" in extracted: result["nitrogen"] = round(extracted["nitrogen"], 2)

                    result["textureClass"] = determine_soil_texture(result["sand"], result["silt"], result["clay"])
        except Exception as e:
            print(f"[SoilGridsTool] SoilGrids properties note: {e}")

        # Query WRB Classification
        try:
            class_url = f"https://rest.isric.org/soilgrids/v2.0/classification/query?lon={lon}&lat={lat}&number_classes=1"
            req = urllib.request.Request(class_url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=8) as response:
                if response.status == 200:
                    c_data = json.loads(response.read().decode())
                    if c_data.get("wrb_class_name"):
                        result["wrbClass"] = c_data.get("wrb_class_name")
        except Exception as e:
            print(f"[SoilGridsTool] WRB classification note: {e}")

        return result


class CropRecommendationTool:
    """Tool 2: Evaluates SoilGrids properties and target season to recommend optimal crops."""
    
    name = "crop_recommender"
    description = "Evaluates SoilGrids texture, pH, SOC, and target season to score and rank optimal crops."

    CROPS_DB = [
        {"name": "Rice (Paddy)", "textures": ["clay loam", "clay", "silty clay", "loam"], "minPh": 5.0, "maxPh": 7.5, "seasons": ["kharif", "all"], "temp": "20-35°C", "duration": "120-150 days"},
        {"name": "Wheat", "textures": ["loam", "clay loam", "sandy loam", "silt loam"], "minPh": 6.0, "maxPh": 7.8, "seasons": ["rabi", "all"], "temp": "10-25°C", "duration": "110-130 days"},
        {"name": "Sugarcane", "textures": ["clay loam", "loam", "silty clay loam"], "minPh": 6.0, "maxPh": 8.0, "seasons": ["kharif", "rabi", "all"], "temp": "20-38°C", "duration": "300-365 days"},
        {"name": "Corn (Maize)", "textures": ["loam", "sandy loam", "clay loam"], "minPh": 5.8, "maxPh": 7.5, "seasons": ["kharif", "rabi", "zaid", "all"], "temp": "18-32°C", "duration": "90-110 days"},
        {"name": "Cotton", "textures": ["clay", "clay loam", "black", "loam"], "minPh": 6.0, "maxPh": 8.2, "seasons": ["kharif", "all"], "temp": "21-35°C", "duration": "150-180 days"},
        {"name": "Groundnut", "textures": ["sandy loam", "loam", "loamy sand"], "minPh": 5.5, "maxPh": 7.5, "seasons": ["kharif", "zaid", "all"], "temp": "22-30°C", "duration": "100-120 days"},
        {"name": "Pulses (Chickpea)", "textures": ["loam", "sandy loam", "clay loam"], "minPh": 6.0, "maxPh": 8.0, "seasons": ["rabi", "zaid", "all"], "temp": "15-30°C", "duration": "90-120 days"},
        {"name": "Millets (Ragi)", "textures": ["sandy loam", "loam", "red", "sandy"], "minPh": 5.0, "maxPh": 8.5, "seasons": ["kharif", "zaid", "all"], "temp": "25-38°C", "duration": "80-105 days"}
    ]

    @classmethod
    def execute(cls, soil_data: Dict[str, Any], season: str = "all") -> List[Dict[str, Any]]:
        user_texture = (soil_data.get("textureClass") or "loam").lower()
        user_ph = float(soil_data.get("ph") or 6.5)
        target_season = season.lower()

        results = []
        for crop in cls.CROPS_DB:
            score = 0
            # Season match
            if target_season == "all" or "all" in crop["seasons"] or target_season in crop["seasons"]:
                score += 35
            else:
                score += 10
            
            # Texture match
            if any(t in user_texture or user_texture in t for t in crop["textures"]):
                score += 35
            elif "loam" in user_texture:
                score += 25
            else:
                score += 15

            # pH match
            if crop["minPh"] <= user_ph <= crop["maxPh"]:
                score += 20
            else:
                score += 8

            # Clay retention match
            clay = float(soil_data.get("clay") or 25)
            if clay >= 25:
                score += 10
            else:
                score += 7

            match_pct = min(98, max(45, score))
            results.append({
                "crop": crop["name"],
                "matchPercentage": match_pct,
                "status": "Highly Recommended" if match_pct >= 85 else ("Good Match" if match_pct >= 70 else "Suitable"),
                "duration": crop["duration"],
                "idealTemp": crop["temp"],
                "rationale": f"Matches {soil_data.get('textureClass')} soil texture & pH {user_ph} level for {season.upper()} season."
            })

        return sorted(results, key=lambda x: x["matchPercentage"], reverse=True)


class PreCarePlanGeneratorTool:
    """Tool 3: Generates a 4-phase, week-by-week cultivation plan and schedule."""

    name = "precare_planner"
    description = "Generates week-by-week tilling, fertilization, and irrigation cultivation timetables."

    @staticmethod
    def execute(crop_name: str, land_area_acres: float, soil_data: Dict[str, Any]) -> Dict[str, Any]:
        texture = soil_data.get("textureClass", "Loam")
        ph = soil_data.get("ph", 6.5)

        return {
            "crop": crop_name,
            "landArea": f"{land_area_acres} Acres",
            "soilSuitability": f"{texture} (pH: {ph}, WRB: {soil_data.get('wrbClass', 'Agricultural Soil')})",
            "waterRequirement": "High (Flooded / Managed Canal)" if "rice" in crop_name.lower() else "Moderate (Regular Irrigation)",
            "harvestDuration": "120 - 140 Days",
            "seedRequirement": f"{round(land_area_acres * 25, 1)} kg certified seeds",
            "npkFertilizer": f"NPK 120:60:60 kg/ha tailored for {texture} soil",
            "phases": [
                {
                    "phaseName": "Stage 1: Field Prep & Sowing (Weeks 1-3)",
                    "tasks": [
                        f"Perform deep ploughing to 25cm depth suitable for {texture} soil.",
                        f"Apply 5 tonnes FYM compost and balance soil pH ({ph}).",
                        "Sow treated certified seeds at 3-4 cm depth with 20 cm row spacing."
                    ]
                },
                {
                    "phaseName": "Stage 2: Vegetative Growth & Weeding (Weeks 4-7)",
                    "tasks": [
                        "Apply 50% Nitrogen top-dressing fertilizer.",
                        "Perform mechanical weeding or eco-friendly herbicide spray.",
                        "Maintain 3-5 cm water depth or regular drip irrigation cycle."
                    ]
                },
                {
                    "phaseName": "Stage 3: Flowering & Grain Filling (Weeks 8-12)",
                    "tasks": [
                        "Apply remaining 25% Nitrogen and Potassium boost for pod/grain development.",
                        "Monitor leaves for fungal pathogens or blast lesions.",
                        "Ensure field moisture balance to prevent grain emptiness."
                    ]
                },
                {
                    "phaseName": "Stage 4: Maturation & Harvesting (Weeks 13-16)",
                    "tasks": [
                        "Drain excess standing water 10 days prior to harvest.",
                        "Harvest when 85% of panicles turn golden yellow.",
                        "Sun-dry harvested crop to 12-14% moisture level for auction."
                    ]
                }
            ]
        }


class DiseaseDiagnosticTool:
    """Tool 4: Diagnoses leaf symptoms and returns organic & chemical treatment options."""

    name = "disease_diagnostician"
    description = "Analyzes leaf disease symptoms and prescribes treatments."

    DISEASE_DB = {
        "bacterial blight": {
            "diseaseName": "Bacterial Leaf Blight",
            "symptoms": "Water-soaked lesions on leaf margins turning yellow to white with wavy margins.",
            "chemicalTreatment": ["Spray Copper Hydroxide (2g/L) or Streptocycline (0.5g/L)."],
            "organicTreatment": ["Apply Neem seed kernel extract (5%) and ensure field drainage."]
        },
        "leaf blast": {
            "diseaseName": "Rice Leaf Blast",
            "symptoms": "Spindle-shaped lesions with gray/white centers and dark brown margins.",
            "chemicalTreatment": ["Foliar spray of Tricyclazole 75 WP (0.6g/L) or Isoprothiolane."],
            "organicTreatment": ["Spray Pseudomonas fluorescens formulation (10g/L)."]
        },
        "brown spot": {
            "diseaseName": "Brown Spot Disease",
            "symptoms": "Oval or circular dark brown spots with yellow halos scattered on leaf blades.",
            "chemicalTreatment": ["Spray Mancozeb (2g/L) or Edifenphos at first symptom onset."],
            "organicTreatment": ["Apply balanced crop nutrition with Silicon & Potassium."]
        }
    }

    @classmethod
    def execute(cls, symptom_query: str) -> Dict[str, Any]:
        query_lower = symptom_query.lower()
        for key, info in cls.DISEASE_DB.items():
            if key in query_lower:
                return info

        return {
            "diseaseName": "General Foliar Condition",
            "symptoms": symptom_query,
            "chemicalTreatment": ["Apply broad-spectrum preventative fungicide (e.g. Copper Oxychloride)."],
            "organicTreatment": ["Maintain clean field drainage and remove infected leaf tips."]
        }


class MarketAuctionAdvisorTool:
    """Tool 5: Computes expected crop yield, optimal harvest window, and market pricing intelligence."""

    name = "market_auction_advisor"
    description = "Predicts estimated yield, optimal auction timing, and market price projections."

    @staticmethod
    def execute(crop_name: str, land_area_acres: float, soil_data: Dict[str, Any]) -> Dict[str, Any]:
        # Yield estimation base: ~2.5 tonnes/acre for Paddy/Wheat, ~25 tonnes/acre for Sugarcane
        is_cane = "sugarcane" in crop_name.lower()
        yield_per_acre = 25.0 if is_cane else 2.4
        total_yield_tonnes = round(land_area_acres * yield_per_acre, 1)

        base_price_per_quintal = 2300 if "rice" in crop_name.lower() else (2275 if "wheat" in crop_name.lower() else 3150)
        total_quintals = total_yield_tonnes * 10
        est_revenue = round(total_quintals * base_price_per_quintal)

        return {
            "crop": crop_name,
            "landArea": f"{land_area_acres} Acres",
            "estimatedYield": f"{total_yield_tonnes} Tonnes ({total_quintals} Quintals)",
            "projectedPricePerQuintal": f"₹{base_price_per_quintal} - ₹{base_price_per_quintal + 250}",
            "projectedGrossRevenue": f"₹{est_revenue:,}",
            "auctionAdvice": "Schedule auction listing 2 weeks prior to harvest during peak wholesale demand.",
            "recommendedMarketPlace": "Regional AgriCare Wholesale Digital Auction Hall"
        }

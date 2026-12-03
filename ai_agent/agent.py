# ai_agent/agent.py
"""
AgriCare Autonomous Agricultural AI Agent Core.
An event-driven autonomous state machine that perceives farm location/soil parameters,
evaluates crop suitability, generates multi-stage cultivation plans, diagnoses diseases,
and synthesizes post-harvest auction intelligence.
"""

import os
import sys
import json
from typing import Dict, Any, List, Optional

if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
from ai_agent.tools import (
    SoilGridsTool,
    CropRecommendationTool,
    PreCarePlanGeneratorTool,
    DiseaseDiagnosticTool,
    MarketAuctionAdvisorTool
)

class AgriCareAutonomousAgent:
    """
    Autonomous AI Agent for Automated End-to-End Farm Management.
    Performs Perception -> Reasoning -> Tool Calling -> Synthesis -> Schedule Generation.
    """

    def __init__(self, agent_name: str = "AgriCare-Agent-v1"):
        self.agent_name = agent_name
        self.state = "IDLE"
        self.memory = {}

    def log(self, step: str, message: str):
        """Prints formatted autonomous execution log."""
        print(f"🤖 [{self.agent_name} | {step}] {message}")

    def run_autonomous_cycle(
        self,
        farmer_name: str,
        lat: float,
        lon: float,
        land_area_acres: float = 2.5,
        season: str = "kharif",
        crop_preference: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Executes a full autonomous agricultural cycle:
        1. PERCEIVE: Query ISRIC SoilGrids REST API v2.0 for location & soil properties.
        2. REASON & SCORE: Evaluate crop suitability across SoilGrids texture, pH, SOC, and season.
        3. PLAN: Build 4-phase week-by-week cultivation and fertilization timetable.
        4. DIAGNOSE: Prepare preventative disease diagnostic guidelines.
        5. MARKET: Calculate expected yield, price forecasts, and auction market advice.
        6. SYNTHESIZE: Package full autonomous agricultural execution report.
        """
        self.state = "PERCEIVING"
        self.log("PERCEPTION", f"Initiating autonomous farm analysis for {farmer_name} at GPS ({lat}, {lon})...")

        # Step 1: Query SoilGrids API
        soil_profile = SoilGridsTool.execute(lat, lon)
        self.memory["soil_profile"] = soil_profile
        self.log("PERCEPTION", f"SoilGrids perceived: {soil_profile['formattedAddress']} | Soil: {soil_profile['wrbClass']} ({soil_profile['textureClass']}), pH {soil_profile['ph']}, Organic Carbon {soil_profile['soc']} g/kg.")

        # Step 2: Reason Crop Suitability
        self.state = "REASONING"
        self.log("REASONING", f"Evaluating crop suitability matrix for {season.upper()} season...")
        crop_recommendations = CropRecommendationTool.execute(soil_profile, season=season)
        self.memory["crop_recommendations"] = crop_recommendations

        top_crop = crop_preference if crop_preference else crop_recommendations[0]["crop"]
        top_score = next((c["matchPercentage"] for c in crop_recommendations if c["crop"].lower() in top_crop.lower()), 92)
        self.log("DECISION", f"Selected optimal crop for farm: '{top_crop}' with {top_score}% SoilGrids match score.")

        # Step 3: Generate Cultivation Plan
        self.state = "PLANNING"
        self.log("PLANNING", f"Constructing 4-phase cultivation timetable for {top_crop} on {land_area_acres} acres...")
        cultivation_plan = PreCarePlanGeneratorTool.execute(top_crop, land_area_acres, soil_profile)
        self.memory["cultivation_plan"] = cultivation_plan

        # Step 4: Diagnostic Guidelines
        self.log("DIAGNOSTICS", f"Generating preventative leaf disease diagnostic profiles...")
        disease_guidelines = DiseaseDiagnosticTool.execute(f"{top_crop} leaf blast bacterial blight")
        self.memory["disease_guidelines"] = disease_guidelines

        # Step 5: Market & Auction Intelligence
        self.state = "MARKETING"
        self.log("MARKET", f"Computing market yield projections and digital auction forecasts...")
        market_intelligence = MarketAuctionAdvisorTool.execute(top_crop, land_area_acres, soil_profile)
        self.memory["market_intelligence"] = market_intelligence

        # Step 6: Synthesis & Final Action Report
        self.state = "COMPLETED"
        self.log("SYNTHESIS", f"Autonomous cycle completed successfully for {farmer_name}.")

        report = {
            "agentName": self.agent_name,
            "status": "SUCCESS",
            "farmer": {
                "name": farmer_name,
                "coordinates": {"latitude": lat, "longitude": lon},
                "address": soil_profile["formattedAddress"],
                "landArea": f"{land_area_acres} Acres",
                "targetSeason": season.upper()
            },
            "perceivedSoilDetails": soil_profile,
            "selectedCrop": {
                "cropName": top_crop,
                "matchPercentage": f"{top_score}%",
                "rankingPosition": 1 if not crop_preference else "User Specified"
            },
            "recommendedCropsList": crop_recommendations[:4],
            "cultivationPlan": cultivation_plan,
            "preventativeDiseaseCare": disease_guidelines,
            "marketAuctionForecast": market_intelligence,
            "autonomousAlerts": [
                f"🚨 [Week 1]: Perform deep tilling for {soil_profile['textureClass']} soil and test pH ({soil_profile['ph']}).",
                f"💧 [Week 4]: Initiate {cultivation_plan['waterRequirement']} irrigation cycle.",
                f"🧪 [Week 7]: Apply top-dressing NPK fertilizer (50% Nitrogen).",
                f"💰 [Week 14]: Register harvest of ~{market_intelligence['estimatedYield']} on AgriCare Digital Auction Hall."
            ]
        }

        return report

# ai_agent/test_agent.py
"""
Automated Batch Test Script for AgriCare Autonomous AI Agent.
Runs autonomous cycles across multiple global coordinates and verifies report structure.
"""

import sys
import os
import json

if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from ai_agent.agent import AgriCareAutonomousAgent

def run_tests():
    print("=" * 65)
    print("   AUTOMATED SUITE: AGRICARE AUTONOMOUS AI AGENT VERIFICATION")
    print("=" * 65)

    agent = AgriCareAutonomousAgent(agent_name="AgriCare-Agent-v1")

    test_cases = [
        {"name": "Ramesh Patel (Bengaluru)", "lat": 12.9716, "lon": 77.5946, "acres": 3.0, "season": "kharif"},
        {"name": "Gurpreet Singh (Punjab)", "lat": 30.9010, "lon": 75.8573, "acres": 5.0, "season": "rabi"},
        {"name": "Wageningen Agri Field", "lat": 52.0000, "lon": 5.0000, "acres": 2.0, "season": "zaid"}
    ]

    for idx, tc in enumerate(test_cases, 1):
        print(f"\n--- TEST CASE {idx}: {tc['name']} ---")
        report = agent.run_autonomous_cycle(
            farmer_name=tc["name"],
            lat=tc["lat"],
            lon=tc["lon"],
            land_area_acres=tc["acres"],
            season=tc["season"]
        )

        assert report["status"] == "SUCCESS", "Agent execution failed!"
        assert "perceivedSoilDetails" in report, "Missing SoilGrids data!"
        assert len(report["recommendedCropsList"]) > 0, "No crop recommendations generated!"
        assert "cultivationPlan" in report, "Missing cultivation plan!"
        assert "marketAuctionForecast" in report, "Missing market auction forecast!"

        print(f"✅ TEST CASE {idx} PASSED!")
        print(f"   Perceived Address: {report['farmer']['address']}")
        print(f"   Selected Crop:    {report['selectedCrop']['cropName']} ({report['selectedCrop']['matchPercentage']} Match)")
        print(f"   Forecast Revenue: {report['marketAuctionForecast']['projectedGrossRevenue']}")

    print("\n" + "=" * 65)
    print("🎉 ALL AUTONOMOUS AGENT TEST CASES PASSED SUCCESSFULLY!")
    print("=" * 65)

if __name__ == "__main__":
    run_tests()

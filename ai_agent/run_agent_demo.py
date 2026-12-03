# ai_agent/run_agent_demo.py
"""
Interactive Standalone CLI Runner for AgriCare Autonomous AI Agent.
Runs complete perception-to-market cycle independently from the live website.
"""

import sys
import os
import json

if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

# Add root project directory to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from ai_agent.agent import AgriCareAutonomousAgent

def main():
    print("=" * 65)
    print("      🌾 AGRICARE AUTONOMOUS AGRICULTURAL AI AGENT 🌾")
    print("    Standalone Autonomous Execution Engine (Offline/Isolated)")
    print("=" * 65)

    agent = AgriCareAutonomousAgent(agent_name="AgriCare-Agent-v1")

    # Sample Scenarios
    scenarios = [
        {"name": "Ramesh Patel (Bengaluru Farm)", "lat": 12.9716, "lon": 77.5946, "acres": 3.0, "season": "kharif"},
        {"name": "Gurpreet Singh (Punjab Farm)", "lat": 30.9010, "lon": 75.8573, "acres": 5.0, "season": "rabi"},
        {"name": "Wageningen Agri Test Field", "lat": 52.0000, "lon": 5.0000, "acres": 2.0, "season": "zaid"}
    ]

    print("\nSelect a sample scenario or enter custom coordinates:")
    for idx, s in enumerate(scenarios, 1):
        print(f"  [{idx}] {s['name']} -> ({s['lat']}, {s['lon']}) | {s['acres']} Acres | {s['season'].upper()}")
    print("  [4] Custom Farm Inputs")

    choice = input("\nEnter choice [1-4] (default: 1): ").strip() or "1"

    if choice == "2":
        selected = scenarios[1]
    elif choice == "3":
        selected = scenarios[2]
    elif choice == "4":
        farmer_name = input("Farmer Name: ").strip() or "Custom Farmer"
        lat = float(input("Latitude (e.g. 12.9716): ").strip() or "12.9716")
        lon = float(input("Longitude (e.g. 77.5946): ").strip() or "77.5946")
        acres = float(input("Land Area in Acres (e.g. 2.5): ").strip() or "2.5")
        season = input("Target Season (kharif/rabi/zaid/all): ").strip() or "kharif"
        selected = {"name": farmer_name, "lat": lat, "lon": lon, "acres": acres, "season": season}
    else:
        selected = scenarios[0]

    print("\n" + "-" * 65)
    print(f"🚀 LAUNCHING AUTONOMOUS AGENT CYCLE FOR: {selected['name']}")
    print("-" * 65)

    report = agent.run_autonomous_cycle(
        farmer_name=selected["name"],
        lat=selected["lat"],
        lon=selected["lon"],
        land_area_acres=selected["acres"],
        season=selected["season"]
    )

    print("\n" + "=" * 65)
    print("              📋 AUTONOMOUS REPORT SUMMARY")
    print("=" * 65)
    print(f"Farmer Name:       {report['farmer']['name']}")
    print(f"Perceived Address: {report['farmer']['address']}")
    print(f"Soil Texture:      {report['perceivedSoilDetails']['textureClass']} (WRB: {report['perceivedSoilDetails']['wrbClass']})")
    print(f"Soil pH & Carbon:  pH {report['perceivedSoilDetails']['ph']} | SOC {report['perceivedSoilDetails']['soc']} g/kg")
    print(f"Selected Optimal:  {report['selectedCrop']['cropName']} ({report['selectedCrop']['matchPercentage']} Suitability Score)")
    print("\n--- Top Recommended Crops ---")
    for c in report['recommendedCropsList']:
        print(f"  • {c['crop']:<22} | {c['matchPercentage']}% Match | {c['status']}")

    print("\n--- Projected Market & Auction Forecast ---")
    m = report['marketAuctionForecast']
    print(f"  Estimated Yield:   {m['estimatedYield']}")
    print(f"  Expected Revenue:  {m['projectedGrossRevenue']} ({m['projectedPricePerQuintal']})")
    print(f"  Auction Strategy:  {m['auctionAdvice']}")

    print("\n--- Autonomous Action Timetable ---")
    for alert in report['autonomousAlerts']:
        print(f"  {alert}")

    print("\n" + "=" * 65)
    print("  ✅ Autonomous Cycle Completed. All data ready for website integration.")
    print("=" * 65)

if __name__ == "__main__":
    main()

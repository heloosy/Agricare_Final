import httpx
from typing import Dict, Any, Optional

def determine_soil_texture(sand: float, silt: float, clay: float) -> str:
    """Determines USDA Soil Texture Class based on sand, silt, and clay percentages."""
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

async def fetch_soil_and_location(lat: float, lon: float) -> Dict[str, Any]:
    """
    Fetches real-time reverse geocoding & SoilGrids v2.0 REST API properties & classification.
    """
    location_info = {
        "latitude": lat,
        "longitude": lon,
        "city": "Unknown City",
        "district": "",
        "state": "",
        "country": "",
        "formattedAddress": f"{lat:.4f}°N, {lon:.4f}°E"
    }

    # 1. Fetch Reverse Geocoding
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            geo_res = await client.get(
                f"https://api.bigdatacloud.net/data/reverse-geocode-client?latitude={lat}&longitude={lon}&localityLanguage=en"
            )
            if geo_res.status_code == 200:
                geo_data = geo_res.json()
                city = geo_data.get("city") or geo_data.get("locality") or geo_data.get("principalSubdivision") or ""
                state = geo_data.get("principalSubdivision") or ""
                country = geo_data.get("countryName") or ""
                
                parts = [p for p in [city, state, country] if p]
                if parts:
                    location_info["formattedAddress"] = ", ".join(parts)
                location_info["city"] = city
                location_info["state"] = state
                location_info["country"] = country
    except Exception as e:
        print(f"Reverse geocode error: {e}")

    # 2. Query SoilGrids v2.0 Properties
    soil_details = {
        "wrbClass": "Medium Soil",
        "textureClass": "Loam",
        "clay": 30.0,
        "sand": 40.0,
        "silt": 30.0,
        "ph": 6.5,
        "soc": 15.0,  # Organic Carbon in g/kg
        "nitrogen": 1.5, # Nitrogen in g/kg
        "source": "ISRIC SoilGrids v2.0 REST API"
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            prop_url = (
                f"https://rest.isric.org/soilgrids/v2.0/properties/query"
                f"?lon={lon}&lat={lat}&property=clay&property=sand&property=silt"
                f"&property=phh2o&property=soc&property=nitrogen&value=mean"
            )
            prop_res = await client.get(prop_url)
            
            if prop_res.status_code == 200:
                p_data = prop_res.json()
                layers = p_data.get("properties", {}).get("layers", [])
                
                extracted = {}
                for layer in layers:
                    name = layer.get("name")
                    d_factor = layer.get("unit_measure", {}).get("d_factor", 1)
                    depths = layer.get("depths", [])
                    
                    # Compute mean across 0-30cm (top 3 depths: 0-5cm, 5-15cm, 15-30cm)
                    valid_vals = []
                    for d in depths[:3]:
                        val = d.get("values", {}).get("mean")
                        if val is not None:
                            valid_vals.append(val)
                    
                    if valid_vals:
                        avg_raw = sum(valid_vals) / len(valid_vals)
                        extracted[name] = avg_raw / d_factor if d_factor else avg_raw

                if "clay" in extracted:
                    soil_details["clay"] = round(extracted["clay"], 1)
                if "sand" in extracted:
                    soil_details["sand"] = round(extracted["sand"], 1)
                if "silt" in extracted:
                    soil_details["silt"] = round(extracted["silt"], 1)
                if "phh2o" in extracted:
                    soil_details["ph"] = round(extracted["phh2o"], 1)
                if "soc" in extracted:
                    soil_details["soc"] = round(extracted["soc"], 1)
                if "nitrogen" in extracted:
                    soil_details["nitrogen"] = round(extracted["nitrogen"], 2)
                    
                soil_details["textureClass"] = determine_soil_texture(
                    soil_details["sand"], soil_details["silt"], soil_details["clay"]
                )

            # 3. Query SoilGrids v2.0 Classification
            class_url = f"https://rest.isric.org/soilgrids/v2.0/classification/query?lon={lon}&lat={lat}&number_classes=1"
            class_res = await client.get(class_url)
            if class_res.status_code == 200:
                c_data = class_res.json()
                wrb_name = c_data.get("wrb_class_name")
                if wrb_name:
                    soil_details["wrbClass"] = wrb_name

    except Exception as e:
        print(f"SoilGrids query error: {e}")

    return {
        "location": location_info,
        "soilDetails": soil_details
    }

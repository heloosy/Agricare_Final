// frontend/src/utils/soilGrids.js

export function determineSoilTexture(sand, silt, clay) {
  if (silt + 1.5 * clay < 15) return "Sand";
  if (silt + 2 * clay < 30) return "Loamy Sand";
  if ((clay >= 7 && clay < 20 && sand > 52 && silt + 2 * clay >= 30) || (clay < 7 && silt < 50 && silt + 2 * clay >= 30)) return "Sandy Loam";
  if (clay >= 8 && clay < 27 && silt >= 28 && silt < 50 && sand <= 52) return "Loam";
  if ((silt >= 50 && clay >= 12 && clay < 27) || (silt >= 50 && silt < 80 && clay < 12)) return "Silt Loam";
  if (silt >= 80 && clay < 12) return "Silt";
  if (clay >= 20 && clay < 35 && silt < 28 && sand > 45) return "Sandy Clay Loam";
  if (clay >= 27 && clay < 40 && sand >= 20 && sand <= 45) return "Clay Loam";
  if (clay >= 27 && clay < 40 && sand < 20) return "Silty Clay Loam";
  if (clay >= 35 && sand > 45) return "Sandy Clay";
  if (clay >= 40 && silt >= 40) return "Silty Clay";
  if (clay >= 40) return "Clay";
  return "Loam";
}

export function getPhCategory(ph) {
  if (ph < 5.5) return { text: "Strongly Acidic", color: "#ef4444" };
  if (ph < 6.5) return { text: "Slightly Acidic", color: "#f59e0b" };
  if (ph <= 7.5) return { text: "Neutral (Optimal)", color: "#10b981" };
  if (ph <= 8.5) return { text: "Slightly Alkaline", color: "#3b82f6" };
  return { text: "Strongly Alkaline", color: "#8b5cf6" };
}

export function getSoilAdvice(texture, ph) {
  const t = (texture || "").toLowerCase();
  if (t.includes("clay")) {
    return "High water and nutrient retention. Ideal for Rice, Wheat, and Sugarcane. Ensure adequate drainage.";
  } else if (t.includes("sand")) {
    return "Fast-draining soil with low nutrient retention. Great for Root crops, Peanuts, and Pulses. Add organic compost.";
  } else if (t.includes("silt")) {
    return "Highly fertile and moisture-retentive soil. Excellent for Vegetables, Maize, and Spices.";
  }
  return "Balanced loamy soil with optimal aeration and water retention. High yield potential for most agricultural crops.";
}

export async function fetchLocationAndSoil(apiUrl) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(new Error("Geolocation is not supported by your browser."));
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;

        try {
          // 1. Try calling backend soil endpoint first
          const backendRes = await fetch(`${apiUrl}/api/soil-info?lat=${lat}&lon=${lon}`);
          if (backendRes.ok) {
            const data = await backendRes.json();
            if (data.success && data.soilDetails) {
              return resolve({
                latitude: lat,
                longitude: lon,
                location: data.location,
                soilDetails: data.soilDetails
              });
            }
          }
        } catch (e) {
          console.warn("Backend /api/soil-info fetch failed, performing client-side fallback query:", e);
        }

        // 2. Direct Client-side Fallback to Reverse Geocoding & SoilGrids REST API v2.0
        try {
          // Reverse geocoding
          let formattedAddress = `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`;
          let city = "";
          let state = "";
          let country = "";

          try {
            const geoRes = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
            if (geoRes.ok) {
              const geoData = await geoRes.json();
              city = geoData.city || geoData.locality || geoData.principalSubdivision || "";
              state = geoData.principalSubdivision || "";
              country = geoData.countryName || "";
              const parts = [city, state, country].filter(Boolean);
              if (parts.length > 0) formattedAddress = parts.join(", ");
            }
          } catch (geoErr) {
            console.error("Client reverse geocoding error:", geoErr);
          }

          let soilDetails = {
            wrbClass: "Agricultural Soil",
            textureClass: "Loam",
            clay: 30.0,
            sand: 40.0,
            silt: 30.0,
            ph: 6.5,
            soc: 15.0,
            nitrogen: 1.5,
            source: "ISRIC SoilGrids REST API"
          };

          // SoilGrids Properties Query
          const propRes = await fetch(`https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}&property=clay&property=sand&property=silt&property=phh2o&property=soc&property=nitrogen&value=mean`);
          if (propRes.ok) {
            const pData = await propRes.json();
            const layers = pData?.properties?.layers || [];
            const extracted = {};

            layers.forEach(layer => {
              const name = layer.name;
              const dFactor = layer.unit_measure?.d_factor || 1;
              const depths = layer.depths || [];
              const validVals = depths.slice(0, 3).map(d => d.values?.mean).filter(v => v !== null && v !== undefined);
              if (validVals.length > 0) {
                const avg = validVals.reduce((a, b) => a + b, 0) / validVals.length;
                extracted[name] = dFactor ? avg / dFactor : avg;
              }
            });

            if (extracted.clay !== undefined) soilDetails.clay = Number(extracted.clay.toFixed(1));
            if (extracted.sand !== undefined) soilDetails.sand = Number(extracted.sand.toFixed(1));
            if (extracted.silt !== undefined) soilDetails.silt = Number(extracted.silt.toFixed(1));
            if (extracted.phh2o !== undefined) soilDetails.ph = Number(extracted.phh2o.toFixed(1));
            if (extracted.soc !== undefined) soilDetails.soc = Number(extracted.soc.toFixed(1));
            if (extracted.nitrogen !== undefined) soilDetails.nitrogen = Number(extracted.nitrogen.toFixed(2));

            soilDetails.textureClass = determineSoilTexture(soilDetails.sand, soilDetails.silt, soilDetails.clay);
          }

          // SoilGrids WRB Classification Query
          try {
            const classRes = await fetch(`https://rest.isric.org/soilgrids/v2.0/classification/query?lon=${lon}&lat=${lat}&number_classes=1`);
            if (classRes.ok) {
              const cData = await classRes.json();
              if (cData.wrb_class_name) soilDetails.wrbClass = cData.wrb_class_name;
            }
          } catch (cErr) {
            console.error("WRB Classification error:", cErr);
          }

          resolve({
            latitude: lat,
            longitude: lon,
            location: {
              latitude: lat,
              longitude: lon,
              city,
              state,
              country,
              formattedAddress
            },
            soilDetails
          });

        } catch (err) {
          reject(new Error(`Failed to fetch SoilGrids details: ${err.message}`));
        }
      },
      (error) => {
        let msg = "Could not retrieve location.";
        if (error.code === error.PERMISSION_DENIED) {
          msg = "Location permission denied by user. Please enable location access in your browser.";
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          msg = "Location information is unavailable.";
        } else if (error.code === error.TIMEOUT) {
          msg = "Location request timed out. Please try again.";
        }
        reject(new Error(msg));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}

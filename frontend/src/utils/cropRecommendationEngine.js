// frontend/src/utils/cropRecommendationEngine.js

// Comprehensive database of agricultural crops with SoilGrids properties & pH requirements
export const CROP_DATABASE = [
  {
    id: "rice",
    name: "Rice (Paddy)",
    topography: ["plain", "terrace"],
    soilTextures: ["clay loam", "clay", "silty clay loam", "silty clay", "loam"],
    minPh: 5.0,
    maxPh: 7.5,
    minClay: 25,
    waterReq: "high",
    seasons: ["kharif", "all"],
    idealTemp: "20°C - 35°C",
    duration: "120 - 150 days",
    description: "Requires high water retention and heavy soil structure. Excellent match for clay-rich soils during Monsoon.",
    soilTip: "Ideal for your soil texture and water retention profile."
  },
  {
    id: "wheat",
    name: "Wheat",
    topography: ["plain"],
    soilTextures: ["loam", "clay loam", "sandy loam", "silt loam", "silty clay loam"],
    minPh: 6.0,
    maxPh: 7.8,
    minClay: 15,
    waterReq: "moderate",
    seasons: ["rabi", "all"],
    idealTemp: "10°C - 25°C",
    duration: "110 - 130 days",
    description: "Thrives in well-drained loamy to clay loam soils during cooler Winter months.",
    soilTip: "Matches your soil aeration and Winter thermal conditions."
  },
  {
    id: "sugarcane",
    name: "Sugarcane",
    topography: ["plain"],
    soilTextures: ["clay loam", "loam", "silty clay loam", "clay", "sandy loam"],
    minPh: 6.0,
    maxPh: 8.0,
    minClay: 20,
    waterReq: "high",
    seasons: ["kharif", "rabi", "all"],
    idealTemp: "20°C - 38°C",
    duration: "300 - 365 days (Annual)",
    description: "Deep-rooted crop preferring fertile loamy or clay loam soil rich in organic carbon.",
    soilTip: "High biomass crop supported by your soil organic carbon and texture."
  },
  {
    id: "corn",
    name: "Corn (Maize)",
    topography: ["plain", "terrace", "hilly"],
    soilTextures: ["loam", "sandy loam", "clay loam", "silt loam"],
    minPh: 5.8,
    maxPh: 7.5,
    minClay: 10,
    waterReq: "moderate",
    seasons: ["kharif", "rabi", "zaid", "all"],
    idealTemp: "18°C - 32°C",
    duration: "90 - 110 days",
    description: "Highly adaptable cereal crop preferring loose, warm, well-aerated loamy soil with good drainage.",
    soilTip: "Optimal root aeration and pH compatibility in your soil profile."
  },
  {
    id: "cotton",
    name: "Cotton",
    topography: ["plain"],
    soilTextures: ["clay", "clay loam", "silty clay", "loam", "black"],
    minPh: 6.0,
    maxPh: 8.2,
    minClay: 30,
    waterReq: "moderate",
    seasons: ["kharif", "all"],
    idealTemp: "21°C - 35°C",
    duration: "150 - 180 days",
    description: "Deep clay and black cotton soils with high moisture retention capacity yield premium quality cotton.",
    soilTip: "Heavy clay content in your soil provides optimal moisture reserve."
  },
  {
    id: "groundnut",
    name: "Groundnut (Peanut)",
    topography: ["plain"],
    soilTextures: ["sandy loam", "loam", "loamy sand", "sand"],
    minPh: 5.5,
    maxPh: 7.5,
    minClay: 5,
    waterReq: "low",
    seasons: ["kharif", "zaid", "all"],
    idealTemp: "22°C - 30°C",
    duration: "100 - 120 days",
    description: "Light, friable sandy loam soils allow easy pegging and pod expansion underground.",
    soilTip: "Friable sandy-loam texture provides frictionless pod development."
  },
  {
    id: "pulses",
    name: "Pulses (Chickpea / Lentils / Gram)",
    topography: ["plain", "terrace", "hilly"],
    soilTextures: ["loam", "sandy loam", "clay loam", "silt loam"],
    minPh: 6.0,
    maxPh: 8.0,
    minClay: 10,
    waterReq: "low",
    seasons: ["rabi", "zaid", "all"],
    idealTemp: "15°C - 30°C",
    duration: "90 - 120 days",
    description: "Leguminous crop that enriches soil nitrogen. Thrives in well-drained soils with low water requirement.",
    soilTip: "Fixes atmospheric nitrogen into your soil for crop rotation."
  },
  {
    id: "millets",
    name: "Millets (Ragi / Jowar / Bajra)",
    topography: ["plain", "hilly", "terrace"],
    soilTextures: ["sandy loam", "loam", "clay loam", "red", "sandy"],
    minPh: 5.0,
    maxPh: 8.5,
    minClay: 5,
    waterReq: "low",
    seasons: ["kharif", "zaid", "all"],
    idealTemp: "25°C - 38°C",
    duration: "80 - 105 days",
    description: "Climate-resilient superfood crop. Extremely hardy in low rainfall and diverse soil pH levels.",
    soilTip: "Exceptional drought tolerance suitable for your regional climate."
  },
  {
    id: "potato",
    name: "Potato",
    topography: ["plain", "hilly"],
    soilTextures: ["sandy loam", "loam", "silt loam"],
    minPh: 4.8,
    maxPh: 6.8,
    minClay: 8,
    waterReq: "moderate",
    seasons: ["rabi", "all"],
    idealTemp: "15°C - 22°C",
    duration: "90 - 110 days",
    description: "Prefers loose, friable, slightly acidic loamy soil with high organic matter for tuber formation.",
    soilTip: "Slightly acidic to neutral pH range accelerates healthy tuber setting."
  },
  {
    id: "soybean",
    name: "Soybean",
    topography: ["plain"],
    soilTextures: ["clay loam", "loam", "sandy loam", "silty clay loam"],
    minPh: 6.0,
    maxPh: 7.5,
    minClay: 18,
    waterReq: "moderate",
    seasons: ["kharif", "all"],
    idealTemp: "20°C - 32°C",
    duration: "95 - 115 days",
    description: "High-protein oilseed crop that excels in well-drained loamy and clay loam soils.",
    soilTip: "Well-balanced soil composition boosts soybean oil and protein yield."
  },
  {
    id: "mustard",
    name: "Mustard",
    topography: ["plain"],
    soilTextures: ["loam", "sandy loam", "clay loam"],
    minPh: 6.0,
    maxPh: 8.0,
    minClay: 10,
    waterReq: "low",
    seasons: ["rabi", "all"],
    idealTemp: "10°C - 25°C",
    duration: "100 - 125 days",
    description: "Important Rabi oilseed crop. Thrives in medium loamy soil with minimal irrigation requirement.",
    soilTip: "Low irrigation requirement fits your winter soil moisture equilibrium."
  },
  {
    id: "vegetables",
    name: "Vegetables (Tomato / Pepper / Onion)",
    topography: ["plain", "terrace", "hilly"],
    soilTextures: ["loam", "sandy loam", "silt loam", "clay loam"],
    minPh: 5.8,
    maxPh: 7.5,
    minClay: 10,
    waterReq: "moderate",
    seasons: ["kharif", "rabi", "zaid", "all"],
    idealTemp: "18°C - 32°C",
    duration: "75 - 100 days",
    description: "High-value commercial horticultural crops that flourish in nutrient-rich loamy soil.",
    soilTip: "Rich organic carbon and friable soil texture promote fast vegetative growth."
  }
];

export function getCropRecommendations({ soilDetails, season = "all", topography = "plain", waterAvailability = "moderate", soilType = "loamy" }) {
  // If rich SoilGrids details exist, use SoilGrids analytical matching engine
  const userTexture = (soilDetails?.textureClass || soilType || "loam").toLowerCase();
  const userPh = soilDetails?.ph ? Number(soilDetails.ph) : 6.5;
  const userClay = soilDetails?.clay ? Number(soilDetails.clay) : 25.0;
  const targetSeason = (season || "all").toLowerCase();

  const rankedCrops = CROP_DATABASE.map(crop => {
    let score = 0;
    const matchReasons = [];

    // 1. Season Match (Max 35 points)
    if (targetSeason === "all" || crop.seasons.includes("all") || crop.seasons.includes(targetSeason)) {
      score += 35;
      matchReasons.push(`Ideal for ${targetSeason.toUpperCase()} season`);
    } else {
      score += 10;
    }

    // 2. Soil Texture Compatibility (Max 35 points)
    const textureMatch = crop.soilTextures.some(t => userTexture.includes(t) || t.includes(userTexture));
    if (textureMatch) {
      score += 35;
      matchReasons.push(`Optimal for ${soilDetails?.textureClass || userTexture} soil`);
    } else if (userTexture.includes("loam")) {
      score += 25;
      matchReasons.push(`Adaptable to loamy soil matrix`);
    } else {
      score += 15;
    }

    // 3. Soil pH Range Compatibility (Max 20 points)
    if (userPh >= crop.minPh && userPh <= crop.maxPh) {
      score += 20;
      matchReasons.push(`pH ${userPh} is within optimal ${crop.minPh}-${crop.maxPh} range`);
    } else if (Math.abs(userPh - (crop.minPh + crop.maxPh)/2) <= 1.2) {
      score += 12;
    } else {
      score += 5;
    }

    // 4. Clay / Water Retention Match (Max 10 points)
    if (crop.waterReq === "high" && userClay >= 25) {
      score += 10;
      matchReasons.push(`Clay content (${userClay}%) provides required water retention`);
    } else if (crop.waterReq === "low" && userClay < 25) {
      score += 10;
      matchReasons.push(`Good soil aeration for low-water crop`);
    } else {
      score += 6;
    }

    // Calculate final percentage score (capped at 98%)
    const finalScore = Math.min(98, Math.max(40, score));
    
    let statusBadge = "Suitable";
    let badgeColor = "#10b981"; // green
    if (finalScore >= 85) {
      statusBadge = "Highly Recommended";
      badgeColor = "#059669";
    } else if (finalScore >= 70) {
      statusBadge = "Good Match";
      badgeColor = "#2563eb";
    } else {
      statusBadge = "Moderately Suitable";
      badgeColor = "#d97706";
    }

    return {
      ...crop,
      matchPercentage: finalScore,
      statusBadge,
      badgeColor,
      matchReasons
    };
  });

  // Sort by highest match percentage
  return rankedCrops.sort((a, b) => b.matchPercentage - a.matchPercentage);
}
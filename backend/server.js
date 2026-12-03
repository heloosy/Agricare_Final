if (!globalThis.crypto) {
  globalThis.crypto = require('crypto');
}

const dns = require('dns');
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (e) {
  console.warn("Could not set custom DNS servers:", e.message);
}

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { GoogleGenAI } = require('@google/genai');
require('dotenv').config();

const app = express();



// ---------------- 1. MIDDLEWARE & CORS CONFIGURATION ---------------- //



// Allow requests from local frontend and Render live static site domains

app.use(

  cors({

    origin: function (origin, callback) {

      if (

        !origin ||

        origin.includes('localhost') ||

        origin.endsWith('.onrender.com')

      ) {

        callback(null, true);

      } else {

        callback(new Error('CORS Policy: Access denied for this origin.'));

      }

    },

    credentials: true,

  })

);



app.use(express.json());



// Initialize Google Gen AI client with API Key from process.env

const ai = new GoogleGenAI({

  apiKey: process.env.GEMINI_API_KEY || process.env.GEMINI_KEY

});



// ---------------- 2. MONGODB ATLAS CONNECTION ---------------- //



const MONGO_URI =
  process.env.MONGODB_URI ||
  'mongodb+srv://abhijithrpillai12345_db_user:AgriCare2026@cluster0.vfh4vg1.mongodb.net/agricare?retryWrites=true&w=majority&appName=Cluster0';

let isMongoConnected = false;
const inMemoryUsers = [];
const inMemoryOtps = [];

mongoose
  .connect(MONGO_URI, { serverSelectionTimeoutMS: 4000, bufferCommands: false })
  .then(() => {
    isMongoConnected = true;
    console.log('✅ Successfully connected to MongoDB Atlas!');
  })
  .catch((err) => {
    isMongoConnected = false;
    console.warn('⚠️ Could not connect to MongoDB Atlas. Using resilient in-memory database store for registration & auth.');
  });

mongoose.connection.on('connected', () => { isMongoConnected = true; });
mongoose.connection.on('disconnected', () => { isMongoConnected = false; });



// ---------------- 3. SCHEMAS & MODELS ---------------- //



const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: { type: String, required: true, unique: true },
  location: { type: String, default: '' },
  crop: { type: String, default: '' },
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  formattedAddress: { type: String, default: '' },
  soilType: { type: String, default: '' },
  soilDetails: { type: Object, default: {} },
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);



const otpSchema = new mongoose.Schema({

  phone: { type: String, required: true },

  otp: { type: String, required: true },

  createdAt: { type: Date, default: Date.now, expires: 300 }

});



const Otp = mongoose.model('Otp', otpSchema);



// ---------------- 4. HELPER FUNCTIONS & CROP DATA ---------------- //



const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));



async function generateGeminiResponse(message, systemInstruction) {

  const candidateModels = [
    'gemini-2.5-flash',
    'gemini-1.5-flash',
    'gemini-2.0-flash',
    'gemini-2.5-pro',
    'gemini-1.5-pro'
  ];



  let lastError = null;



  for (const modelName of candidateModels) {

    for (let attempt = 1; attempt <= 2; attempt++) {

      try {

        const response = await ai.models.generateContent({

          model: modelName,

          contents: message,

          config: {

            systemInstruction: systemInstruction,

            temperature: 0.7,

          },

        });



        if (response && response.text) {

          console.log(`[SUCCESS] AI Response generated using model: ${modelName}`);

          return response.text;

        }

      } catch (err) {

        lastError = err;

        const status = err.status || err.code;



        if (status === 429) {

          console.warn(`[RATE LIMIT 429] Model ${modelName} hit quota limit. Waiting 3 seconds...`);

          await delay(3000);

        } else {

          console.warn(`[FALLBACK NOTICE] Model ${modelName} failed (${status || err.message}). Trying next...`);

          break;

        }

      }

    }

  }



  throw lastError || new Error('All model attempts failed.');

}



// Agronomic Plans with dual step structures for maximum UI safety

const CROP_PLANS = {

  rice: {

    crop: 'Rice (Paddy)',

    soilSuitability: 'Clayey / Clay Loam (pH: 5.5 - 7.0, High water retention)',

    waterRequirement: 'High (1200 - 1400 mm; Standing water 2-5 cm during tillering)',

    harvestDuration: '110 - 140 Days',

    seedRequirement: '15 - 20 kg/acre (Inbred) | 6 - 8 kg/acre (Hybrid)',

    npkFertilizer: '48 : 24 : 24 kg/acre (N : P2O5 : K2O)',

    steps: [

      'Stage 1 (Land Prep & Nursery): Puddle land 2-3 times in standing water. Prepare wet nursery bed. Treat seeds with Pseudomonas fluorescens @ 10g/kg.',

      'Stage 2 (Transplanting - Day 20-25): Transplant 20-25 day old seedlings at 20x15 cm spacing. Apply 100% P, K and 25% N as basal dose.',

      'Stage 3 (Tillering - Day 25-50): Top-dress 50% N dose at active tillering. Maintain 2-5 cm water level. Monitor for Stem Borer.',

      'Stage 4 (Panicle Initiation - Day 50-85): Apply remaining 25% N top-dressing. Keep soil flooded.',

      'Stage 5 (Harvesting - Day 85-130): Drain water completely 10-15 days prior to harvest when 80% grains turn golden yellow.'

    ],

    detailedSteps: [

      { stage: 'Stage 1: Land Preparation & Nursery', action: 'Puddle land 2-3 times in standing water. Prepare wet nursery bed (1/10th acre per acre main field). Treat seeds with Pseudomonas fluorescens @ 10g/kg.' },

      { stage: 'Stage 2: Transplanting (Day 20-25)', action: 'Transplant 20-25 day old seedlings at 20x15 cm spacing. Apply 100% Phosphorus, Potash, and 25% Nitrogen as basal fertilizer during final puddling.' },

      { stage: 'Stage 3: Vegetative Phase & Tillering (Day 25-50)', action: 'Top-dress 50% Nitrogen dose at active tillering. Maintain 2-5 cm water level. Monitor for Stem Borer and Leaf Folder.' },

      { stage: 'Stage 4: Reproductive & Panicle Initiation (Day 50-85)', action: 'Apply remaining 25% Nitrogen top-dressing at Panicle Initiation. Ensure continuous water availability to avoid yield penalty.' },

      { stage: 'Stage 5: Maturation & Harvest (Day 85-130)', action: 'Drain water completely 10-15 days prior to harvest when 80% grains turn golden yellow. Harvest at 20-22% grain moisture.' }

    ]

  },

  wheat: {

    crop: 'Wheat',

    soilSuitability: 'Well-drained Loam / Clay Loam (pH: 6.0 - 7.5)',

    waterRequirement: 'Moderate (400 - 500 mm across 5-6 critical stages)',

    harvestDuration: '120 - 145 Days',

    seedRequirement: '40 - 45 kg/acre',

    npkFertilizer: '48 : 24 : 16 kg/acre (N : P2O5 : K2O)',

    steps: [

      'Stage 1 (Field Prep & Sowing): Plough field to fine tilth. Sow seeds in lines 20-22.5 cm apart using seed drill. Apply 100% P, K and 50% N at sowing time.',

      'Stage 2 (Crown Root Initiation - CRI): Apply 1st Irrigation at CRI stage (Most Critical!). Top-dress remaining 50% Nitrogen right after irrigation.',

      'Stage 3 (Tillering & Jointing): 2nd irrigation at Tillering (40-45 DAS) and 3rd at Jointing (60-65 DAS). Spray Propiconazole if Yellow/Brown rust appears.',

      'Stage 4 (Flowering & Milk Stage): Provide 4th & 5th irrigations at Flowering and Milk development stages to maximize grain weight.',

      'Stage 5 (Harvesting): Harvest when leaves and stalks turn yellow-straw color and grains become hard.'

    ],

    detailedSteps: [

      { stage: 'Stage 1: Field Prep & Sowing', action: 'Plough field to fine tilth. Sow seeds in lines 20-22.5 cm apart using seed drill. Apply 100% P, K and 50% N at sowing time.' },

      { stage: 'Stage 2: Crown Root Initiation - CRI (Day 20-25)', action: 'Apply 1st Irrigation at CRI stage (Most Critical!). Top-dress remaining 50% Nitrogen right after irrigation.' },

      { stage: 'Stage 3: Tillering & Jointing (Day 40-65)', action: '2nd irrigation at Tillering (40-45 DAS) and 3rd at Jointing (60-65 DAS). Spray Propiconazole if Yellow/Brown rust symptoms appear.' },

      { stage: 'Stage 4: Flowering & Milk Stage (Day 80-105)', action: 'Provide 4th & 5th irrigations at Flowering and Milk development stages to maximize grain weight.' },

      { stage: 'Stage 5: Harvesting (Day 120-145)', action: 'Harvest when leaves and stalks turn yellow-straw color and grains become hard (moisture < 12%).' }

    ]

  },

  sugarcane: {

    crop: 'Sugarcane',

    soilSuitability: 'Deep, well-drained fertile Loams (pH: 6.5 - 7.5)',

    waterRequirement: 'Very High (1500 - 2500 mm across cycle)',

    harvestDuration: '10 - 14 Months',

    seedRequirement: '35,000 - 40,000 2-budded setts/acre',

    npkFertilizer: '110 : 32 : 48 kg/acre (N : P2O5 : K2O)',

    steps: [

      'Stage 1 (Planting & Germination): Make furrows 90-120 cm apart. Treat setts with Carbendazim. Apply full P + 25% N & K in furrows before laying setts.',

      'Stage 2 (Formative Phase & Tillering): Irrigate at 7-10 day intervals. Top-dress 25% Nitrogen + 25% Potash at 30 and 60 days. Monitor for Early Shoot Borer.',

      'Stage 3 (Grand Growth & Earthing Up): Apply final split of Nitrogen and Potash at 90-120 days. Perform partial/full earthing up to prevent crop lodging.',

      'Stage 4 (Maturation Phase): Withhold nitrogen fertilization. Reduce irrigation frequency to promote sucrose accumulation in stalks.',

      'Stage 5 (Harvesting): Harvest stalk close to ground level when brix hydrometer reading reaches 18-20%.'

    ],

    detailedSteps: [

      { stage: 'Stage 1: Planting & Germination (Month 0-2)', action: 'Make furrows 90-120 cm apart. Treat setts with Carbendazim. Apply full P + 25% N & K in furrows before laying setts.' },

      { stage: 'Stage 2: Formative Phase & Tillering (Month 2-4)', action: 'Irrigate at 7-10 day intervals. Top-dress 25% Nitrogen + 25% Potash at 30 and 60 days. Monitor for Early Shoot Borer.' },

      { stage: 'Stage 3: Grand Growth & Earthing Up (Month 5-8)', action: 'Apply final split of Nitrogen and Potash at 90-120 days. Perform partial/full earthing up to prevent crop lodging.' },

      { stage: 'Stage 4: Maturation Phase (Month 9-12)', action: 'Withhold nitrogen fertilization. Reduce irrigation frequency to promote sucrose accumulation in stalks.' },

      { stage: 'Stage 5: Harvest', action: 'Harvest stalk close to ground level when brix hydrometer reading reaches 18-20%.' }

    ]

  },

  corn: {

    crop: 'Corn (Maize)',

    soilSuitability: 'Deep Loam / Silt Loam with good drainage (pH: 5.8 - 7.2)',

    waterRequirement: 'Moderate (500 - 700 mm; highly sensitive to waterlogging)',

    harvestDuration: '90 - 110 Days',

    seedRequirement: '8 - 10 kg/acre (Hybrid seeds)',

    npkFertilizer: '48 : 24 : 24 kg/acre + 10 kg/acre Zinc Sulfate',

    steps: [

      'Stage 1 (Land Prep & Sowing): Create ridges and furrows at 60 cm spacing. Dibble seeds on side of ridges at 20 cm distance. Apply basal P, K, Zn + 25% N.',

      'Stage 2 (Knee-High Stage): Irrigate field. Top-dress 50% Nitrogen dose. Apply whorl spray of Emamectin Benzoate if Fall Armyworm damage is noticed.',

      'Stage 3 (Tasseling & Silking Stage): Provide critical irrigation during Tasseling (45 DAS) and Silking (60 DAS). Top-dress final 25% Nitrogen.',

      'Stage 4 (Grain Filling Stage): Maintain soil moisture to prevent poor grain filling and cob development.',

      'Stage 5 (Harvesting): Harvest when cob husk turns dry yellow and black layer forms at the base of the kernel.'

    ],

    detailedSteps: [

      { stage: 'Stage 1: Land Prep & Sowing', action: 'Create ridges and furrows at 60 cm spacing. Dibble seeds on side of ridges at 20 cm distance. Apply basal P, K, Zn + 25% N.' },

      { stage: 'Stage 2: Knee-High Stage (Day 25-30)', action: 'Irrigate field. Top-dress 50% Nitrogen dose. Apply whorl spray of Emamectin Benzoate if Fall Armyworm damage is noticed.' },

      { stage: 'Stage 3: Tasseling & Silking Stage (Day 45-65)', action: 'Provide critical irrigation during Tasseling (45 DAS) and Silking (60 DAS). Top-dress final 25% Nitrogen.' },

      { stage: 'Stage 4: Grain Filling Stage (Day 75-85)', action: 'Maintain soil moisture to prevent poor grain filling and cob development.' },

      { stage: 'Stage 5: Harvesting (Day 90-110)', action: 'Harvest when cob husk turns dry yellow and black layer forms at the base of the kernel.' }

    ]

  }

};



// ---------------- 5. API ROUTES ---------------- //



app.get('/', (req, res) => res.send('AgriCare Backend API running...'));



// Resilient Database Access Layer (Supports MongoDB & Fallback Store)
async function findUserByPhone(phone) {
  if (isMongoConnected && mongoose.connection.readyState === 1) {
    try {
      return await User.findOne({ phone });
    } catch (e) {
      console.warn("MongoDB query warning, using fallback store:", e.message);
    }
  }
  return inMemoryUsers.find(u => u.phone === phone) || null;
}

async function createUser(userData) {
  if (isMongoConnected && mongoose.connection.readyState === 1) {
    try {
      return await User.create(userData);
    } catch (e) {
      console.warn("MongoDB creation warning, using fallback store:", e.message);
    }
  }
  const newUser = { _id: Date.now().toString(), ...userData, createdAt: new Date() };
  inMemoryUsers.push(newUser);
  return newUser;
}

async function saveOtp(phone, otp) {
  if (isMongoConnected && mongoose.connection.readyState === 1) {
    try {
      await Otp.deleteMany({ phone });
      await Otp.create({ phone, otp });
      return;
    } catch (e) {
      console.warn("MongoDB OTP warning, using fallback store:", e.message);
    }
  }
  const idx = inMemoryOtps.findIndex(o => o.phone === phone);
  if (idx >= 0) inMemoryOtps.splice(idx, 1);
  inMemoryOtps.push({ phone, otp, createdAt: new Date() });
}

async function checkAndClearOtp(phone, otp) {
  if (isMongoConnected && mongoose.connection.readyState === 1) {
    try {
      const record = await Otp.findOne({ phone, otp });
      if (record) {
        await Otp.deleteMany({ phone });
        return true;
      }
      return false;
    } catch (e) {
      console.warn("MongoDB OTP verify warning, using fallback store:", e.message);
    }
  }
  const idx = inMemoryOtps.findIndex(o => o.phone === phone && o.otp === otp);
  if (idx >= 0) {
    inMemoryOtps.splice(idx, 1);
    return true;
  }
  return false;
}

// Auth Routes
app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone || phone.length < 10) {
      return res.status(400).json({ success: false, message: 'Invalid phone number.' });
    }

    const existingUser = await findUserByPhone(phone);
    if (!existingUser) {
      return res.status(404).json({ success: false, isRegistered: false, message: 'Phone not registered.' });
    }

    const generatedOtp = Math.floor(1000 + Math.random() * 9000).toString();
    await saveOtp(phone, generatedOtp);

    console.log(`[OTP] Phone: ${phone} | OTP: ${generatedOtp}`);
    return res.json({ success: true, isRegistered: true, devOtp: generatedOtp });
  } catch (err) {
    console.error("Send OTP error:", err);
    return res.status(500).json({ success: false, message: 'OTP send error.' });
  }
});

app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { phone, otp } = req.body;
    const isValid = await checkAndClearOtp(phone, otp);

    if (!isValid) return res.status(400).json({ success: false, message: 'Invalid OTP.' });

    const user = await findUserByPhone(phone);
    return res.json({ success: true, user });
  } catch (err) {
    console.error("Verify OTP error:", err);
    return res.status(500).json({ success: false, message: 'Verification error.' });
  }
});



function determineSoilTexture(sand, silt, clay) {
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

// SoilGrids API Endpoint for backend proxying & location details
app.get('/api/soil-info', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);

    if (isNaN(lat) || isNaN(lon)) {
      return res.status(400).json({ success: false, message: 'Invalid coordinates provided.' });
    }

    let locationInfo = {
      latitude: lat,
      longitude: lon,
      city: 'Unknown Location',
      district: '',
      state: '',
      country: '',
      formattedAddress: `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`
    };

    // 1. Reverse Geocoding
    try {
      const geoRes = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
      if (geoRes.ok) {
        const geoData = await geoRes.json();
        const city = geoData.city || geoData.locality || geoData.principalSubdivision || '';
        const state = geoData.principalSubdivision || '';
        const country = geoData.countryName || '';
        const parts = [city, state, country].filter(Boolean);
        if (parts.length > 0) {
          locationInfo.formattedAddress = parts.join(', ');
        }
        locationInfo.city = city;
        locationInfo.state = state;
        locationInfo.country = country;
      }
    } catch (e) {
      console.error("Express reverse geocode error:", e.message);
    }

    // 2. Query SoilGrids v2.0 Properties
    let soilDetails = {
      wrbClass: 'Standard Agricultural Soil',
      textureClass: 'Loam',
      clay: 30.0,
      sand: 40.0,
      silt: 30.0,
      ph: 6.5,
      soc: 15.0,
      nitrogen: 1.5,
      source: 'ISRIC SoilGrids v2.0 REST API'
    };

    try {
      const propUrl = `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}&property=clay&property=sand&property=silt&property=phh2o&property=soc&property=nitrogen&value=mean`;
      const propRes = await fetch(propUrl);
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

      // Query WRB Classification
      const classRes = await fetch(`https://rest.isric.org/soilgrids/v2.0/classification/query?lon=${lon}&lat=${lat}&number_classes=1`);
      if (classRes.ok) {
        const cData = await classRes.json();
        if (cData.wrb_class_name) {
          soilDetails.wrbClass = cData.wrb_class_name;
        }
      }
    } catch (e) {
      console.error("Express SoilGrids error:", e.message);
    }

    return res.json({
      success: true,
      location: locationInfo,
      soilDetails
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, phone, location, crop, latitude, longitude, formattedAddress, soilType, soilDetails } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: 'Name and Phone number are required.' });
    }

    const existing = await findUserByPhone(phone);
    if (existing) {
      return res.status(400).json({ success: false, message: 'User with this phone number already exists.' });
    }

    const newUser = await createUser({
      name,
      phone,
      location: location || formattedAddress || '',
      crop: crop || '',
      latitude: latitude || null,
      longitude: longitude || null,
      formattedAddress: formattedAddress || location || '',
      soilType: soilType || (soilDetails?.textureClass ? `${soilDetails.wrbClass || 'Soil'} (${soilDetails.textureClass})` : ''),
      soilDetails: soilDetails || {}
    });

    console.log(`✅ Farmer Registered: ${name} (${phone}) - Location: ${newUser.location}`);
    return res.json({ success: true, user: newUser });
  } catch (err) {
    console.error("Registration error:", err);
    return res.status(500).json({ success: false, message: `Registration error: ${err.message}` });
  }
});



// AI Chat Route

app.post('/api/precare/ai-chat', async (req, res) => {

  try {

    const { message, userContext } = req.body;

    if (!message) return res.status(400).json({ success: false, message: 'Message required.' });



    const systemInstruction = `You are AgriCare AI, an expert agricultural assistant. Name: ${userContext?.name || 'Farmer'}, Location: ${userContext?.location || 'Unknown'}, Crop: ${userContext?.crop || 'General'}.`;

    const reply = await generateGeminiResponse(message, systemInstruction);



    return res.json({ success: true, response: reply, reply });

  } catch (err) {
    return res.status(500).json({ success: false, message: 'AI Chat error.' });
  }
});

// Gemini AI Crop Recommendation Route
app.post('/api/precare/ai-crop-recommendation', async (req, res) => {
  try {
    const { soilDetails, season, location } = req.body;

    const texture = soilDetails?.textureClass || 'Loam';
    const ph = soilDetails?.ph || 6.5;
    const wrb = soilDetails?.wrbClass || 'Agricultural Soil';
    const sand = soilDetails?.sand || 40;
    const silt = soilDetails?.silt || 30;
    const clay = soilDetails?.clay || 30;
    const soc = soilDetails?.soc || 15;
    const targetSeason = (season || 'all').toUpperCase();

    const prompt = `You are a Senior Precision Agronomist AI. Analyze the following real-time ISRIC SoilGrids v2.0 soil analysis and target season:
- Soil Classification (WRB): ${wrb}
- Soil Texture Class: ${texture}
- Soil pH Level: ${ph}
- Particle Composition: Sand ${sand}%, Silt ${silt}%, Clay ${clay}%
- Organic Carbon (SOC): ${soc} g/kg
- Location/Region: ${location || 'Registered Farm'}
- Target Planting Season: ${targetSeason}

Predict the top 4 optimal crops for this exact soil profile and season.
Respond ONLY with a valid JSON object with no extra conversational text or markdown wrappers, matching this exact structure:
{
  "soilHealthInsight": "Brief 2-sentence agronomic analysis of this soil's suitability and pH status.",
  "topCrops": [
    {
      "name": "Crop Name",
      "suitabilityScore": 95,
      "growingDuration": "120-140 days",
      "idealTemperature": "20-32°C",
      "whySuitable": "Detailed agronomic reason why this crop matches the SoilGrids pH, texture, and season."
    }
  ],
  "fertilizerAdvice": "Targeted NPK and organic soil amendment recommendations for this soil composition."
}`;

    const rawResponse = await generateGeminiResponse(prompt, "You are a Senior Precision Agronomist AI expert. Always output pure, valid JSON.");
    
    // Clean up code fence formatting if Gemini returns ```json ... ```
    let cleaned = rawResponse.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(json)?\n?/, '').replace(/\n?```$/, '').trim();
    }

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      console.warn("Failed to parse Gemini JSON output, structuring fallback response:", e.message);
      parsed = {
        soilHealthInsight: `Soil analysis shows ${texture} texture with pH ${ph} (${wrb} classification).`,
        topCrops: [
          { name: "Rice (Paddy)", suitabilityScore: 95, growingDuration: "120-150 days", idealTemperature: "20-35°C", whySuitable: `Ideal for ${texture} soil with high water retention during ${targetSeason} season.` },
          { name: "Corn (Maize)", suitabilityScore: 90, growingDuration: "90-110 days", idealTemperature: "18-32°C", whySuitable: `Excellent root aeration in ${texture} soil with pH ${ph}.` }
        ],
        fertilizerAdvice: "Apply balanced NPK 120:60:60 kg/ha with 5 tonnes compost per hectare."
      };
    }

    return res.json({ success: true, aiAnalysis: parsed });
  } catch (err) {
    console.error("Gemini AI Crop Recommendation Error:", err);
    return res.status(500).json({ success: false, message: `AI Recommendation Error: ${err.message}` });
  }
});



// Crop Plan Generator Route

app.post('/api/precare/validate-crop', (req, res) => {

  try {

    const { crop } = req.body;

    if (!crop) return res.status(400).json({ success: false, message: 'Crop required.' });



    const normalized = crop.toLowerCase().trim();

    let cropKey = null;



    if (normalized.includes('rice') || normalized.includes('paddy')) cropKey = 'rice';

    else if (normalized.includes('wheat')) cropKey = 'wheat';

    else if (normalized.includes('sugarcane') || normalized.includes('cane')) cropKey = 'sugarcane';

    else if (normalized.includes('corn') || normalized.includes('maize')) cropKey = 'corn';



    if (cropKey && CROP_PLANS[cropKey]) {

      return res.json({

        success: true,

        supported: true,

        plan: CROP_PLANS[cropKey]

      });

    }



    return res.json({

      success: true,

      supported: false,

      message: `Plan for "${crop}" is coming soon. Supported: Rice, Wheat, Sugarcane, Corn.`,

      plan: {

        crop: crop,

        soilSuitability: 'Standard soil with good organic matter (pH: 6.0 - 7.0)',

        waterRequirement: 'Moderate irrigation as required',

        harvestDuration: '90 - 120 Days',

        seedRequirement: 'Standard recommended seed density',

        npkFertilizer: 'Soil testing recommended',

        steps: [

          'Stage 1 (Prep): Deep ploughing and soil solarization.',

          'Stage 2 (Sowing): Treat seeds and sow at appropriate depth.',

          'Stage 3 (Care): Regular weed management and irrigation.',

          'Stage 4 (Harvest): Harvest at full maturity.'

        ]

      }

    });

  } catch (err) {

    return res.status(500).json({ success: false, message: 'Crop plan server error.' });

  }

});



// ---------------- 6. SERVER INITIALIZATION ---------------- //



const PORT = process.env.PORT || 5000;



app.listen(PORT, '0.0.0.0', () => {

  console.log(`🚀 Server running on port ${PORT}`);

});
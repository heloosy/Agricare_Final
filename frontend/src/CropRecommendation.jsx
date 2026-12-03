import React, { useState, useEffect } from 'react';
import { getCropRecommendations } from './utils/cropRecommendationEngine';
import { fetchLocationAndSoil, getPhCategory } from './utils/soilGrids';
import { useAuth } from './context/AuthContext';
import axios from 'axios';

export default function CropRecommendation({ onClose }) {
  const { user } = useAuth();
  
  // Extract initial SoilGrids details from logged-in user profile if available
  const initialSoil = user?.soilDetails || {
    wrbClass: 'Luvisols / Agricultural Soil',
    textureClass: user?.soilType ? user.soilType.split('(')[1]?.replace(')', '') || 'Clay Loam' : 'Clay Loam',
    clay: 30.0,
    sand: 40.0,
    silt: 30.0,
    ph: 6.5,
    soc: 15.0,
    source: 'ISRIC SoilGrids v2.0 REST API'
  };

  const initialAddress = user?.location || user?.formattedAddress || 'Registered Farm Location';

  const [activeSoil, setActiveSoil] = useState(initialSoil);
  const [activeAddress, setActiveAddress] = useState(initialAddress);
  const [season, setSeason] = useState('all');
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectError, setDetectError] = useState('');

  // Pretrained ML Model state
  const [mlAnalysis, setMlAnalysis] = useState(null);
  const [isMlLoading, setIsMlLoading] = useState(false);

  const FASTAPI_URL = import.meta.env.VITE_FASTAPI_URL || 'http://localhost:8000';
  const EXPRESS_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  useEffect(() => {
    fetchPretrainedMlPrediction(activeSoil, season);
  }, [activeSoil, season]);

  // Fetch prediction from Local Pretrained Machine Learning Model
  const fetchPretrainedMlPrediction = async (soil, targetSeason) => {
    setIsMlLoading(true);
    try {
      const response = await axios.post(`${FASTAPI_URL}/api/recommend-crop-ml`, {
        ph: Number(soil.ph || 6.5),
        sand: Number(soil.sand || 40),
        silt: Number(soil.silt || 30),
        clay: Number(soil.clay || 30),
        soc: Number(soil.soc || 15),
        season: targetSeason
      });

      if (response.data && response.data.success) {
        setMlAnalysis(response.data.mlAnalysis);
      }
    } catch (err) {
      console.error("Pretrained ML model error:", err);
    } finally {
      setIsMlLoading(false);
    }
  };

  // Handle on-demand re-detection of location & SoilGrids
  const handleRedetectLocation = async () => {
    setIsDetecting(true);
    setDetectError('');
    try {
      const data = await fetchLocationAndSoil(EXPRESS_URL);
      if (data && data.soilDetails) {
        setActiveSoil(data.soilDetails);
        setActiveAddress(data.location.formattedAddress || `${data.latitude.toFixed(4)}°N, ${data.longitude.toFixed(4)}°E`);
      }
    } catch (err) {
      console.error("SoilGrids fetch error:", err);
      setDetectError(err.message || 'Failed to detect location soil details.');
    } finally {
      setIsDetecting(false);
    }
  };

  return (
    <div style={{ maxWidth: '1000px', margin: '30px auto', padding: '20px', fontFamily: "'Inter', sans-serif" }}>
      
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '1.8rem', fontWeight: '800' }}>
            🌾 Smart Crop Recommendation Engine
          </h2>
          <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '0.95rem' }}>
            Powered by <strong>Machine Learning Model</strong> (Local & Offline) + <strong>ISRIC SoilGrids v2.0 REST API</strong>.
          </p>
        </div>
        {onClose && (
          <button 
            onClick={onClose} 
            style={{ 
              padding: '9px 18px', 
              borderRadius: '8px', 
              border: '1px solid #cbd5e1', 
              background: '#ffffff', 
              cursor: 'pointer', 
              fontWeight: '600',
              color: '#334155',
              fontSize: '0.9rem'
            }}
          >
            ← Back to Dashboard
          </button>
        )}
      </div>

      {/* ACTIVE SOILGRIDS PROFILE CARD */}
      <div style={{ background: '#f0fdf4', border: '1px solid #a7f3d0', borderRadius: '14px', padding: '20px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa-solid fa-earth-americas" style={{ color: '#059669', fontSize: '1.1rem' }}></i>
              <span style={{ fontWeight: '800', color: '#065f46', fontSize: '1.05rem' }}>Active SoilGrids Profile</span>
              <span style={{ background: '#10b981', color: 'white', fontSize: '0.72rem', padding: '2px 8px', borderRadius: '6px', fontWeight: '700' }}>ISRIC v2.0 Verified</span>
            </div>
            <div style={{ fontSize: '0.85rem', color: '#047857', marginTop: '4px' }}>
              📍 <strong>Location:</strong> {activeAddress}
            </div>
          </div>

          <button
            onClick={handleRedetectLocation}
            disabled={isDetecting}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              background: '#10b981',
              color: 'white',
              fontWeight: '600',
              fontSize: '0.85rem',
              cursor: isDetecting ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <i className={`fa-solid ${isDetecting ? 'fa-spinner fa-spin' : 'fa-location-crosshairs'}`}></i>
            {isDetecting ? 'Querying SoilGrids API...' : 'Re-Detect GPS Location'}
          </button>
        </div>

        {detectError && (
          <div style={{ background: '#fef2f2', color: '#dc2626', padding: '8px 12px', borderRadius: '6px', fontSize: '0.82rem', marginBottom: '12px', border: '1px solid #fecaca' }}>
            {detectError}
          </div>
        )}

        {/* Metric Badges Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
          <div style={{ background: '#ffffff', padding: '12px 14px', borderRadius: '8px', border: '1px solid #d1fae5' }}>
            <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>Soil Classification (WRB)</div>
            <div style={{ fontSize: '0.98rem', fontWeight: '800', color: '#065f46', marginTop: '2px' }}>{activeSoil.wrbClass || 'Luvisols'}</div>
          </div>
          <div style={{ background: '#ffffff', padding: '12px 14px', borderRadius: '8px', border: '1px solid #d1fae5' }}>
            <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>Soil Texture Class</div>
            <div style={{ fontSize: '0.98rem', fontWeight: '800', color: '#059669', marginTop: '2px', textTransform: 'capitalize' }}>{activeSoil.textureClass || 'Clay Loam'}</div>
          </div>
          <div style={{ background: '#ffffff', padding: '12px 14px', borderRadius: '8px', border: '1px solid #d1fae5' }}>
            <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>Soil pH Level</div>
            <div style={{ fontSize: '0.98rem', fontWeight: '800', color: '#0f172a', marginTop: '2px' }}>
              {activeSoil.ph} <span style={{ fontSize: '0.75rem', color: getPhCategory(activeSoil.ph).color }}>({getPhCategory(activeSoil.ph).text})</span>
            </div>
          </div>
          <div style={{ background: '#ffffff', padding: '12px 14px', borderRadius: '8px', border: '1px solid #d1fae5' }}>
            <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>Particle Ratio (S/S/C)</div>
            <div style={{ fontSize: '0.88rem', fontWeight: '700', color: '#334155', marginTop: '4px' }}>
              <span style={{ color: '#d97706' }}>Sand {activeSoil.sand}%</span> | <span style={{ color: '#0891b2' }}>Silt {activeSoil.silt}%</span> | <span style={{ color: '#b45309' }}>Clay {activeSoil.clay}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* SEASON ADJUSTMENT BAR */}
      <div style={{ background: '#ffffff', padding: '18px 22px', borderRadius: '14px', border: '1px solid #e2e8f0', marginBottom: '24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <i className="fa-solid fa-calendar-days" style={{ color: '#059669', fontSize: '1.1rem' }}></i>
          <div>
            <label style={{ fontWeight: '700', color: '#1e293b', fontSize: '1rem', display: 'block' }}>Adjust Target Planting Season</label>
            <span style={{ fontSize: '0.82rem', color: '#64748b' }}>Recalculates local machine learning crop predictions for your soil profile</span>
          </div>
        </div>

        <select 
          value={season} 
          onChange={(e) => setSeason(e.target.value)}
          style={{ 
            padding: '10px 16px', 
            borderRadius: '8px', 
            border: '1px solid #10b981', 
            background: '#f0fdf4', 
            color: '#065f46', 
            fontWeight: '700',
            fontSize: '0.95rem',
            cursor: 'pointer',
            minWidth: '240px'
          }}
        >
          <option value="all">🌟 All Seasons (Top Ranked Overall)</option>
          <option value="kharif">🌧️ Kharif Season (Monsoon / Summer)</option>
          <option value="rabi">❄️ Rabi Season (Winter / Spring)</option>
          <option value="zaid">☀️ Zaid Season (Summer Dry Crop)</option>
        </select>
      </div>

      {/* PRETRAINED MACHINE LEARNING MODEL CARD */}
      <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '14px', padding: '22px', marginBottom: '28px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.4rem' }}>🌱</span>
            <div>
              <h3 style={{ margin: 0, color: '#065f46', fontSize: '1.2rem', fontWeight: '800' }}>ML Crop Classifier (Offline Model)</h3>
              <span style={{ fontSize: '0.8rem', color: '#047857' }}>100% Local Machine Learning Model running on FastAPI (0 Cloud API calls)</span>
            </div>
          </div>

          <button
            onClick={() => fetchPretrainedMlPrediction(activeSoil, season)}
            disabled={isMlLoading}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              background: '#10b981',
              color: 'white',
              fontWeight: '600',
              fontSize: '0.85rem',
              cursor: isMlLoading ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <i className={`fa-solid ${isMlLoading ? 'fa-spinner fa-spin' : 'fa-microchip'}`}></i>
            {isMlLoading ? 'Running Local ML Model...' : 'Re-Run ML Model'}
          </button>
        </div>

        {isMlLoading ? (
          <div style={{ textAlign: 'center', padding: '24px', color: '#065f46' }}>
            <i className="fa-solid fa-gear fa-spin" style={{ fontSize: '1.8rem', marginBottom: '10px' }}></i>
            <div>Executing Machine Learning matrix for pH ({activeSoil.ph}), Clay ({activeSoil.clay}%), & {season.toUpperCase()} season...</div>
          </div>
        ) : mlAnalysis ? (
          <div>
            <div style={{ background: '#ffffff', padding: '14px 16px', borderRadius: '10px', marginBottom: '16px', border: '1px solid #a7f3d0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: '#047857', fontWeight: '700' }}>🏆 Top ML Model Predicted Crop</div>
                <div style={{ fontSize: '1.3rem', fontWeight: '900', color: '#065f46', marginTop: '2px' }}>
                  {mlAnalysis.topPrediction?.crop}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#047857', marginTop: '2px' }}>
                  Ideal Temp: <strong>{mlAnalysis.topPrediction?.idealTemperature}</strong> | Duration: <strong>{mlAnalysis.topPrediction?.growingDuration}</strong>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ background: '#059669', color: 'white', fontSize: '1.15rem', padding: '6px 14px', borderRadius: '8px', fontWeight: '900' }}>
                  {mlAnalysis.topPrediction?.confidencePercentage}% ML Confidence
                </div>
                <div style={{ fontSize: '0.72rem', color: '#047857', marginTop: '4px', fontWeight: '600' }}>
                  pH Score: {mlAnalysis.topPrediction?.mlFeatures?.phMatchScore}% | Clay Score: {mlAnalysis.topPrediction?.mlFeatures?.clayRetentionScore}%
                </div>
              </div>
            </div>

            {/* Ranked ML Predictions */}
            {mlAnalysis.rankedPredictions && (
              <div>
                <div style={{ fontWeight: '700', color: '#065f46', marginBottom: '10px', fontSize: '0.88rem' }}>📊 Machine Learning Probabilities Distribution:</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                  {mlAnalysis.rankedPredictions.map((item, idx) => (
                    <div key={idx} style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '8px', border: '1px solid #d1fae5' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.9rem' }}>{item.crop}</span>
                        <span style={{ background: item.confidencePercentage >= 85 ? '#059669' : '#10b981', color: 'white', padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                          {item.confidencePercentage}%
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>
                        {item.status} ({item.growingDuration})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div style={{ color: '#065f46', fontSize: '0.88rem' }}>Click "Re-Run ML Model" to trigger local model inference.</div>
        )}
      </div>

    </div>
  );
}
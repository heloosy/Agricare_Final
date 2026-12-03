import React, { useState } from 'react';
import axios from 'axios';

export default function PreCare({ onClose, user }) {
  // Navigation & Feature Selection
  const [selectedFeature, setSelectedFeature] = useState(null); // 'know'
  const [cropInput, setCropInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [planData, setPlanData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Sidebar Chat / Query State
  const [chatMessage, setChatMessage] = useState('');

  // Tracking Completed Stages & Verification Photos
  const [stageProgress, setStageProgress] = useState({});

  // Dynamic API URL for development and production (Render)
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  // Feature switcher helper
  const handleSelectFeature = (feature) => {
    setPlanData(null);
    setSelectedFeature(feature);
  };

  const FASTAPI_URL = import.meta.env.VITE_FASTAPI_URL || 'http://localhost:8000';

  const [adaptiveData, setAdaptiveData] = useState(null);
  const [isAdaptiveLoading, setIsAdaptiveLoading] = useState(false);
  const [cvAnalysisMap, setCvAnalysisMap] = useState({});

  const formatStageParts = (stepItem, idx) => {
    if (!stepItem) return { title: `Stage ${idx + 1}`, action: '' };
    if (typeof stepItem === 'object') {
      return { title: stepItem.stage || `Stage ${idx + 1}`, action: stepItem.action || '' };
    }
    const raw = String(stepItem);
    const colonIdx = raw.indexOf(':');
    if (colonIdx > 0 && colonIdx < 45) {
      return { title: raw.slice(0, colonIdx).trim(), action: raw.slice(colonIdx + 1).trim() };
    }
    return { title: `Stage ${idx + 1}`, action: raw };
  };

  const dispatchPreCareStageSms = async ({
    crop,
    completedStage,
    nextStage,
    nextAction,
    weatherForecast,
  }) => {
    if (!user?.phone) return;
    const wf = weatherForecast || adaptiveData?.weatherForecast;
    const weatherSummary = wf
      ? `${wf.maxTemp}C max, ${wf.totalRain7DaysMm}mm 7d rain (${wf.rainAlert ? 'Heavy rain alert' : wf.maxTemp > 34 ? 'Heatwave alert' : 'Normal'})`
      : undefined;
    try {
      await axios.post(`${FASTAPI_URL}/api/ivr/stage-sms`, {
        phone: user.phone,
        crop: crop || planData?.crop || cropInput || 'Rice',
        category: 'weather_precare',
        completed_stage: completedStage,
        next_stage: nextStage,
        next_action: nextAction,
        weather_summary: weatherSummary,
        lat: user?.latitude || 12.9716,
        lon: user?.longitude || 77.5946,
      });
      window.dispatchEvent(new CustomEvent('agricare:ivr-refresh'));
    } catch (e) {
      console.warn('Stage SMS dispatch notice:', e);
    }
  };

  // Fetch crop plan on "Validate My Crop"
  const handleFetchPlan = async (cropName) => {
    const cropToFetch = cropName || cropInput;
    if (!cropToFetch) return;

    setLoading(true);
    setErrorMsg('');
    setPlanData(null);
    setStageProgress({});
    setAdaptiveData(null);
    setCvAnalysisMap({});

    try {
      const response = await axios.post(`${API_URL}/api/precare/validate-crop`, {
        crop: cropToFetch
      });

      if (response.data && response.data.success) {
        setPlanData(response.data.plan);
        fetchAdaptivePlan(cropToFetch, 75.0, response.data.plan);
      } else {
        setErrorMsg('Failed to load crop plan.');
      }
    } catch (err) {
      console.error('API Error:', err);
      setErrorMsg('Could not connect to backend server. Ensure server is running.');
    } finally {
      setLoading(false);
    }
  };

  // Fetch real-time weather & adaptive cultivation adjustments
  const fetchAdaptivePlan = async (cropName, canopy = 75.0, initialPlan = null) => {
    setIsAdaptiveLoading(true);
    try {
      const resp = await axios.post(`${FASTAPI_URL}/api/precare/adaptive-plan`, {
        crop: cropName,
        lat: user?.latitude || 12.9716,
        lon: user?.longitude || 77.5946,
        canopyCoverage: canopy,
        phone: user?.phone || undefined
      });
      if (resp.data && resp.data.success) {
        setAdaptiveData(resp.data);
        if (resp.data?.ivr_notification?.dispatched) {
          window.dispatchEvent(new CustomEvent('agricare:ivr-refresh'));
        }
        if (initialPlan?.steps?.length) {
          const first = formatStageParts(initialPlan.steps[0], 0);
          dispatchPreCareStageSms({
            crop: initialPlan.crop || cropName,
            completedStage: `Plan started for ${initialPlan.crop || cropName}`,
            nextStage: first.title,
            nextAction: first.action,
            weatherForecast: resp.data.weatherForecast,
          });
        }
      }
    } catch (e) {
      console.error("Adaptive plan error:", e);
    } finally {
      setIsAdaptiveLoading(false);
    }
  };

  const handleMarkStageDone = async (stageIndex) => {
    const steps = planData?.steps || [];
    const done = formatStageParts(steps[stageIndex], stageIndex);
    const hasNext = stageIndex + 1 < steps.length;
    const nxt = hasNext
      ? formatStageParts(steps[stageIndex + 1], stageIndex + 1)
      : { title: 'Pre-Care Complete', action: 'Proceed to Harvest & Post-Harvest inspection.' };

    setStageProgress((prev) => ({
      ...prev,
      [stageIndex]: {
        ...(prev[stageIndex] || {}),
        completed: true,
        completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    }));

    await dispatchPreCareStageSms({
      crop: planData?.crop || cropInput || 'Rice',
      completedStage: done.title,
      nextStage: nxt.title,
      nextAction: nxt.action,
    });
  };

  // Stage image upload handler with Computer Vision ML inspection
  const handleStageImageUpload = async (stageIndex, event) => {
    const file = event.target.files[0];
    if (!file) return;

    const imageUrl = URL.createObjectURL(file);
    setStageProgress((prev) => ({
      ...prev,
      [stageIndex]: {
        completed: true,
        image: imageUrl,
        completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    }));

    // Send to Computer Vision model on FastAPI
    const formData = new FormData();
    formData.append('image', file);
    formData.append('crop', cropInput || 'Rice');
    formData.append('stageIndex', stageIndex);
    if (user?.phone) {
      formData.append('phone', user.phone);
    }

    try {
      const cvResp = await axios.post(`${FASTAPI_URL}/api/precare/analyze-stage-image`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (cvResp.data && cvResp.data.success) {
        setCvAnalysisMap((prev) => ({
          ...prev,
          [stageIndex]: cvResp.data.cvAnalysis
        }));
        if (cvResp.data?.ivr_notification?.dispatched) {
          window.dispatchEvent(new CustomEvent('agricare:ivr-refresh'));
        }
        // Trigger weather & CV adaptive plan update
        fetchAdaptivePlan(cropInput || 'Rice', cvResp.data.cvAnalysis.canopyCoveragePercentage);
      }
    } catch (err) {
      console.error("CV image analysis error:", err);
    }

    const steps = planData?.steps || [];
    const done = formatStageParts(steps[stageIndex], stageIndex);
    const hasNext = stageIndex + 1 < steps.length;
    const nxt = hasNext
      ? formatStageParts(steps[stageIndex + 1], stageIndex + 1)
      : { title: 'Pre-Care Complete', action: 'Ready for Harvest & Post-Harvest grading.' };
    dispatchPreCareStageSms({
      crop: planData?.crop || cropInput || 'Rice',
      completedStage: `${done.title} (Photo verified)`,
      nextStage: nxt.title,
      nextAction: nxt.action,
    });
  };

  return (
    <div style={styles.appWrapper}>
      {/* LEFT SIDEBAR */}
      <aside style={styles.sidebar}>
        <div style={styles.robotAvatarContainer}>
          <div style={styles.avatarBorder}>
            <span style={{ fontSize: '32px' }}>🤖</span>
          </div>
          <h3 style={styles.aiName}>AgriCare Expert AI</h3>
          <div style={styles.langPills}>
            <span style={{ ...styles.langBadge, backgroundColor: '#20c997' }}>EN</span>
            <span style={{ ...styles.langBadge, backgroundColor: '#e9ecef', color: '#6c757d' }}>TH</span>
          </div>
        </div>

        <div style={styles.promptBubble}>
          Select a crop to see your plan, or ask me any farming question.
        </div>

        {/* Chat Input Box */}
        <div style={styles.chatBoxRow}>
          <input
            type="text"
            placeholder="Ask a question..."
            value={chatMessage}
            onChange={(e) => setChatMessage(e.target.value)}
            style={styles.chatInput}
          />
          <button style={styles.sendBtn}>
            <span>➔</span>
          </button>
        </div>

        {/* Quick Tag Chips */}
        <div style={styles.chipRow}>
          <button 
            style={styles.chipRed}
            onClick={() => { window.location.href = '/disease'; }}
          >
            👾 Disease Expert
          </button>
          <button style={styles.chipLight}>Fertilizer tips</button>
          <button style={styles.chipLight}>Next task</button>
          <button style={styles.chipLight}>Soil health</button>
        </div>

        {/* Speak Button */}
        <button style={styles.speakBtn}>
          🎤 Speak to AI
        </button>

        <hr style={styles.divider} />

        {/* History Section */}
        <div style={styles.historySection}>
          <h4 style={styles.historyTitle}>⏱ Your Farming History</h4>
          <p style={styles.historyText}>No history found. Start your first plan!</p>
        </div>
      </aside>

      {/* MAIN DASHBOARD AREA */}
      <main style={styles.mainContent}>
        {/* Top Header */}
        <header style={styles.dashboardHeader}>
          <div>
            <h1 style={styles.dashTitle}>Farming Dashboard</h1>
            <p style={styles.dashSubtitle}>Your AI-powered roadmap to success.</p>
          </div>
          {(selectedFeature || planData) && (
            <button style={styles.closeBtn} onClick={() => handleSelectFeature(null)}>
              ✕
            </button>
          )}
        </header>

        {/* VIEW 1: Initial Options Grid */}
        {!selectedFeature && !planData && (
          <div style={styles.centralView}>
            <h2 style={styles.mainQuestion}>How would you like to start?</h2>
            <p style={styles.mainDesc}>Choose an option to let AI assist your farming journey.</p>

            <div style={styles.cardsGrid}>
              {/* Option A */}
              <div style={styles.optionCard} onClick={() => handleSelectFeature('know')}>
                <div style={{ ...styles.iconCircle, backgroundColor: '#eef2ff', color: '#3b82f6' }}>
                  🌱
                </div>
                <h3 style={styles.optionTitle}>I already know what I want to plant</h3>
                <p style={styles.optionDesc}>
                  Validate your crop choice against your land conditions and get a specialized care plan.
                </p>
                <div style={{ ...styles.optionLink, color: '#10b981' }}>Option A →</div>
              </div>

              {/* Option B: Redirect */}
              <div 
                style={styles.optionCard} 
                onClick={() => { window.location.href = '/recommendation'; }}
              >
                <div style={{ ...styles.iconCircle, backgroundColor: '#ecfdf5', color: '#10b981' }}>
                  🗺️
                </div>
                <h3 style={styles.optionTitle}>Recommend the best crop for my land</h3>
                <p style={styles.optionDesc}>
                  Let AI analyze your soil, weather, and terrain to find the most profitable and suitable.
                </p>
                <div style={{ ...styles.optionLink, color: '#10b981' }}>Option B →</div>
              </div>

              {/* Option C: Redirect */}
              <div 
                style={styles.optionCard} 
                onClick={() => { window.location.href = '/disease'; }}
              >
                <div style={{ ...styles.iconCircle, backgroundColor: '#fef2f2', color: '#ef4444' }}>
                  🦠
                </div>
                <h3 style={styles.optionTitle}>Plant Disease Prediction</h3>
                <p style={styles.optionDesc}>
                  Scan your crops for diseases and receive immediate expert treatment solutions.
                </p>
                <div style={{ ...styles.optionLink, color: '#10b981' }}>Option C →</div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: Crop Input View (Option A) */}
        {selectedFeature === 'know' && !planData && (
          <div style={styles.centralView}>
            <div style={{ ...styles.iconCircleLarge, backgroundColor: '#ecfdf5', color: '#10b981' }}>
              🌿
            </div>
            <h2 style={styles.mainQuestion}>What crop are you planning to plant?</h2>
            <p style={styles.mainDesc}>Select or choose your crop to validate its suitability for your location.</p>

            <div style={styles.inputFormBox}>
              <select
                value={cropInput}
                onChange={(e) => setCropInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '2px solid #10b981',
                  fontSize: '1rem',
                  backgroundColor: '#fff',
                  cursor: 'pointer',
                  marginBottom: '14px',
                  fontWeight: '500',
                  color: '#1e293b'
                }}
              >
                <option value="" disabled>-- Select Crop to Validate --</option>
                <option value="Rice">Rice (Paddy)</option>
                <option value="Wheat">Wheat</option>
                <option value="Sugarcane">Sugarcane</option>
                <option value="Corn">Corn (Maize)</option>
                <option value="Cotton">Cotton</option>
                <option value="Pulses">Pulses / Legumes</option>
                <option value="Groundnut">Groundnut (Peanut)</option>
                <option value="Millets">Millets (Ragi/Jowar)</option>
                <option value="Potato">Potato</option>
                <option value="Vegetables">Vegetables</option>
              </select>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '18px' }}>
                {['Rice', 'Wheat', 'Sugarcane', 'Corn'].map((cropName) => (
                  <button
                    key={cropName}
                    type="button"
                    onClick={() => { setCropInput(cropName); handleFetchPlan(cropName); }}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '20px',
                      border: cropInput === cropName ? '2px solid #10b981' : '1px solid #cbd5e1',
                      background: cropInput === cropName ? '#ecfdf5' : '#f8fafc',
                      color: cropInput === cropName ? '#047857' : '#475569',
                      fontWeight: '600',
                      fontSize: '0.88rem',
                      cursor: 'pointer',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                    }}
                  >
                    🌱 {cropName}
                  </button>
                ))}
              </div>

              <button
                style={{
                  ...styles.validateBtn,
                  backgroundColor: cropInput.trim() ? '#10b981' : '#cbd5e1'
                }}
                onClick={() => handleFetchPlan()}
                disabled={loading || !cropInput.trim()}
              >
                {loading ? 'Validating...' : 'Validate My Crop ✨'}
              </button>
            </div>

            {errorMsg && <div style={styles.errorBox}>{errorMsg}</div>}
          </div>
        )}

        {/* VIEW 3: Cultivation Plan & Stage Verification */}
        {selectedFeature === 'know' && planData && (
          <div style={styles.planResultsContainer}>
            <button style={styles.backLinkBtn} onClick={() => setPlanData(null)}>
              ← Back to Crop Input
            </button>

            <h2 style={styles.planHeaderTitle}>📋 Cultivation Plan: {planData.crop}</h2>

            <div style={styles.summaryGrid}>
              <div><strong>🌱 Soil:</strong> {planData.soilSuitability}</div>
              <div><strong>💧 Water:</strong> {planData.waterRequirement}</div>
              <div><strong>⏱️ Duration:</strong> {planData.harvestDuration}</div>
              <div><strong>🧪 NPK Dosage:</strong> {planData.npkFertilizer}</div>
            </div>

            {/* ADAPTIVE WEATHER & CROP MANAGEMENT ALERT */}
            <div style={{ background: '#f0fdf4', border: '1px solid #a7f3d0', borderRadius: '12px', padding: '16px 20px', marginBottom: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '1.3rem' }}>🌤️</span>
                  <h4 style={{ margin: 0, color: '#065f46', fontSize: '1.05rem', fontWeight: '800' }}>
                    Live Weather & Adaptive Plan Adjustment
                  </h4>
                </div>
                {adaptiveData?.weatherForecast && (
                  <div style={{ background: '#ffffff', padding: '4px 10px', borderRadius: '6px', fontSize: '0.8rem', color: '#047857', fontWeight: '700', border: '1px solid #d1fae5' }}>
                    🌡️ Max {adaptiveData.weatherForecast.maxTemp}°C | 🌧️ 7-Day Rain {adaptiveData.weatherForecast.totalRain7DaysMm}mm
                  </div>
                )}
              </div>

              {isAdaptiveLoading ? (
                <div style={{ fontSize: '0.85rem', color: '#047857' }}>
                  <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '6px' }}></i> Fetching live weather & updating adaptive plan...
                </div>
              ) : adaptiveData?.adaptiveAdjustments ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {adaptiveData.adaptiveAdjustments.map((adj, idx) => (
                    <div key={idx} style={{ fontSize: '0.88rem', color: '#065f46', lineHeight: '1.4' }}>
                      • {adj}
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '0.85rem', color: '#047857' }}>
                  Live weather monitoring active for your farm coordinates.
                </div>
              )}
            </div>

            <h3 style={styles.sectionSubTitle}>Stages & Progress Tracking</h3>

            <div style={styles.stagesList}>
              {planData.steps && planData.steps.map((stepItem, idx) => {
                const isObj = typeof stepItem === 'object' && stepItem !== null;
                const title = isObj ? stepItem.stage : `Stage ${idx + 1}`;
                const text = isObj ? stepItem.action : String(stepItem);

                const isCompleted = stageProgress[idx]?.completed;
                const uploadedImg = stageProgress[idx]?.image;
                const cvInfo = cvAnalysisMap[idx];

                return (
                  <div
                    key={idx}
                    style={{
                      ...styles.stageCard,
                      borderLeft: isCompleted ? '6px solid #10b981' : '6px solid #f59e0b',
                      backgroundColor: isCompleted ? '#f0fdf4' : '#ffffff'
                    }}
                  >
                    <div style={styles.stageCardHeader}>
                      <h4 style={styles.stageName}>{title}</h4>
                      <span style={{
                        ...styles.statusChip,
                        backgroundColor: isCompleted ? '#10b981' : '#f59e0b'
                      }}>
                        {isCompleted ? '✓ Completed' : 'In Progress'}
                      </span>
                    </div>

                    <p style={styles.stageText}>{text}</p>

                    {/* Computer Vision Inspection Results */}
                    {cvInfo && (
                      <div style={{ background: '#ffffff', padding: '10px 14px', borderRadius: '8px', border: '1px solid #a7f3d0', marginBottom: '12px' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: '800', color: '#065f46', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>🔍 Computer Vision ML Stage Inspection</span>
                          <span style={{ background: '#10b981', color: 'white', fontSize: '0.68rem', padding: '1px 6px', borderRadius: '4px' }}>CV Verified</span>
                        </div>
                        <div style={{ fontSize: '0.82rem', color: '#047857', display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '4px' }}>
                          <span>🌿 Canopy Coverage: <strong>{cvInfo.canopyCoveragePercentage}%</strong></span>
                          <span>🩺 Health Score: <strong>{cvInfo.leafHealthScore}/100</strong></span>
                          <span>💧 Visual Moisture: <strong>{cvInfo.soilMoistureVisual}</strong></span>
                        </div>
                      </div>
                    )}

                    <div style={styles.uploadBox}>
                      {!isCompleted ? (
                        <div style={styles.uploadFlex}>
                          <span style={styles.uploadNotice}>
                            📸 <strong>Action Required:</strong> Upload a photo of your field or mark this stage done to get your next-step &amp; weather SMS.
                          </span>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => handleMarkStageDone(idx)}
                              style={{ ...styles.uploadLabelBtn, backgroundColor: '#111111', border: 'none' }}
                            >
                              Mark Done (SMS)
                            </button>
                            <label style={styles.uploadLabelBtn}>
                              Upload Photo
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleStageImageUpload(idx, e)}
                                style={{ display: 'none' }}
                              />
                            </label>
                          </div>
                        </div>
                      ) : (
                        <div style={styles.completedFlex}>
                          <span style={styles.completedSuccessMsg}>
                            ✅ Stage completed at {stageProgress[idx]?.completedAt}
                          </span>
                          {uploadedImg && (
                            <img
                              src={uploadedImg}
                              alt="Stage Verification"
                              style={styles.verificationImg}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

const styles = {
  appWrapper: {
    display: 'flex',
    minHeight: '100vh',
    backgroundColor: '#f4f6f8',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    color: '#1e293b'
  },
  sidebar: {
    width: '280px',
    backgroundColor: '#ffffff',
    borderRight: '1px solid #e2e8f0',
    padding: '24px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px'
  },
  robotAvatarContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '6px'
  },
  avatarBorder: {
    width: '70px',
    height: '70px',
    borderRadius: '50%',
    border: '2px solid #10b981',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f0fdf4'
  },
  aiName: {
    fontSize: '16px',
    fontWeight: '700',
    margin: 0,
    color: '#0f172a'
  },
  langPills: {
    display: 'flex',
    gap: '4px'
  },
  langBadge: {
    fontSize: '11px',
    fontWeight: 'bold',
    color: '#ffffff',
    padding: '2px 8px',
    borderRadius: '10px'
  },
  promptBubble: {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '12px',
    padding: '12px 14px',
    fontSize: '13px',
    color: '#475569',
    lineHeight: '1.4',
    boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
  },
  chatBoxRow: {
    display: 'flex',
    gap: '8px'
  },
  chatInput: {
    flex: 1,
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc',
    fontSize: '14px',
    outline: 'none'
  },
  sendBtn: {
    backgroundColor: '#10b981',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0 12px',
    cursor: 'pointer',
    fontSize: '14px'
  },
  chipRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px'
  },
  chipRed: {
    backgroundColor: '#fef2f2',
    color: '#ef4444',
    border: '1px solid #fecaca',
    borderRadius: '12px',
    padding: '4px 10px',
    fontSize: '11px',
    fontWeight: '600',
    cursor: 'pointer'
  },
  chipLight: {
    backgroundColor: '#f1f5f9',
    color: '#475569',
    border: 'none',
    borderRadius: '12px',
    padding: '4px 10px',
    fontSize: '11px',
    cursor: 'pointer'
  },
  speakBtn: {
    width: '100%',
    padding: '12px',
    backgroundColor: '#10b981',
    color: '#ffffff',
    border: 'none',
    borderRadius: '10px',
    fontWeight: '600',
    fontSize: '14px',
    cursor: 'pointer',
    textAlign: 'center'
  },
  divider: {
    border: 'none',
    borderTop: '1px solid #f1f5f9',
    margin: '8px 0'
  },
  historySection: {
    marginTop: 'auto'
  },
  historyTitle: {
    fontSize: '13px',
    fontWeight: '600',
    color: '#334155',
    margin: '0 0 6px 0'
  },
  historyText: {
    fontSize: '12px',
    color: '#94a3b8',
    margin: 0
  },
  mainContent: {
    flex: 1,
    padding: '40px 60px',
    display: 'flex',
    flexDirection: 'column'
  },
  dashboardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '32px'
  },
  dashTitle: {
    fontSize: '28px',
    fontWeight: '800',
    color: '#0f172a',
    margin: '0 0 4px 0'
  },
  dashSubtitle: {
    fontSize: '14px',
    color: '#64748b',
    margin: 0
  },
  closeBtn: {
    backgroundColor: 'transparent',
    border: 'none',
    fontSize: '18px',
    color: '#94a3b8',
    cursor: 'pointer'
  },
  centralView: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    marginTop: '10px'
  },
  mainQuestion: {
    fontSize: '28px',
    fontWeight: '800',
    color: '#0f172a',
    margin: '0 0 8px 0'
  },
  mainDesc: {
    fontSize: '14px',
    color: '#64748b',
    marginBottom: '32px'
  },
  cardsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '24px',
    maxWidth: '960px',
    width: '100%'
  },
  optionCard: {
    backgroundColor: '#ffffff',
    borderRadius: '16px',
    padding: '32px 24px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    boxShadow: '0 4px 12px rgba(0,0,0,0.03)',
    cursor: 'pointer'
  },
  iconCircle: {
    width: '56px',
    height: '56px',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '24px',
    marginBottom: '20px'
  },
  iconCircleLarge: {
    width: '64px',
    height: '64px',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '28px',
    marginBottom: '20px'
  },
  optionTitle: {
    fontSize: '16px',
    fontWeight: '700',
    color: '#0f172a',
    margin: '0 0 12px 0',
    lineHeight: '1.3'
  },
  optionDesc: {
    fontSize: '13px',
    color: '#64748b',
    lineHeight: '1.5',
    marginBottom: '24px'
  },
  optionLink: {
    marginTop: 'auto',
    fontSize: '14px',
    fontWeight: '600'
  },
  inputFormBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    maxWidth: '480px',
    width: '100%'
  },
  cropSearchInput: {
    width: '100%',
    padding: '16px 20px',
    borderRadius: '30px',
    border: '1px solid #e2e8f0',
    backgroundColor: '#ffffff',
    fontSize: '15px',
    outline: 'none',
    boxSizing: 'border-box'
  },
  validateBtn: {
    width: '100%',
    padding: '16px',
    borderRadius: '12px',
    border: 'none',
    color: '#ffffff',
    fontSize: '15px',
    fontWeight: '700',
    cursor: 'pointer',
    boxSizing: 'border-box',
    transition: 'background-color 0.2s ease'
  },
  errorBox: {
    marginTop: '16px',
    color: '#ef4444',
    fontSize: '14px'
  },
  planResultsContainer: {
    maxWidth: '800px',
    width: '100%',
    margin: '0 auto'
  },
  backLinkBtn: {
    backgroundColor: 'transparent',
    border: 'none',
    color: '#10b981',
    fontWeight: '600',
    cursor: 'pointer',
    marginBottom: '16px',
    padding: 0
  },
  planHeaderTitle: {
    fontSize: '22px',
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: '16px'
  },
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '12px',
    backgroundColor: '#ffffff',
    padding: '20px',
    borderRadius: '12px',
    marginBottom: '24px'
  },
  sectionSubTitle: {
    fontSize: '18px',
    fontWeight: '700',
    marginBottom: '16px'
  },
  stagesList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px'
  },
  stageCard: {
    padding: '20px',
    borderRadius: '12px'
  },
  stageCardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '8px'
  },
  stageName: {
    fontSize: '16px',
    fontWeight: '700',
    margin: 0,
    color: '#0f172a'
  },
  statusChip: {
    color: '#ffffff',
    fontSize: '12px',
    fontWeight: '700',
    padding: '4px 10px',
    borderRadius: '12px'
  },
  stageText: {
    fontSize: '14px',
    color: '#475569',
    lineHeight: '1.5',
    marginBottom: '16px'
  },
  uploadBox: {
    borderTop: '1px dashed #cbd5e1',
    paddingTop: '12px'
  },
  uploadFlex: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  uploadNotice: {
    fontSize: '13px',
    color: '#d97706'
  },
  uploadLabelBtn: {
    backgroundColor: '#10b981',
    color: '#ffffff',
    padding: '8px 16px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer'
  },
  completedFlex: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px'
  },
  completedSuccessMsg: {
    fontSize: '13px',
    color: '#10b981',
    fontWeight: '600'
  },
  verificationImg: {
    width: '80px',
    height: '60px',
    objectFit: 'cover',
    borderRadius: '6px',
    border: '2px solid #10b981'
  }
};
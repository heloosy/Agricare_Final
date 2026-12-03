import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { API_URL } from './apiConfig';

export default function DiseaseDetection({ onClose, user }) {
  const [activeTab, setActiveTab] = useState('esp32'); // Default to 'esp32'
  const [previewUrl, setPreviewUrl] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // ESP32-CAM States
  const [cameraIp, setCameraIp] = useState(() => localStorage.getItem('agricare_esp32_ip') || '192.168.137.113');
  const [esp32Status, setEsp32Status] = useState(null);
  const [isCheckingEsp32, setIsCheckingEsp32] = useState(false);
  const [streamMode, setStreamMode] = useState('stream'); // 'stream' = 20 FPS MJPEG, 'snapshot' = fast polling
  const [streamKey, setStreamKey] = useState(Date.now());
  const [isConfiguringRes, setIsConfiguringRes] = useState(false);
  const [liveFeedSrc, setLiveFeedSrc] = useState('');
  const [isLiveStreaming, setIsLiveStreaming] = useState(true);
  const [fpsCounter, setFpsCounter] = useState(0);

  const frameTimerRef = useRef(null);
  const lastFrameTimeRef = useRef(Date.now());

  // Auto-connect to active camera on initial load
  useEffect(() => {
    handleAutoDiscover();
  }, []);

  // Configure SVGA (800x600) on ESP32-CAM
  const configureSvgaResolution = async () => {
    if (!cameraIp) return;
    setIsConfiguringRes(true);
    try {
      await axios.post(`${API_URL}/api/esp32/set-resolution?camera_ip=${cameraIp}&resolution=svga`);
    } catch (err) {
      console.warn("Could not set resolution:", err);
    } finally {
      setIsConfiguringRes(false);
    }
  };

  // Persist camera IP
  const handleIpChange = (e) => {
    const val = e.target.value.trim();
    setCameraIp(val);
    localStorage.setItem('agricare_esp32_ip', val);
  };

  // Test ESP32-CAM Connection
  const handleCheckConnection = async () => {
    if (!cameraIp) return;
    setIsCheckingEsp32(true);
    try {
      const res = await axios.get(`${API_URL}/api/esp32/status?camera_ip=${cameraIp}`);
      setEsp32Status(res.data);
      const targetIp = res.data?.ip || cameraIp;
      if (res.data?.redirected && res.data?.ip) {
        setCameraIp(res.data.ip);
        localStorage.setItem('agricare_esp32_ip', res.data.ip);
      }
      if (res.data?.online) {
        await configureSvgaResolution();
        setStreamKey(Date.now());
      }
      triggerNextFrame();
    } catch (err) {
      setEsp32Status(prev => {
        if (prev?.online) return prev;
        return {
          online: false,
          message: 'Unable to reach ESP32-CAM. Check IP address and Wi-Fi connection.'
        };
      });
    } finally {
      setIsCheckingEsp32(false);
    }
  };

  // Auto-Detect camera on local Wi-Fi / hotspot
  const handleAutoDiscover = async () => {
    setIsCheckingEsp32(true);
    try {
      const res = await axios.get(`${API_URL}/api/esp32/discover`);
      if (res.data?.success && res.data?.best_ip) {
        const foundIp = res.data.best_ip;
        setCameraIp(foundIp);
        localStorage.setItem('agricare_esp32_ip', foundIp);
        const st = await axios.get(`${API_URL}/api/esp32/status?camera_ip=${foundIp}`);
        setEsp32Status(st.data);
        if (st.data?.online) {
          await axios.post(`${API_URL}/api/esp32/set-resolution?camera_ip=${foundIp}&resolution=svga`);
          setStreamKey(Date.now());
        }
        triggerNextFrame();
      } else {
        setEsp32Status({
          online: false,
          message: 'No ESP32-CAM detected. Verify Wi-Fi and power.'
        });
      }
    } catch (e) {
      console.warn('Auto-discover error:', e);
    } finally {
      setIsCheckingEsp32(false);
    }
  };

  // Trigger next viewfinder frame
  const triggerNextFrame = () => {
    if (!cameraIp || previewUrl) return;
    setLiveFeedSrc(`${API_URL}/api/esp32/snapshot?camera_ip=${cameraIp}&_t=${Date.now()}`);
  };

  // Automatic Live Video Viewfinder Loop
  useEffect(() => {
    if (activeTab === 'esp32' && !previewUrl && cameraIp && isLiveStreaming) {
      triggerNextFrame();
    }
    return () => {
      if (frameTimerRef.current) clearTimeout(frameTimerRef.current);
    };
  }, [activeTab, previewUrl, cameraIp, isLiveStreaming]);

  // Handle successful image render -> schedule next frame to create live video
  const handleImageLoaded = () => {
    const now = Date.now();
    const delta = now - lastFrameTimeRef.current;
    lastFrameTimeRef.current = now;
    if (delta > 0) {
      setFpsCounter(Math.min(25, Math.round(1000 / delta)));
    }

    // Since the video frame rendered successfully, the camera IS ONLINE!
    setEsp32Status(prev => {
      if (!prev || !prev.online) {
        return {
          online: true,
          ip: cameraIp,
          latency_ms: Math.round(delta),
          message: 'ESP32-CAM is online and streaming live.'
        };
      }
      return prev;
    });

    if (activeTab === 'esp32' && !previewUrl && isLiveStreaming) {
      // Fast refresh for fluid live video
      frameTimerRef.current = setTimeout(() => {
        triggerNextFrame();
      }, 50);
    }
  };

  const handleImageError = () => {
    // Retry on frame drop
    if (activeTab === 'esp32' && !previewUrl && isLiveStreaming) {
      frameTimerRef.current = setTimeout(() => {
        triggerNextFrame();
      }, 600);
    }
  };

  // Handle Local File Upload
  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setSelectedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      analyzeImage(file);
    }
  };

  const analyzeImage = async (fileToAnalyze) => {
    const file = fileToAnalyze || selectedFile;
    if (!file) return;

    setLoading(true);
    setErrorMsg('');
    setResult(null);

    const formData = new FormData();
    formData.append('image', file);
    if (user?.phone) {
      formData.append('phone', user.phone);
    }

    try {
      const response = await axios.post(`${API_URL}/api/disease-detection`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(response.data);
      if (response.data?.ivr_notification?.dispatched) {
        window.dispatchEvent(new CustomEvent('agricare:ivr-refresh'));
      }
    } catch (err) {
      console.error('Inference error:', err);
      setErrorMsg(
        err.response?.data?.detail || "We couldn't connect to the AI expert. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  // Trigger Snapshot Shutter: Captures the live frame and diagnoses paddy disease
  const handleEsp32Capture = async () => {
    if (!cameraIp) {
      setErrorMsg('Please enter your ESP32-CAM IP address first.');
      return;
    }

    // 1. Immediately pause stream to disconnect port 81 socket & release ESP32 frame buffer
    setIsLiveStreaming(false);
    setLoading(true);
    setErrorMsg('');
    setResult(null);

    // 2. Allow 200ms for hardware buffer cleanup
    await new Promise(resolve => setTimeout(resolve, 200));

    try {
      const response = await axios.post(
        `${API_URL}/api/esp32/capture-and-analyze`,
        {
          camera_ip: cameraIp,
          task: 'disease',
          crop: 'Rice',
          phone: user?.phone || undefined
        },
        { timeout: 7000 } // 7-second hard safety timeout
      );

      if (response.data.success) {
        if (response.data.camera_ip && response.data.camera_ip !== cameraIp) {
          setCameraIp(response.data.camera_ip);
          localStorage.setItem('agricare_esp32_ip', response.data.camera_ip);
        }
        setPreviewUrl(response.data.captured_image);
        setResult(response.data.disease_analysis);
        if (response.data?.ivr_notification?.dispatched) {
          window.dispatchEvent(new CustomEvent('agricare:ivr-refresh'));
        }
      } else {
        setErrorMsg('Failed to process ESP32 snapshot.');
        setIsLiveStreaming(true);
        setStreamKey(Date.now());
      }
    } catch (err) {
      console.error('ESP32 capture error:', err);
      const detail = err.code === 'ECONNABORTED'
        ? 'Camera response timed out. Verify your PC Mobile Hotspot ("LOQ") is turned on and camera has power.'
        : err.response?.data?.detail || 'Could not capture image from ESP32-CAM. Check camera connection.';
      setErrorMsg(detail);
      setIsLiveStreaming(true);
      setStreamKey(Date.now());
    } finally {
      setLoading(false);
    }
  };

  // Fetch Latest Autonomous Scan from ESP32 push button
  const handleFetchLatestPush = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await axios.get(`${API_URL}/api/esp32/latest-scan`);
      if (res.data && res.data.thumbnail_base64 && res.data.disease) {
        setPreviewUrl(res.data.thumbnail_base64);
        setResult(res.data.disease);
      } else {
        setErrorMsg('No recent autonomous scan found from ESP32-CAM.');
      }
    } catch (err) {
      setErrorMsg('Failed to fetch latest scan.');
    } finally {
      setLoading(false);
    }
  };

  // Reset / Return to live video
  const handleReset = () => {
    if (frameTimerRef.current) clearTimeout(frameTimerRef.current);
    setSelectedFile(null);
    setPreviewUrl(null);
    setResult(null);
    setErrorMsg('');
    setIsLiveStreaming(true);
    setStreamKey(Date.now());
    triggerNextFrame();
  };

  return (
    <div style={styles.centralView}>
      <div style={styles.iconBadge}>
        <i className="fa-solid fa-leaf" style={{ color: '#1b4332', fontSize: '22px' }}></i>
      </div>
      <h2 style={styles.mainQuestion}>Paddy Disease Diagnostics</h2>
      <p style={styles.mainDesc}>
        Leaf inspection for <strong>Paddy (Rice / Oryza sativa)</strong> crops. Connect an ESP32-CAM or upload a leaf photograph.
      </p>

      {/* Mode Switch Tabs */}
      {!previewUrl && (
        <div style={styles.tabContainer}>
          <button
            style={activeTab === 'esp32' ? styles.tabActive : styles.tabInactive}
            onClick={() => { setActiveTab('esp32'); setIsLiveStreaming(true); }}
          >
            ESP32-CAM Feed
          </button>
          <button
            style={activeTab === 'upload' ? styles.tabActive : styles.tabInactive}
            onClick={() => setActiveTab('upload')}
          >
            Upload / Camera Photo
          </button>
        </div>
      )}

      {/* VIEWPORT AREA */}
      {!previewUrl ? (
        activeTab === 'esp32' ? (
          // ==========================================
          // 1. ESP32-CAM LIVE VIDEO VIEWFINDER
          // ==========================================
          <div style={styles.esp32Container}>
            {/* Camera IP Input Bar */}
            <div style={styles.ipRow}>
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: '700', color: '#1e293b' }}>Camera IP:</span>
                <input
                  type="text"
                  value={cameraIp}
                  onChange={handleIpChange}
                  placeholder="e.g. 192.168.137.122"
                  style={styles.ipInput}
                />
              </div>
              <button
                onClick={handleCheckConnection}
                disabled={isCheckingEsp32}
                style={styles.checkBtn}
              >
                {isCheckingEsp32 ? 'Connecting...' : 'Test Connection'}
              </button>
              <button
                onClick={handleAutoDiscover}
                disabled={isCheckingEsp32}
                style={{ ...styles.checkBtn, backgroundColor: '#1b4332', color: '#ffffff', borderColor: '#1b4332' }}
                title="Automatically scans Wi-Fi hotspot to find camera IP"
              >
                Auto-Detect
              </button>
            </div>

            {/* Stream Mode & SVGA (800x600) Configuration Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  onClick={() => { setStreamMode('stream'); setStreamKey(Date.now()); }}
                  style={{
                    backgroundColor: streamMode === 'stream' ? '#16a34a' : '#f1f5f9',
                    color: streamMode === 'stream' ? '#ffffff' : '#475569',
                    border: 'none',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  ⚡ High-FPS Stream (20 FPS)
                </button>
                <button
                  onClick={() => { setStreamMode('snapshot'); }}
                  style={{
                    backgroundColor: streamMode === 'snapshot' ? '#16a34a' : '#f1f5f9',
                    color: streamMode === 'snapshot' ? '#ffffff' : '#475569',
                    border: 'none',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  🔄 Fast Snapshot
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.8rem', backgroundColor: '#ecfdf5', color: '#047857', padding: '4px 10px', borderRadius: '6px', fontWeight: '800', border: '1px solid #a7f3d0' }}>
                  📺 SVGA (800x600) Active
                </span>
                <button
                  onClick={configureSvgaResolution}
                  disabled={isConfiguringRes}
                  style={{ background: 'none', border: 'none', color: '#3b82f6', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  {isConfiguringRes ? 'Setting...' : 'Re-apply 800x600'}
                </button>
              </div>
            </div>

            {/* Connection Status Indicator */}
            {esp32Status && (
              <div style={{
                ...styles.statusPill,
                backgroundColor: esp32Status.online ? '#ecfdf5' : '#fef2f2',
                color: esp32Status.online ? '#065f46' : '#991b1b',
                border: `1px solid ${esp32Status.online ? '#a7f3d0' : '#fecaca'}`
              }}>
                <span>{esp32Status.online ? '🟢 Camera Online & Streaming' : '🔴 Camera Offline'}</span>
                {esp32Status.latency_ms && <span style={{ fontSize: '0.75rem', opacity: 0.85 }}>({esp32Status.latency_ms}ms)</span>}
                <span style={{ fontSize: '0.8rem', fontWeight: '400' }}>{esp32Status.message}</span>
              </div>
            )}

            {/* LIVE STREAM VIEWFINDER WITH RETICLE */}
            <div style={styles.viewfinderBox}>
              {isLiveStreaming ? (
                streamMode === 'stream' ? (
                  <img
                    key={streamKey}
                    src={`http://${cameraIp}:81/stream`}
                    alt="ESP32-CAM High-FPS Live Stream (800x600)"
                    onLoad={() => {
                      setEsp32Status(prev => ({
                        online: true,
                        ip: cameraIp,
                        message: 'ESP32-CAM is online and streaming live at 800x600 (~20 FPS).'
                      }));
                    }}
                    onError={(e) => {
                      // Direct port 81 failed -> fallback to stream-proxy
                      if (e.target.src.includes(':81/stream')) {
                        e.target.src = `${API_URL}/api/esp32/stream-proxy?camera_ip=${cameraIp}&_t=${Date.now()}`;
                      } else {
                        // Fallback to snapshot loop
                        setStreamMode('snapshot');
                      }
                    }}
                    style={styles.streamImage}
                  />
                ) : (
                  <img
                    src={liveFeedSrc}
                    alt="ESP32-CAM Snapshot Feed"
                    onLoad={handleImageLoaded}
                    onError={handleImageError}
                    style={styles.streamImage}
                  />
                )
              ) : null}

              {/* In-viewfinder Active Capture Shutter Overlay */}
              {loading && (
                <div style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: 'rgba(15, 23, 42, 0.88)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 25,
                  backdropFilter: 'blur(3px)'
                }}>
                  <div style={styles.spinner}></div>
                  <div style={{ color: '#4ade80', fontSize: '1.1rem', fontWeight: '800', marginTop: '14px' }}>
                    📸 Capturing Paddy Leaf...
                  </div>
                  <div style={{ color: '#94a3b8', fontSize: '0.85rem', marginTop: '6px' }}>
                    Running Botanical Species Verification & Rice Disease Diagnostics
                  </div>
                </div>
              )}

              {/* Viewfinder Overlays */}
              <div style={styles.recBadge}>
                <span style={styles.redDot}></span> {streamMode === 'stream' ? 'LIVE VIDEO (800x600 ~20 FPS)' : `LIVE VIDEO (${fpsCounter} FPS)`}
              </div>

              <div style={styles.crosshair}>
                <div style={styles.targetBox}>
                  <span style={styles.cornerTL}></span>
                  <span style={styles.cornerTR}></span>
                  <span style={styles.cornerBL}></span>
                  <span style={styles.cornerBR}></span>
                </div>
              </div>

              <div style={styles.hintBadge}>
                Center Paddy Leaf Inside Target
              </div>
            </div>

            {/* Shutter Error Alert Box */}
            {errorMsg && !previewUrl && (
              <div style={{
                backgroundColor: '#fef2f2',
                border: '1px solid #f87171',
                borderRadius: '8px',
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                textAlign: 'left',
                width: '100%',
                boxSizing: 'border-box'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '1.2rem' }}>⚠️</span>
                  <div style={{ fontSize: '0.85rem', color: '#991b1b', fontWeight: '500' }}>
                    <strong>Capture Notice:</strong> {errorMsg}
                  </div>
                </div>
                <button
                  onClick={handleAutoDiscover}
                  style={{
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '0.75rem',
                    fontWeight: '700',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  Auto-Detect Camera
                </button>
              </div>
            )}

            {/* SHUTTER & BUTTON CONTROLS */}
            <div style={styles.esp32ActionRow}>
              <button
                onClick={handleEsp32Capture}
                disabled={loading}
                style={styles.captureBtn}
              >
                {loading ? 'Capturing & Analyzing...' : 'Capture Photo & Diagnose Paddy'}
              </button>
              <button
                onClick={handleFetchLatestPush}
                disabled={loading}
                style={styles.fetchPushBtn}
                title="Fetch image if you pressed hardware button on the ESP32 in the field"
              >
                Latest Push Scan
              </button>
            </div>

            <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '4px 0 0 0' }}>
              Aim camera at a <strong>Paddy (Rice)</strong> leaf. Clicking <strong>Capture Photo</strong> snaps a high-resolution frame and diagnoses rice diseases.
            </p>
          </div>
        ) : (
          // ==========================================
          // 2. STANDARD PHOTO UPLOAD / PHONE CAMERA
          // ==========================================
          <div style={styles.dropZoneContainer}>
            <div style={{ fontSize: '26px', color: '#1b4332', marginBottom: '12px' }}>
              <i className="fa-solid fa-cloud-arrow-up"></i>
            </div>
            <h4 style={styles.dropZoneTitle}>Upload or Take a Paddy Leaf Photo</h4>
            <div style={styles.uploadBtnRow}>
              <label style={styles.uploadOutlineBtn}>
                Upload File
                <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: 'none' }} />
              </label>
              <label style={styles.takePhotoBtn}>
                Take Photo
                <input type="file" accept="image/*" capture="environment" onChange={handleFileChange} style={{ display: 'none' }} />
              </label>
            </div>
            <p style={styles.supportText}>Only Paddy (Rice) crop leaves will be diagnosed.</p>
          </div>
        )
      ) : (
        // ==========================================
        // 3. CAPTURED PICTURE & DIAGNOSIS RESULTS
        // ==========================================
        <div style={styles.splitGrid}>
          {/* LEFT: Captured Photo Display */}
          <div style={styles.imageCard}>
            <img src={previewUrl} alt="Captured scan" style={styles.cardImage} />
            <div style={styles.overlayBar}>
              <button style={styles.darkOverlayBtn} onClick={handleReset}>
                {activeTab === 'esp32' ? '🎥 Live Video' : '🖼️ New Photo'}
              </button>
              {activeTab === 'esp32' ? (
                <button style={styles.greenOverlayBtn} onClick={handleEsp32Capture}>
                  📸 Retake (ESP32)
                </button>
              ) : (
                <label style={styles.greenOverlayBtn}>
                  📷 Retake
                  <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: 'none' }} />
                </label>
              )}
            </div>
          </div>

          {/* RIGHT: Dynamic Result Card / Rejection Guard */}
          <div style={styles.resultContainerCard}>
            {loading && (
              <div style={styles.statusState}>
                <div style={styles.spinner}></div>
                <h3 style={styles.statusHeading}>Analyzing Paddy Plant...</h3>
                <p style={styles.statusSubtext}>Running Botanical Crop Verification & Rice ONNX Diagnostics.</p>
              </div>
            )}

            {!loading && errorMsg && (
              <div style={styles.statusState}>
                <div style={styles.errorIconBadge}>!</div>
                <h3 style={styles.statusHeading}>Analysis Notice</h3>
                <p style={styles.statusSubtext}>{errorMsg}</p>
                <button
                  style={styles.retryBtn}
                  onClick={activeTab === 'esp32' ? handleEsp32Capture : () => analyzeImage()}
                >
                  Retry Capture
                </button>
              </div>
            )}

            {!loading && result && (
              result.rejected ? (
                // ------------------------------------------
                // NON-PADDY REJECTION CARD
                // ------------------------------------------
                <div style={styles.rejectionCard}>
                  <div style={styles.rejectionHeader}>
                    <span style={{ fontSize: '2.2rem' }}>🚫</span>
                    <div>
                      <h3 style={styles.rejectionTitle}>Non-Paddy Image Detected</h3>
                      <span style={styles.rejectionBadge}>Crop Guard: Diagnosis Blocked</span>
                    </div>
                  </div>

                  <hr style={styles.resultDivider} />

                  <div style={styles.detectedBox}>
                    <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
                      Identified Subject:
                    </span>
                    <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#b91c1c', marginTop: '2px' }}>
                      {result.detected_type || 'Non-Paddy Object'}
                    </div>
                  </div>

                  <div style={{ margin: '14px 0', fontSize: '0.88rem', color: '#334155', lineHeight: '1.5' }}>
                    <strong>Why was this rejected?</strong>
                    <p style={{ margin: '4px 0 0 0', color: '#475569' }}>
                      This AI expert model is strictly trained and calibrated for <strong>Paddy (Rice / Oryza sativa)</strong> crops.
                      Evaluating other plant species (such as tomato, wheat, or weeds) or non-plant objects would produce false diagnoses.
                    </p>
                  </div>

                  <div style={styles.rejectionTips}>
                    <strong>Instructions:</strong>
                    <ul style={{ margin: '4px 0 0 0', paddingLeft: '18px', fontSize: '0.82rem', color: '#475569' }}>
                      <li>Aim the camera at a genuine <strong>Paddy (Rice)</strong> leaf.</li>
                      <li>Ensure proper natural lighting and focus directly on the leaf surface.</li>
                    </ul>
                  </div>

                  <button
                    onClick={handleReset}
                    style={styles.retakePaddyBtn}
                  >
                    🎥 Return to Live Video & Retake
                  </button>
                </div>
              ) : (
                // ------------------------------------------
                // VERIFIED PADDY DISEASE RESULT CARD
                // ------------------------------------------
                <div style={styles.resultDetails}>
                  <div style={styles.resultHeader}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                      <span style={styles.verifiedPill}>Paddy Leaf Verified</span>
                      <span style={styles.confidenceBadge}>Confidence: {result.confidence}</span>
                    </div>
                    <h3 style={styles.diseaseTitle}>{result.diseaseName || result.predicted_disease}</h3>
                  </div>

                  <hr style={styles.resultDivider} />

                  <div style={styles.sectionBlock}>
                    <h4 style={styles.sectionHeading}>Symptoms</h4>
                    <p style={styles.symptomText}>{result.symptoms}</p>
                  </div>

                  <div style={styles.sectionBlock}>
                    <h4 style={styles.sectionHeading}>Recommended Treatment</h4>
                    <ul style={styles.treatmentList}>
                      {Array.isArray(result.treatment) ? (
                        result.treatment.map((step, idx) => (
                          <li key={idx} style={{ marginBottom: '4px' }}>{step}</li>
                        ))
                      ) : (
                        <li>{result.treatment || 'Consult your local agricultural extension service.'}</li>
                      )}
                    </ul>
                  </div>

                  <button
                    onClick={handleReset}
                    style={styles.retakePaddySuccessBtn}
                  >
                    Scan Another Paddy Leaf
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {previewUrl && (
        <button style={styles.backToOptionsBtn} onClick={handleReset}>
          ← Back to Viewfinder / Options
        </button>
      )}
    </div>
  );
}

const styles = {
  centralView: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', width: '100%', maxWidth: '100%', margin: '0 auto', padding: '24px 4% 48px', boxSizing: 'border-box' },
  iconBadge: { fontSize: '22px', width: '48px', height: '48px', borderRadius: '10px', backgroundColor: '#edf4ef', border: '1px solid #c4dacb', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '14px' },
  mainQuestion: { fontSize: '28px', fontWeight: '800', color: '#18181b', margin: '0 0 6px 0', letterSpacing: '-0.02em' },
  mainDesc: { fontSize: '15px', color: '#52525b', marginBottom: '22px', maxWidth: '720px', lineHeight: '1.5' },
  
  tabContainer: { display: 'flex', gap: '6px', marginBottom: '18px', backgroundColor: '#eceae2', padding: '4px', borderRadius: '8px' },
  tabActive: { backgroundColor: '#ffffff', color: '#1b4332', border: '1px solid #e4e2da', padding: '8px 18px', borderRadius: '6px', fontWeight: '700', fontSize: '13px', cursor: 'pointer' },
  tabInactive: { backgroundColor: 'transparent', color: '#52525b', border: 'none', padding: '8px 18px', borderRadius: '6px', fontWeight: '600', fontSize: '13px', cursor: 'pointer' },

  // ESP32 Live Console Styles
  esp32Container: { width: '100%', maxWidth: '100%', backgroundColor: '#ffffff', border: '1px solid #e4e2da', borderRadius: '14px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', boxSizing: 'border-box' },
  ipRow: { display: 'flex', gap: '10px', alignItems: 'center' },
  ipInput: { flex: 1, padding: '9px 12px', borderRadius: '7px', border: '1px solid #d4d2c9', fontSize: '0.88rem', outline: 'none', fontFamily: 'IBM Plex Mono, monospace' },
  checkBtn: { backgroundColor: '#f6f5f0', color: '#18181b', border: '1px solid #d4d2c9', padding: '9px 14px', borderRadius: '7px', fontSize: '0.85rem', fontWeight: '600', cursor: 'pointer' },
  statusPill: { padding: '8px 12px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', fontWeight: '600' },
  
  // Viewfinder Box
  viewfinderBox: { width: '100%', height: '460px', backgroundColor: '#090d16', borderRadius: '14px', overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  streamImage: { width: '100%', height: '100%', objectFit: 'contain' },
  recBadge: { position: 'absolute', top: '12px', left: '12px', backgroundColor: 'rgba(15, 23, 42, 0.85)', color: '#ffffff', fontSize: '11px', fontWeight: '800', padding: '4px 10px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '6px', letterSpacing: '0.5px' },
  redDot: { width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#ef4444', display: 'inline-block', animation: 'pulse 1.5s infinite' },
  crosshair: { position: 'absolute', pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  targetBox: { width: '150px', height: '150px', border: '1px dashed rgba(255, 255, 255, 0.4)', position: 'relative' },
  cornerTL: { position: 'absolute', top: -1, left: -1, width: '16px', height: '16px', borderTop: '3px solid #22c55e', borderLeft: '3px solid #22c55e' },
  cornerTR: { position: 'absolute', top: -1, right: -1, width: '16px', height: '16px', borderTop: '3px solid #22c55e', borderRight: '3px solid #22c55e' },
  cornerBL: { position: 'absolute', bottom: -1, left: -1, width: '16px', height: '16px', borderBottom: '3px solid #22c55e', borderLeft: '3px solid #22c55e' },
  cornerBR: { position: 'absolute', bottom: -1, right: -1, width: '16px', height: '16px', borderBottom: '3px solid #22c55e', borderRight: '3px solid #22c55e' },
  hintBadge: { position: 'absolute', bottom: '12px', backgroundColor: 'rgba(15, 23, 42, 0.8)', color: '#94a3b8', fontSize: '11px', fontWeight: '600', padding: '4px 12px', borderRadius: '20px' },

  esp32ActionRow: { display: 'flex', gap: '10px' },
  captureBtn: { flex: 3, backgroundColor: '#1b4332', color: '#ffffff', border: 'none', padding: '12px 18px', borderRadius: '8px', fontSize: '0.95rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' },
  fetchPushBtn: { flex: 1, backgroundColor: '#f6f5f0', color: '#18181b', border: '1px solid #d4d2c9', padding: '12px 14px', borderRadius: '8px', fontSize: '0.84rem', fontWeight: '600', cursor: 'pointer' },

  // Upload Styles
  dropZoneContainer: { width: '100%', maxWidth: '100%', backgroundColor: '#ffffff', border: '1px dashed #c4c1b7', borderRadius: '14px', padding: '64px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', boxSizing: 'border-box' },
  cloudIcon: { fontSize: '36px', marginBottom: '12px' },
  dropZoneTitle: { fontSize: '16px', fontWeight: '700', color: '#18181b', margin: '0 0 18px 0' },
  uploadBtnRow: { display: 'flex', gap: '10px', marginBottom: '14px' },
  uploadOutlineBtn: { backgroundColor: '#ffffff', color: '#18181b', padding: '9px 18px', borderRadius: '7px', fontSize: '13px', fontWeight: '600', cursor: 'pointer', border: '1px solid #d4d2c9' },
  takePhotoBtn: { backgroundColor: '#1b4332', color: '#ffffff', padding: '9px 18px', borderRadius: '7px', fontSize: '13px', fontWeight: '600', cursor: 'pointer' },
  supportText: { fontSize: '12px', color: '#94a3b8', margin: 0 },

  // Split Results View
  splitGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '24px', width: '100%', maxWidth: '100%', marginBottom: '24px' },
  imageCard: { width: '100%', height: '440px', borderRadius: '16px', overflow: 'hidden', position: 'relative', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' },
  cardImage: { width: '100%', height: '100%', objectFit: 'cover' },
  overlayBar: { position: 'absolute', bottom: '12px', left: '12px', right: '12px', display: 'flex', justifyContent: 'center', gap: '8px' },
  darkOverlayBtn: { backgroundColor: 'rgba(30, 41, 59, 0.9)', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '8px 14px', fontSize: '12px', fontWeight: '600', cursor: 'pointer' },
  greenOverlayBtn: { backgroundColor: '#22c55e', color: '#ffffff', borderRadius: '8px', padding: '8px 14px', fontSize: '12px', fontWeight: '600', cursor: 'pointer', border: 'none' },

  resultContainerCard: { width: '100%', minHeight: '440px', backgroundColor: '#ffffff', border: '1px solid #e4e2da', borderRadius: '16px', padding: '28px', display: 'flex', flexDirection: 'column', justifyContent: 'center', boxSizing: 'border-box' },
  statusState: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' },
  errorIconBadge: { width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#ef4444', color: '#ffffff', fontSize: '20px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px' },
  statusHeading: { fontSize: '16px', fontWeight: '700', color: '#18181b', margin: '0 0 8px 0' },
  statusSubtext: { fontSize: '12px', color: '#52525b', lineHeight: '1.4', margin: '0 0 20px 0' },
  retryBtn: { backgroundColor: '#f6f5f0', color: '#18181b', border: '1px solid #d4d2c9', borderRadius: '8px', padding: '10px 24px', fontSize: '14px', fontWeight: '600', cursor: 'pointer' },
  spinner: { width: '36px', height: '36px', border: '3px solid #e4e2da', borderTop: '3px solid #1b4332', borderRadius: '50%', animation: 'spin 1s linear infinite', marginBottom: '16px' },

  // Rejection Card Styles
  rejectionCard: { textAlign: 'left', width: '100%' },
  rejectionHeader: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' },
  rejectionTitle: { fontSize: '17px', fontWeight: '800', color: '#991b1b', margin: '0 0 4px 0' },
  rejectionBadge: { display: 'inline-block', backgroundColor: '#fef2f2', color: '#991b1b', fontSize: '10px', fontWeight: '800', padding: '2px 8px', borderRadius: '10px', border: '1px solid #fecaca' },
  detectedBox: { backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '10px 14px', margin: '8px 0' },
  rejectionDesc: { fontSize: '0.85rem', color: '#475569', margin: 0 },
  rejectionTips: { backgroundColor: '#f8fafc', padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', margin: '10px 0 16px 0' },
  retakePaddyBtn: { width: '100%', backgroundColor: '#dc2626', color: '#ffffff', border: 'none', padding: '11px', borderRadius: '10px', fontWeight: '700', fontSize: '0.9rem', cursor: 'pointer' },

  // Verified Result Styles
  resultDetails: { textAlign: 'left', width: '100%' },
  resultHeader: { display: 'flex', flexDirection: 'column', gap: '4px' },
  verifiedPill: { display: 'inline-block', backgroundColor: '#edf4ef', color: '#1b4332', fontSize: '11px', fontWeight: '700', padding: '2px 8px', borderRadius: '6px', border: '1px solid #c4dacb', width: 'fit-content' },
  diseaseTitle: { fontSize: '18px', fontWeight: '800', color: '#18181b', margin: '4px 0 0 0' },
  confidenceBadge: { display: 'inline-block', backgroundColor: '#f6f5f0', color: '#52525b', fontSize: '11px', fontWeight: '600', padding: '2px 8px', borderRadius: '6px', width: 'fit-content' },
  resultDivider: { border: 'none', borderTop: '1px solid #e4e2da', margin: '12px 0' },
  sectionBlock: { marginBottom: '12px' },
  sectionHeading: { fontSize: '12px', fontWeight: '700', color: '#18181b', margin: '0 0 4px 0' },
  symptomText: { fontSize: '12px', color: '#52525b', margin: 0, lineHeight: '1.45' },
  treatmentList: { margin: 0, paddingLeft: '16px', fontSize: '12px', color: '#52525b', lineHeight: '1.45' },
  retakePaddySuccessBtn: { width: '100%', backgroundColor: '#1b4332', color: '#ffffff', border: 'none', padding: '10px', borderRadius: '8px', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer', marginTop: '12px' },
  backToOptionsBtn: { backgroundColor: 'transparent', border: 'none', color: '#475569', fontSize: '13px', fontWeight: '600', cursor: 'pointer', marginTop: '12px' }
};

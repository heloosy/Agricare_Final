// frontend/src/App.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import PreCare from './PreCare';
import DiseaseDetection from './DiseaseDetection';
import PostHarvest from './PostHarvest';
import AuctionHouse from './AuctionHouse';
import CropRecommendation from './CropRecommendation';
import IvrPhoneSystem from './components/IvrPhoneSystem';
import { useAuth } from './context/AuthContext';
import { fetchLocationAndSoil, getPhCategory, getSoilAdvice } from './utils/soilGrids';

function ProtectedRoute({ children, path, isAuthenticated, onRequireAuth }) {
  useEffect(() => {
    if (!isAuthenticated) {
      onRequireAuth(path);
    }
  }, [isAuthenticated, path, onRequireAuth]);

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();

  const { user, isAuthenticated, login, logout } = useAuth();

  // Dynamic API URL for development and production (Render)
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  const [pendingPath, setPendingPath] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showIvrModal, setShowIvrModal] = useState(false);
  const [ivrSummary, setIvrSummary] = useState({ enabled: true, phoneE164: '', mode: 'simulator', ringing: false });
  const [authTab, setAuthTab] = useState('register');
  const [isVoiceActive, setIsVoiceActive] = useState(false);

  // Auth Inputs & States
  const [mobileNumber, setMobileNumber] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [serverOtp, setServerOtp] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');

  // Location & Soil States
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [soilPreview, setSoilPreview] = useState(null);

  // Registration Form State
  const [registerData, setRegisterData] = useState({
    name: '',
    phone: '',
    location: '',
    crop: '',
    latitude: null,
    longitude: null,
    formattedAddress: '',
    soilType: '',
    soilDetails: null
  });

  const handleRegisterChange = (e) => {
    const { name, value } = e.target;
    let sanitizedVal = value;
    if (name === 'name') {
      sanitizedVal = value.replace(/[^a-zA-Z\s]/g, '');
    } else if (name === 'phone') {
      sanitizedVal = value.replace(/\D/g, '').slice(0, 10);
    }
    setRegisterData(prev => ({ ...prev, [name]: sanitizedVal }));
  };

  const handleDetectLocation = async () => {
    setIsLocating(true);
    setLocationError('');
    try {
      const data = await fetchLocationAndSoil(API_URL);
      const locStr = data.location.formattedAddress || `${data.latitude.toFixed(4)}°N, ${data.longitude.toFixed(4)}°E`;
      const soilTypeName = `${data.soilDetails.wrbClass || 'Soil'} (${data.soilDetails.textureClass})`;

      setRegisterData(prev => ({
        ...prev,
        location: locStr,
        latitude: data.latitude,
        longitude: data.longitude,
        formattedAddress: locStr,
        soilType: soilTypeName,
        soilDetails: data.soilDetails
      }));

      setSoilPreview({
        location: data.location,
        soilDetails: data.soilDetails
      });
    } catch (err) {
      console.error("Location detection error:", err);
      setLocationError(err.message || 'Failed to detect location.');
    } finally {
      setIsLocating(false);
    }
  };

  const handleProtectedNavigate = useCallback((path) => {
    if (isAuthenticated) {
      navigate(path);
    } else {
      setPendingPath(path);
      setAuthError('');
      setAuthSuccess('');
      setAuthTab('register');
      setShowAuthModal(true);
    }
  }, [isAuthenticated, navigate]);

  const handleAuthSuccess = (userData) => {
    login(userData); 
    
    setShowAuthModal(false);
    setOtpSent(false);
    setOtpInput('');
    setServerOtp('');
    setSoilPreview(null);
    setLocationError('');
    setRegisterData({
      name: '',
      phone: '',
      location: '',
      crop: '',
      latitude: null,
      longitude: null,
      formattedAddress: '',
      soilType: '',
      soilDetails: null
    });

    // FIX: Redirect to home page instead of pendingPath after successful registration/login
    navigate('/');
    setPendingPath(null);
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');

    try {
      const res = await fetch(`${API_URL}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: mobileNumber })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.isRegistered === false) {
          setAuthError('This phone number is not registered. Please switch to the Register tab.');
        } else {
          setAuthError(data.message || 'Failed to send OTP.');
        }
        return;
      }

      setOtpSent(true);
      setServerOtp(data.devOtp);
      setAuthSuccess(`OTP generated! Check console/banner. (OTP: ${data.devOtp})`);
    } catch (err) {
      console.error("Send OTP fetch error details:", err);
      setAuthError('Could not connect to authentication server. Check your connection.');
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setAuthError('');

    try {
      const res = await fetch(`${API_URL}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: mobileNumber, otp: otpInput })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setAuthError(data.message || 'OTP Verification failed.');
        return;
      }

      handleAuthSuccess(data.user);
    } catch (err) {
      console.error("Verify OTP fetch error details:", err);
      setAuthError('Error communicating with server.');
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');

    try {
      const res = await fetch(`${API_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(registerData)
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setAuthError(data.message || 'Registration failed.');
        return;
      }

      handleAuthSuccess(data.user);
    } catch (err) {
      console.error("Registration fetch error details:", err);
      setAuthError(`Connection error: ${err.message}`);
    }
  };

  const handleIvrStatusChange = useCallback((next) => {
    setIvrSummary((prev) => {
      if (
        prev.enabled === next.enabled &&
        prev.phoneE164 === next.phoneE164 &&
        prev.mode === next.mode &&
        prev.ringing === next.ringing
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  return (
    <div className="app-container">
      {/* Navigation Bar */}
      <nav className="navbar">
        <div className="logo" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
          <span style={{ display: 'inline-flex', width: '26px', height: '26px', borderRadius: '7px', background: '#f3c63f', alignItems: 'center', justifyContent: 'center', fontSize: '0.85rem' }}>
            <i className="fa-solid fa-seedling"></i>
          </span>
          AgriCare
        </div>
        <div className="nav-links">
          <button
            className={`nav-link-btn ${location.pathname === '/recommendation' ? 'active' : ''}`}
            onClick={() => handleProtectedNavigate('/recommendation')}
          >
            Crop Advisor
          </button>
          <button
            className={`nav-link-btn ${location.pathname === '/precare' ? 'active' : ''}`}
            onClick={() => handleProtectedNavigate('/precare')}
          >
            Pre-Care
          </button>
          <button
            className={`nav-link-btn ${location.pathname === '/disease' ? 'active' : ''}`}
            onClick={() => handleProtectedNavigate('/disease')}
          >
            Disease Scan
          </button>
          <button
            className={`nav-link-btn ${location.pathname === '/postharvest' ? 'active' : ''}`}
            onClick={() => handleProtectedNavigate('/postharvest')}
          >
            Post-Harvest
          </button>
          <button
            className={`nav-link-btn ${location.pathname === '/auction' ? 'active' : ''}`}
            onClick={() => handleProtectedNavigate('/auction')}
          >
            Marketplace
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {user ? (
            <>
              <button
                onClick={() => setShowIvrModal(true)}
                title="Manage Call & SMS Phone Alerts"
                style={{
                  background: ivrSummary.ringing ? '#b91c1c' : ivrSummary.enabled ? '#e7f0ec' : '#f4f4f5',
                  color: ivrSummary.ringing ? '#ffffff' : '#141414',
                  border: `1px solid ${ivrSummary.ringing ? '#b91c1c' : '#d5dfd9'}`,
                  padding: '7px 12px',
                  fontSize: '0.75rem',
                  fontWeight: '700',
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  borderRadius: '999px',
                  cursor: 'pointer'
                }}
              >
                <i className="fa-solid fa-phone"></i>
                <span>{ivrSummary.ringing ? 'Ringing' : ivrSummary.enabled ? 'Alerts On' : 'Alerts Off'}</span>
              </button>
              <button className="btn-hero btn-nav-reg" onClick={() => setShowAuthModal(true)}>
                <i className="fa-solid fa-user"></i> {user.name}
              </button>
            </>
          ) : (
            <>
              <button
                className="nav-link-btn"
                onClick={() => { setAuthTab('signin'); setShowAuthModal(true); setAuthError(''); setAuthSuccess(''); }}
              >
                Login
              </button>
              <button
                onClick={() => { setAuthTab('register'); setShowAuthModal(true); setAuthError(''); setAuthSuccess(''); }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'transparent',
                  border: 'none',
                  fontSize: '0.75rem',
                  fontWeight: '700',
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: '#141414',
                  cursor: 'pointer'
                }}
              >
                <span>Get Started</span>
                <span style={{ width: '28px', height: '28px', borderRadius: '50%', border: '1.5px solid #f3c63f', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem' }}>
                  <i className="fa-solid fa-arrow-right"></i>
                </span>
              </button>
            </>
          )}
        </div>
      </nav>

      {/* Routes Configuration */}
      <Routes>
        <Route path="/" element={
          <main>
            {/* Editorial Hero Section */}
            <header className="star-hero">
              <svg
                viewBox="0 0 1200 180"
                preserveAspectRatio="none"
                style={{ position: 'absolute', left: 0, right: 0, top: '210px', width: '100%', height: '140px', pointerEvents: 'none', zIndex: 1 }}
              >
                <path
                  d="M 0 120 L 340 120 C 420 120 430 60 520 60 L 1200 60"
                  fill="none"
                  stroke="#ece8dc"
                  strokeWidth="1.5"
                />
              </svg>

              <div className="star-hero-grid">
                <div>
                  <span className="star-pill">We Can Help You Farm</span>
                  <h1 className="star-title">
                    Grow <em>smarter</em> with our all-in-one farming platform
                  </h1>

                  <p className="star-subcopy">
                    From soil selection and seasonal pre-care to paddy leaf diagnostics, post-harvest grading, and instant phone &amp; SMS alerts.
                  </p>

                  <div className="star-cta-row">
                    <button
                      className="star-btn-black"
                      onClick={() => handleProtectedNavigate('/disease')}
                    >
                      <span>{user ? 'Inspect Crop' : 'Get Started'}</span>
                      <span className="star-btn-circle">
                        <i className="fa-solid fa-arrow-right"></i>
                      </span>
                    </button>
                    <button
                      className="star-link-btn"
                      onClick={() => document.getElementById('field-workflows')?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      Learn More
                    </button>
                  </div>
                </div>

                <div className="star-visual-wrap">
                  <div className="star-photo-frame">
                    <img src="/images/hero-farmer.jpg" alt="Farmer inspecting healthy green paddy field" />
                  </div>
                </div>
              </div>
            </header>

            {/* Operations & Agriculture Showcase Grid */}
            <section id="field-workflows" style={{ padding: '44px 4% 72px', width: '100%', maxWidth: '100%', margin: '0 auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px', marginBottom: '24px' }}>
                <div>
                  <h2 style={{ fontSize: '1.5rem', fontWeight: '700', margin: '0 0 4px 0', color: '#111111', letterSpacing: '-0.02em' }}>
                    Field Workflows
                  </h2>
                  <p style={{ margin: 0, color: '#575757', fontSize: '0.92rem' }}>
                    Select a stage of your crop cycle to begin.
                  </p>
                </div>
              </div>

              {/* Visual Feature Row with Agriculture Photography */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px', marginBottom: '22px' }}>
                <div
                  className="dashboard-card"
                  onClick={() => handleProtectedNavigate('/disease')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '18px',
                    border: '1px solid #eae6dc',
                    overflow: 'hidden',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column'
                  }}
                >
                  <div style={{ height: '200px', overflow: 'hidden', position: 'relative' }}>
                    <img src="/images/paddy-closeup.jpg" alt="Green paddy leaves in sunlight" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <span style={{ position: 'absolute', top: '12px', left: '12px', background: '#f3c63f', color: '#141414', fontSize: '0.68rem', fontWeight: '800', letterSpacing: '0.06em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: '999px' }}>
                      Diagnostics
                    </span>
                  </div>
                  <div style={{ padding: '20px 22px' }}>
                    <h4 style={{ fontSize: '1.08rem', fontWeight: '700', color: '#111111', marginBottom: '6px' }}>
                      Paddy Leaf Disease Inspection
                    </h4>
                    <p style={{ color: '#575757', fontSize: '0.88rem', lineHeight: '1.5', marginBottom: '12px' }}>
                      Scan leaves from phone uploads or live ESP32-CAM feeds and receive treatment guidance plus Call/SMS alerts on issues.
                    </p>
                    <span style={{ color: '#111111', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Open Scanner &rarr;
                    </span>
                  </div>
                </div>

                <div
                  className="dashboard-card"
                  onClick={() => handleProtectedNavigate('/postharvest')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '18px',
                    border: '1px solid #eae6dc',
                    overflow: 'hidden',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column'
                  }}
                >
                  <div style={{ height: '200px', overflow: 'hidden', position: 'relative' }}>
                    <img src="/images/harvest-rice.jpg" alt="Freshly harvested golden rice grains" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <span style={{ position: 'absolute', top: '12px', left: '12px', background: '#dfeae5', color: '#141414', fontSize: '0.68rem', fontWeight: '800', letterSpacing: '0.06em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: '999px' }}>
                      Yield &amp; Storage
                    </span>
                  </div>
                  <div style={{ padding: '20px 22px' }}>
                    <h4 style={{ fontSize: '1.08rem', fontWeight: '700', color: '#111111', marginBottom: '6px' }}>
                      Post-Harvest Grading &amp; Care
                    </h4>
                    <p style={{ color: '#575757', fontSize: '0.88rem', lineHeight: '1.5', marginBottom: '12px' }}>
                      Check harvest readiness, grade produce A/B/C, detect damage or spoilage, and follow drying and storage specifications.
                    </p>
                    <span style={{ color: '#111111', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Inspect Harvest &rarr;
                    </span>
                  </div>
                </div>
              </div>

              {/* Secondary Planning & Market Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '18px' }}>
                <div
                  className="dashboard-card"
                  onClick={() => handleProtectedNavigate('/precare')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    padding: '22px',
                    border: '1px solid #eae6dc',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#dfeae5', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                    <i className="fa-solid fa-calendar-check" style={{ color: '#111111' }}></i>
                  </div>
                  <h4 style={{ fontSize: '1.02rem', fontWeight: '700', color: '#111111', marginBottom: '6px' }}>
                    Crop Pre-Care Schedule
                  </h4>
                  <p style={{ color: '#575757', fontSize: '0.86rem', lineHeight: '1.5', marginBottom: '14px' }}>
                    Validate your crop choice against local soil and 7-day weather forecasts.
                  </p>
                  <span style={{ color: '#111111', fontWeight: '700', fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Open Pre-Care &rarr;</span>
                </div>

                <div
                  className="dashboard-card"
                  onClick={() => handleProtectedNavigate('/recommendation')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    padding: '22px',
                    border: '1px solid #eae6dc',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#f5f1e1', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                    <i className="fa-solid fa-map-location-dot" style={{ color: '#111111' }}></i>
                  </div>
                  <h4 style={{ fontSize: '1.02rem', fontWeight: '700', color: '#111111', marginBottom: '6px' }}>
                    Soil &amp; Crop Suitability
                  </h4>
                  <p style={{ color: '#575757', fontSize: '0.86rem', lineHeight: '1.5', marginBottom: '14px' }}>
                    Match SoilGrids composition and pH with high-yielding crop options.
                  </p>
                  <span style={{ color: '#111111', fontWeight: '700', fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>View Advisor &rarr;</span>
                </div>

                <div
                  className="dashboard-card"
                  onClick={() => handleProtectedNavigate('/auction')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    padding: '22px',
                    border: '1px solid #eae6dc',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                    <i className="fa-solid fa-store" style={{ color: '#111111' }}></i>
                  </div>
                  <h4 style={{ fontSize: '1.02rem', fontWeight: '700', color: '#111111', marginBottom: '6px' }}>
                    Direct Auction Marketplace
                  </h4>
                  <p style={{ color: '#575757', fontSize: '0.86rem', lineHeight: '1.5', marginBottom: '14px' }}>
                    List graded harvest lots and accept direct buyer bids from your dashboard.
                  </p>
                  <span style={{ color: '#111111', fontWeight: '700', fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Open Marketplace &rarr;</span>
                </div>
              </div>
            </section>
          </main>
        } />

        {/* Protected Routes */}
        <Route path="/recommendation" element={
          <ProtectedRoute path="/recommendation" isAuthenticated={isAuthenticated} onRequireAuth={handleProtectedNavigate}>
            <CropRecommendation onClose={() => navigate('/')} user={user} />
          </ProtectedRoute>
        } />

        <Route path="/precare" element={
          <ProtectedRoute path="/precare" isAuthenticated={isAuthenticated} onRequireAuth={handleProtectedNavigate}>
            <PreCare onClose={() => navigate('/')} user={user} />
          </ProtectedRoute>
        } />

        <Route path="/disease" element={
          <ProtectedRoute path="/disease" isAuthenticated={isAuthenticated} onRequireAuth={handleProtectedNavigate}>
            <DiseaseDetection onClose={() => navigate('/')} user={user} />
          </ProtectedRoute>
        } />

        <Route path="/postharvest" element={
          <ProtectedRoute path="/postharvest" isAuthenticated={isAuthenticated} onRequireAuth={handleProtectedNavigate}>
            <PostHarvest onClose={() => navigate('/')} user={user} />
          </ProtectedRoute>
        } />

        <Route path="/auction" element={
          <ProtectedRoute path="/auction" isAuthenticated={isAuthenticated} onRequireAuth={handleProtectedNavigate}>
            <AuctionHouse onClose={() => navigate('/')} user={user} />
          </ProtectedRoute>
        } />
      </Routes>

      {/* Authentication / Profile Modal */}
      {showAuthModal && (
        <div className="modal-overlay active">
          <div className="modal-content" style={{ maxWidth: '480px', width: '90%' }}>
            {user ? (
              <div>
                <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0, color: '#0f172a' }}>Farmer Profile</h3>
                  <div style={{ cursor: 'pointer' }} onClick={() => setShowAuthModal(false)}>
                    <i className="fa-solid fa-xmark"></i>
                  </div>
                </div>
                <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.92rem', color: '#334155' }}>
                  <div><strong>Name:</strong> {user.name}</div>
                  <div><strong>Registered Mobile:</strong> {ivrSummary.phoneE164 || `+91${user.phone}`}</div>
                  {user.crop && <div><strong>Primary Crop:</strong> {user.crop}</div>}
                  {user.location && <div><strong>Location:</strong> {user.location}</div>}
                </div>
                <div style={{ marginTop: '18px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    className="btn-hero btn-green"
                    style={{ border: 'none', flex: 1 }}
                    onClick={() => { setShowAuthModal(false); setShowIvrModal(true); }}
                  >
                    <i className="fa-solid fa-phone-volume"></i> Open IVR Phone Alerts
                  </button>
                  <button
                    className="btn-hero"
                    style={{ background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca' }}
                    onClick={() => { logout(); setShowAuthModal(false); navigate('/'); }}
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
            <>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: '15px' }}>
                <button
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: '1.1rem',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    color: authTab === 'register' ? '#2ecc71' : '#64748b',
                    borderBottom: authTab === 'register' ? '2px solid #2ecc71' : 'none'
                  }}
                  onClick={() => { setAuthTab('register'); setAuthError(''); setAuthSuccess(''); }}
                >
                  Register
                </button>
                <button
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: '1.1rem',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    color: authTab === 'signin' ? '#2ecc71' : '#64748b',
                    borderBottom: authTab === 'signin' ? '2px solid #2ecc71' : 'none'
                  }}
                  onClick={() => { setAuthTab('signin'); setAuthError(''); setAuthSuccess(''); }}
                >
                  Sign In (OTP)
                </button>
              </div>
              <div style={{ cursor: 'pointer' }} onClick={() => setShowAuthModal(false)}>
                <i className="fa-solid fa-xmark"></i>
              </div>
            </div>

            <div style={{ marginTop: '12px', fontSize: '0.85rem', color: '#64748b' }}>
              {pendingPath ? 'Please complete registration or sign in to access this feature.' : 'Welcome to AgriCare.'}
            </div>

            {authError && (
              <div style={{ background: '#fde8e8', color: '#e74c3c', padding: '10px 14px', borderRadius: '8px', marginTop: '15px', fontSize: '0.9rem' }}>
                <i className="fa-solid fa-circle-exclamation"></i> {authError}
              </div>
            )}

            {authSuccess && (
              <div style={{ background: '#eafaf1', color: '#27ae60', padding: '10px 14px', borderRadius: '8px', marginTop: '15px', fontSize: '0.9rem' }}>
                <i className="fa-solid fa-circle-check"></i> {authSuccess}
              </div>
            )}

            <div className="modal-inner-wrapper" style={{ marginTop: '20px' }}>
              {authTab === 'register' ? (
                <form onSubmit={handleRegisterSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500' }}>Full Name * (Alphabets only)</label>
                    <input
                      type="text"
                      name="name"
                      placeholder="e.g. Name"
                      value={registerData.name}
                      onChange={handleRegisterChange}
                      required
                      pattern="[a-zA-Z\s]+"
                      title="Please enter alphabets only."
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #ccc' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500' }}>Phone Number * (Numbers only)</label>
                    <input
                      type="tel"
                      name="phone"
                      placeholder="e.g. 9876543210"
                      value={registerData.phone}
                      onChange={handleRegisterChange}
                      maxLength={10}
                      required
                      pattern="[0-9]{10}"
                      title="Please enter 10-digit numeric phone number."
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #ccc' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', fontWeight: '500' }}>
                      <span>Location</span>
                      <span style={{ fontSize: '0.75rem', color: '#10b981', fontWeight: '600' }}>ISRIC SoilGrids Integrated</span>
                    </label>
                    <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                      <input
                        type="text"
                        name="location"
                        placeholder="Location Address or Click Detect"
                        value={registerData.location}
                        onChange={handleRegisterChange}
                        style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid #ccc' }}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn-detect-location"
                      onClick={handleDetectLocation}
                      disabled={isLocating}
                    >
                      <i className={`fa-solid ${isLocating ? 'fa-spinner fa-spin' : 'fa-location-crosshairs'}`}></i>
                      <span>{isLocating ? 'Detecting Location & Querying SoilGrids...' : 'Detect Location & Fetch Soil Info'}</span>
                    </button>
                  </div>

                  {locationError && (
                    <div style={{ background: '#fef2f2', color: '#dc2626', padding: '8px 12px', borderRadius: '6px', fontSize: '0.82rem', border: '1px solid #fecaca' }}>
                      <i className="fa-solid fa-triangle-exclamation"></i> {locationError}
                    </div>
                  )}

                  {soilPreview && soilPreview.soilDetails && (
                    <div className="soil-analysis-card">
                      <div className="soil-card-header">
                        <div className="soil-card-title">
                          <i className="fa-solid fa-earth-americas" style={{ color: '#10b981' }}></i>
                          <span>Soil & Location Details</span>
                        </div>
                        <span className="soil-badge">SoilGrids v2.0</span>
                      </div>

                      <div className="soil-grid-metrics">
                        <div className="soil-metric-box">
                          <div className="soil-metric-label">Soil Classification (WRB)</div>
                          <div className="soil-metric-val">{soilPreview.soilDetails.wrbClass || 'Agricultural Soil'}</div>
                        </div>
                        <div className="soil-metric-box">
                          <div className="soil-metric-label">Soil Texture Class</div>
                          <div className="soil-metric-val" style={{ color: '#059669' }}>{soilPreview.soilDetails.textureClass || 'Loam'}</div>
                        </div>
                        <div className="soil-metric-box">
                          <div className="soil-metric-label">Soil pH Level</div>
                          <div className="soil-metric-val">
                            {soilPreview.soilDetails.ph} <span style={{ fontSize: '0.72rem', color: getPhCategory(soilPreview.soilDetails.ph).color, fontWeight: '700' }}>({getPhCategory(soilPreview.soilDetails.ph).text})</span>
                          </div>
                        </div>
                        <div className="soil-metric-box">
                          <div className="soil-metric-label">Organic Carbon (SOC)</div>
                          <div className="soil-metric-val">{soilPreview.soilDetails.soc} g/kg</div>
                        </div>
                      </div>

                      <div className="soil-composition-section">
                        <div className="soil-composition-title">Soil Particle Composition Ratio</div>
                        <div className="soil-bar-group">
                          <div className="soil-bar-row">
                            <span className="soil-bar-label">Sand</span>
                            <div className="soil-bar-track">
                              <div className="soil-bar-fill fill-sand" style={{ width: `${Math.min(100, soilPreview.soilDetails.sand || 0)}%` }}></div>
                            </div>
                            <span style={{ fontWeight: '700', width: '38px', textAlign: 'right' }}>{soilPreview.soilDetails.sand}%</span>
                          </div>
                          <div className="soil-bar-row">
                            <span className="soil-bar-label">Silt</span>
                            <div className="soil-bar-track">
                              <div className="soil-bar-fill fill-silt" style={{ width: `${Math.min(100, soilPreview.soilDetails.silt || 0)}%` }}></div>
                            </div>
                            <span style={{ fontWeight: '700', width: '38px', textAlign: 'right' }}>{soilPreview.soilDetails.silt}%</span>
                          </div>
                          <div className="soil-bar-row">
                            <span className="soil-bar-label">Clay</span>
                            <div className="soil-bar-track">
                              <div className="soil-bar-fill fill-clay" style={{ width: `${Math.min(100, soilPreview.soilDetails.clay || 0)}%` }}></div>
                            </div>
                            <span style={{ fontWeight: '700', width: '38px', textAlign: 'right' }}>{soilPreview.soilDetails.clay}%</span>
                          </div>
                        </div>
                      </div>

                      <div className="soil-advice-box">
                        <i className="fa-solid fa-lightbulb" style={{ marginRight: '6px', color: '#2563eb' }}></i>
                        {getSoilAdvice(soilPreview.soilDetails.textureClass, soilPreview.soilDetails.ph)}
                      </div>
                    </div>
                  )}

                  <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500' }}>Primary Crop *</label>
                    <select
                      name="crop"
                      value={registerData.crop}
                      onChange={handleRegisterChange}
                      required
                      style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #ccc', backgroundColor: '#fff', fontSize: '0.95rem', cursor: 'pointer' }}
                    >
                      <option value="" disabled>-- Select Primary Crop --</option>
                      <option value="Rice">Rice (Paddy)</option>
                      <option value="Wheat">Wheat</option>
                      <option value="Sugarcane">Sugarcane</option>
                      <option value="Corn">Corn (Maize)</option>
                      <option value="Cotton">Cotton</option>
                      <option value="Pulses">Pulses / Legumes</option>
                      <option value="Vegetables">Vegetables</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <button type="submit" className="btn-hero btn-green" style={{ border: 'none', padding: '12px', marginTop: '10px' }}>
                    Complete Registration & Save Profile
                  </button>
                </form>
              ) : (
                !otpSent ? (
                  <form onSubmit={handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    <div>
                      <label style={{ display: 'block', marginBottom: '6px', fontWeight: '500' }}>Registered Mobile Number * (Numbers only)</label>
                      <input
                        type="tel"
                        placeholder="e.g. 9876543210"
                        value={mobileNumber}
                        onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        maxLength={10}
                        required
                        pattern="[0-9]{10}"
                        title="Please enter 10-digit numeric phone number."
                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #ccc' }}
                      />
                    </div>
                    <button type="submit" className="btn-hero btn-green" style={{ border: 'none', padding: '12px' }}>
                      Generate Real-Time OTP
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    <div>
                      <label style={{ display: 'block', marginBottom: '6px', fontWeight: '500' }}>Enter Generated OTP</label>
                      <input
                        type="text"
                        placeholder="4-digit OTP"
                        maxLength={4}
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        required
                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #ccc', letterSpacing: '4px', textAlign: 'center', fontSize: '1.2rem' }}
                      />
                    </div>
                    <button type="submit" className="btn-hero btn-green" style={{ border: 'none', padding: '12px' }}>
                      Verify & Continue
                    </button>
                    <button type="button" onClick={() => { setOtpSent(false); setServerOtp(''); setAuthSuccess(''); }} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: '0.85rem' }}>
                      Change Mobile Number
                    </button>
                  </form>
                )
              )}
            </div>
            </>
            )}
          </div>
        </div>
      )}

      {/* Global IVR Phone Simulator & Settings Modal */}
      <IvrPhoneSystem
        user={user}
        isOpen={showIvrModal}
        onClose={() => setShowIvrModal(false)}
        onStatusChange={handleIvrStatusChange}
      />
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}
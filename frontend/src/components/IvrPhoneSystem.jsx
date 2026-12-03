import React, { useState, useEffect, useRef, useCallback } from 'react';

const FASTAPI_URL = import.meta.env.VITE_FASTAPI_URL || 'http://localhost:8000';

const DTMF_FREQS = {
  '1': [697, 1209],
  '2': [697, 1336],
  '3': [697, 1477],
  '0': [941, 1336],
};

function playDtmfTone(digit) {
  try {
    const freqs = DTMF_FREQS[digit];
    if (!freqs) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.connect(ctx.destination);

    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, ctx.currentTime);
      osc.connect(gain);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    });
    setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch {
    // Audio playback optional
  }
}

function speakText(text, enabled = true) {
  if (!enabled || !text || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    utterance.lang = 'en-IN';
    window.speechSynthesis.speak(utterance);
  } catch {
    // Speech synthesis optional
  }
}

export default function IvrPhoneSystem({
  user,
  isOpen,
  onClose,
  onStatusChange,
}) {
  const [subscriber, setSubscriber] = useState(null);
  const [providerInfo, setProviderInfo] = useState({ mode: 'simulator', configured: false });
  const [calls, setCalls] = useState([]);
  const [activeCall, setActiveCall] = useState(null);
  const [callConnected, setCallConnected] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voiceAudioEnabled, setVoiceAudioEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [simulatorPopupEnabled, setSimulatorPopupEnabled] = useState(false);
  const [androidWebhookInput, setAndroidWebhookInput] = useState(
    () => localStorage.getItem('agricare_android_webhook_url') || ''
  );
  const [pingingPhone, setPingingPhone] = useState(false);
  const [phonePingResult, setPhonePingResult] = useState(null);

  const seenCallIdsRef = useRef(new Set());
  const prevPhoneRef = useRef(null);

  const syncSummaryUp = useCallback(
    (sub, prov) => {
      if (onStatusChange) {
        onStatusChange({
          enabled: sub ? sub.ivr_enabled : true,
          phoneE164: sub ? sub.phone_e164 : user?.phone ? `+91${user.phone}` : '',
          mode: prov?.mode || 'simulator',
          ringing: Boolean(activeCall && !callConnected),
        });
      }
    },
    [onStatusChange, user, activeCall, callConnected]
  );

  const fetchHistoryAndPending = useCallback(async () => {
    if (!user?.phone) return;
    try {
      const [callsRes, pendingRes] = await Promise.all([
        fetch(`${FASTAPI_URL}/api/ivr/calls?phone=${encodeURIComponent(user.phone)}&limit=20`),
        fetch(`${FASTAPI_URL}/api/ivr/calls/pending?phone=${encodeURIComponent(user.phone)}`),
      ]);
      if (callsRes.ok) {
        const callsData = await callsRes.json();
        setCalls(callsData.calls || []);
      }
      if (pendingRes.ok) {
        const pendingData = await pendingRes.json();
        const pending = pendingData.pending_call;
        if (pending && !seenCallIdsRef.current.has(pending.call_id)) {
          seenCallIdsRef.current.add(pending.call_id);
          if (simulatorPopupEnabled) {
            setActiveCall(pending);
            setCallConnected(false);
            setTranscript(pending.current_prompt || pending.scripts?.greeting || '');
          }
        }
      }
    } catch {
      // Backend might be offline during startup
    }
  }, [user?.phone, simulatorPopupEnabled]);

  // Register user's phone with FastAPI IVR session automatically upon login
  useEffect(() => {
    if (!user?.phone) {
      if (prevPhoneRef.current) {
        fetch(`${FASTAPI_URL}/api/ivr/logout-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: prevPhoneRef.current }),
        }).catch(() => {});
        prevPhoneRef.current = null;
      }
      setSubscriber(null);
      setCalls([]);
      setActiveCall(null);
      setCallConnected(false);
      return;
    }

    prevPhoneRef.current = user.phone;
    let mounted = true;

    async function registerSession() {
      const savedWebhook = localStorage.getItem('agricare_android_webhook_url') || '';
      try {
        const res = await fetch(`${FASTAPI_URL}/api/ivr/register-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: user.phone,
            name: user.name || 'Farmer',
            crop: user.crop || 'Rice',
            location: user.location || '',
            android_webhook_url: savedWebhook || undefined,
          }),
        });
        if (res.ok && mounted) {
          const data = await res.json();
          setSubscriber(data.subscriber);
          const prov = data.provider || { mode: 'simulator', configured: false };
          setProviderInfo(prov);
          if (prov.android_webhook_url && !savedWebhook) {
            setAndroidWebhookInput(prov.android_webhook_url);
          }
          syncSummaryUp(data.subscriber, prov);
          fetchHistoryAndPending();
        }
      } catch {
        // Ignore if FastAPI isn't running yet
      }
    }

    registerSession();
    return () => {
      mounted = false;
    };
  }, [user?.phone, user?.name, user?.crop, user?.location, fetchHistoryAndPending, syncSummaryUp]);

  // Poll for incoming IVR simulator calls (supports autonomous ESP32-CAM scans) & listen for instant triggers
  useEffect(() => {
    if (!user?.phone) return;
    const interval = setInterval(fetchHistoryAndPending, 3500);
    const handleInstantRefresh = () => {
      fetchHistoryAndPending();
    };
    window.addEventListener('agricare:ivr-refresh', handleInstantRefresh);
    return () => {
      clearInterval(interval);
      window.removeEventListener('agricare:ivr-refresh', handleInstantRefresh);
    };
  }, [user?.phone, fetchHistoryAndPending]);

  useEffect(() => {
    syncSummaryUp(subscriber, providerInfo);
  }, [subscriber, providerInfo, activeCall, callConnected, syncSummaryUp]);

  const handleUpdateSettings = async (patch) => {
    if (!user?.phone) return;
    setSaving(true);
    setStatusBanner('');
    try {
      const res = await fetch(`${FASTAPI_URL}/api/ivr/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: user.phone,
          ...patch,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setSubscriber(data.subscriber);
        setProviderInfo(data.provider || providerInfo);
        setStatusBanner('IVR settings saved.');
      }
    } catch {
      setStatusBanner('Could not reach IVR server.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndroidWebhook = async () => {
    const trimmed = androidWebhookInput.trim();
    localStorage.setItem('agricare_android_webhook_url', trimmed);
    setPhonePingResult(null);
    await handleUpdateSettings({ android_webhook_url: trimmed });
  };

  const handleTestAndroidWebhook = async () => {
    const trimmed = androidWebhookInput.trim();
    setPingingPhone(true);
    setPhonePingResult(null);
    try {
      const res = await fetch(`${FASTAPI_URL}/api/ivr/test-android-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPhonePingResult({
          reachable: false,
          status_code: res.status,
          error: data.detail || `Backend returned HTTP ${res.status}. Restart FastAPI (python main.py) to load the new endpoint.`,
        });
      } else {
        setPhonePingResult(data);
      }
    } catch {
      setPhonePingResult({ reachable: false, error: 'Could not connect to FastAPI backend on port 8000.' });
    } finally {
      setPingingPhone(false);
    }
  };

  const handleTriggerTestCall = async () => {
    if (!user?.phone) return;
    setTestLoading(true);
    setStatusBanner('');
    try {
      const res = await fetch(`${FASTAPI_URL}/api/ivr/trigger`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: user.phone,
          category: 'disease',
          title: 'Leaf Blast (Test Alert)',
          summary: `Test IVR alert for ${user.crop || 'Rice'}. Leaf Blast symptoms simulated with 94 percent confidence.`,
          details: 'Spindle-shaped lesions with gray centers and dark brown margins on leaves.',
          treatment_steps: [
            'Apply Tricyclazole 75 WP at early symptom onset.',
            'Avoid excessive nitrogen fertilizer application.',
          ],
          severity: 'high',
          is_alert: true,
          force: true,
        }),
      });
      const data = await res.json();
      if (data.dispatched) {
        if (data.fallback_reason) {
          setStatusBanner(`⚠️ Phone gateway failed (${data.fallback_reason}). Logged in Simulator instead.`);
        } else {
          setStatusBanner(
            data.provider === 'simulator'
              ? `Test alert logged (${data.status}, SMS: ${data.sms_status}) for ${data.to_number}.`
              : `✅ Sent via ${data.provider.toUpperCase()} to ${data.to_number} (Call: ${data.status}, SMS: ${data.sms_status})!`
          );
        }
        if (data.provider === 'simulator') {
          const callsRes = await fetch(`${FASTAPI_URL}/api/ivr/calls?phone=${encodeURIComponent(user.phone)}&limit=1`);
          if (callsRes.ok) {
            const cData = await callsRes.json();
            const latest = (cData.calls || [])[0];
            if (latest) {
              seenCallIdsRef.current.add(latest.call_id);
              setActiveCall(latest);
              setCallConnected(false);
              setTranscript(latest.current_prompt || latest.scripts?.greeting || '');
            }
          }
        }
        fetchHistoryAndPending();
      } else {
        setStatusBanner(data.reason || 'Call could not be dispatched.');
      }
    } catch {
      setStatusBanner('Failed to reach FastAPI IVR service on port 8000.');
    } finally {
      setTestLoading(false);
    }
  };

  const handleAnswerCall = () => {
    if (!activeCall) return;
    setCallConnected(true);
    const greeting = activeCall.current_prompt || activeCall.scripts?.greeting || activeCall.summary;
    setTranscript(greeting);
    speakText(greeting, voiceAudioEnabled);
  };

  const handleDismissCall = async () => {
    if (!activeCall) return;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    try {
      await fetch(`${FASTAPI_URL}/api/ivr/calls/${activeCall.call_id}/acknowledge?status=completed`, {
        method: 'POST',
      });
    } catch {
      // Ignore
    }
    setActiveCall(null);
    setCallConnected(false);
    fetchHistoryAndPending();
  };

  const handlePressKey = async (digit) => {
    if (!activeCall) return;
    playDtmfTone(digit);
    try {
      const res = await fetch(`${FASTAPI_URL}/api/ivr/calls/${activeCall.call_id}/dtmf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ digit }),
      });
      if (res.ok) {
        const data = await res.json();
        setTranscript(data.spoken_response);
        speakText(data.spoken_response, voiceAudioEnabled);
        if (data.ended) {
          setTimeout(() => {
            setActiveCall(null);
            setCallConnected(false);
            fetchHistoryAndPending();
          }, 2600);
        }
      }
    } catch {
      // Ignore
    }
  };

  if (!user) return null;

  const triggers = subscriber?.triggers || {
    disease: true,
    esp32: true,
    post_harvest: true,
    weather_precare: true,
  };

  return (
    <>
      {/* Live Floating Incoming / Connected IVR Simulator Phone Widget */}
      {activeCall && (
        <div style={styles.phoneToast}>
          <div style={styles.phoneHeader}>
            <div>
              <div style={styles.phoneBadge}>
                {callConnected ? '🟢 IVR CALL CONNECTED' : '📞 INCOMING AGRICARE IVR CALL'}
              </div>
              <div style={styles.phoneTitle}>{activeCall.title}</div>
              <div style={styles.phoneSub}>
                Calling {activeCall.to_number} • {activeCall.farmer_name}
              </div>
            </div>
            <button onClick={handleDismissCall} style={styles.phoneCloseBtn} title="Close Call">
              ✕
            </button>
          </div>

          {!callConnected ? (
            <div style={styles.ringingBox}>
              <p style={{ margin: '0 0 12px 0', fontSize: '0.88rem', color: '#cbd5e1' }}>
                {activeCall.summary}
              </p>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={handleAnswerCall} style={styles.answerBtn}>
                  📞 Answer &amp; Listen
                </button>
                <button onClick={handleDismissCall} style={styles.declineBtn}>
                  Dismiss
                </button>
              </div>
            </div>
          ) : (
            <div style={styles.connectedBox}>
              <div style={styles.transcriptBox}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', color: '#34d399' }}>
                    IVR VOICE PROMPT
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      onClick={() => speakText(transcript, true)}
                      style={styles.miniBtn}
                    >
                      🔊 Replay Audio
                    </button>
                    <button
                      onClick={() => {
                        const next = !voiceAudioEnabled;
                        setVoiceAudioEnabled(next);
                        if (!next && 'speechSynthesis' in window) window.speechSynthesis.cancel();
                      }}
                      style={styles.miniBtn}
                    >
                      {voiceAudioEnabled ? 'Mute TTS' : 'Unmute TTS'}
                    </button>
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: 1.45, color: '#f8fafc' }}>
                  {transcript}
                </p>
              </div>

              <div style={styles.keypadGrid}>
                <button onClick={() => handlePressKey('1')} style={styles.keyBtn}>
                  <span style={styles.keyDigit}>1</span>
                  <span style={styles.keyLabel}>Diagnosis</span>
                </button>
                <button onClick={() => handlePressKey('2')} style={styles.keyBtn}>
                  <span style={styles.keyDigit}>2</span>
                  <span style={styles.keyLabel}>Treatment</span>
                </button>
                <button onClick={() => handlePressKey('3')} style={styles.keyBtn}>
                  <span style={styles.keyDigit}>3</span>
                  <span style={styles.keyLabel}>Repeat</span>
                </button>
                <button onClick={() => handlePressKey('0')} style={{ ...styles.keyBtn, background: '#dc2626', borderColor: '#ef4444' }}>
                  <span style={styles.keyDigit}>0</span>
                  <span style={styles.keyLabel}>Acknowledge</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* IVR Control Center Modal */}
      {isOpen && (
        <div className="modal-overlay active" style={{ zIndex: 1200 }}>
          <div className="modal-content" style={{ maxWidth: '640px', width: '94%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#18181b', fontWeight: '700' }}>
                  Phone Call &amp; SMS Alerts
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.84rem', color: '#52525b' }}>
                  Dispatch phone calls and SMS messages to your logged-in number when crop issues are detected.
                </p>
              </div>
              <button
                onClick={onClose}
                style={{ background: '#f4f4f5', border: '1px solid #e4e2da', borderRadius: '6px', width: '30px', height: '30px', cursor: 'pointer', color: '#52525b' }}
              >
                ✕
              </button>
            </div>

            {/* Active Number & Provider Status */}
            <div style={styles.statusCard}>
              <div>
                <div style={{ fontSize: '0.78rem', color: '#475569', fontWeight: '600' }}>REGISTERED NUMBER (CALL + SMS)</div>
                <div style={{ fontSize: '1.15rem', fontWeight: '700', color: '#0f172a' }}>
                  {subscriber?.phone_e164 || `+91${user.phone}`}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#059669', marginTop: '2px' }}>
                  {providerInfo.configured
                    ? `Active Provider: ${providerInfo.label || providerInfo.mode}`
                    : 'Built-in Call & SMS Simulator Active (no work email or paid account needed)'}
                </div>
              </div>
              <button
                onClick={handleTriggerTestCall}
                disabled={testLoading}
                style={styles.testCallBtn}
              >
                {testLoading ? 'Dispatching...' : 'Send Test Call & SMS'}
              </button>
            </div>

            {statusBanner && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', padding: '10px 12px', borderRadius: '8px', fontSize: '0.86rem', marginBottom: '14px' }}>
                {statusBanner}
              </div>
            )}

            {/* Settings Section */}
            <div style={styles.sectionBox}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div>
                  <div style={{ fontWeight: '700', color: '#0f172a' }}>Automatic Call &amp; SMS on Issues</div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>Call &amp; SMS my number only when an issue is detected</div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: '700' }}>
                  <input
                    type="checkbox"
                    checked={subscriber?.ivr_enabled ?? true}
                    disabled={saving}
                    onChange={(e) => handleUpdateSettings({ ivr_enabled: e.target.checked })}
                  />
                  <span>{(subscriber?.ivr_enabled ?? true) ? 'Enabled' : 'Paused'}</span>
                </label>
              </div>

              {!providerInfo.configured && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', padding: '8px 10px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <div>
                    <div style={{ fontWeight: '600', fontSize: '0.84rem', color: '#0f172a' }}>In-Browser Fake Call Popup (Demo Only)</div>
                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Off by default so no fake calls pop up; alerts still log below</div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: '600' }}>
                    <input
                      type="checkbox"
                      checked={simulatorPopupEnabled}
                      onChange={(e) => setSimulatorPopupEnabled(e.target.checked)}
                    />
                    <span>{simulatorPopupEnabled ? 'On' : 'Off'}</span>
                  </label>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={styles.fieldLabel}>Default Country Code</label>
                  <select
                    value={subscriber?.country_code || '+91'}
                    disabled={saving}
                    onChange={(e) => handleUpdateSettings({ country_code: e.target.value })}
                    style={styles.selectInput}
                  >
                    <option value="+91">+91 (India)</option>
                    <option value="+1">+1 (US / Canada)</option>
                    <option value="+44">+44 (United Kingdom)</option>
                    <option value="+66">+66 (Thailand)</option>
                    <option value="+61">+61 (Australia)</option>
                  </select>
                </div>
                <div>
                  <label style={styles.fieldLabel}>Delivery Channel</label>
                  <select
                    value={subscriber?.delivery_mode || 'both'}
                    disabled={saving}
                    onChange={(e) => handleUpdateSettings({ delivery_mode: e.target.value })}
                    style={styles.selectInput}
                  >
                    <option value="both">Call + SMS (Both)</option>
                    <option value="call_only">IVR Voice Call Only</option>
                    <option value="sms_only">SMS Alert Only</option>
                  </select>
                </div>
                <div>
                  <label style={styles.fieldLabel}>When to Notify</label>
                  <select
                    value={subscriber?.alert_mode || 'alerts_only'}
                    disabled={saving}
                    onChange={(e) => handleUpdateSettings({ alert_mode: e.target.value })}
                    style={styles.selectInput}
                  >
                    <option value="alerts_only">Issues Detected Only (Recommended)</option>
                    <option value="all_detections">Every Scan (Including Healthy)</option>
                  </select>
                </div>
              </div>

              <div>
                <div style={styles.fieldLabel}>Detection Modules</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '6px' }}>
                  {[
                    ['disease', 'Plant Disease Detection'],
                    ['esp32', 'ESP32-CAM Field Scans'],
                    ['post_harvest', 'Post-Harvest Quality & Spoilage'],
                    ['weather_precare', 'Pre-Care Weather & CV Alerts'],
                  ].map(([key, label]) => (
                    <label key={key} style={styles.checkPill}>
                      <input
                        type="checkbox"
                        checked={Boolean(triggers[key])}
                        disabled={saving}
                        onChange={(e) =>
                          handleUpdateSettings({
                            triggers: { ...triggers, [key]: e.target.checked },
                          })
                        }
                      />
                      <span style={{ fontSize: '0.84rem' }}>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Android Phone Wi-Fi Gateway Setup (Free, Zero Work Email) */}
            <div style={{ background: '#f7f6f2', border: '1px solid #e4e2da', borderRadius: '10px', padding: '12px 14px', marginBottom: '14px' }}>
              <div style={{ fontWeight: '700', fontSize: '0.88rem', color: '#18181b', marginBottom: '4px' }}>
                Android Phone Wi-Fi Gateway (Termux / MacroDroid)
              </div>
              <div style={{ fontSize: '0.78rem', color: '#52525b', marginBottom: '8px', lineHeight: 1.4 }}>
                Run <code>python ~/termux_gateway.py</code> in Termux on your Android phone (same Wi-Fi/hotspot), then paste the URL below:
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="url"
                  value={androidWebhookInput}
                  onChange={(e) => setAndroidWebhookInput(e.target.value)}
                  placeholder="http://192.168.137.45:8080/alert"
                  style={{ flex: 1, minWidth: '210px', padding: '8px 10px', borderRadius: '7px', border: '1px solid #d4d2c9', fontSize: '0.84rem', background: '#fff', fontFamily: 'IBM Plex Mono, monospace' }}
                />
                <button
                  type="button"
                  onClick={handleSaveAndroidWebhook}
                  disabled={saving}
                  style={{ background: '#1b4332', color: '#fff', border: 'none', borderRadius: '7px', padding: '8px 12px', fontWeight: '600', fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  Save URL
                </button>
                <button
                  type="button"
                  onClick={handleTestAndroidWebhook}
                  disabled={pingingPhone}
                  style={{ background: '#ffffff', color: '#18181b', border: '1px solid #d4d2c9', borderRadius: '7px', padding: '8px 12px', fontWeight: '600', fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  {pingingPhone ? 'Checking...' : 'Ping Phone'}
                </button>
              </div>
              {phonePingResult && (
                <div style={{ marginTop: '8px', fontSize: '0.78rem', color: phonePingResult.reachable ? '#1b4332' : '#b91c1c', fontWeight: '600' }}>
                  {phonePingResult.reachable
                    ? `Connected to phone gateway (${phonePingResult.tested_url})`
                    : `Not reachable (${phonePingResult.error || `HTTP ${phonePingResult.status_code}`}). Ensure phone is on the same Wi-Fi/hotspot and termux_gateway.py is running.`}
                </div>
              )}
            </div>

            {/* Call & SMS History */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <h4 style={{ margin: 0, color: '#0f172a' }}>Recent Call &amp; SMS Log ({calls.length})</h4>
                <button
                  onClick={fetchHistoryAndPending}
                  style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '4px 10px', fontSize: '0.78rem', cursor: 'pointer' }}
                >
                  Refresh
                </button>
              </div>

              {calls.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '18px', color: '#64748b', background: '#f8fafc', borderRadius: '10px', fontSize: '0.86rem' }}>
                  No Call or SMS alerts triggered yet. Run a scan or click &ldquo;Send Test Call &amp; SMS&rdquo; above.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {calls.map((c) => (
                    <div key={c.call_id} style={styles.callLogItem}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>{c.title}</strong>
                        <span style={{ fontSize: '0.72rem', fontWeight: '700', padding: '2px 8px', borderRadius: '999px', background: c.severity === 'high' ? '#fee2e2' : '#e0f2fe', color: c.severity === 'high' ? '#b91c1c' : '#0369a1' }}>
                          {c.provider.toUpperCase()} • Call: {c.status} • SMS: {c.sms_status || 'n/a'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '4px' }}>{c.summary}</div>
                      {c.twilio_fallback_reason && (
                        <div style={{ fontSize: '0.76rem', color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', padding: '5px 8px', borderRadius: '6px', marginTop: '6px' }}>
                          ⚠️ <strong>Gateway Error:</strong> {c.twilio_fallback_reason}
                        </div>
                      )}
                      {c.sms_body && (
                        <div style={{ fontSize: '0.77rem', color: '#0f766e', background: '#f0fdfa', border: '1px solid #ccfbf1', padding: '6px 8px', borderRadius: '6px', marginTop: '6px' }}>
                          💬 <strong>SMS:</strong> {c.sms_body}
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', fontSize: '0.74rem', color: '#64748b' }}>
                        <span>To: {c.to_number} • {new Date(c.created_at).toLocaleTimeString()}</span>
                        {c.call_enabled !== false && (
                          <button
                            onClick={() => {
                              setActiveCall(c);
                              setCallConnected(true);
                              setTranscript(c.current_prompt || c.scripts?.greeting || c.summary);
                              speakText(c.current_prompt || c.scripts?.greeting || c.summary, voiceAudioEnabled);
                            }}
                            style={{ background: '#0f172a', color: '#fff', border: 'none', borderRadius: '6px', padding: '3px 9px', cursor: 'pointer', fontSize: '0.74rem' }}
                          >
                            Open Keypad / Replay
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const styles = {
  phoneToast: {
    position: 'fixed',
    bottom: '22px',
    right: '22px',
    width: '360px',
    maxWidth: 'calc(100vw - 28px)',
    background: 'linear-gradient(145deg, #0f172a, #1e293b)',
    color: '#ffffff',
    borderRadius: '16px',
    padding: '16px',
    boxShadow: '0 20px 45px rgba(15, 23, 42, 0.45)',
    border: '1px solid rgba(52, 211, 153, 0.45)',
    zIndex: 1300,
  },
  phoneHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '10px',
  },
  phoneBadge: {
    fontSize: '0.7rem',
    fontWeight: '800',
    letterSpacing: '0.05em',
    color: '#34d399',
    marginBottom: '4px',
  },
  phoneTitle: {
    fontSize: '1.02rem',
    fontWeight: '700',
    color: '#f8fafc',
  },
  phoneSub: {
    fontSize: '0.78rem',
    color: '#94a3b8',
    marginTop: '2px',
  },
  phoneCloseBtn: {
    background: 'rgba(255,255,255,0.1)',
    border: 'none',
    color: '#e2e8f0',
    borderRadius: '8px',
    width: '28px',
    height: '28px',
    cursor: 'pointer',
  },
  ringingBox: {
    marginTop: '12px',
    paddingTop: '12px',
    borderTop: '1px solid rgba(255,255,255,0.12)',
  },
  answerBtn: {
    flex: 1,
    background: '#10b981',
    color: '#ffffff',
    border: 'none',
    borderRadius: '10px',
    padding: '10px 12px',
    fontWeight: '700',
    cursor: 'pointer',
    fontSize: '0.88rem',
  },
  declineBtn: {
    background: 'rgba(255,255,255,0.12)',
    color: '#e2e8f0',
    border: 'none',
    borderRadius: '10px',
    padding: '10px 14px',
    fontWeight: '600',
    cursor: 'pointer',
    fontSize: '0.85rem',
  },
  connectedBox: {
    marginTop: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  transcriptBox: {
    background: 'rgba(15, 23, 42, 0.7)',
    border: '1px solid rgba(148, 163, 184, 0.25)',
    borderRadius: '10px',
    padding: '10px',
  },
  miniBtn: {
    background: 'rgba(255,255,255,0.12)',
    color: '#e2e8f0',
    border: 'none',
    borderRadius: '6px',
    padding: '2px 7px',
    fontSize: '0.7rem',
    cursor: 'pointer',
  },
  keypadGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '8px',
  },
  keyBtn: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '8px 4px',
    borderRadius: '10px',
    background: '#334155',
    border: '1px solid #475569',
    color: '#ffffff',
    cursor: 'pointer',
  },
  keyDigit: {
    fontSize: '1.05rem',
    fontWeight: '800',
  },
  keyLabel: {
    fontSize: '0.66rem',
    color: '#cbd5e1',
    marginTop: '2px',
  },
  statusCard: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    background: '#edf4ef',
    border: '1px solid #c4dacb',
    borderRadius: '10px',
    padding: '14px',
    marginBottom: '14px',
  },
  testCallBtn: {
    background: '#1b4332',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '9px 14px',
    fontWeight: '600',
    cursor: 'pointer',
    fontSize: '0.85rem',
  },
  sectionBox: {
    background: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '12px',
    padding: '14px',
    marginBottom: '16px',
  },
  fieldLabel: {
    display: 'block',
    fontSize: '0.78rem',
    fontWeight: '700',
    color: '#475569',
    marginBottom: '4px',
  },
  selectInput: {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    fontSize: '0.85rem',
  },
  checkPill: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    background: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '8px 10px',
    cursor: 'pointer',
  },
  callLogItem: {
    background: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '10px',
    padding: '10px 12px',
  },
};


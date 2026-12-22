(() => {
  'use strict';

  const clientId = localStorage.getItem('celcam_phone_id') || (`phone-${crypto.randomUUID()}`);
  localStorage.setItem('celcam_phone_id', clientId);

  const $ = (id) => document.getElementById(id);
  const connDot = $('connDot');
  const connText = $('connText');
  const insecureWarn = $('insecureWarn');
  const btnSwitchHttps = $('btnSwitchHttps');
  const errorBanner = $('errorBanner');
  const readyCard = $('readyCard');
  const readySubtext = $('readySubtext');
  const streamingCard = $('streamingCard');
  const localVideo = $('localVideo');
  const streamModeLabel = $('streamModeLabel');
  const deviceNameInput = $('deviceNameInput');
  const btnSaveName = $('btnSaveName');
  const btnStartProactive = $('btnStartProactive');
  const btnFlip = $('btnFlip');
  const btnTorch = $('btnTorch');
  const btnAudio = $('btnAudio');
  const btnDim = $('btnDim');
  const btnStop = $('btnStop');
  const permModal = $('permModal');
  const permTitle = $('permTitle');
  const permDesc = $('permDesc');
  const permAudioCheck = $('permAudioCheck');
  const btnAllowPerm = $('btnAllowPerm');
  const btnDenyPerm = $('btnDenyPerm');
  const dimOverlay = $('dimOverlay');
  const frameCanvas = $('frameCanvas');

  function guessDeviceName() {
    const saved = localStorage.getItem('celcam_phone_name');
    if (saved) return saved;
    const ua = navigator.userAgent || '';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/SM-[A-Z0-9]+/i.test(ua)) return 'Samsung Galaxy';
    if (/Android/i.test(ua)) return 'Celular Android';
    return 'Celular';
  }

  let deviceName = guessDeviceName();
  deviceNameInput.value = deviceName;

  let eventSource = null;
  let pendingRequest = null; // { pcId, pcLabel, options }
  let activePcId = null;
  let localStream = null;
  let pc = null;
  let pendingCandidates = [];
  let facingMode = 'environment';
  let currentResolution = '720p';
  let audioEnabled = false;
  let torchOn = false;
  let mjpegTimer = null;
  let mjpegInFlight = false;
  let currentTransport = 'webrtc';
  let wakeLock = null;

  const hasCameraApi = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  function checkSecureContext() {
    if (!window.isSecureContext || !hasCameraApi) {
      insecureWarn.classList.remove('hidden');
      const host = location.hostname || '127.0.0.1';
      btnSwitchHttps.href = `https://${host}:8443/celular`;
    }
  }

  function showError(msg) {
    errorBanner.textContent = msg;
    errorBanner.classList.remove('hidden');
  }

  function clearError() {
    errorBanner.classList.add('hidden');
    errorBanner.textContent = '';
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {}
  }

  function releaseWakeLock() {
    try {
      if (wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch {}
  }

  function getVideoConstraints(res = currentResolution, facing = facingMode) {
    const map = {
      '480p': { width: { ideal: 640 }, height: { ideal: 480 } },
      '720p': { width: { ideal: 1280 }, height: { ideal: 720 } },
      '1080p': { width: { ideal: 1920 }, height: { ideal: 1080 } },
    };
    const dims = map[res] || map['720p'];
    return {
      ...dims,
      facingMode: { ideal: facing },
      frameRate: { ideal: 30, max: 30 },
    };
  }

  async function listCameras() {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({ id: d.deviceId, label: d.label || `Câmera ${idx + 1}` }));
    } catch {
      return [];
    }
  }

  async function registerDevice(status = 'ready') {
    const cameras = await listCameras();
    try {
      await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          name: deviceName,
          status,
          facingMode,
          cameras,
          secureContext: window.isSecureContext,
          hasCameraApi,
          transport: currentTransport,
          audioEnabled,
        }),
      });
    } catch {}
  }

  async function sendSignal(to, type, data = {}) {
    await fetch('/api/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: clientId, to, type, data }),
    });
  }

  function stopMjpegLoop() {
    if (mjpegTimer) {
      clearInterval(mjpegTimer);
      mjpegTimer = null;
    }
    mjpegInFlight = false;
  }

  function startMjpegLoop(resolution = currentResolution) {
    stopMjpegLoop();
    currentTransport = 'mjpeg';
    streamModeLabel.textContent = 'Transmitindo (Modo compatível)';
    sendSignal(activePcId || '', 'status', { status: 'streaming', transport: 'mjpeg' }).catch(() => {});

    const maxWidth = resolution === '1080p' ? 1280 : (resolution === '480p' ? 640 : 960);

    mjpegTimer = setInterval(() => {
      if (mjpegInFlight || !localStream || !localVideo.videoWidth) return;
      const vw = localVideo.videoWidth;
      const vh = localVideo.videoHeight;
      const scale = Math.min(1, maxWidth / vw);
      const cw = Math.round(vw * scale);
      const ch = Math.round(vh * scale);

      frameCanvas.width = cw;
      frameCanvas.height = ch;
      const ctx = frameCanvas.getContext('2d');
      ctx.drawImage(localVideo, 0, 0, cw, ch);

      mjpegInFlight = true;
      frameCanvas.toBlob(async (blob) => {
        try {
          if (blob && localStream) {
            await fetch(`/api/frame?deviceId=${encodeURIComponent(clientId)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'image/jpeg' },
              body: blob,
            });
          }
        } catch {}
        finally {
          mjpegInFlight = false;
        }
      }, 'image/jpeg', 0.68);
    }, 50); // ~20 FPS (limite real depende de encode/rede; mjpegInFlight evita fila)
  }

  async function createAndSendOffer(targetPcId) {
    if (!localStream || !targetPcId) return;
    stopMjpegLoop();
    currentTransport = 'webrtc';

    if (pc) {
      try { pc.close(); } catch {}
      pc = null;
    }
    pendingCandidates = [];

    const peer = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    });
    pc = peer;

    for (const track of localStream.getTracks()) {
      peer.addTrack(track, localStream);
    }

    peer.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendSignal(targetPcId, 'candidate', { candidate: ev.candidate }).catch(() => {});
      }
    };

    peer.onconnectionstatechange = () => {
      if (peer !== pc) return;
      if (peer.connectionState === 'connected') {
        streamModeLabel.textContent = 'Transmitindo ao vivo (WebRTC)';
        sendSignal('', 'status', { status: 'streaming', transport: 'webrtc' }).catch(() => {});
      } else if (peer.connectionState === 'failed') {
        startMjpegLoop(currentResolution);
        sendSignal(targetPcId, 'control', { action: 'mjpeg-ready' }).catch(() => {});
      }
    };

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await sendSignal(targetPcId, 'offer', { sdp: peer.localDescription });
  }

  async function startCameraCapture(withAudio = false, res = currentResolution, facing = facingMode) {
    clearError();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Navegador sem suporte à câmera ou página aberta sem HTTPS.');
    }

    const constraints = {
      video: getVideoConstraints(res, facing),
      audio: withAudio ? { echoCancellation: true, noiseSuppression: true } : false,
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (localStream) {
      for (const t of localStream.getTracks()) t.stop();
    }
    localStream = stream;
    audioEnabled = stream.getAudioTracks().length > 0;
    localVideo.srcObject = stream;
    await localVideo.play().catch(() => {});
    btnAudio.textContent = audioEnabled ? '🔊 Microfone' : '🔇 Microfone';
    btnAudio.classList.toggle('active', audioEnabled);

    readyCard.classList.add('hidden');
    streamingCard.classList.remove('hidden');
    connDot.className = 'dot live';
    connText.textContent = 'Transmitindo';
    requestWakeLock();
    return stream;
  }

  function stopStreaming(notifyPc = true) {
    stopMjpegLoop();
    if (pc) {
      try { pc.close(); } catch {}
      pc = null;
    }
    if (localStream) {
      for (const t of localStream.getTracks()) t.stop();
      localStream = null;
    }
    localVideo.srcObject = null;
    torchOn = false;
    btnTorch.classList.remove('active');
    dimOverlay.classList.add('hidden');
    streamingCard.classList.add('hidden');
    readyCard.classList.remove('hidden');
    connDot.className = 'dot on';
    connText.textContent = 'Conectado';
    releaseWakeLock();

    if (notifyPc && activePcId) {
      sendSignal(activePcId, 'control', { action: 'stopped' }).catch(() => {});
    }
    activePcId = null;
    pendingRequest = null;
    registerDevice('ready');
  }

  async function switchCamera() {
    if (!localStream) return;
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    try {
      const oldStream = localStream;
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: getVideoConstraints(currentResolution, facingMode),
        audio: audioEnabled,
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (pc && newVideoTrack) {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) await sender.replaceTrack(newVideoTrack);
      }
      if (audioEnabled && newStream.getAudioTracks()[0] && pc) {
        const aSender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (aSender) await aSender.replaceTrack(newStream.getAudioTracks()[0]);
      }
      for (const t of oldStream.getTracks()) t.stop();
      localStream = newStream;
      localVideo.srcObject = newStream;
      await localVideo.play().catch(() => {});
      torchOn = false;
      btnTorch.classList.remove('active');
      sendSignal('', 'status', { status: 'streaming', facingMode }).catch(() => {});
    } catch (err) {
      showError('Não foi possível trocar a câmera: ' + (err.message || err));
    }
  }

  async function applyResolution(res) {
    currentResolution = res;
    if (!localStream) return;
    const videoTrack = localStream.getVideoTracks()[0];
    if (!videoTrack) return;
    const map = { '480p': [640, 480], '720p': [1280, 720], '1080p': [1920, 1080] };
    const [w, h] = map[res] || [1280, 720];
    try {
      await videoTrack.applyConstraints({ width: { ideal: w }, height: { ideal: h } });
    } catch {}
  }

  async function toggleTorch(desiredState = null) {
    if (!localStream) return;
    const videoTrack = localStream.getVideoTracks()[0];
    if (!videoTrack || !videoTrack.getCapabilities) {
      showError('Lanterna não suportada por este navegador/câmera.');
      return;
    }
    const caps = videoTrack.getCapabilities();
    if (!caps.torch) {
      showError('Lanterna não disponível nesta câmera (geralmente só na traseira no Android Chrome).');
      return;
    }
    const next = desiredState === null ? !torchOn : Boolean(desiredState);
    try {
      await videoTrack.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      btnTorch.classList.toggle('active', torchOn);
      clearError();
    } catch {
      showError('Não foi possível controlar a lanterna.');
    }
  }

  async function toggleAudio() {
    if (!localStream) return;
    const tracks = localStream.getAudioTracks();
    if (tracks.length > 0) {
      audioEnabled = !audioEnabled;
      tracks.forEach((t) => { t.enabled = audioEnabled; });
    } else {
      try {
        const aStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const aTrack = aStream.getAudioTracks()[0];
        if (aTrack) {
          localStream.addTrack(aTrack);
          if (pc) pc.addTrack(aTrack, localStream);
          audioEnabled = true;
          if (activePcId && pc) await createAndSendOffer(activePcId);
        }
      } catch {
        showError('Permissão de microfone negada.');
      }
    }
    btnAudio.textContent = audioEnabled ? '🔊 Microfone' : '🔇 Microfone';
    btnAudio.classList.toggle('active', audioEnabled);
    sendSignal('', 'status', { audioEnabled }).catch(() => {});
  }

  // --- SSE Signaling ---

  function connectEvents() {
    if (eventSource) {
      try { eventSource.close(); } catch {}
    }
    eventSource = new EventSource(`/api/events?role=phone&clientId=${encodeURIComponent(clientId)}`);

    eventSource.addEventListener('connected', () => {
      connDot.className = localStream ? 'dot live' : 'dot on';
      connText.textContent = localStream ? 'Transmitindo' : 'Conectado ao PC';
      registerDevice(localStream ? 'streaming' : 'ready');
    });

    eventSource.addEventListener('scan-ping', () => {
      sendSignal('', 'scan-pong', {
        name: deviceName,
        status: localStream ? 'streaming' : (pendingRequest ? 'awaiting_permission' : 'ready'),
      }).catch(() => {});
    });

    eventSource.addEventListener('permission-request', (ev) => {
      const data = JSON.parse(ev.data);
      pendingRequest = data;
      activePcId = data.pcId;
      permTitle.textContent = 'Permitir acesso à câmera?';
      permDesc.innerHTML = `O computador <strong>${escapeHtml(data.pcLabel || 'PC (127.0.0.1)')}</strong> está pedindo para usar a câmera deste celular como webcam.`;
      permAudioCheck.checked = Boolean(data.options?.audio);
      permModal.classList.remove('hidden');
      try { navigator.vibrate?.([140, 60, 140]); } catch {}
    });

    eventSource.addEventListener('answer', async (ev) => {
      const msg = JSON.parse(ev.data);
      if (!pc || !msg.sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const c of pendingCandidates) {
          try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
        }
        pendingCandidates = [];
      } catch (err) {
        console.error('Erro ao aplicar answer:', err);
      }
    });

    eventSource.addEventListener('candidate', async (ev) => {
      const msg = JSON.parse(ev.data);
      if (!msg.candidate) return;
      if (pc && pc.remoteDescription) {
        try { await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)); } catch {}
      } else {
        pendingCandidates.push(msg.candidate);
      }
    });

    eventSource.addEventListener('control', async (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.action === 'stop' || msg.action === 'pc-disconnected') {
        permModal.classList.add('hidden');
        stopStreaming(false);
        readySubtext.textContent = 'Conexão encerrada pelo PC. Aguardando nova solicitação.';
      } else if (msg.action === 'switch-camera') {
        switchCamera();
      } else if (msg.action === 'resolution' && msg.value) {
        applyResolution(msg.value);
      } else if (msg.action === 'torch') {
        toggleTorch(msg.value);
      } else if (msg.action === 'audio') {
        if (!audioEnabled) toggleAudio();
      } else if (msg.action === 'start-mjpeg') {
        if (localStream) startMjpegLoop(msg.resolution || currentResolution);
      } else if (msg.action === 'request-offer') {
        if (localStream && msg.from) {
          activePcId = msg.from;
          createAndSendOffer(msg.from).catch(() => startMjpegLoop(currentResolution));
        }
      }
    });

    eventSource.onerror = () => {
      connDot.className = 'dot warn';
      connText.textContent = 'Reconectando...';
    };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[m]));
  }

  // --- UI Events ---

  btnSaveName.addEventListener('click', () => {
    const val = deviceNameInput.value.trim();
    if (!val) return;
    deviceName = val.slice(0, 48);
    localStorage.setItem('celcam_phone_name', deviceName);
    registerDevice(localStream ? 'streaming' : 'ready');
    btnSaveName.textContent = 'Salvo!';
    setTimeout(() => { btnSaveName.textContent = 'Salvar'; }, 1400);
  });

  btnAllowPerm.addEventListener('click', async () => {
    const req = pendingRequest;
    const withAudio = permAudioCheck.checked;
    permModal.classList.add('hidden');
    if (!req) return;

    try {
      currentResolution = req.options?.resolution || '720p';
      facingMode = req.options?.facingMode || 'environment';
      await startCameraCapture(withAudio, currentResolution, facingMode);

      await fetch('/api/permission-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: clientId,
          pcId: req.pcId,
          allowed: true,
          audioEnabled,
        }),
      });

      pendingRequest = null;
      await registerDevice('streaming');
      await createAndSendOffer(req.pcId);
    } catch (err) {
      showError('Não foi possível acessar a câmera: ' + (err.message || err));
      await fetch('/api/permission-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: clientId,
          pcId: req.pcId,
          allowed: false,
          reason: err.message || 'Erro ao abrir câmera',
        }),
      }).catch(() => {});
      pendingRequest = null;
      stopStreaming(false);
    }
  });

  btnDenyPerm.addEventListener('click', async () => {
    const req = pendingRequest;
    permModal.classList.add('hidden');
    pendingRequest = null;
    if (!req) return;
    await fetch('/api/permission-response', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: clientId,
        pcId: req.pcId,
        allowed: false,
        reason: 'Recusado pelo usuário',
      }),
    }).catch(() => {});
  });

  btnStartProactive.addEventListener('click', async () => {
    try {
      await startCameraCapture(false, currentResolution, facingMode);
      await registerDevice('streaming');
      sendSignal('', 'phone-ready-stream', { transport: 'webrtc' }).catch(() => {});
      streamModeLabel.textContent = 'Pronto! Aguardando PC...';
    } catch (err) {
      showError('Não foi possível abrir a câmera: ' + (err.message || err));
    }
  });

  btnFlip.addEventListener('click', switchCamera);
  btnTorch.addEventListener('click', () => toggleTorch(null));
  btnAudio.addEventListener('click', toggleAudio);
  btnDim.addEventListener('click', () => dimOverlay.classList.remove('hidden'));
  dimOverlay.addEventListener('click', () => dimOverlay.classList.add('hidden'));
  btnStop.addEventListener('click', () => stopStreaming(true));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && localStream) {
      requestWakeLock();
    }
  });

  // Init
  checkSecureContext();
  connectEvents();
})();

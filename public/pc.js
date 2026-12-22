import { CelCamTracker } from '/tracking.js';
import { Studio3DViewer } from '/studio3d.js';
import { exportBVH, exportBlenderScript, exportJSON } from '/exporters.js';

(() => {
  'use strict';

  const pcId = sessionStorage.getItem('celcam_pc_id') || (`pc-${crypto.randomUUID()}`);
  sessionStorage.setItem('celcam_pc_id', pcId);

  const isWebcamOnly = Boolean(window.CELCAM_WEBCAM_ONLY);

  // Elements
  const $ = (id) => document.getElementById(id);
  const serverDot = $('serverDot');
  const serverStatusText = $('serverStatusText');
  const deviceCountBadge = $('deviceCountBadge');
  const remoteVideo = $('remoteVideo');
  const remoteMjpeg = $('remoteMjpeg');
  const remoteCanvas = $('remoteCanvas');
  const liveHud = $('liveHud');
  const hudMetrics = $('hudMetrics');
  const hmFps = $('hmFps');
  const hmLat = $('hmLat');
  const hmRes = $('hmRes');
  const hudDeviceName = $('hudDeviceName');
  const hudTransport = $('hudTransport');
  const idleOverlay = $('idleOverlay');
  const waitingOverlay = $('waitingOverlay');
  const waitingTitle = $('waitingTitle');
  const waitingDesc = $('waitingDesc');
  const statStatus = $('statStatus');
  const statRes = $('statRes');
  const statFps = $('statFps');
  const statMode = $('statMode');
  const statLocalUrl = $('statLocalUrl');
  const v4l2Hint = $('v4l2Hint');

  const btnDevices = $('btnDevices');
  const btnIdleScan = $('btnIdleScan');
  const btnCloseModal = $('btnCloseModal');
  const devicesModal = $('devicesModal');
  const btnRescan = $('btnRescan');
  const radarIcon = $('radarIcon');
  const scanHeadline = $('scanHeadline');
  const scanSubtext = $('scanSubtext');
  const deviceList = $('deviceList');
  const qrContainer = $('qrContainer');
  const phoneUrlText = $('phoneUrlText');
  const btnCopyUrl = $('btnCopyUrl');
  const ipSelector = $('ipSelector');

  const btnSwitchCam = $('btnSwitchCam');
  const selectResolution = $('selectResolution');
  const btnMirror = $('btnMirror');
  const btnRotate = $('btnRotate');
  const btnTorch = $('btnTorch');
  const btnMute = $('btnMute');
  const btnSnapshot = $('btnSnapshot');
  const btnFullscreen = $('btnFullscreen');
  const btnDisconnect = $('btnDisconnect');
  const btnCancelWait = $('btnCancelWait');
  const btnOpenWebcamMode = $('btnOpenWebcamMode');
  const toastContainer = $('toastContainer');
  const snapshotCanvas = $('snapshotCanvas');

  // Tracking UI elements
  const trackingCanvas = $('trackingCanvas');
  const trackingHud = $('trackingHud');
  const trackingPanel = $('trackingPanel');
  const btnToggleTrackingPanel = $('btnToggleTrackingPanel');
  const btnQuickSkeleton = $('btnQuickSkeleton');
  const btnTrackAllOn = $('btnTrackAllOn');
  const btnTrackAllOff = $('btnTrackAllOff');
  const trackingStatusNote = $('trackingStatusNote');

  const chkTrackPose = $('chkTrackPose');
  const chkTrackHands = $('chkTrackHands');
  const chkTrackFace = $('chkTrackFace');
  const chkTrackObjects = $('chkTrackObjects');
  const chkTrackMotion = $('chkTrackMotion');

  const wrapTrackPose = $('wrapTrackPose');
  const wrapTrackHands = $('wrapTrackHands');
  const wrapTrackFace = $('wrapTrackFace');
  const wrapTrackObjects = $('wrapTrackObjects');
  const wrapTrackMotion = $('wrapTrackMotion');

  const statusTrackPose = $('statusTrackPose');
  const statusTrackHands = $('statusTrackHands');
  const statusTrackFace = $('statusTrackFace');
  const statusTrackObjects = $('statusTrackObjects');
  const statusTrackMotion = $('statusTrackMotion');

  const chkShowSkeleton = $('chkShowSkeleton');
  const chkSkeletonOnly = $('chkSkeletonOnly');
  const chkShowJoints = $('chkShowJoints');
  const chkShowFaceMesh = $('chkShowFaceMesh');
  const chkShowLabels = $('chkShowLabels');
  const selectSkeletonTheme = $('selectSkeletonTheme');
  const rangeSkeletonWidth = $('rangeSkeletonWidth');
  const rangeSkeletonWidthValue = $('rangeSkeletonWidthValue');

  // 3D Studio (Blender-style) UI elements
  const workspaceSplit = $('workspaceSplit');
  const btnToggleStudio3D = $('btnToggleStudio3D');
  const btnCloseStudio3D = $('btnCloseStudio3D');
  const studio3dSection = $('studio3dSection');
  const studio3dContainer = $('studio3dContainer');
  const selectStudio3DMode = $('selectStudio3DMode');
  const rangeStudio3DSmooth = $('rangeStudio3DSmooth');
  const btnStudio3DEnableHands = $('btnStudio3DEnableHands');
  const btnStudio3DMirror = $('btnStudio3DMirror');
  const btnStudio3DFocus = $('btnStudio3DFocus');
  const selectPoseQuality = $('selectPoseQuality');
  const s3dStatusBadge = $('s3dStatusBadge');
  const s3dRecBadge = $('s3dRecBadge');
  const btnS3DRecord = $('btnS3DRecord');
  const btnS3DPlay = $('btnS3DPlay');
  const btnS3DClear = $('btnS3DClear');
  const s3dScrubber = $('s3dScrubber');
  const s3dFrameInfo = $('s3dFrameInfo');
  const btnExportBlenderPy = $('btnExportBlenderPy');
  const btnExportBvh = $('btnExportBvh');
  const btnExportJson = $('btnExportJson');

  // State
  let eventSource = null;
  let devices = [];
  let activeDeviceId = null;
  let activeDeviceName = '';
  let pc = null;
  let pendingCandidates = [];
  let transportMode = 'idle'; // 'idle' | 'webrtc' | 'mjpeg' | 'ws'
  let iceServersPromise = null;
  let iceRestartAttempted = false;
  let mjpegFrameCount = 0;
  let mjpegLoadBound = false;
  let frameWs = null;
  let wsFrameCount = 0;
  let wsPendingFrame = null;
  let wsDecoding = false;
  let wsRetryTimer = null;
  let fallbackTimer = null;
  let statsTimer = null;
  let prevFramesDecoded = 0;
  let prevStatsTs = 0;
  const hudMetricState = { fps: null, width: 0, height: 0, inferMs: null };

  let mirrored = false;
  let rotation = 0;
  let torchOn = false;
  let muted = true;
  let currentPhoneUrl = '';

  const DEFAULT_STATUS_TEXT = {
    pose: '33 pontos + postura',
    hands: '21 pts × 2 + gestos',
    face: '478 pts + íris + emoções',
    objects: 'Caixas + rótulos PT-BR',
    motion: 'Zonas ativas + %',
  };

  function getActiveVideoSource() {
    if (transportMode === 'ws' && remoteCanvas && remoteCanvas.width > 0 && !remoteCanvas.classList.contains('hidden')) {
      return { el: remoteCanvas, width: remoteCanvas.width, height: remoteCanvas.height, kind: 'canvas', seq: wsFrameCount };
    }
    if (transportMode === 'mjpeg' && remoteMjpeg && remoteMjpeg.naturalWidth > 0 && !remoteMjpeg.classList.contains('hidden')) {
      return { el: remoteMjpeg, width: remoteMjpeg.naturalWidth, height: remoteMjpeg.naturalHeight, kind: 'img' };
    }
    if (transportMode === 'webrtc' && remoteVideo && remoteVideo.videoWidth > 0 && !remoteVideo.classList.contains('hidden')) {
      return { el: remoteVideo, width: remoteVideo.videoWidth, height: remoteVideo.videoHeight, kind: 'video' };
    }
    return null;
  }

  function updateHudMetrics(patch = {}) {
    Object.assign(hudMetricState, patch);
    if (!hudMetrics) return;
    if (hmFps) {
      hmFps.textContent = Number.isFinite(hudMetricState.fps)
        ? `⏱ Vídeo ${hudMetricState.fps} fps`
        : '⏱ Vídeo — fps';
      hmFps.classList.toggle('warn', Number.isFinite(hudMetricState.fps) && hudMetricState.fps < 15);
      hmFps.classList.toggle('bad', Number.isFinite(hudMetricState.fps) && hudMetricState.fps < 8);
    }
    if (hmRes) {
      hmRes.textContent = hudMetricState.width > 0 && hudMetricState.height > 0
        ? `⛶ ${hudMetricState.width}×${hudMetricState.height}`
        : '⛶ —';
    }
    if (hmLat) {
      const latency = hudMetricState.inferMs;
      hmLat.textContent = Number.isFinite(latency) && latency > 0
        ? `🧠 IA ~${latency} ms`
        : '🧠 IA inativa';
      hmLat.classList.toggle('warn', Number.isFinite(latency) && latency > 33);
      hmLat.classList.toggle('bad', Number.isFinite(latency) && latency > 60);
    }
  }

  function renderTrackingHud(summary, active) {
    const inferShown = summary.inferPoseMs > 0 ? summary.inferPoseMs : summary.inferMs;
    updateHudMetrics({ inferMs: active && inferShown > 0 ? inferShown : null });
    if (!trackingHud) return;
    if (!active) {
      trackingHud.classList.add('hidden');
      trackingHud.innerHTML = '';
      return;
    }
    const s = tracker.getSettings();
    const chips = [];
    if (summary.lastError) {
      chips.push(`<span class="thud-chip motion">⚠️ Erro IA: ${escapeHtml(summary.lastError.slice(0, 60))}</span>`);
    }
    if (summary.waitingVideo) {
      chips.push(`<span class="thud-chip">📷 Conecte a câmera para ver o esqueleto</span>`);
    }
    if (s.pose) {
      const label = summary.poseCount > 0 ? `Corpo: ${summary.poseHint || summary.poseCount}` : 'Corpo: procurando...';
      chips.push(`<span class="thud-chip pose">🧍 ${escapeHtml(label)}</span>`);
    }
    if (s.hands) {
      const label = summary.handCount > 0 ? summary.handLabels.join(' · ') : 'Mãos: 0';
      chips.push(`<span class="thud-chip hands">✋ ${escapeHtml(label)}</span>`);
    }
    if (s.face) {
      const expr = summary.faceExpressions.length ? summary.faceExpressions.join(', ') : (summary.faceCount > 0 ? 'detectado' : '0');
      chips.push(`<span class="thud-chip face">😊 Rosto: ${escapeHtml(expr)}</span>`);
    }
    if (s.objects) {
      const obj = summary.objectLabels.length ? summary.objectLabels.join(', ') : 'nenhum';
      chips.push(`<span class="thud-chip objects">📦 ${escapeHtml(obj)}</span>`);
    }
    if (s.motion) {
      chips.push(`<span class="thud-chip motion">⚡ Mov: ${summary.motionPercent}%</span>`);
    }
    if (summary.trackingFps > 0) {
      const fpsState = summary.trackingFps < 15 ? ' perf-warn' : '';
      chips.push(`<span class="thud-chip${fpsState}" title="Taxa de atualização do overlay de tracking">Overlay: ${summary.trackingFps} FPS</span>`);
    }
    if (inferShown > 0) {
      const inferState = inferShown > 60 ? ' perf-critical' : inferShown > 33 ? ' perf-warn' : '';
      const inferLabel = summary.inferPoseMs > 0 ? 'Pose' : 'Inferência';
      chips.push(`<span class="thud-chip${inferState}" title="Tempo médio estimado por inferência"> ${inferLabel}: ~${inferShown} ms</span>`);
    }
    trackingHud.innerHTML = chips.join('');
    trackingHud.classList.remove('hidden');
  }

  function syncTrackingUi(s) {
    const map = [
      ['pose', chkTrackPose, wrapTrackPose],
      ['hands', chkTrackHands, wrapTrackHands],
      ['face', chkTrackFace, wrapTrackFace],
      ['objects', chkTrackObjects, wrapTrackObjects],
      ['motion', chkTrackMotion, wrapTrackMotion],
    ];
    for (const [k, chk, wrap] of map) {
      if (chk) chk.checked = Boolean(s[k]);
      if (wrap) wrap.classList.toggle('on', Boolean(s[k]));
    }
    if (chkShowSkeleton) chkShowSkeleton.checked = Boolean(s.showSkeleton);
    if (chkSkeletonOnly) chkSkeletonOnly.checked = Boolean(s.skeletonOnly);
    if (chkShowJoints) chkShowJoints.checked = Boolean(s.showJoints);
    if (chkShowFaceMesh) chkShowFaceMesh.checked = Boolean(s.showFaceMesh);
    if (chkShowLabels) chkShowLabels.checked = Boolean(s.showLabels);
    if (selectSkeletonTheme) selectSkeletonTheme.value = s.colorTheme || 'neon';
    if (rangeSkeletonWidth) rangeSkeletonWidth.value = String(s.thickness || 2.5);
    if (rangeSkeletonWidthValue) {
      rangeSkeletonWidthValue.textContent = `${Number(s.thickness || 2.5).toLocaleString('pt-BR')} px`;
    }
    if (selectPoseQuality) selectPoseQuality.value = s.poseQuality || 'full';
    if (btnStudio3DEnableHands) btnStudio3DEnableHands.classList.toggle('active', Boolean(s.hands));

    if (btnQuickSkeleton) {
      const hasSkelTracker = Boolean(s.pose || s.hands || s.face);
      const loadingState = tracker.getLoadingState();
      const isLoading = Boolean(loadingState.pose || loadingState.hands || loadingState.face);

      if (isLoading) {
        btnQuickSkeleton.classList.add('active');
        btnQuickSkeleton.textContent = '⏳ Carregando...';
      } else if (!hasSkelTracker) {
        btnQuickSkeleton.classList.remove('active');
        btnQuickSkeleton.textContent = '🦴 Ativar Esqueleto';
      } else if (s.showSkeleton) {
        btnQuickSkeleton.classList.add('active');
        btnQuickSkeleton.textContent = '🦴 Esqueleto: ON';
      } else {
        btnQuickSkeleton.classList.remove('active');
        btnQuickSkeleton.textContent = '🦴 Esqueleto: OFF';
      }
    }
    if (trackingCanvas) {
      trackingCanvas.classList.toggle('hidden', !tracker.hasAnyTracking() && !s.skeletonOnly);
    }
    if (btnToggleTrackingPanel) {
      btnToggleTrackingPanel.classList.toggle('active', tracker.hasAnyTracking() || (trackingPanel && !trackingPanel.classList.contains('hidden')));
    }
  }

  function handleModelStatus(key, state, errMsg) {
    const elMap = {
      pose: statusTrackPose,
      hands: statusTrackHands,
      face: statusTrackFace,
      objects: statusTrackObjects,
      motion: statusTrackMotion,
    };
    const el = elMap[key];
    if (state === 'loading') {
      if (el) el.textContent = 'Carregando modelo local...';
      if (trackingStatusNote) trackingStatusNote.textContent = `Carregando modelo de ${key}... aguarde um instante.`;
      syncTrackingUi(tracker.getSettings());
    } else if (state === 'ready') {
      if (el) el.textContent = 'Ativo · ' + DEFAULT_STATUS_TEXT[key];
      if (trackingStatusNote) trackingStatusNote.textContent = 'Modelo carregado! Tracking rodando localmente em tempo real.';
      syncTrackingUi(tracker.getSettings());
    } else if (state === 'error') {
      if (el) el.textContent = 'Erro ao carregar';
      if (trackingStatusNote) trackingStatusNote.textContent = `Falha no modelo (${key}): ${errMsg || 'verifique o console'}`;
      syncTrackingUi(tracker.getSettings());
      toast(`Erro ao carregar tracking (${key}).`, 'error');
    }
  }

  function updateStudioExportButtons(count) {
    const hasFrames = count > 0;
    if (btnS3DPlay) btnS3DPlay.disabled = !hasFrames;
    if (btnS3DClear) btnS3DClear.disabled = !hasFrames;
    if (s3dScrubber) {
      s3dScrubber.disabled = !hasFrames;
      s3dScrubber.max = String(Math.max(0, count - 1));
    }
    if (btnExportBlenderPy) btnExportBlenderPy.disabled = !hasFrames;
    if (btnExportBvh) btnExportBvh.disabled = !hasFrames;
    if (btnExportJson) btnExportJson.disabled = !hasFrames;
    if (s3dFrameInfo) {
      s3dFrameInfo.textContent = `${count} frames · ${(count / 30).toFixed(1)}s`;
    }
  }

  const studio3d = !isWebcamOnly && studio3dContainer
    ? new Studio3DViewer({
        container: studio3dContainer,
        onRecordTick: (count, secs) => {
          if (s3dRecBadge) s3dRecBadge.textContent = `● GRAVANDO · ${count} frames (${secs.toFixed(1)}s)`;
          if (s3dFrameInfo) s3dFrameInfo.textContent = `${count} frames · ${secs.toFixed(1)}s`;
        },
        onPlaybackTick: (idx, total) => {
          if (s3dScrubber) s3dScrubber.value = String(idx);
          if (s3dFrameInfo) s3dFrameInfo.textContent = `${idx + 1}/${total} · ${(idx / 30).toFixed(1)}s`;
        },
      })
    : null;

  const tracker = new CelCamTracker({
    canvas: trackingCanvas,
    getSource: getActiveVideoSource,
    isMirrored: () => mirrored,
    onStats: renderTrackingHud,
    onStatus: handleModelStatus,
    onSettingsChange: syncTrackingUi,
    onPoseData: (data) => {
      if (studio3d && studio3d.active) {
        studio3d.updateFromPoseData(data);
        if (s3dStatusBadge && data.poseWorld) {
          s3dStatusBadge.textContent = 'Ao vivo · 3D capturando pose (Arraste para girar)';
        }
      }
    },
  });

  function toast(msg, type = 'info') {
    if (!toastContainer) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function applyTransform() {
    const scaleX = mirrored ? -1 : 1;
    const transform = `scaleX(${scaleX}) rotate(${rotation}deg)`;
    remoteVideo.style.transform = transform;
    remoteMjpeg.style.transform = transform;
    if (remoteCanvas) remoteCanvas.style.transform = transform;
    if (trackingCanvas) trackingCanvas.style.transform = transform;
    if (btnMirror) btnMirror.classList.toggle('active', mirrored);
  }

  function setControlsEnabled(enabled) {
    const list = [btnSwitchCam, btnMirror, btnRotate, btnTorch, btnMute, btnSnapshot];
    for (const b of list) {
      if (b) b.disabled = !enabled;
    }
    if (btnDisconnect) btnDisconnect.classList.toggle('hidden', !enabled);
  }

  function statusLabel(status) {
    const map = {
      ready: 'Pronto',
      awaiting_permission: 'Aguardando permissão',
      connecting: 'Conectando...',
      streaming: 'Transmitindo',
      denied: 'Recusado',
      stopped: 'Parado',
    };
    return map[status] || status || 'Pronto';
  }

  function clearTimers() {
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
  }

  function resetStreamUI(statusText = 'Aguardando dispositivo') {
    clearTimers();
    stopFrameViewer();
    if (pc) {
      try { pc.close(); } catch {}
      pc = null;
    }
    pendingCandidates = [];
    transportMode = 'idle';
    torchOn = false;

    remoteVideo.srcObject = null;
    remoteVideo.classList.add('hidden');
    remoteMjpeg.src = '';
    remoteMjpeg.classList.add('hidden');
    if (remoteCanvas) remoteCanvas.classList.add('hidden');
    tracker.clearCanvas();
    if (trackingHud) { trackingHud.classList.add('hidden'); trackingHud.innerHTML = ''; }
    if (hudMetrics) hudMetrics.classList.add('hidden');
    updateHudMetrics({ fps: null, width: 0, height: 0, inferMs: null });

    if (liveHud) liveHud.classList.add('hidden');
    if (waitingOverlay) waitingOverlay.classList.add('hidden');
    if (idleOverlay) idleOverlay.classList.remove('hidden');

    if (statStatus) statStatus.textContent = statusText;
    if (statRes) statRes.textContent = '—';
    if (statFps) statFps.textContent = '—';
    if (statMode) statMode.textContent = '—';
    if (btnTorch) btnTorch.classList.remove('active');
    setControlsEnabled(false);
  }

  async function sendSignal(to, type, data = {}) {
    await fetch('/api/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: pcId, to, type, data }),
    });
  }

  function disconnectActive(notifyPhone = true) {
    if (activeDeviceId && notifyPhone) {
      sendSignal(activeDeviceId, 'control', { action: 'stop' }).catch(() => {});
    }
    activeDeviceId = null;
    activeDeviceName = '';
    resetStreamUI('Desconectado');
    renderDevices();
  }

  // --- Network Info & QR Code ---

  async function loadNetworkInfo(selectedIp = '') {
    try {
      const qs = selectedIp ? `?ip=${encodeURIComponent(selectedIp)}` : '';
      const res = await fetch(`/api/info${qs}`);
      const info = await res.json();
      currentPhoneUrl = info.phoneUrl;
      if (phoneUrlText) phoneUrlText.textContent = info.phoneUrl;
      if (qrContainer) qrContainer.innerHTML = info.qrSvg;
      if (statLocalUrl) statLocalUrl.textContent = `PC: 127.0.0.1:${info.httpPort}`;

      if (ipSelector && Array.isArray(info.ips)) {
        if (info.ips.length > 1) {
          ipSelector.classList.remove('hidden');
          ipSelector.innerHTML = '';
          for (const item of info.ips) {
            const opt = document.createElement('option');
            opt.value = item.address;
            opt.textContent = `${item.address} (${item.iface})`;
            opt.selected = item.address === info.primaryIp;
            ipSelector.appendChild(opt);
          }
        } else {
          ipSelector.classList.add('hidden');
        }
      }

      if (v4l2Hint) {
        if (info.v4l2Available) {
          v4l2Hint.innerHTML =
            '<strong>Dica Linux:</strong> o módulo de kernel <code>v4l2loopback</code> está instalado neste PC! Se quiser uma webcam virtual nativa em <code>/dev/video*</code>, instale <code>obs-studio</code> (e use a Câmera Virtual) ou <code>ffmpeg</code> + <code>sudo modprobe v4l2loopback</code>.';
        } else {
          v4l2Hint.innerHTML =
            '<strong>Dica Linux:</strong> você também pode instalar <code>obs-studio</code> com <code>v4l2loopback-dkms</code> para transformar a janela em uma webcam virtual do sistema.';
        }
      }
    } catch (err) {
      console.error('Falha ao carregar info:', err);
    }
  }

  // --- Device Scanner ---

  function openDevicesModal(runScan = true) {
    if (!devicesModal) return;
    devicesModal.classList.remove('hidden');
    loadNetworkInfo(ipSelector?.value || '');
    if (runScan) {
      performScan();
    } else {
      renderDevices();
    }
  }

  function closeDevicesModal() {
    if (devicesModal) devicesModal.classList.add('hidden');
  }

  async function performScan() {
    if (radarIcon) radarIcon.classList.add('scanning');
    if (scanHeadline) scanHeadline.textContent = 'Escaneando dispositivos...';
    if (scanSubtext) scanSubtext.textContent = 'Enviando sinal na rede local e atualizando lista.';
    if (btnRescan) btnRescan.disabled = true;

    try {
      const res = await fetch('/api/scan', { method: 'POST' });
      const data = await res.json();
      devices = Array.isArray(data.devices) ? data.devices : [];
      updateDeviceBadge();
      renderDevices();

      if (devices.length === 0) {
        if (scanHeadline) scanHeadline.textContent = 'Nenhum celular encontrado ainda';
        if (scanSubtext) scanSubtext.textContent = 'Escaneie o QR Code ao lado no celular para aparecer aqui.';
      } else {
        if (scanHeadline) scanHeadline.textContent = `${devices.length} ${devices.length === 1 ? 'celular encontrado' : 'celulares encontrados'}`;
        if (scanSubtext) scanSubtext.textContent = 'Clique em "Solicitar câmera" e depois permita no celular.';
      }
    } catch {
      toast('Erro ao escanear dispositivos.', 'error');
    } finally {
      setTimeout(() => {
        if (radarIcon) radarIcon.classList.remove('scanning');
        if (btnRescan) btnRescan.disabled = false;
      }, 450);
    }
  }

  function updateDeviceBadge() {
    if (!deviceCountBadge) return;
    if (devices.length > 0) {
      deviceCountBadge.textContent = String(devices.length);
      deviceCountBadge.classList.remove('hidden');
    } else {
      deviceCountBadge.classList.add('hidden');
    }
  }

  function renderDevices() {
    if (!deviceList) return;
    deviceList.innerHTML = '';

    if (devices.length === 0) {
      deviceList.innerHTML = `
        <div class="device-empty">
          Nenhum celular encontrado ainda.<br />
          Aponte a câmera do celular para o QR Code ao lado e abra a página para ele aparecer aqui.
        </div>`;
      return;
    }

    for (const dev of devices) {
      const card = document.createElement('div');
      card.className = 'device-card';

      const isCurrent = dev.id === activeDeviceId && (transportMode === 'webrtc' || transportMode === 'mjpeg' || transportMode === 'ws');
      const isAwaiting = dev.status === 'awaiting_permission' && dev.id === activeDeviceId;

      const btnText = isCurrent
        ? 'Desconectar'
        : isAwaiting
        ? 'Aguardando...'
        : dev.status === 'streaming' && !isCurrent
        ? 'Conectar aqui'
        : 'Solicitar câmera';

      const btnClass = isCurrent ? 'btn btn-danger btn-sm' : 'btn btn-success btn-sm';

      const safeName = escapeHtml(dev.name || 'Celular');
      const safeOs = escapeHtml(dev.os || 'Mobile');
      const safeBrowser = escapeHtml(dev.browser || '');
      const safeIp = escapeHtml(dev.ip || '');
      const safeStatus = escapeHtml(dev.status || 'ready');

      card.innerHTML = `
        <div class="device-info">
          <div class="device-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="5" y="2" width="14" height="20" rx="2" ry="2"/>
              <line x1="12" y1="18" x2="12.01" y2="18"/>
            </svg>
          </div>
          <div class="device-meta">
            <div class="device-name">${safeName}</div>
            <div class="device-sub">
              <span>${safeOs}${safeBrowser ? ' · ' + safeBrowser : ''}</span>
              <span>• ${safeIp}</span>
              <span class="status-tag status-${safeStatus}">${escapeHtml(statusLabel(dev.status))}</span>
            </div>
          </div>
        </div>
        <button class="${btnClass}" ${isAwaiting ? 'disabled' : ''}>${btnText}</button>
      `;

      const actionBtn = card.querySelector('button');
      actionBtn.addEventListener('click', () => {
        if (isCurrent) {
          disconnectActive(true);
        } else {
          requestCameraFromDevice(dev);
        }
      });

      deviceList.appendChild(card);
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  // --- Permission Request & Connection ---

  async function requestCameraFromDevice(dev) {
    if (activeDeviceId && activeDeviceId !== dev.id) {
      sendSignal(activeDeviceId, 'control', { action: 'stop' }).catch(() => {});
    }
    resetStreamUI('Aguardando permissão...');
    activeDeviceId = dev.id;
    activeDeviceName = dev.name || 'Celular';

    if (idleOverlay) idleOverlay.classList.add('hidden');
    if (waitingOverlay) waitingOverlay.classList.remove('hidden');
    if (waitingTitle) waitingTitle.textContent = `Aguardando permissão em ${activeDeviceName}...`;
    if (waitingDesc) {
      waitingDesc.innerHTML = 'No celular, toque em <strong>Permitir câmera</strong> para a imagem aparecer imediatamente aqui.';
    }

    closeDevicesModal();
    renderDevices();

    try {
      const res = await fetch('/api/request-camera', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pcId,
          deviceId: dev.id,
          pcLabel: 'PC (127.0.0.1)',
          resolution: selectResolution?.value || '720p',
          facingMode: 'environment',
          audio: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Não foi possível solicitar a câmera.', 'error');
        resetStreamUI('Erro ao solicitar');
        activeDeviceId = null;
        return;
      }
      toast(`Solicitação enviada para ${activeDeviceName}`, 'info');
    } catch {
      toast('Falha ao falar com o servidor local.', 'error');
      resetStreamUI('Erro de conexão');
      activeDeviceId = null;
    }
  }

  // --- WebRTC & MJPEG Fallback ---

  const FALLBACK_ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  // STUN público sempre; TURN entra se o servidor tiver TURN_* configurado
  // (GET /api/ice-config). Cacheado: buscado uma vez por sessão.
  function getIceServers() {
    if (!iceServersPromise) {
      iceServersPromise = fetch('/api/ice-config')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (d && Array.isArray(d.iceServers) && d.iceServers.length ? d.iceServers : FALLBACK_ICE_SERVERS))
        .catch(() => FALLBACK_ICE_SERVERS);
    }
    return iceServersPromise;
  }

  function bindMjpegCounter() {
    if (mjpegLoadBound || !remoteMjpeg) return;
    mjpegLoadBound = true;
    remoteMjpeg.addEventListener('load', () => { mjpegFrameCount++; });
  }

  function startFallbackTimer(deviceId) {
    if (fallbackTimer) clearTimeout(fallbackTimer);
    // 10s após o answer: DTLS/ICE em rede móvel frequentemente demora >4s.
    // (O timer NÃO é mais armado na permissão — antes do offer existir.)
    fallbackTimer = setTimeout(() => {
      if (activeDeviceId === deviceId && transportMode !== 'webrtc') {
        switchToMjpegFallback(deviceId);
      }
    }, 10000);
  }

  // --- Modo compatível: WebSocket (HD, stream contínuo) com MJPEG de reserva ---

  function stopFrameViewer() {
    if (wsRetryTimer) { clearTimeout(wsRetryTimer); wsRetryTimer = null; }
    if (frameWs) {
      const ws = frameWs;
      frameWs = null;
      try { ws.close(); } catch {}
    }
    wsPendingFrame = null;
    wsDecoding = false;
  }

  function pumpWsFrame() {
    if (wsDecoding || !wsPendingFrame || !remoteCanvas) return;
    wsDecoding = true;
    const buf = wsPendingFrame;
    wsPendingFrame = null;
    createImageBitmap(new Blob([buf], { type: 'image/jpeg' }))
      .then((bmp) => {
        const c = remoteCanvas;
        if (c.width !== bmp.width || c.height !== bmp.height) {
          c.width = bmp.width;
          c.height = bmp.height;
        }
        const box = c.parentElement;
        if (box && box.clientWidth && box.clientHeight) {
          const boxRatio = box.clientWidth / box.clientHeight;
          const frameRatio = bmp.width / bmp.height;
          // Equivalente a object-fit: contain para <canvas>.
          if (frameRatio > boxRatio) {
            c.style.width = '100%';
            c.style.height = 'auto';
          } else {
            c.style.height = '100%';
            c.style.width = 'auto';
          }
        }
        c.getContext('2d').drawImage(bmp, 0, 0);
        if (bmp.close) bmp.close();
        wsFrameCount++;
      })
      .catch(() => {})
      .finally(() => {
        wsDecoding = false;
        if (wsPendingFrame) pumpWsFrame();
      });
  }

  function startMjpegStats(deviceId) {
    if (statsTimer) clearInterval(statsTimer);
    let prevCount = mjpegFrameCount;
    let prevTs = Date.now();
    let lastSeenCount = prevCount;
    let lastChangeTs = prevTs;
    statsTimer = setInterval(() => {
      if (remoteMjpeg.naturalWidth && statRes) {
        statRes.textContent = `${remoteMjpeg.naturalWidth}×${remoteMjpeg.naturalHeight}`;
      }
      updateHudMetrics({
        width: remoteMjpeg.naturalWidth || 0,
        height: remoteMjpeg.naturalHeight || 0,
      });
      const now = Date.now();
      if (statFps && now > prevTs) {
        const fps = Math.round(((mjpegFrameCount - prevCount) * 1000) / (now - prevTs));
        statFps.textContent = String(fps);
        updateHudMetrics({ fps });
      }
      prevCount = mjpegFrameCount;
      prevTs = now;
      // Watchdog: multipart sem frame novo há >6s (rede trocou, proxy cortou)
      // reabre o stream em vez de deixar a imagem congelada.
      if (mjpegFrameCount !== lastSeenCount) {
        lastSeenCount = mjpegFrameCount;
        lastChangeTs = now;
      } else if (transportMode === 'mjpeg' && activeDeviceId === deviceId && now - lastChangeTs > 6000) {
        lastChangeTs = now;
        remoteMjpeg.src = `/api/mjpeg?deviceId=${encodeURIComponent(deviceId)}&t=${Date.now()}`;
      }
    }, 1000);
  }

  function startWsStats() {
    if (statsTimer) clearInterval(statsTimer);
    let prevCount = wsFrameCount;
    let prevTs = Date.now();
    statsTimer = setInterval(() => {
      if (remoteCanvas && statRes) statRes.textContent = `${remoteCanvas.width}×${remoteCanvas.height}`;
      updateHudMetrics({ width: remoteCanvas?.width || 0, height: remoteCanvas?.height || 0 });
      const now = Date.now();
      if (statFps && now > prevTs) {
        const fps = Math.round(((wsFrameCount - prevCount) * 1000) / (now - prevTs));
        statFps.textContent = String(fps);
        updateHudMetrics({ fps });
      }
      prevCount = wsFrameCount;
      prevTs = now;
    }, 1000);
  }

  function showCompatUi(transportLabel, modeLabel) {
    if (waitingOverlay) waitingOverlay.classList.add('hidden');
    if (idleOverlay) idleOverlay.classList.add('hidden');
    if (liveHud) liveHud.classList.remove('hidden');
    if (hudMetrics) hudMetrics.classList.remove('hidden');
    if (hudDeviceName) hudDeviceName.textContent = activeDeviceName || 'Celular';
    if (hudTransport) hudTransport.textContent = transportLabel;
    if (statStatus) statStatus.textContent = 'Ao vivo';
    if (statMode) statMode.textContent = modeLabel;
    applyTransform();
    setControlsEnabled(true);
    tracker.preloadEnabledModels().catch(() => {});
    if (tracker.hasAnyTracking()) tracker.startLoop();
  }

  function startWsViewer(deviceId) {
    stopFrameViewer();
    if (!remoteCanvas) return;
    let ws;
    try {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${location.host}/ws?role=viewer&deviceId=${encodeURIComponent(deviceId)}`);
    } catch { return; }
    frameWs = ws;
    ws.binaryType = 'arraybuffer';

    ws.onmessage = (ev) => {
      if (frameWs !== ws || typeof ev.data === 'string') return;
      wsPendingFrame = ev.data;
      if (transportMode !== 'ws') {
        transportMode = 'ws';
        remoteMjpeg.src = '';
        remoteMjpeg.classList.add('hidden');
        remoteCanvas.classList.remove('hidden');
        showCompatUi('Relay WebSocket (HD)', 'WebSocket Relay');
        startWsStats();
      }
      pumpWsFrame();
    };

    ws.onclose = () => {
      if (frameWs !== ws) return;
      frameWs = null;
      if (activeDeviceId !== deviceId) return;
      if (transportMode === 'ws') {
        // WS caiu no meio do stream: volta para o MJPEG clássico e tenta WS de novo.
        switchToMjpegImg(deviceId);
        wsRetryTimer = setTimeout(() => {
          if (activeDeviceId === deviceId && transportMode === 'mjpeg') startWsViewer(deviceId);
        }, 8000);
      } else if (transportMode === 'mjpeg') {
        // WS fechou sem nunca receber frame (celular em HTTP puro): tenta
        // de novo com calma; o MJPEG clássico segue rodando como rede de segurança.
        wsRetryTimer = setTimeout(() => {
          if (activeDeviceId === deviceId && transportMode === 'mjpeg') startWsViewer(deviceId);
        }, 15000);
      }
    };
    ws.onerror = () => {};
  }

  function switchToMjpegImg(deviceId) {
    if (activeDeviceId !== deviceId) return;
    transportMode = 'mjpeg';
    if (remoteCanvas) remoteCanvas.classList.add('hidden');
    bindMjpegCounter();
    remoteMjpeg.classList.remove('hidden');
    remoteMjpeg.src = `/api/mjpeg?deviceId=${encodeURIComponent(deviceId)}&t=${Date.now()}`;
    if (liveHud) liveHud.classList.remove('hidden');
    if (hudTransport) hudTransport.textContent = 'Modo compatível (MJPEG)';
    if (statMode) statMode.textContent = 'MJPEG Relay';
    applyTransform();
    startMjpegStats(deviceId);
  }

  function switchToMjpegFallback(deviceId) {
    if (activeDeviceId !== deviceId) return;
    if (transportMode === 'mjpeg' || transportMode === 'ws') return;

    transportMode = 'mjpeg';
    if (pc) {
      try { pc.close(); } catch {}
      pc = null;
    }
    sendSignal(deviceId, 'control', { action: 'start-mjpeg', resolution: selectResolution?.value || '720p' }).catch(() => {});

    // MJPEG clássico já começa como rede de segurança...
    bindMjpegCounter();
    remoteVideo.classList.add('hidden');
    remoteCanvas.classList.add('hidden');
    remoteMjpeg.src = `/api/mjpeg?deviceId=${encodeURIComponent(deviceId)}&t=${Date.now()}`;
    remoteMjpeg.classList.remove('hidden');
    if (statFps) statFps.textContent = '—';
    showCompatUi('Modo compatível (MJPEG)', 'MJPEG Relay');
    toast('Conectado. Buscando alta resolução...', 'success');
    startMjpegStats(deviceId);

    // ...e em paralelo abre o viewer WS: se o celular mandar frames por lá,
    // migramos para 720p/1080p com taxa bem maior (sem RTT por frame).
    startWsViewer(deviceId);
  }

  async function handleOffer(msg) {
    const deviceId = msg.from;
    if (!deviceId) return;

    // Allow proactive streaming if user hit "Iniciar agora" on the phone
    if (!activeDeviceId) {
      activeDeviceId = deviceId;
      const found = devices.find((d) => d.id === deviceId);
      activeDeviceName = found?.name || 'Celular';
    } else if (activeDeviceId !== deviceId && !isWebcamOnly) {
      return;
    }

    stopFrameViewer();
    if (pc) {
      try { pc.close(); } catch {}
      pc = null;
    }
    pendingCandidates = [];

    iceRestartAttempted = false;
    const peer = new RTCPeerConnection({ iceServers: await getIceServers() });
    pc = peer;

    peer.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendSignal(deviceId, 'candidate', { candidate: ev.candidate }).catch(() => {});
      }
    };

    peer.onconnectionstatechange = () => {
      if (peer !== pc) return;
      if (peer.connectionState === 'connected') {
        iceRestartAttempted = false;
        if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      } else if (peer.connectionState === 'failed') {
        switchToMjpegFallback(deviceId);
      } else if (peer.connectionState === 'disconnected') {
        // Tenta recuperar com restartIce (handover Wi-Fi/dados) antes de
        // desistir para MJPEG; o celular refaz a oferta via 'restart-offer'.
        if (!iceRestartAttempted) {
          iceRestartAttempted = true;
          try { peer.restartIce(); } catch {}
          sendSignal(deviceId, 'control', { action: 'restart-offer' }).catch(() => {});
          setTimeout(() => {
            if (peer === pc && peer.connectionState !== 'connected' && activeDeviceId === deviceId) {
              switchToMjpegFallback(deviceId);
            }
          }, 6000);
        } else {
          setTimeout(() => {
            if (peer === pc && peer.connectionState !== 'connected' && activeDeviceId === deviceId) {
              switchToMjpegFallback(deviceId);
            }
          }, 2500);
        }
      }
    };

    peer.ontrack = (ev) => {
      if (peer !== pc) return;
      const stream = ev.streams && ev.streams[0];
      if (!stream) return;

      transportMode = 'webrtc';
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      stopFrameViewer();

      remoteMjpeg.src = '';
      remoteMjpeg.classList.add('hidden');
      if (remoteCanvas) remoteCanvas.classList.add('hidden');
      remoteVideo.srcObject = stream;
      remoteVideo.muted = muted;
      remoteVideo.classList.remove('hidden');
      remoteVideo.play().catch(() => {});

      if (waitingOverlay) waitingOverlay.classList.add('hidden');
      if (idleOverlay) idleOverlay.classList.add('hidden');
      if (liveHud) liveHud.classList.remove('hidden');
      if (hudMetrics) hudMetrics.classList.remove('hidden');
      if (hudDeviceName) hudDeviceName.textContent = activeDeviceName || 'Celular';
      if (hudTransport) hudTransport.textContent = 'WebRTC P2P';
      if (statStatus) statStatus.textContent = 'Ao vivo';
      if (statMode) statMode.textContent = 'WebRTC P2P';

      applyTransform();
      setControlsEnabled(true);
      startWebRtcStats(peer);
      tracker.preloadEnabledModels().catch(() => {});
      if (tracker.hasAnyTracking()) tracker.startLoop();
      toast(`Câmera de ${activeDeviceName} conectada!`, 'success');
    };

    try {
      await peer.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      for (const c of pendingCandidates) {
        try { await peer.addIceCandidate(new RTCIceCandidate(c)); } catch {}
      }
      pendingCandidates = [];

      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendSignal(deviceId, 'answer', { sdp: peer.localDescription });
      startFallbackTimer(deviceId);
    } catch (err) {
      console.error('Erro WebRTC offer:', err);
      switchToMjpegFallback(deviceId);
    }
  }

  async function handleCandidate(msg) {
    if (!msg.candidate) return;
    if (pc && pc.remoteDescription) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      } catch {}
    } else {
      pendingCandidates.push(msg.candidate);
    }
  }

  function startWebRtcStats(peer) {
    if (statsTimer) clearInterval(statsTimer);
    prevFramesDecoded = 0;
    prevStatsTs = Date.now();
    statsTimer = setInterval(async () => {
      if (peer !== pc) return;
      if (remoteVideo.videoWidth && statRes) {
        statRes.textContent = `${remoteVideo.videoWidth}×${remoteVideo.videoHeight}`;
      }
      updateHudMetrics({ width: remoteVideo.videoWidth || 0, height: remoteVideo.videoHeight || 0 });
      try {
        const stats = await peer.getStats();
        stats.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            const now = Date.now();
            const frames = report.framesDecoded || 0;
            if (prevStatsTs > 0 && now > prevStatsTs) {
              const dt = (now - prevStatsTs) / 1000;
              const fps = Math.max(0, Math.round((frames - prevFramesDecoded) / dt));
              if (statFps && frames >= prevFramesDecoded) {
                const videoFps = report.framesPerSecond ? Math.round(report.framesPerSecond) : fps;
                statFps.textContent = String(videoFps);
                updateHudMetrics({ fps: videoFps });
              }
            }
            prevFramesDecoded = frames;
            prevStatsTs = now;
          }
        });
      } catch {}
    }, 1000);
  }

  // --- SSE Signaling ---

  function connectEvents() {
    if (eventSource) {
      try { eventSource.close(); } catch {}
    }
    eventSource = new EventSource(`/api/events?role=pc&clientId=${encodeURIComponent(pcId)}`);

    eventSource.addEventListener('connected', () => {
      if (serverDot) serverDot.className = 'dot online';
      if (serverStatusText) serverStatusText.textContent = 'Servidor online · 127.0.0.1';
    });

    eventSource.addEventListener('devices', (ev) => {
      const data = JSON.parse(ev.data);
      devices = Array.isArray(data.devices) ? data.devices : [];
      updateDeviceBadge();
      renderDevices();

      // In clean /webcam popout mode, auto-attach to the streaming phone
      if (isWebcamOnly && !activeDeviceId) {
        const streaming = devices.find((d) => d.status === 'streaming');
        if (streaming) {
          activeDeviceId = streaming.id;
          activeDeviceName = streaming.name;
          if (streaming.transport === 'mjpeg') {
            switchToMjpegFallback(streaming.id);
          } else {
            sendSignal(streaming.id, 'control', { action: 'request-offer' }).catch(() => {});
          }
        }
      }
    });

    eventSource.addEventListener('permission-response', (ev) => {
      const data = JSON.parse(ev.data);
      if (data.allowed) {
        if (waitingTitle) waitingTitle.textContent = 'Permissão concedida! Conectando vídeo...';
        if (waitingDesc) waitingDesc.textContent = `Estabelecendo transmissão com ${data.deviceName || 'celular'}...`;
        toast(`Permissão concedida em ${data.deviceName || 'celular'}!`, 'success');
        // Sem armar o fallback aqui: o timer de 10s começa após o answer do PC.
      } else {
        toast(`Permissão recusada em ${data.deviceName || 'celular'}.`, 'error');
        resetStreamUI('Permissão recusada');
        activeDeviceId = null;
      }
    });

    eventSource.addEventListener('offer', (ev) => {
      handleOffer(JSON.parse(ev.data));
    });

    eventSource.addEventListener('candidate', (ev) => {
      handleCandidate(JSON.parse(ev.data));
    });

    eventSource.addEventListener('phone-ready-stream', (ev) => {
      const data = JSON.parse(ev.data);
      if (!activeDeviceId && data.deviceId) {
        activeDeviceId = data.deviceId;
        const found = devices.find((d) => d.id === data.deviceId);
        activeDeviceName = found?.name || 'Celular';
        if (data.transport === 'mjpeg') {
          switchToMjpegFallback(data.deviceId);
        } else {
          sendSignal(data.deviceId, 'control', { action: 'request-offer' }).catch(() => {});
        }
      }
    });

    eventSource.addEventListener('phone-disconnected', (ev) => {
      const data = JSON.parse(ev.data);
      if (data.deviceId === activeDeviceId) {
        toast(`${activeDeviceName || 'Celular'} desconectou.`, 'error');
        activeDeviceId = null;
        activeDeviceName = '';
        resetStreamUI('Celular desconectado');
      }
    });

    eventSource.addEventListener('control', (ev) => {
      const data = JSON.parse(ev.data);
      if (data.action === 'stopped' && data.from === activeDeviceId) {
        toast(`${activeDeviceName || 'Celular'} parou a transmissão.`, 'info');
        activeDeviceId = null;
        activeDeviceName = '';
        resetStreamUI('Transmissão encerrada');
      } else if (data.action === 'mjpeg-ready' && data.from === activeDeviceId) {
        switchToMjpegFallback(data.from);
      }
    });

    eventSource.onerror = () => {
      if (serverDot) serverDot.className = 'dot warn';
      if (serverStatusText) serverStatusText.textContent = 'Reconectando ao servidor...';
    };
  }

  // --- Controls ---

  function bindEvents() {
    if (btnDevices) btnDevices.addEventListener('click', () => openDevicesModal(true));
    if (btnIdleScan) btnIdleScan.addEventListener('click', () => openDevicesModal(true));
    if (btnCloseModal) btnCloseModal.addEventListener('click', closeDevicesModal);
    if (btnRescan) btnRescan.addEventListener('click', performScan);

    if (devicesModal) {
      devicesModal.addEventListener('click', (ev) => {
        if (ev.target === devicesModal) closeDevicesModal();
      });
    }

    if (ipSelector) {
      ipSelector.addEventListener('change', () => loadNetworkInfo(ipSelector.value));
    }

    if (btnCopyUrl) {
      btnCopyUrl.addEventListener('click', async () => {
        if (!currentPhoneUrl) return;
        try {
          await navigator.clipboard.writeText(currentPhoneUrl);
          toast('Link copiado!', 'success');
        } catch {
          toast('Copie manualmente o link mostrado.', 'info');
        }
      });
    }

    if (btnCancelWait) {
      btnCancelWait.addEventListener('click', () => disconnectActive(true));
    }

    if (btnDisconnect) {
      btnDisconnect.addEventListener('click', () => disconnectActive(true));
    }

    if (btnSwitchCam) {
      btnSwitchCam.addEventListener('click', () => {
        if (!activeDeviceId) return;
        sendSignal(activeDeviceId, 'control', { action: 'switch-camera' }).catch(() => {});
        toast('Trocando câmera no celular...', 'info');
      });
    }

    if (selectResolution) {
      selectResolution.addEventListener('change', () => {
        if (!activeDeviceId) return;
        sendSignal(activeDeviceId, 'control', { action: 'resolution', value: selectResolution.value }).catch(() => {});
        toast(`Ajustando resolução para ${selectResolution.value}...`, 'info');
      });
    }

    if (btnMirror) {
      btnMirror.addEventListener('click', () => {
        mirrored = !mirrored;
        applyTransform();
      });
    }

    if (btnRotate) {
      btnRotate.addEventListener('click', () => {
        rotation = (rotation + 90) % 360;
        applyTransform();
      });
    }

    if (btnTorch) {
      btnTorch.addEventListener('click', () => {
        if (!activeDeviceId) return;
        torchOn = !torchOn;
        btnTorch.classList.toggle('active', torchOn);
        sendSignal(activeDeviceId, 'control', { action: 'torch', value: torchOn }).catch(() => {});
      });
    }

    if (btnMute) {
      btnMute.addEventListener('click', () => {
        muted = !muted;
        remoteVideo.muted = muted;
        btnMute.textContent = muted ? '🔇 Áudio' : '🔊 Áudio';
        btnMute.classList.toggle('active', !muted);
        if (!muted && activeDeviceId) {
          sendSignal(activeDeviceId, 'control', { action: 'audio', value: true }).catch(() => {});
        }
      });
    }

    if (btnSnapshot) {
      btnSnapshot.addEventListener('click', () => {
        let src, w, h;
        if (transportMode === 'ws' && remoteCanvas) {
          src = remoteCanvas; w = remoteCanvas.width; h = remoteCanvas.height;
        } else if (transportMode === 'mjpeg') {
          src = remoteMjpeg; w = remoteMjpeg.naturalWidth; h = remoteMjpeg.naturalHeight;
        } else {
          src = remoteVideo; w = remoteVideo.videoWidth; h = remoteVideo.videoHeight;
        }
        if (!w || !h) return;
        snapshotCanvas.width = w;
        snapshotCanvas.height = h;
        const ctx = snapshotCanvas.getContext('2d');
        const ts = tracker.getSettings();
        ctx.save();
        if (ts.skeletonOnly) {
          ctx.fillStyle = '#03050a';
          ctx.fillRect(0, 0, w, h);
        } else {
          if (mirrored) {
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(src, 0, 0, w, h);
        }
        ctx.restore();
        if (trackingCanvas && trackingCanvas.width > 0 && trackingCanvas.height > 0 && tracker.hasAnyTracking()) {
          ctx.save();
          if (mirrored) {
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(trackingCanvas, 0, 0, w, h);
          ctx.restore();
        }
        const link = document.createElement('a');
        link.download = `celcam-${Date.now()}.png`;
        link.href = snapshotCanvas.toDataURL('image/png');
        link.click();
        toast('Foto capturada!', 'success');
      });
    }

    if (btnFullscreen) {
      btnFullscreen.addEventListener('click', () => {
        const vp = $('viewport');
        if (!vp) return;
        if (!document.fullscreenElement) {
          vp.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      });
    }

    if (btnOpenWebcamMode) {
      btnOpenWebcamMode.addEventListener('click', () => {
        window.open('/webcam', 'celcam_webcam', 'width=960,height=540,menubar=no,toolbar=no,location=no,status=no');
      });
    }

    // --- Tracking & Skeleton bindings ---
    if (btnToggleTrackingPanel && trackingPanel) {
      btnToggleTrackingPanel.addEventListener('click', () => {
        trackingPanel.classList.toggle('hidden');
        const expanded = !trackingPanel.classList.contains('hidden');
        btnToggleTrackingPanel.setAttribute('aria-expanded', String(expanded));
        btnToggleTrackingPanel.classList.toggle(
          'active',
          expanded || tracker.hasAnyTracking()
        );
      });
    }

    if (btnQuickSkeleton) {
      btnQuickSkeleton.addEventListener('click', () => {
        const cur = tracker.getSettings();
        const hasSkelTracker = Boolean(cur.pose || cur.hands || cur.face);
        if (!hasSkelTracker) {
          // Start with the lightest useful mode; let the user add hands/face.
          tracker.applyBulkSettings({
            pose: true,
            showSkeleton: true,
          });
          toast('Tracking corporal ativado. Você pode adicionar mãos e rosto no painel.', 'info');
        } else {
          const next = !cur.showSkeleton;
          tracker.updateSetting('showSkeleton', next);
          toast(next ? 'Esqueleto ativado!' : 'Esqueleto ocultado.', 'info');
        }
      });
    }

    if (btnTrackAllOn) {
      btnTrackAllOn.addEventListener('click', () => {
        tracker.applyBulkSettings({
          pose: true,
          hands: true,
          face: true,
          objects: true,
          motion: true,
        });
        toast('Ativando todos os trackings...', 'info');
      });
    }

    if (btnTrackAllOff) {
      btnTrackAllOff.addEventListener('click', () => {
        tracker.applyBulkSettings({
          pose: false,
          hands: false,
          face: false,
          objects: false,
          motion: false,
          skeletonOnly: false,
        });
        toast('Trackings desativados.', 'info');
      });
    }

    const bindTrackChk = (chk, key) => {
      if (!chk) return;
      chk.addEventListener('change', () => tracker.updateSetting(key, chk.checked));
    };
    bindTrackChk(chkTrackPose, 'pose');
    bindTrackChk(chkTrackHands, 'hands');
    bindTrackChk(chkTrackFace, 'face');
    bindTrackChk(chkTrackObjects, 'objects');
    bindTrackChk(chkTrackMotion, 'motion');
    bindTrackChk(chkShowSkeleton, 'showSkeleton');
    bindTrackChk(chkSkeletonOnly, 'skeletonOnly');
    bindTrackChk(chkShowJoints, 'showJoints');
    bindTrackChk(chkShowFaceMesh, 'showFaceMesh');
    bindTrackChk(chkShowLabels, 'showLabels');

    if (selectSkeletonTheme) {
      selectSkeletonTheme.addEventListener('change', () =>
        tracker.updateSetting('colorTheme', selectSkeletonTheme.value)
      );
    }
    if (rangeSkeletonWidth) {
      rangeSkeletonWidth.addEventListener('input', () => {
        const value = Number(rangeSkeletonWidth.value);
        if (rangeSkeletonWidthValue) rangeSkeletonWidthValue.textContent = `${value.toLocaleString('pt-BR')} px`;
        tracker.updateSetting('thickness', value);
      });
    }
    if (selectPoseQuality) {
      selectPoseQuality.addEventListener('change', () => {
        tracker.updateSetting('poseQuality', selectPoseQuality.value);
        toast(
          selectPoseQuality.value === 'full'
            ? 'Modelo Pose Alta Precisão (Full) selecionado.'
            : 'Modelo Pose Rápido (Lite) selecionado.',
          'info'
        );
      });
    }

    // Sync tracking preferences live with /webcam pop-out window
    window.addEventListener('storage', (ev) => {
      if (ev.key === 'celcam_tracking_settings_v2') {
        tracker.syncFromStorage();
      }
    });

    // --- Blender-style 3D Studio bindings ---
    let focus3D = false;
    let mirror3D = false;
    const openStudio3D = (show) => {
      if (!studio3dSection || !studio3d) return;
      studio3dSection.classList.toggle('hidden', !show);
      if (btnToggleStudio3D) btnToggleStudio3D.classList.toggle('active', show);
      if (workspaceSplit) {
        workspaceSplit.classList.toggle('split-on', show && !focus3D);
        workspaceSplit.classList.toggle('focus-3d', show && focus3D);
      }
      if (show) {
        tracker.setPoseDataEnabled(true);
        studio3d.start();
        setTimeout(() => studio3d.handleResize(), 60);
        const cur = tracker.getSettings();
        if (!cur.pose) {
          tracker.updateSetting('pose', true);
          toast('Estúdio 3D lado a lado ativo! Carregando Pose 3D (Full)...', 'info');
        }
      } else {
        focus3D = false;
        if (btnStudio3DFocus) {
          btnStudio3DFocus.classList.remove('active');
          btnStudio3DFocus.textContent = '⛶ Foco 3D';
        }
        tracker.setPoseDataEnabled(false);
        studio3d.stop();
      }
    };

    if (btnStudio3DMirror && studio3d) {
      btnStudio3DMirror.addEventListener('click', () => {
        mirror3D = !mirror3D;
        studio3d.setMirror3D(mirror3D);
        btnStudio3DMirror.classList.toggle('active', mirror3D);
        toast(mirror3D ? 'Manequim 3D espelhado.' : 'Manequim 3D normal.', 'info');
      });
    }

    if (btnStudio3DFocus && workspaceSplit && studio3d) {
      btnStudio3DFocus.addEventListener('click', () => {
        focus3D = !focus3D;
        workspaceSplit.classList.toggle('split-on', !focus3D);
        workspaceSplit.classList.toggle('focus-3d', focus3D);
        btnStudio3DFocus.classList.toggle('active', focus3D);
        btnStudio3DFocus.textContent = focus3D ? '◫ Lado a Lado' : '⛶ Foco 3D';
        setTimeout(() => studio3d.handleResize(), 60);
      });
    }

    if (btnToggleStudio3D && studio3dSection) {
      btnToggleStudio3D.addEventListener('click', () => {
        const isHidden = studio3dSection.classList.contains('hidden');
        openStudio3D(isHidden);
      });
    }
    if (btnCloseStudio3D) {
      btnCloseStudio3D.addEventListener('click', () => openStudio3D(false));
    }
    if (selectStudio3DMode && studio3d) {
      selectStudio3DMode.addEventListener('change', () => studio3d.setDisplayMode(selectStudio3DMode.value));
    }
    if (rangeStudio3DSmooth && studio3d) {
      rangeStudio3DSmooth.addEventListener('input', () => studio3d.setSmoothing(rangeStudio3DSmooth.value));
    }
    if (btnStudio3DEnableHands) {
      btnStudio3DEnableHands.addEventListener('click', () => {
        const next = !tracker.getSettings().hands;
        tracker.updateSetting('hands', next);
        btnStudio3DEnableHands.classList.toggle('active', next);
        toast(next ? 'Tracking de mãos e dedos 3D ativado!' : 'Dedos 3D desativados.', 'info');
      });
    }

    document.querySelectorAll('.studio3d-cambar button[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => studio3d?.setCameraPreset(btn.dataset.cam));
    });

    if (btnS3DRecord && studio3d) {
      btnS3DRecord.addEventListener('click', () => {
        if (!studio3d.recording) {
          if (!tracker.getSettings().pose) tracker.updateSetting('pose', true);
          studio3d.startRecording();
          btnS3DRecord.classList.add('recording');
          btnS3DRecord.textContent = '⏹ Parar';
          if (s3dRecBadge) { s3dRecBadge.classList.remove('hidden'); s3dRecBadge.textContent = '● GRAVANDO · 0 frames'; }
          updateStudioExportButtons(0);
          toast('Gravando animação 3D em 30 FPS! Faça os movimentos na câmera.', 'info');
        } else {
          const count = studio3d.stopRecording();
          btnS3DRecord.classList.remove('recording');
          btnS3DRecord.textContent = '⏺ Gravar';
          if (s3dRecBadge) s3dRecBadge.classList.add('hidden');
          updateStudioExportButtons(count);
          if (count > 0) {
            toast(`Gravação salva: ${count} frames prontos para exportar ao Blender!`, 'success');
          } else {
            toast('Nenhum frame capturado. Verifique se o corpo aparece na câmera.', 'error');
          }
        }
      });
    }

    if (btnS3DPlay && studio3d) {
      btnS3DPlay.addEventListener('click', () => {
        const playing = studio3d.togglePlayback();
        btnS3DPlay.textContent = playing ? '⏸ Pausar' : '▶ Play';
      });
    }

    if (btnS3DClear && studio3d) {
      btnS3DClear.addEventListener('click', () => {
        studio3d.clearRecording();
        if (btnS3DPlay) btnS3DPlay.textContent = '▶ Play';
        if (s3dScrubber) s3dScrubber.value = '0';
        updateStudioExportButtons(0);
        toast('Gravação limpa.', 'info');
      });
    }

    if (s3dScrubber && studio3d) {
      s3dScrubber.addEventListener('input', () => {
        if (btnS3DPlay) btnS3DPlay.textContent = '▶ Play';
        const idx = Number(s3dScrubber.value);
        studio3d.scrubTo(idx);
        const total = studio3d.getFrames().length;
        if (s3dFrameInfo) s3dFrameInfo.textContent = `${idx + 1}/${total} · ${(idx / 30).toFixed(1)}s`;
      });
    }

    if (btnExportBlenderPy && studio3d) {
      btnExportBlenderPy.addEventListener('click', () => {
        try {
          exportBlenderScript(studio3d.getFrames(), 30);
          toast('Script Blender (.py) baixado! Abra em Scripting → Run Script no Blender.', 'success');
        } catch (err) {
          toast(err.message || 'Erro ao exportar .py', 'error');
        }
      });
    }

    if (btnExportBvh && studio3d) {
      btnExportBvh.addEventListener('click', () => {
        try {
          exportBVH(studio3d.getFrames(), 30);
          toast('Arquivo .BVH baixado! No Blender: File → Import → Motion Capture (.bvh).', 'success');
        } catch (err) {
          toast(err.message || 'Erro ao exportar .bvh', 'error');
        }
      });
    }

    if (btnExportJson && studio3d) {
      btnExportJson.addEventListener('click', () => {
        try {
          exportJSON(studio3d.getFrames(), 30);
          toast('Arquivo JSON exportado!', 'success');
        } catch (err) {
          toast(err.message || 'Erro ao exportar JSON', 'error');
        }
      });
    }

    document.addEventListener('keydown', (ev) => {
      if (isWebcamOnly) return;
      if (ev.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(ev.target.tagName)) return;
      if (ev.key === 'Escape') closeDevicesModal();
      if (ev.key.toLowerCase() === 'd') openDevicesModal(true);
      if (ev.key.toLowerCase() === 'e' && btnQuickSkeleton) btnQuickSkeleton.click();
      if (ev.key.toLowerCase() === 't' && btnToggleTrackingPanel) btnToggleTrackingPanel.click();
      if (ev.key.toLowerCase() === 'm' && activeDeviceId) { mirrored = !mirrored; applyTransform(); }
      if (ev.key.toLowerCase() === 'r' && activeDeviceId) { rotation = (rotation + 90) % 360; applyTransform(); }
      if (ev.key.toLowerCase() === 'f') btnFullscreen?.click();
    });
  }

  // Init
  bindEvents();
  syncTrackingUi(tracker.getSettings());
  if (!isWebcamOnly) {
    loadNetworkInfo();
  }
  connectEvents();
})();

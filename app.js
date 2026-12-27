(() => {
  'use strict';

  // ========== DOM ==========
  const $ = (sel) => document.querySelector(sel);
  const videoUrlInput = $('#videoUrl');
  const btnLoad = $('#btnLoad');
  const optLoop = $('#optLoop');
  const optMute = $('#optMute');
  const optProxy = $('#optProxy');
  const videoPlayer = $('#videoPlayer');
  const ytContainer = $('#ytContainer');
  const placeholder = $('#placeholder');
  const playerWrap = $('#playerWrap');
  const btnPlayPause = $('#btnPlayPause');
  const btnFullscreen = $('#btnFullscreen');
  const btnStop = $('#btnStop');
  const loopCountEl = $('#loopCount');
  const currentStatusEl = $('#currentStatus');
  const sessionLoopsEl = $('#sessionLoops');
  const logBody = $('#logBody');
  const btnClearLog = $('#btnClearLog');
  const workerUrlInput = $('#workerUrl');
  const workerCodePre = $('#workerCode');
  const btnTheme = $('#btnTheme');

  // ========== State ==========
  let currentType = null; // 'video' | 'youtube'
  let currentId = null;
  let sessionLoops = 0;
  let isPlaying = false;
  let ytPlayer = null;
  let currentUrl = '';

  // ========== Storage keys ==========
  const KEY_LOOPS = 'ls_loops_24h';
  const KEY_LOG = 'ls_log';
  const KEY_WORKER = 'ls_worker_url';
  const KEY_THEME = 'ls_theme';

  // ========== Theme ==========
  function applyTheme(theme) {
    document.body.classList.remove('light', 'dark');
    if (theme === 'light' || theme === 'dark') {
      document.body.classList.add(theme);
    }
    localStorage.setItem(KEY_THEME, theme || 'auto');
  }

  function initTheme() {
    const saved = localStorage.getItem(KEY_THEME) || 'auto';
    if (saved === 'light' || saved === 'dark') applyTheme(saved);
    // else follow system (no class)
  }

  btnTheme.addEventListener('click', () => {
    const isDark = document.body.classList.contains('dark') ||
      (!document.body.classList.contains('light') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    applyTheme(isDark ? 'light' : 'dark');
  });

  // ========== Logging ==========
  function loadLog() {
    try {
      return JSON.parse(localStorage.getItem(KEY_LOG) || '[]');
    } catch {
      return [];
    }
  }

  function saveLog(arr) {
    // keep last 200
    const trimmed = arr.slice(-200);
    localStorage.setItem(KEY_LOG, JSON.stringify(trimmed));
  }

  function addLog(event, detail = '') {
    const logs = loadLog();
    const now = new Date();
    const time = now.toLocaleString('vi-VN', {
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      day: '2-digit', month: '2-digit'
    });
    logs.push({ time, event, detail, ts: now.getTime() });
    saveLog(logs);
    renderLog();
  }

  function renderLog() {
    const logs = loadLog().slice().reverse();
    if (!logs.length) {
      logBody.innerHTML = '<tr class="empty-row"><td colspan="3">Chưa có hoạt động</td></tr>';
      return;
    }
    logBody.innerHTML = logs.map(l => `
      <tr>
        <td>${escapeHtml(l.time)}</td>
        <td>${escapeHtml(l.event)}</td>
        <td>${escapeHtml(l.detail)}</td>
      </tr>
    `).join('');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  btnClearLog.addEventListener('click', () => {
    localStorage.removeItem(KEY_LOG);
    renderLog();
    addLog('Hệ thống', 'Đã xóa nhật ký');
  });

  // ========== 24h Loop Counter ==========
  function loadLoops() {
    try {
      return JSON.parse(localStorage.getItem(KEY_LOOPS) || '[]');
    } catch {
      return [];
    }
  }

  function saveLoops(arr) {
    localStorage.setItem(KEY_LOOPS, JSON.stringify(arr));
  }

  function get24hCount() {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const arr = loadLoops().filter(ts => now - ts < day);
    saveLoops(arr); // prune
    return arr.length;
  }

  function incrementLoop() {
    const arr = loadLoops();
    arr.push(Date.now());
    saveLoops(arr);
    sessionLoops++;
    updateStats();
    addLog('Vòng lặp', `+1 · Tổng 24h: ${get24hCount()} · Phiên: ${sessionLoops}`);
  }

  function resetLoopsOnNewUrl() {
    saveLoops([]);
    sessionLoops = 0;
    updateStats();
    addLog('Reset', 'Bộ đếm 24h đã reset (link mới)');
  }

  function updateStats() {
    loopCountEl.textContent = get24hCount();
    sessionLoopsEl.textContent = sessionLoops;
  }

  function setStatus(text) {
    currentStatusEl.textContent = text;
  }

  // ========== URL helpers ==========
  function isYouTube(url) {
    return /(?:youtube\.com|youtu\.be)/i.test(url);
  }

  function extractYouTubeId(url) {
    try {
      const u = new URL(url);
      if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('/')[0];
      if (u.searchParams.has('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/embed\/([^/?]+)/) || u.pathname.match(/\/shorts\/([^/?]+)/);
      return m ? m[1] : null;
    } catch {
      return null;
    }
  }

  function isDirectVideo(url) {
    return /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url) || url.includes('.mp4') || url.includes('.webm');
  }

  // ========== Proxy / Worker ==========
  // Worker mặc định đã gắn sẵn
  const DEFAULT_WORKER = 'https://grok-loopstream.note39657.workers.dev';

  function getProxiedUrl(original) {
    if (!optProxy.checked) return original;
    const worker = (workerUrlInput.value || localStorage.getItem(KEY_WORKER) || DEFAULT_WORKER).trim();
    if (!worker) return original;
    // Thêm timestamp + random nhẹ để tránh cache và giúp edge khác nhau
    const base = worker.replace(/\/$/, '');
    const t = Date.now();
    const r = Math.random().toString(36).slice(2, 8);
    return `${base}/?url=${encodeURIComponent(original)}&t=${t}&r=${r}`;
  }

  workerUrlInput.addEventListener('change', () => {
    localStorage.setItem(KEY_WORKER, workerUrlInput.value.trim());
  });

  // Sample Worker code – tối ưu Free plan (100k req/ngày)
  const SAMPLE_WORKER = `/**
 * LoopStream Proxy Worker – tối ưu Cloudflare Free
 * Giới hạn Free: ~100.000 requests/ngày, 10ms CPU/request (thường đủ cho stream)
 * Lưu ý: Mỗi Range request / seek / loop đều tính 1 request.
 * Không cache body video để tránh tốn bandwidth + giúp "đổi IP" thực sự.
 */

export default {
  async fetch(request) {
    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Origin',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const url = new URL(request.url);
    const target = url.searchParams.get('url');

    if (!target) {
      return new Response(JSON.stringify({
        error: 'Missing ?url=',
        usage: 'https://your-worker.workers.dev/?url=https://example.com/video.mp4'
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    // Chỉ cho phép http/https
    if (!/^https?:\\/\\//i.test(target)) {
      return new Response('Only http/https URLs allowed', {
        status: 403,
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    // Chặn một số domain nguy hiểm / tốn tài nguyên (tùy chọn)
    const blocked = ['localhost', '127.0.0.1', '0.0.0.0', 'metadata.google', '169.254.'];
    if (blocked.some(b => target.toLowerCase().includes(b))) {
      return new Response('Blocked target', { status: 403, headers: { 'Access-Control-Allow-Origin': '*' } });
    }

    try {
      const incomingRange = request.headers.get('Range') || '';
      const headers = {
        'User-Agent': request.headers.get('User-Agent') || 'Mozilla/5.0 (compatible; LoopStream/1.1)',
        'Accept': '*/*',
        'Accept-Encoding': 'identity', // quan trọng cho video stream
      };
      if (incomingRange) headers['Range'] = incomingRange;

      const resp = await fetch(target, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        redirect: 'follow',
        cf: {
          // Tối ưu free tier: không cache video lớn
          cacheTtl: 0,
          cacheEverything: false,
        },
      });

      // Copy headers cần thiết cho video player
      const outHeaders = new Headers();
      const passHeaders = [
        'content-type', 'content-length', 'content-range',
        'accept-ranges', 'etag', 'last-modified'
      ];
      for (const h of passHeaders) {
        const v = resp.headers.get(h);
        if (v) outHeaders.set(h, v);
      }

      // CORS + chống cache
      outHeaders.set('Access-Control-Allow-Origin', '*');
      outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, ETag');
      outHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      outHeaders.set('Pragma', 'no-cache');
      // Giúp debug
      outHeaders.set('X-Proxied-By', 'LoopStream-Worker');
      outHeaders.set('X-Edge-Time', new Date().toISOString());

      return new Response(resp.body, {
        status: resp.status,
        statusText: resp.statusText,
        headers: outHeaders,
      });
    } catch (e) {
      return new Response(JSON.stringify({
        error: 'Proxy failed',
        message: e.message || String(e)
      }), {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }
  },
};`;

  workerCodePre.textContent = SAMPLE_WORKER;

  // ========== Player control ==========
  function showPlaceholder(show) {
    placeholder.classList.toggle('hidden', !show);
  }

  function enableControls(enable) {
    btnPlayPause.disabled = !enable;
    btnFullscreen.disabled = !enable;
    btnStop.disabled = !enable;
  }

  function stopAll() {
    videoPlayer.pause();
    videoPlayer.removeAttribute('src');
    videoPlayer.load();
    if (ytPlayer && ytPlayer.destroy) {
      try { ytPlayer.destroy(); } catch {}
    }
    ytContainer.innerHTML = '';
    ytContainer.classList.add('hidden');
    videoPlayer.classList.remove('hidden');
    showPlaceholder(true);
    enableControls(false);
    isPlaying = false;
    btnPlayPause.textContent = '▶️ Phát';
    setStatus('Đã dừng');
    currentType = null;
    currentId = null;
  }

  function playVideo(url) {
    stopAll();
    currentType = 'video';
    currentUrl = url;
    const finalUrl = getProxiedUrl(url);
    videoPlayer.src = finalUrl;
    videoPlayer.muted = optMute.checked;
    videoPlayer.loop = false; // we handle loop manually to count
    videoPlayer.classList.remove('hidden');
    ytContainer.classList.add('hidden');
    showPlaceholder(false);
    enableControls(true);

    videoPlayer.play().then(() => {
      isPlaying = true;
      btnPlayPause.textContent = '⏸️ Tạm dừng';
      setStatus('Đang phát (video)');
      addLog('Phát video', finalUrl.slice(0, 80) + (finalUrl.length > 80 ? '…' : ''));
      if (optProxy.checked) addLog('Proxy', 'Đã dùng Worker để đổi IP / proxy');
    }).catch(err => {
      setStatus('Lỗi phát');
      addLog('Lỗi', err.message || String(err));
      showPlaceholder(true);
    });
  }

  function playYouTube(id) {
    stopAll();
    currentType = 'youtube';
    currentId = id;
    videoPlayer.classList.add('hidden');
    ytContainer.classList.remove('hidden');
    showPlaceholder(false);
    enableControls(true);

    // Use iframe embed with loop playlist trick
    const loop = optLoop.checked ? 1 : 0;
    const mute = optMute.checked ? 1 : 0;
    // YouTube loop requires playlist= same id
    const src = `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&loop=${loop}&playlist=${id}&mute=${mute}`;

    ytContainer.innerHTML = `<iframe id="ytFrame" src="${src}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    isPlaying = true;
    btnPlayPause.textContent = '⏸️ Tạm dừng';
    setStatus('Đang phát (YouTube)');
    addLog('Phát YouTube', `ID: ${id}`);

    // Note: YouTube iframe does not easily expose 'ended' for accurate loop count
    // We approximate by listening to postMessage or just count on start + manual note
    // For better count, user can use direct video.
  }

  // Video ended → count & loop
  videoPlayer.addEventListener('ended', () => {
    incrementLoop();
    if (optLoop.checked && currentType === 'video') {
      // Optionally re-proxy to get "new IP" each loop
      if (optProxy.checked) {
        const newUrl = getProxiedUrl(currentUrl);
        videoPlayer.src = newUrl;
        videoPlayer.load();
        addLog('Đổi IP', 'Proxy mới cho vòng lặp tiếp theo');
      }
      videoPlayer.play().catch(() => {});
      setStatus('Đang lặp lại…');
    } else {
      isPlaying = false;
      btnPlayPause.textContent = '▶️ Phát';
      setStatus('Kết thúc');
    }
  });

  videoPlayer.addEventListener('play', () => {
    isPlaying = true;
    btnPlayPause.textContent = '⏸️ Tạm dừng';
  });
  videoPlayer.addEventListener('pause', () => {
    isPlaying = false;
    btnPlayPause.textContent = '▶️ Phát';
  });

  // ========== Buttons ==========
  btnLoad.addEventListener('click', () => {
    const raw = videoUrlInput.value.trim();
    if (!raw) {
      addLog('Cảnh báo', 'Chưa nhập link');
      return;
    }

    // New link → reset 24h counter
    if (raw !== currentUrl) {
      resetLoopsOnNewUrl();
    }

    if (isYouTube(raw)) {
      const id = extractYouTubeId(raw);
      if (!id) {
        addLog('Lỗi', 'Không lấy được YouTube ID');
        return;
      }
      playYouTube(id);
    } else if (isDirectVideo(raw) || raw.startsWith('http')) {
      // Accept any http(s) as potential video
      playVideo(raw);
    } else {
      addLog('Lỗi', 'Link không hợp lệ');
    }
  });

  // Enter key
  videoUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnLoad.click();
  });

  btnPlayPause.addEventListener('click', () => {
    if (currentType === 'video') {
      if (videoPlayer.paused) {
        videoPlayer.play();
      } else {
        videoPlayer.pause();
      }
    } else if (currentType === 'youtube') {
      // Limited control via postMessage
      const iframe = $('#ytFrame');
      if (iframe && iframe.contentWindow) {
        const cmd = isPlaying ? 'pauseVideo' : 'playVideo';
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: cmd, args: [] }), '*');
        isPlaying = !isPlaying;
        btnPlayPause.textContent = isPlaying ? '⏸️ Tạm dừng' : '▶️ Phát';
      }
    }
  });

  btnStop.addEventListener('click', () => {
    stopAll();
    addLog('Dừng', 'Người dùng dừng phát');
  });

  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      (playerWrap.requestFullscreen || playerWrap.webkitRequestFullscreen || playerWrap.msRequestFullscreen)?.call(playerWrap);
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    }
  });

  // Mute option live
  optMute.addEventListener('change', () => {
    videoPlayer.muted = optMute.checked;
  });

  // ========== Media Session (background controls) ==========
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => {
      if (currentType === 'video') videoPlayer.play();
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      if (currentType === 'video') videoPlayer.pause();
    });
    navigator.mediaSession.setActionHandler('stop', () => stopAll());
  }

  // Keep screen awake while playing (optional)
  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && isPlaying) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {}
  }
  videoPlayer.addEventListener('play', requestWakeLock);
  videoPlayer.addEventListener('pause', () => {
    if (wakeLock) { wakeLock.release(); wakeLock = null; }
  });

  // ========== Service Worker ==========
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // ========== Init ==========
  initTheme();
  // Ưu tiên localStorage, nếu trống thì dùng worker mặc định đã gắn
  const savedWorker = localStorage.getItem(KEY_WORKER);
  workerUrlInput.value = (savedWorker && savedWorker.trim()) ? savedWorker : DEFAULT_WORKER;
  if (!savedWorker) {
    localStorage.setItem(KEY_WORKER, DEFAULT_WORKER);
  }
  // Mặc định bật Proxy vì đã có worker sẵn
  if (optProxy && !localStorage.getItem('ls_proxy_inited')) {
    optProxy.checked = true;
    localStorage.setItem('ls_proxy_inited', '1');
  }
  updateStats();
  renderLog();
  addLog('Khởi động', 'LoopStream sẵn sàng · Worker: ' + (workerUrlInput.value || 'không'));

  // Listen system theme change when in auto mode
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!localStorage.getItem(KEY_THEME) || localStorage.getItem(KEY_THEME) === 'auto') {
      // force re-eval by removing classes
      document.body.classList.remove('light', 'dark');
    }
  });
})();

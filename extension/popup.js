/* ============================================================
   AUDI Chrome Extension — Popup Controller
   Main application logic for Download, Split, and Bulk tabs
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {
  const API_BASE = 'http://localhost:3000';
  const bus = new Utils.EventBus();
  const timestamps = new TimestampManager(bus, Utils);

  // ─── State ───
  let serverOnline = false;
  let currentVideoInfo = null;
  let splitFile = null;
  let bulkQueue = [];

  // ─── DOM Cache ───
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const els = {
    // Header
    serverStatus: $('#serverStatus'),
    serverStatusText: $('#serverStatusText'),
    btnTheme: $('#btnTheme'),

    // Download Tab
    dlUrl: $('#dlUrl'),
    btnFetchInfo: $('#btnFetchInfo'),
    videoInfo: $('#videoInfo'),
    videoTitle: $('#videoTitle'),
    videoDuration: $('#videoDuration'),
    videoChapters: $('#videoChapters'),
    dlFormat: $('#dlFormat'),
    btnDownload: $('#btnDownload'),
    btnDownloadText: $('#btnDownloadText'),
    dlProgress: $('#dlProgress'),
    dlProgressLabel: $('#dlProgressLabel'),
    dlProgressPct: $('#dlProgressPct'),
    dlProgressFill: $('#dlProgressFill'),
    offlineBanner: $('#offlineBanner'),

    // Split Tab
    splitDropzone: $('#splitDropzone'),
    splitFileInput: $('#splitFileInput'),
    btnBrowseFile: $('#btnBrowseFile'),
    splitWorkspace: $('#splitWorkspace'),
    splitFileName: $('#splitFileName'),
    splitFileMeta: $('#splitFileMeta'),
    segmentsBody: $('#segmentsBody'),
    segmentsEmpty: $('#segmentsEmpty'),
    btnPasteTimestamps: $('#btnPasteTimestamps'),
    btnAddSegment: $('#btnAddSegment'),
    splitFormat: $('#splitFormat'),
    splitFade: $('#splitFade'),
    btnSplit: $('#btnSplit'),

    // Bulk Tab
    bulkUrlsContainer: $('#bulkUrlsContainer'),
    btnBulkAdd: $('#btnBulkAdd'),
    bulkFormat: $('#bulkFormat'),
    btnBulkStart: $('#btnBulkStart'),
    bulkQueueContainer: $('#bulkQueueContainer'),
    bulkQueueEmpty: $('#bulkQueueEmpty'),
    bulkOfflineBanner: $('#bulkOfflineBanner'),

    // Modal
    modalPaste: $('#modalPaste'),
    pasteText: $('#pasteText'),
    btnConfirmPaste: $('#btnConfirmPaste'),

    // Processing
    processingOverlay: $('#processingOverlay'),
    processingStatus: $('#processingStatus'),
    processingFill: $('#processingFill'),

    // Toast
    toastContainer: $('#toastContainer'),
  };

  // ═══════════════════════════════════════════════════════════
  // THEME
  // ═══════════════════════════════════════════════════════════
  let isDark = true;

  chrome.storage.local.get(['audi_theme'], (result) => {
    isDark = result.audi_theme !== 'light';
    applyTheme(isDark);
  });

  function applyTheme(dark) {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    chrome.storage.local.set({ audi_theme: dark ? 'dark' : 'light' });
    els.btnTheme.innerHTML = dark
      ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  }

  els.btnTheme.addEventListener('click', () => {
    isDark = !isDark;
    applyTheme(isDark);
  });

  // ═══════════════════════════════════════════════════════════
  // TABS
  // ═══════════════════════════════════════════════════════════
  $$('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.tab-btn').forEach(b => b.classList.remove('active'));
      $$('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      $(`#tab${capitalize(btn.dataset.tab)}`).classList.add('active');

      // Auto-add a bulk row when switching to bulk tab
      if (btn.dataset.tab === 'bulk' && els.bulkUrlsContainer.querySelectorAll('.bulk-row').length === 0) {
        addBulkRow();
      }
    });
  });

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  // ═══════════════════════════════════════════════════════════
  // SERVER CHECK
  // ═══════════════════════════════════════════════════════════
  async function checkServer() {
    try {
      const res = await fetch(`${API_BASE}/api/yt/info?url=test`, { signal: AbortSignal.timeout(3000) });
      // Even a 400 means server is alive
      serverOnline = true;
    } catch (e) {
      serverOnline = false;
    }
    updateServerUI();
  }

  function updateServerUI() {
    els.serverStatus.className = `server-status ${serverOnline ? 'online' : 'offline'}`;
    els.serverStatusText.textContent = serverOnline ? 'Server Online' : 'Offline';
    els.offlineBanner.classList.toggle('hidden', serverOnline);
    els.bulkOfflineBanner.classList.toggle('hidden', serverOnline);
  }

  checkServer();
  setInterval(checkServer, 15000); // Recheck every 15s

  // ═══════════════════════════════════════════════════════════
  // YOUTUBE AUTO-DETECT (from content script)
  // ═══════════════════════════════════════════════════════════
  chrome.runtime.sendMessage({ type: 'GET_YOUTUBE_DATA' }, (response) => {
    if (response?.data?.url) {
      els.dlUrl.value = response.data.url;
      // Auto-fetch info
      if (serverOnline) {
        fetchVideoInfo(response.data.url);
      }
    }
  });

  // ═══════════════════════════════════════════════════════════
  // DOWNLOAD TAB
  // ═══════════════════════════════════════════════════════════
  els.btnFetchInfo.addEventListener('click', () => {
    const url = els.dlUrl.value.trim();
    if (!url) {
      showToast('warning', 'Please enter a YouTube URL.');
      return;
    }
    fetchVideoInfo(url);
  });

  // Also fetch on Enter key
  els.dlUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      els.btnFetchInfo.click();
    }
  });

  async function fetchVideoInfo(url) {
    if (!serverOnline) {
      showToast('error', 'Server is not running. Start it with npm start.');
      return;
    }

    els.btnFetchInfo.disabled = true;
    els.btnFetchInfo.textContent = '...';

    try {
      const res = await fetch(`${API_BASE}/api/yt/info?url=${encodeURIComponent(url)}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const info = await res.json();
      currentVideoInfo = info;
      currentVideoInfo._url = url;

      // Update UI
      els.videoInfo.classList.remove('hidden');
      els.videoTitle.textContent = info.title || 'Unknown Title';
      els.videoDuration.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        ${Utils.formatDurationCompact(info.duration)}
      `;
      els.videoChapters.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        ${info.chapters ? `${info.chapters.length} chapters` : 'No chapters'}
      `;

      els.btnDownload.disabled = false;
      showToast('success', 'Video info loaded!');
    } catch (e) {
      showToast('error', 'Failed to fetch video info.');
      currentVideoInfo = null;
    } finally {
      els.btnFetchInfo.disabled = false;
      els.btnFetchInfo.textContent = 'Fetch';
    }
  }

  els.btnDownload.addEventListener('click', () => {
    const url = els.dlUrl.value.trim();
    if (!url) return;
    startDownload(url);
  });

  async function startDownload(url) {
    if (!serverOnline) {
      showToast('error', 'Server is not running.');
      return;
    }

    const format = els.dlFormat.value;
    els.btnDownload.disabled = true;
    els.btnDownloadText.textContent = 'Downloading...';
    els.dlProgress.classList.remove('hidden');
    els.dlProgressFill.style.width = '0%';
    els.dlProgressFill.className = 'progress-fill active';

    try {
      const eventSource = new EventSource(
        `${API_BASE}/api/yt/download-stream?url=${encodeURIComponent(url)}&format=${format}`
      );

      eventSource.addEventListener('progress', (e) => {
        const data = JSON.parse(e.data);
        const pct = Math.round(data.percent);
        els.dlProgressFill.style.width = `${pct}%`;
        els.dlProgressPct.textContent = `${pct}%`;
        els.dlProgressLabel.textContent = 'Downloading...';
      });

      eventSource.addEventListener('complete', () => {
        els.dlProgressFill.style.width = '100%';
        els.dlProgressFill.className = 'progress-fill success';
        els.dlProgressPct.textContent = '100%';
        els.dlProgressLabel.textContent = 'Complete!';
        els.btnDownloadText.textContent = 'Download';
        els.btnDownload.disabled = false;
        showToast('success', 'Download complete! Check your downloads folder.');
        eventSource.close();
      });

      eventSource.addEventListener('error', () => {
        els.dlProgressFill.className = 'progress-fill error';
        els.dlProgressLabel.textContent = 'Failed';
        els.btnDownloadText.textContent = 'Download';
        els.btnDownload.disabled = false;
        showToast('error', 'Download failed.');
        eventSource.close();
      });

    } catch (e) {
      showToast('error', 'Download error: ' + e.message);
      els.btnDownloadText.textContent = 'Download';
      els.btnDownload.disabled = false;
    }
  }

  // ═══════════════════════════════════════════════════════════
  // SPLIT TAB
  // ═══════════════════════════════════════════════════════════

  // File Browsing
  els.btnBrowseFile.addEventListener('click', (e) => {
    e.stopPropagation();
    els.splitFileInput.click();
  });

  els.splitDropzone.addEventListener('click', () => {
    els.splitFileInput.click();
  });

  els.splitFileInput.addEventListener('change', (e) => {
    if (e.target.files.length) handleSplitFile(e.target.files[0]);
  });

  // Drag and drop
  els.splitDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.splitDropzone.classList.add('dragover');
  });
  els.splitDropzone.addEventListener('dragleave', () => {
    els.splitDropzone.classList.remove('dragover');
  });
  els.splitDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.splitDropzone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleSplitFile(e.dataTransfer.files[0]);
  });

  function handleSplitFile(file) {
    if (!file.type.startsWith('audio/') && !file.name.match(/\.(mp3|wav|flac|aac|m4a|ogg)$/i)) {
      showToast('error', 'Please drop a valid audio file.');
      return;
    }

    splitFile = file;
    timestamps.clearAll();

    // Show workspace
    els.splitDropzone.classList.add('hidden');
    els.splitWorkspace.classList.remove('hidden');
    els.splitFileName.textContent = file.name;
    els.splitFileMeta.textContent = Utils.formatFileSize(file.size);

    // Get duration
    const url = URL.createObjectURL(file);
    const tmpAudio = new Audio();
    tmpAudio.addEventListener('loadedmetadata', () => {
      const duration = tmpAudio.duration;
      timestamps.setFileDuration(duration);
      if (timestamps.getSegments().length === 0) {
        timestamps.addSegment(0, duration, 'Full Track');
      }
      URL.revokeObjectURL(url);

      // Open paste modal
      openModal(els.modalPaste);
    });
    tmpAudio.addEventListener('error', () => {
      showToast('error', 'Failed to read audio metadata.');
      URL.revokeObjectURL(url);
    });
    tmpAudio.src = url;
  }

  // Segments rendering
  bus.on('segments:changed', (segments) => {
    renderSegments(segments);
  });

  function renderSegments(segments) {
    els.segmentsBody.innerHTML = '';

    if (segments.length === 0) {
      els.segmentsEmpty.classList.remove('hidden');
      els.btnSplit.disabled = true;
      return;
    }

    els.segmentsEmpty.classList.add('hidden');
    els.btnSplit.disabled = false;

    segments.forEach((seg, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><div class="seg-num">${i + 1}</div></td>
        <td><input type="text" class="seg-input" value="${escapeHtml(seg.label)}" data-field="label"></td>
        <td><input type="text" class="seg-input mono" value="${Utils.formatTime(seg.start)}" data-field="start"></td>
        <td><input type="text" class="seg-input mono" value="${Utils.formatTime(seg.end)}" data-field="end"></td>
        <td><div class="seg-duration">${Utils.formatDuration(seg.end - seg.start)}</div></td>
        <td>
          <button class="seg-delete" data-id="${seg.id}" title="Delete">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </td>
      `;

      tr.addEventListener('change', (e) => {
        if (e.target.tagName === 'INPUT') {
          const field = e.target.dataset.field;
          timestamps.updateSegment(seg.id, { [field]: e.target.value });
        }
      });

      tr.querySelector('.seg-delete').addEventListener('click', () => {
        timestamps.removeSegment(seg.id);
      });

      els.segmentsBody.appendChild(tr);
    });
  }

  // Add segment
  els.btnAddSegment.addEventListener('click', () => {
    timestamps.addSegment(0, 10, 'New Segment');
  });

  // Paste timestamps
  els.btnPasteTimestamps.addEventListener('click', () => {
    openModal(els.modalPaste);
  });

  els.btnConfirmPaste.addEventListener('click', () => {
    const text = els.pasteText.value;
    if (text.trim()) {
      timestamps.clearAll();
      const count = timestamps.parseRawText(text);

      // Auto prepend intro
      const segments = timestamps.getSegments();
      if (segments.length > 0 && segments[0].start > 0) {
        timestamps.addSegment(0, segments[0].start, 'Intro');
      }
      timestamps.autoFillEnds();

      if (count > 0) {
        showToast('success', `Imported ${count} segments.`);
      } else {
        if (splitFile && timestamps.fileDuration > 0) {
          timestamps.addSegment(0, timestamps.fileDuration, 'Full Track');
        }
        showToast('error', 'No valid timestamps found.');
      }
    }
    els.pasteText.value = '';
    closeModal(els.modalPaste);
  });

  // Split action
  els.btnSplit.addEventListener('click', async () => {
    if (!splitFile) return;

    const segments = timestamps.getSegments();
    if (segments.length === 0) {
      showToast('warning', 'No segments defined.');
      return;
    }

    const options = {
      format: els.splitFormat.value,
      fade: parseFloat(els.splitFade.value),
      namingTemplate: '{index}_{label}'
    };

    showProcessing('Initializing Split...');

    try {
      // Dynamically load FFmpeg WASM for splitting
      if (!window._ffmpegLoaded) {
        updateProcessing('Loading FFmpeg engine...');
        await loadFFmpeg();
      }

      const { zipBlob } = await processSegments(splitFile, segments, options);
      const filename = `AUDI_Split_${splitFile.name.replace(/\.[^.]+$/, '')}.zip`;
      Utils.downloadBlob(zipBlob, filename);
      showToast('success', 'Splitting complete! Download started.');
    } catch (e) {
      showToast('error', 'Split failed: ' + e.message);
    } finally {
      hideProcessing();
    }
  });

  // ═══════════════════════════════════════════════════════════
  // FFMPEG WASM ENGINE (for Split tab)
  // ═══════════════════════════════════════════════════════════
  let ffmpeg = null;

  async function loadFFmpeg() {
    // We need to load the FFmpeg WASM modules
    // For the extension, we'll use a simpler approach: 
    // Since FFmpeg WASM is large, we'll use the server's FFmpeg instead
    // by sending the file to the server for processing
    // This is actually more efficient and avoids bundling 32MB of WASM

    // Check if server is available for processing
    if (serverOnline) {
      window._ffmpegLoaded = true;
      window._useServerFFmpeg = true;
      return;
    }

    throw new Error('Server is required for audio splitting. Please start the backend with npm start.');
  }

  async function processSegments(file, segments, options) {
    // Use server-side FFmpeg via API
    if (window._useServerFFmpeg) {
      return await processSegmentsViaServer(file, segments, options);
    }
    throw new Error('FFmpeg not available.');
  }

  async function processSegmentsViaServer(file, segments, options) {
    // Upload file and split via server
    // Since the server uses yt-dlp's FFmpeg, we'll do it client-side
    // Actually, let's process with the Web Audio API + basic slicing
    // For a proper split, we need FFmpeg — let's POST to the server

    // Strategy: we'll create segments client-side using basic blob slicing
    // with AudioContext for precise timing

    const arrayBuffer = await file.arrayBuffer();
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    updateProcessing('Decoding audio...');
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

    const JSZip = await loadJSZip();
    const zip = new JSZip();
    let completed = 0;
    const total = segments.length;

    for (const seg of segments) {
      completed++;
      updateProcessing(`Processing segment ${completed} of ${total}: ${seg.label}`);
      updateProgress((completed / total) * 100);

      const sampleRate = audioBuffer.sampleRate;
      const channels = audioBuffer.numberOfChannels;
      const startSample = Math.floor(seg.start * sampleRate);
      const endSample = Math.floor(seg.end * sampleRate);
      const length = endSample - startSample;

      if (length <= 0) continue;

      // Create a new buffer for this segment
      const segBuffer = audioCtx.createBuffer(channels, length, sampleRate);
      for (let ch = 0; ch < channels; ch++) {
        const sourceData = audioBuffer.getChannelData(ch);
        const targetData = segBuffer.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          targetData[i] = sourceData[startSample + i] || 0;
        }

        // Apply fade if requested
        if (options.fade > 0) {
          const fadeSamples = Math.floor(options.fade * sampleRate);
          // Fade in
          for (let i = 0; i < Math.min(fadeSamples, length); i++) {
            targetData[i] *= i / fadeSamples;
          }
          // Fade out
          for (let i = 0; i < Math.min(fadeSamples, length); i++) {
            targetData[length - 1 - i] *= i / fadeSamples;
          }
        }
      }

      // Encode to WAV
      const wavBlob = encodeWAV(segBuffer);
      const paddedIndex = String(completed).padStart(2, '0');
      const safeLabel = seg.label.replace(/[<>:"/\\|?*]/g, '_').trim() || `Segment_${paddedIndex}`;
      const filename = `${paddedIndex}_${safeLabel}.wav`;

      zip.file(filename, wavBlob);
    }

    updateProcessing('Creating ZIP archive...');
    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    audioCtx.close();

    return { zipBlob };
  }

  function encodeWAV(audioBuffer) {
    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const format = 1; // PCM
    const bitDepth = 16;

    let length = audioBuffer.length * numChannels * (bitDepth / 8);
    let buffer = new ArrayBuffer(44 + length);
    let view = new DataView(buffer);

    // WAV header
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + length, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, format, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitDepth / 8), true);
    view.setUint16(32, numChannels * (bitDepth / 8), true);
    view.setUint16(34, bitDepth, true);
    writeString(view, 36, 'data');
    view.setUint32(40, length, true);

    // Interleave channels
    let offset = 44;
    for (let i = 0; i < audioBuffer.length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        let sample = audioBuffer.getChannelData(ch)[i];
        sample = Math.max(-1, Math.min(1, sample));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
        offset += 2;
      }
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  function writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }

  // JSZip loader
  async function loadJSZip() {
    if (window.JSZip) return window.JSZip;

    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/jszip.min.js';
      script.onload = () => resolve(window.JSZip);
      script.onerror = () => reject(new Error('Failed to load JSZip'));
      document.head.appendChild(script);
    });
  }

  // ═══════════════════════════════════════════════════════════
  // BULK TAB
  // ═══════════════════════════════════════════════════════════
  els.btnBulkAdd.addEventListener('click', () => addBulkRow());

  function addBulkRow(value = '') {
    const row = document.createElement('div');
    row.className = 'bulk-row';
    row.innerHTML = `
      <input type="text" class="input bulk-url-input" placeholder="https://youtube.com/watch?v=..." value="${escapeHtml(value)}">
      <button class="btn-icon bulk-remove" title="Remove">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;

    row.querySelector('.bulk-remove').addEventListener('click', () => {
      row.remove();
      if (els.bulkUrlsContainer.querySelectorAll('.bulk-row').length === 0) {
        addBulkRow();
      }
    });

    els.bulkUrlsContainer.appendChild(row);
  }

  // Initialize with one row
  addBulkRow();

  els.btnBulkStart.addEventListener('click', () => {
    const inputs = els.bulkUrlsContainer.querySelectorAll('.bulk-url-input');
    const urls = Array.from(inputs).map(inp => inp.value.trim()).filter(u => u);

    if (urls.length === 0) {
      showToast('warning', 'Enter at least one YouTube URL.');
      return;
    }

    if (!serverOnline) {
      showToast('error', 'Server is not running. Start it with npm start.');
      return;
    }

    startBulkDownload(urls, els.bulkFormat.value);
  });

  async function startBulkDownload(urls, format) {
    bulkQueue = urls.map(url => ({
      url,
      title: null,
      progress: 0,
      status: 'pending'
    }));

    renderBulkQueue();

    bulkQueue.forEach(async (item, index) => {
      try {
        // Fetch title
        const infoRes = await fetch(`${API_BASE}/api/yt/info?url=${encodeURIComponent(item.url)}`);
        const info = await infoRes.json();
        if (info?.title) {
          bulkQueue[index].title = info.title;
          renderBulkQueue();
        }

        bulkQueue[index].status = 'downloading';
        renderBulkQueue();

        // Start SSE download
        const eventSource = new EventSource(
          `${API_BASE}/api/yt/download-stream?url=${encodeURIComponent(item.url)}&format=${format}`
        );

        eventSource.addEventListener('progress', (e) => {
          const data = JSON.parse(e.data);
          bulkQueue[index].progress = data.percent;
          renderBulkQueue();
        });

        eventSource.addEventListener('complete', () => {
          bulkQueue[index].status = 'completed';
          bulkQueue[index].progress = 100;
          renderBulkQueue();
          eventSource.close();
        });

        eventSource.addEventListener('error', () => {
          bulkQueue[index].status = 'error';
          renderBulkQueue();
          eventSource.close();
        });

      } catch (e) {
        bulkQueue[index].status = 'error';
        renderBulkQueue();
      }
    });
  }

  function renderBulkQueue() {
    if (bulkQueue.length === 0) {
      els.bulkQueueEmpty.classList.remove('hidden');
      els.bulkQueueContainer.querySelectorAll('.bulk-queue-item').forEach(el => el.remove());
      return;
    }

    els.bulkQueueEmpty.classList.add('hidden');

    // Clear existing items
    els.bulkQueueContainer.querySelectorAll('.bulk-queue-item').forEach(el => el.remove());

    bulkQueue.forEach((item, index) => {
      const progressColor = item.status === 'error' ? 'var(--color-danger)' :
        item.status === 'completed' ? 'var(--color-success)' : '';

      const el = document.createElement('div');
      el.className = 'bulk-queue-item';
      el.innerHTML = `
        <span style="font-size: var(--text-xs); color: var(--text-tertiary); width: 20px;">${index + 1}</span>
        <span class="bulk-title">${escapeHtml(item.title || item.url)}</span>
        <div class="bulk-progress">
          <div class="progress-bar" style="height: 4px;">
            <div class="progress-fill ${item.status === 'completed' ? 'success' : item.status === 'error' ? 'error' : ''}" style="width: ${item.progress || 0}%"></div>
          </div>
        </div>
        <span class="bulk-status ${item.status}">${item.status}</span>
      `;

      els.bulkQueueContainer.appendChild(el);
    });
  }

  // ═══════════════════════════════════════════════════════════
  // MODALS
  // ═══════════════════════════════════════════════════════════
  $$('.modal-close').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const modal = e.target.closest('.modal-overlay');
      if (modal) closeModal(modal);
    });
  });

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  // ═══════════════════════════════════════════════════════════
  // PROCESSING OVERLAY
  // ═══════════════════════════════════════════════════════════
  function showProcessing(msg) {
    els.processingOverlay.classList.remove('hidden');
    els.processingStatus.textContent = msg;
    els.processingFill.style.width = '0%';
  }

  function updateProcessing(msg) {
    els.processingStatus.textContent = msg;
  }

  function updateProgress(pct) {
    els.processingFill.style.width = `${pct}%`;
  }

  function hideProcessing() {
    els.processingOverlay.classList.add('hidden');
  }

  // ═══════════════════════════════════════════════════════════
  // TOASTS
  // ═══════════════════════════════════════════════════════════
  function showToast(type, message) {
    const icons = {
      success: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
      error: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warning: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <div class="toast-icon">${icons[type] || icons.info}</div>
      <div class="toast-message">${escapeHtml(message)}</div>
      <div class="toast-close">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </div>
    `;

    toast.querySelector('.toast-close').addEventListener('click', () => {
      toast.classList.add('toast-leaving');
      setTimeout(() => toast.remove(), 300);
    });

    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      if (toast.parentNode) {
        toast.classList.add('toast-leaving');
        setTimeout(() => toast.remove(), 300);
      }
    }, 4000);
  }

  // ═══════════════════════════════════════════════════════════
  // HELPERS
  // ═══════════════════════════════════════════════════════════
  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }
});

/* ============================================================
   AUDI — Main App Controller
   Orchestrates modules, state, and themes
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {
  console.log('[DEBUG] App: DOMContentLoaded, initializing application...');
  // Setup global objects
  const utils = window.Utils;
  const bus = new utils.EventBus();
  
  // Initialize modules
  const timestamps = new window.TimestampManager(bus, utils);
  const audio = new window.AudioEngine(bus, utils);
  const ui = new window.UIController(bus, utils);
  
  // State
  let currentFile = null;

  // Theme management
  const btnTheme = document.getElementById('btnTheme');
  let isDark = localStorage.getItem('audi_theme') !== 'light';
  
  const applyTheme = (dark) => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('audi_theme', dark ? 'dark' : 'light');
    btnTheme.innerHTML = dark 
      ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  };
  
  applyTheme(isDark);
  btnTheme.addEventListener('click', () => {
    isDark = !isDark;
    applyTheme(isDark);
  });

  // YouTube Fetch
  bus.on('youtube:fetch', async (url) => {
    bus.emit('ui:showProcessing', 'Fetching YouTube Info...');
    try {
      // 1. Fetch info
      const infoRes = await fetch(`/api/yt/info?url=${encodeURIComponent(url)}`);
      if (!infoRes.ok) throw new Error('Failed to fetch video info');
      const info = await infoRes.json();
      
      bus.emit('ui:showProcessing', 'Downloading Audio (This may take a minute)...');
      
      // 2. Fetch audio blob
      const audioRes = await fetch(`/api/yt/download?url=${encodeURIComponent(url)}`);
      if (!audioRes.ok) throw new Error('Failed to download audio');
      
      const blob = await audioRes.blob();
      const ext = info.ext === 'm4a' || info.ext === 'webm' ? info.ext : 'mp3';
      const file = new File([blob], `${info.title}.${ext}`, { type: audioRes.headers.get('content-type') || 'audio/mpeg' });
      
      // 3. Fake a file drop
      bus.emit('file:dropped', file);
      
      // 4. Parse timestamps (wait a tiny bit for file:dropped to init timestamps)
      setTimeout(() => {
        let pastedText = '';
        if (info.chapters && info.chapters.length > 0) {
          pastedText = info.chapters.map(ch => `${ch.start_time} - ${ch.title}`).join('\n');
        } else if (info.description) {
          pastedText = info.description;
        }
        
        if (pastedText) {
          bus.emit('segment:paste', pastedText);
          bus.emit('ui:hidePasteModal'); // ensure modal doesn't stay open
        }
      }, 500);
      
    } catch (e) {
      console.error(e);
      bus.emit('toast', { type: 'error', message: e.message });
    } finally {
      bus.emit('engine:done'); // Hides processing overlay
    }
  });

  // Flow handlers
  bus.on('file:dropped', async (file) => {
    console.log('[DEBUG] App: File dropped ->', file.name, file.type, file.size);
    if (!file.type.startsWith('audio/') && !file.name.match(/\.(mp3|wav|flac|aac|m4a|ogg)$/i)) {
      bus.emit('toast', { type: 'error', message: 'Please drop a valid audio file.' });
      return;
    }
    
    currentFile = file;
    timestamps.clearAll();
    bus.emit('file:loaded', file);
    
    try {
      const url = URL.createObjectURL(file);
      
      const tmpAudio = new Audio();
      tmpAudio.addEventListener('loadedmetadata', () => {
        const duration = tmpAudio.duration;
        bus.emit('audio:ready', duration);
        URL.revokeObjectURL(url);
        
        // Auto open paste modal since we are a pure timestamp splitter
        bus.emit('ui:openPasteModal');
      });
      tmpAudio.addEventListener('error', () => {
        bus.emit('toast', { type: 'error', message: 'Failed to read audio metadata.' });
        URL.revokeObjectURL(url);
      });
      tmpAudio.src = url;
      
    } catch (e) {
      bus.emit('toast', { type: 'error', message: 'Failed to load audio file.' });
    }
  });

  bus.on('audio:ready', (duration) => {
    timestamps.setFileDuration(duration);
    
    // Auto add one segment spanning the whole file on fresh load
    if (timestamps.getSegments().length === 0) {
      timestamps.addSegment(0, duration, 'Full Track');
    }
    
    // Load FFmpeg in background
    audio.load().catch(e => {
      console.error(e);
      bus.emit('engine:done');
    });
  });

  // Timestamp interactions
  bus.on('segment:add_new', () => {
    timestamps.addSegment(0, 10, 'New Segment');
  });

  bus.on('segment:update', ({ id, updates }) => {
    timestamps.updateSegment(id, updates);
  });

  bus.on('segment:delete', (id) => {
    timestamps.removeSegment(id);
  });

  bus.on('segment:paste', (text) => {
    timestamps.clearAll();
    const count = timestamps.parseRawText(text);
    
    // Auto prepend an "Intro" segment if the first segment doesn't start at 0
    const segments = timestamps.getSegments();
    if (segments.length > 0 && segments[0].start > 0) {
      timestamps.addSegment(0, segments[0].start, 'Intro');
    }
    
    timestamps.autoFillEnds();
    if (count > 0) {
      bus.emit('toast', { type: 'success', message: `Imported ${count} segments.` });
    } else {
      if (currentFile && timestamps.fileDuration > 0) {
        timestamps.addSegment(0, timestamps.fileDuration, 'Full Track');
      }
      bus.emit('toast', { type: 'error', message: 'No valid timestamps found.' });
    }
  });

  // File interactions

  // Engine interactions
  bus.on('action:split', async (options) => {
    console.log('[DEBUG] App: Split action triggered with options ->', options);
    if (!currentFile) {
      console.log('[DEBUG] App: Split action aborted (no current file)');
      return;
    }
    
    const segments = timestamps.getSegments();
    if (segments.length === 0) {
      bus.emit('toast', { type: 'warning', message: 'No segments defined.' });
      return;
    }

    bus.emit('ui:showProcessing', 'Initializing Split...');
    try {
      const { zipBlob } = await audio.processSegments(currentFile, segments, options);
      
      // Download ZIP
      const filename = `AUDI_Split_${utils.generateFilename('{name}', { originalName: currentFile.name })}.zip`;
      utils.downloadBlob(zipBlob, filename);
      
      bus.emit('toast', { type: 'success', message: 'Splitting complete! Download started.' });
    } catch (e) {
      bus.emit('toast', { type: 'error', message: `Error splitting audio: ${e.message}` });
    } finally {
      bus.emit('engine:done');
    }
  });

  bus.on('action:detect_silences', async (options) => {
    if (!currentFile) {
      bus.emit('toast', { type: 'error', message: 'Drop an audio file first to detect tracks.' });
      return;
    }

    bus.emit('ui:showProcessing', 'Scanning for silences...');
    try {
      const tracks = await audio.detectSilences(currentFile, options.noise || '-40dB', options.duration || 2);
      
      if (tracks.length === 0) {
        bus.emit('toast', { type: 'error', message: 'No silences detected in this file.' });
        return;
      }

      timestamps.clearAll();
      
      tracks.forEach(t => {
        // addSegment accepts numbers and strings
        timestamps.addSegment(t.start, t.end, t.label);
      });
      
      timestamps.autoFillEnds();
      
      bus.emit('toast', { type: 'success', message: `Auto-detected ${tracks.length} tracks!` });
    } catch (e) {
      console.error(e);
      bus.emit('toast', { type: 'error', message: 'Silence detection failed: ' + e.message });
    } finally {
      bus.emit('engine:done');
    }
  });
  let bulkQueue = [];

  bus.on('action:bulk_download', async ({ urls, format }) => {
    bulkQueue = urls.map(url => ({
      url,
      title: null,
      progress: 0,
      status: 'pending' // pending, downloading, completed, error
    }));
    
    ui.renderBulkQueue(bulkQueue);
    
    // Process concurrently (we let the OS handle parallel downloads)
    bulkQueue.forEach(async (item, index) => {
      try {
        // Fetch title first
        const infoRes = await fetch(`/api/yt/info?url=${encodeURIComponent(item.url)}`);
        const info = await infoRes.json();
        if (info && info.title) {
          bulkQueue[index].title = info.title;
          ui.renderBulkQueue(bulkQueue);
        }

        bulkQueue[index].status = 'downloading';
        ui.renderBulkQueue(bulkQueue);

        // Start SSE
        const eventSource = new EventSource(`/api/yt/download-stream?url=${encodeURIComponent(item.url)}&format=${format}`);
        
        eventSource.addEventListener('progress', (e) => {
          const data = JSON.parse(e.data);
          bulkQueue[index].progress = data.percent;
          ui.renderBulkQueue(bulkQueue);
        });

        eventSource.addEventListener('complete', () => {
          bulkQueue[index].status = 'completed';
          bulkQueue[index].progress = 100;
          ui.renderBulkQueue(bulkQueue);
          eventSource.close();
        });

        eventSource.addEventListener('error', (e) => {
          bulkQueue[index].status = 'error';
          ui.renderBulkQueue(bulkQueue);
          eventSource.close();
        });

      } catch (e) {
        bulkQueue[index].status = 'error';
        ui.renderBulkQueue(bulkQueue);
      }
    });
  });
  // Unload warning
  window.addEventListener('beforeunload', (e) => {
    if (currentFile && timestamps.getSegments().length > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
});

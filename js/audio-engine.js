/* ============================================================
   AUDI — Audio Engine Module
   FFmpeg WASM loader, splitter, exporter
   ============================================================ */

const { FFmpeg } = window.FFmpegWASM;
const { fetchFile, toBlobURL } = window.FFmpegUtil;

class AudioEngine {
  constructor(bus, utils) {
    console.log('[DEBUG] AudioEngine: constructor called');
    this.bus = bus;
    this.utils = utils;
    this.ffmpeg = new FFmpeg();
    this.isLoaded = false;

    this.ffmpeg.on('progress', ({ progress, time }) => {
      console.log(`[DEBUG] AudioEngine: FFmpeg progress ${progress * 100}% at time ${time}`);
      this.bus.emit('engine:progress', { progress: progress * 100, time });
    });

    this.ffmpeg.on('log', ({ message }) => {
      // console.log('[DEBUG] AudioEngine: FFmpeg log ->', message); // disabled to avoid spam
      if (this.isDetectingSilence && message.includes('silencedetect')) {
        this.silenceLogs.push(message);
      }
    });
  }

  async load() {
    console.log('[DEBUG] AudioEngine: load() called');
    if (this.isLoaded) {
      console.log('[DEBUG] AudioEngine: FFmpeg already loaded');
      return;
    }
    
    this.bus.emit('engine:loading');
    try {
      console.log('[DEBUG] AudioEngine: Loading local FFmpeg core and wasm...');
      const baseURL = '/vendor';

      await this.ffmpeg.load({
        coreURL: `${baseURL}/ffmpeg-core.js`,
        wasmURL: `${baseURL}/ffmpeg-core.wasm`
      });
      this.isLoaded = true;
      console.log('[DEBUG] AudioEngine: FFmpeg loaded successfully');
      this.bus.emit('engine:ready');
    } catch (err) {
      console.error('[DEBUG] AudioEngine: FFmpeg Load Error:', err);
      this.bus.emit('toast', { type: 'error', message: 'Failed to load FFmpeg engine.' });
      throw err;
    }
  }

  async detectSilences(file, noise = '-40dB', duration = 2) {
    if (!this.isLoaded) {
      await this.load();
    }

    const inputName = 'input' + (this.utils.getExtension(file.name) || '.mp3');
    this.bus.emit('engine:status', 'Loading file into memory for analysis...');
    await this.ffmpeg.writeFile(inputName, await fetchFile(file));

    this.isDetectingSilence = true;
    this.silenceLogs = [];
    
    this.bus.emit('engine:status', 'Scanning for track boundaries (this may take a few minutes for large files)...');
    
    // Run silence detect and output to null
    await this.ffmpeg.exec([
      '-i', inputName,
      '-af', `silencedetect=noise=${noise}:d=${duration}`,
      '-f', 'null', '-'
    ]);

    this.isDetectingSilence = false;

    // Parse the captured logs
    const silences = [];
    for (const log of this.silenceLogs) {
      if (log.includes('silence_start:')) {
        const match = log.match(/silence_start:\s*([\d.]+)/);
        if (match) silences.push({ start: parseFloat(match[1]), end: null });
      } else if (log.includes('silence_end:')) {
        const match = log.match(/silence_end:\s*([\d.]+)/);
        if (match && silences.length > 0) {
          silences[silences.length - 1].end = parseFloat(match[1]);
        }
      }
    }

    // Clean up virtual fs
    await this.ffmpeg.deleteFile(inputName);

    // Build tracks from silences
    const tracks = [];
    let currentStart = 0;

    silences.forEach((silence, i) => {
      // Only create a track if it's longer than 10 seconds (avoid splitting on tiny micro-gaps if duration was low)
      if (silence.start - currentStart > 10) {
        tracks.push({
          start: currentStart,
          end: silence.start,
          label: `Track ${tracks.length + 1}`
        });
      }
      // The next track starts when this silence ends
      if (silence.end) {
        currentStart = silence.end;
      } else {
        currentStart = silence.start; // fallback
      }
    });

    // Add final track if there's remaining audio
    tracks.push({
      start: currentStart,
      end: null, // will auto-fill to file duration by timestamp manager
      label: `Track ${tracks.length + 1}`
    });

    return tracks;
  }

  async processSegments(file, segments, options) {
    console.log('[DEBUG] AudioEngine: processSegments() called with', { segments, options });
    if (!this.isLoaded) {
      console.log('[DEBUG] AudioEngine: FFmpeg not loaded, loading now...');
      await this.load();
    }

    const inputName = 'input' + this.utils.getExtension(file.name) || '.mp3';
    console.log(`[DEBUG] AudioEngine: using input name '${inputName}'`);
    
    // Write original file to FS
    console.log('[DEBUG] AudioEngine: Writing file to virtual FS...');
    this.bus.emit('engine:status', 'Loading file into memory...');
    await this.ffmpeg.writeFile(inputName, await fetchFile(file));
    console.log('[DEBUG] AudioEngine: File written to virtual FS');

    const zip = new JSZip();
    const results = [];

    const total = segments.length;
    let completed = 0;

    for (const seg of segments) {
      completed++;
      this.bus.emit('engine:status', `Processing segment ${completed} of ${total}: ${seg.label}`);
      
      const outExt = options.format === 'source' ? this.utils.getExtension(file.name) || 'mp3' : options.format;
      const outFilename = this.utils.generateFilename(options.namingTemplate, {
        index: completed,
        label: seg.label,
        ext: outExt,
        originalName: file.name
      });

      const args = ['-y'];
      
      // Start time (Input seeking is infinitely faster for large files)
      args.push('-ss', seg.start.toString());
      
      args.push('-i', inputName);
      
      // Duration
      const duration = seg.end - seg.start;
      args.push('-t', duration.toString());

      // Audio fade
      if (options.fade > 0 && outExt !== 'copy') {
        // Complex filter for fade
        const fadeIn = `afade=t=in:ss=0:d=${options.fade}`;
        const fadeOut = `afade=t=out:st=${duration - options.fade}:d=${options.fade}`;
        args.push('-af', `${fadeIn},${fadeOut}`);
      } else if (options.format === 'source') {
        // Fast copy if no filters
        args.push('-c', 'copy');
      }

      args.push(outFilename);

      await this.ffmpeg.exec(args);

      const data = await this.ffmpeg.readFile(outFilename);
      const blob = new Blob([data.buffer], { type: this.utils.getMimeType(outExt) });
      
      results.push({
        filename: outFilename,
        blob: blob
      });

      zip.file(outFilename, data.buffer);

      // Clean up the output file from memory
      await this.ffmpeg.deleteFile(outFilename);
    }

    // Clean up input
    await this.ffmpeg.deleteFile(inputName);

    this.bus.emit('engine:status', 'Creating ZIP archive (this may take a few seconds)...');
    const zipBlob = await zip.generateAsync({ 
      type: 'blob',
      compression: 'STORE'
    });

    return {
      zipBlob,
      results
    };
  }
}

window.AudioEngine = AudioEngine;

/* ============================================================
   AUDI — Utility Functions
   Time formatting, file helpers, DOM utilities
   ============================================================ */

window.Utils = (() => {
  /**
   * Format seconds to HH:MM:SS.mmm
   * @param {number} totalSeconds
   * @param {boolean} [showMs=true] - Whether to show milliseconds
   * @returns {string}
   */
  function formatTime(totalSeconds, showMs = true) {
    if (totalSeconds == null || isNaN(totalSeconds) || totalSeconds < 0) {
      return showMs ? '00:00:00.000' : '00:00:00';
    }

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const ms = Math.round((totalSeconds % 1) * 1000);

    const hh = String(hours).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');

    if (showMs) {
      const mmm = String(ms).padStart(3, '0');
      return `${hh}:${mm}:${ss}.${mmm}`;
    }
    return `${hh}:${mm}:${ss}`;
  }

  /**
   * Format seconds to compact display (e.g., "1h 23m 45s" or "5m 30s")
   * @param {number} totalSeconds
   * @returns {string}
   */
  function formatDuration(totalSeconds) {
    if (!totalSeconds || totalSeconds < 0) return '0s';

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.round(totalSeconds % 60);

    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);

    return parts.join(' ');
  }

  /**
   * Parse a time string to seconds. Supports:
   * - "HH:MM:SS.mmm"
   * - "HH:MM:SS"
   * - "MM:SS.mmm"
   * - "MM:SS"
   * - "SS.mmm"
   * - "SS"
   * - raw number (seconds)
   * @param {string|number} str
   * @returns {number|null} Seconds, or null if invalid
   */
  function parseTime(str) {
    if (typeof str === 'number') return str >= 0 ? str : null;
    if (!str || typeof str !== 'string') return null;

    str = str.trim();

    // Try raw number first
    if (/^\d+(\.\d+)?$/.test(str)) {
      const val = parseFloat(str);
      return isNaN(val) ? null : val;
    }

    // HH:MM:SS.mmm or HH:MM:SS or MM:SS.mmm or MM:SS
    const parts = str.split(':');
    if (parts.length < 2 || parts.length > 3) return null;

    let hours = 0, minutes = 0, seconds = 0;

    if (parts.length === 3) {
      hours = parseInt(parts[0], 10);
      minutes = parseInt(parts[1], 10);
      seconds = parseFloat(parts[2]);
    } else if (parts.length === 2) {
      minutes = parseInt(parts[0], 10);
      seconds = parseFloat(parts[1]);
    }

    if (isNaN(hours) || isNaN(minutes) || isNaN(seconds)) return null;
    if (hours < 0 || minutes < 0 || minutes > 59 || seconds < 0 || seconds >= 60) return null;

    return hours * 3600 + minutes * 60 + seconds;
  }

  /**
   * Format file size to human-readable
   * @param {number} bytes
   * @returns {string}
   */
  function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    const size = (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0);
    return `${size} ${units[i]}`;
  }

  /**
   * Generate output filename from template
   * @param {string} template - e.g., "{index}_{label}"
   * @param {object} data - { index, label, ext, originalName }
   * @returns {string}
   */
  function generateFilename(template, data) {
    const { index = 1, label = 'segment', ext = 'mp3', originalName = 'audio' } = data;
    const paddedIndex = String(index).padStart(2, '0');
    const safeName = originalName.replace(/\.[^.]+$/, ''); // strip extension
    const safeLabel = label.replace(/[<>:"/\\|?*]/g, '_').trim() || `Segment_${paddedIndex}`;

    return template
      .replace('{index}', paddedIndex)
      .replace('{label}', safeLabel)
      .replace('{name}', safeName) + '.' + ext;
  }

  /**
   * Get file extension from filename
   * @param {string} filename
   * @returns {string}
   */
  function getExtension(filename) {
    const match = filename.match(/\.([a-zA-Z0-9]+)$/);
    return match ? match[1].toLowerCase() : '';
  }

  /**
   * Get MIME type for audio extension
   * @param {string} ext
   * @returns {string}
   */
  function getMimeType(ext) {
    const map = {
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      flac: 'audio/flac',
      aac: 'audio/aac',
      m4a: 'audio/mp4',
      ogg: 'audio/ogg',
      wma: 'audio/x-ms-wma',
      opus: 'audio/opus',
      webm: 'audio/webm',
    };
    return map[ext] || 'audio/mpeg';
  }

  /**
   * Debounce function
   */
  function debounce(fn, ms = 200) {
    let timer;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  /**
   * Throttle function
   */
  function throttle(fn, ms = 100) {
    let last = 0;
    return function (...args) {
      const now = Date.now();
      if (now - last >= ms) {
        last = now;
        fn.apply(this, args);
      }
    };
  }

  /**
   * Simple event emitter
   */
  class EventBus {
    constructor() {
      this._listeners = {};
      console.log('[DEBUG] EventBus initialized');
    }
    on(event, fn) {
      console.log(`[DEBUG] EventBus: Listener registered for event '${event}'`);
      (this._listeners[event] = this._listeners[event] || []).push(fn);
      return () => this.off(event, fn);
    }
    off(event, fn) {
      console.log(`[DEBUG] EventBus: Listener removed for event '${event}'`);
      const list = this._listeners[event];
      if (list) this._listeners[event] = list.filter(f => f !== fn);
    }
    emit(event, ...args) {
      console.log(`[DEBUG] EventBus: Emitting event '${event}'`, args);
      (this._listeners[event] || []).forEach(fn => fn(...args));
    }
  }

  /**
   * Generate a unique ID
   */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * Clamp a number between min and max
   */
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * Download a Blob as a file
   */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Sleep for ms milliseconds
   */
  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  return {
    formatTime,
    formatDuration,
    parseTime,
    formatFileSize,
    generateFilename,
    getExtension,
    getMimeType,
    debounce,
    throttle,
    EventBus,
    uid,
    clamp,
    downloadBlob,
    sleep,
  };
})();

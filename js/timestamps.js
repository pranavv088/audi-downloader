/* ============================================================
   AUDI — Timestamps Module
   Parsing, validation, CRUD operations for segments
   ============================================================ */

class TimestampManager {
  constructor(appBus, utils) {
    this.bus = appBus;
    this.utils = utils;
    this.segments = []; // Array of { id, start, end, label, colorIndex }
    this.fileDuration = 0;
    this.colorCounter = 0;
  }

  setFileDuration(duration) {
    console.log(`[DEBUG] TimestampManager: setFileDuration(${duration})`);
    this.fileDuration = duration;
    // Cap existing segments to file duration
    let changed = false;
    this.segments.forEach(seg => {
      if (seg.end > duration) {
        seg.end = duration;
        changed = true;
      }
      if (seg.start > duration) {
        seg.start = duration - 1;
        changed = true;
      }
    });
    if (changed) {
      this._emitChange();
    }
  }

  addSegment(start, end, label = '') {
    console.log(`[DEBUG] TimestampManager: addSegment() called with start=${start}, end=${end}, label='${label}'`);
    // Validate and clamp
    start = Math.max(0, this.utils.parseTime(start) || 0);
    end = this.utils.parseTime(end);

    // If end not provided, default to start + 10s or file duration
    if (end === null) {
      end = Math.min(start + 10, this.fileDuration || start + 10);
    }
    
    // Ensure start < end
    if (start >= end) {
      end = start + 5; // give it a minimum length
    }
    
    if (this.fileDuration > 0) {
      end = Math.min(end, this.fileDuration);
    }

    const id = this.utils.uid();
    const colorIndex = this.colorCounter % 8;
    this.colorCounter++;

    const newLabel = label.trim() || `Segment ${this.segments.length + 1}`;

    const segment = {
      id,
      start,
      end,
      label: newLabel,
      colorIndex
    };

    this.segments.push(segment);
    this._sortSegments();
    this._emitChange();
    
    console.log('[DEBUG] TimestampManager: added segment:', segment);
    return segment;
  }

  updateSegment(id, updates) {
    console.log(`[DEBUG] TimestampManager: updateSegment() id=${id}, updates=`, updates);
    const segment = this.segments.find(s => s.id === id);
    if (!segment) {
      console.log(`[DEBUG] TimestampManager: segment ${id} not found for update`);
      return false;
    }

    if (updates.start !== undefined) {
      segment.start = Math.max(0, this.utils.parseTime(updates.start) || 0);
    }
    if (updates.end !== undefined) {
      segment.end = this.utils.parseTime(updates.end);
      if (this.fileDuration > 0) segment.end = Math.min(segment.end, this.fileDuration);
    }
    if (updates.label !== undefined) {
      segment.label = updates.label.trim();
    }

    // Ensure logic
    if (segment.start >= segment.end) {
      // Revert or adjust based on what was updated
      if (updates.start !== undefined) segment.start = segment.end - 1;
      else segment.end = segment.start + 1;
    }

    this._sortSegments();
    this._emitChange();
    return true;
  }

  removeSegment(id) {
    console.log(`[DEBUG] TimestampManager: removeSegment() id=${id}`);
    const idx = this.segments.findIndex(s => s.id === id);
    if (idx !== -1) {
      this.segments.splice(idx, 1);
      console.log(`[DEBUG] TimestampManager: segment ${id} removed`);
      this._emitChange();
      return true;
    }
    console.log(`[DEBUG] TimestampManager: segment ${id} not found for removal`);
    return false;
  }

  clearAll() {
    console.log('[DEBUG] TimestampManager: clearAll() called');
    this.segments = [];
    this.colorCounter = 0;
    this._emitChange();
  }

  getSegments() {
    return [...this.segments];
  }

  getSegment(id) {
    return this.segments.find(s => s.id === id);
  }

  /**
   * Auto-fill logic: if we have segments with no end time, or overlapping end times
   * make segment N end where segment N+1 begins.
   */
  autoFillEnds() {
    console.log('[DEBUG] TimestampManager: autoFillEnds() called');
    let changed = false;
    for (let i = 0; i < this.segments.length - 1; i++) {
      const current = this.segments[i];
      const next = this.segments[i + 1];
      
      if (current.end !== next.start) {
        current.end = next.start;
        changed = true;
      }
    }
    
    // For the last segment
    const last = this.segments[this.segments.length - 1];
    if (last && this.fileDuration > 0 && last.end !== this.fileDuration) {
      last.end = this.fileDuration;
      changed = true;
    }

    if (changed) this._emitChange();
  }

  /**
   * Parse raw text (pasted from spreadsheet, CSV, or typed)
   * Heuristics based approach.
   */
  parseRawText(text) {
    console.log('[DEBUG] TimestampManager: parseRawText() called with length:', text ? text.length : 0);
    if (!text || !text.trim()) return 0;
    
    const lines = text.split('\n').filter(l => l.trim().length > 0);
    let addedCount = 0;
    let newSegments = [];

    lines.forEach(line => {
      // Try to detect TSV/CSV with 2 or 3 columns
      // Example: 00:00 \t 01:20 \t Intro
      // Example: 00:00 Intro
      const cols = line.split(/[\t,;]+/).map(s => s.trim());
      
      let start = null, end = null, label = '';

      if (cols.length >= 3) {
        // [start, end, label]
        start = this.utils.parseTime(cols[0]);
        end = this.utils.parseTime(cols[1]);
        label = cols.slice(2).join(' ');
      } else if (cols.length === 2) {
        // Could be [start, label] or [start, end]
        start = this.utils.parseTime(cols[0]);
        const possibleEnd = this.utils.parseTime(cols[1]);
        if (possibleEnd !== null && possibleEnd > start) {
          end = possibleEnd;
        } else {
          label = cols[1];
        }
      } else {
        // Space separated? E.g., "01:20 - Intro track" or "01:20 Intro track"
        const firstSpace = line.indexOf(' ');
        if (firstSpace > -1) {
          start = this.utils.parseTime(line.substring(0, firstSpace));
          if (start !== null) {
            let rawLabel = line.substring(firstSpace + 1).trim();
            if (rawLabel.startsWith('-')) {
              rawLabel = rawLabel.substring(1).trim();
            }
            label = rawLabel;
          }
        }
      }

      if (start !== null) {
        newSegments.push({ start, end, label });
      }
    });

    // Add them
    newSegments.forEach(seg => {
      this.addSegment(seg.start, seg.end, seg.label);
      addedCount++;
    });

    return addedCount;
  }

  _sortSegments() {
    this.segments.sort((a, b) => a.start - b.start);
  }

  _emitChange() {
    this.bus.emit('segments:changed', this.getSegments());
  }
}

window.TimestampManager = TimestampManager;

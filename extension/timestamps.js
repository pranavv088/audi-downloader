/* ============================================================
   AUDI Extension — Timestamp Manager
   Parsing, validation, CRUD operations for segments
   ============================================================ */

class TimestampManager {
  constructor(bus, utils) {
    this.bus = bus;
    this.utils = utils;
    this.segments = [];
    this.fileDuration = 0;
    this.colorCounter = 0;
  }

  setFileDuration(duration) {
    this.fileDuration = duration;
    let changed = false;
    this.segments.forEach(seg => {
      if (seg.end > duration) { seg.end = duration; changed = true; }
      if (seg.start > duration) { seg.start = duration - 1; changed = true; }
    });
    if (changed) this._emitChange();
  }

  addSegment(start, end, label = '') {
    start = Math.max(0, this.utils.parseTime(start) || 0);
    end = this.utils.parseTime(end);
    if (end === null) {
      end = Math.min(start + 10, this.fileDuration || start + 10);
    }
    if (start >= end) end = start + 5;
    if (this.fileDuration > 0) end = Math.min(end, this.fileDuration);

    const id = this.utils.uid();
    const colorIndex = this.colorCounter % 8;
    this.colorCounter++;
    const newLabel = label.trim() || `Segment ${this.segments.length + 1}`;
    const segment = { id, start, end, label: newLabel, colorIndex };
    this.segments.push(segment);
    this._sortSegments();
    this._emitChange();
    return segment;
  }

  updateSegment(id, updates) {
    const segment = this.segments.find(s => s.id === id);
    if (!segment) return false;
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
    if (segment.start >= segment.end) {
      if (updates.start !== undefined) segment.start = segment.end - 1;
      else segment.end = segment.start + 1;
    }
    this._sortSegments();
    this._emitChange();
    return true;
  }

  removeSegment(id) {
    const idx = this.segments.findIndex(s => s.id === id);
    if (idx !== -1) {
      this.segments.splice(idx, 1);
      this._emitChange();
      return true;
    }
    return false;
  }

  clearAll() {
    this.segments = [];
    this.colorCounter = 0;
    this._emitChange();
  }

  getSegments() { return [...this.segments]; }
  getSegment(id) { return this.segments.find(s => s.id === id); }

  autoFillEnds() {
    let changed = false;
    for (let i = 0; i < this.segments.length - 1; i++) {
      const current = this.segments[i];
      const next = this.segments[i + 1];
      if (current.end !== next.start) { current.end = next.start; changed = true; }
    }
    const last = this.segments[this.segments.length - 1];
    if (last && this.fileDuration > 0 && last.end !== this.fileDuration) {
      last.end = this.fileDuration;
      changed = true;
    }
    if (changed) this._emitChange();
  }

  parseRawText(text) {
    if (!text || !text.trim()) return 0;
    const lines = text.split('\n').filter(l => l.trim().length > 0);
    let addedCount = 0;

    lines.forEach(line => {
      const cols = line.split(/[\t,;]+/).map(s => s.trim());
      let start = null, end = null, label = '';

      if (cols.length >= 3) {
        start = this.utils.parseTime(cols[0]);
        end = this.utils.parseTime(cols[1]);
        label = cols.slice(2).join(' ');
      } else if (cols.length === 2) {
        start = this.utils.parseTime(cols[0]);
        const possibleEnd = this.utils.parseTime(cols[1]);
        if (possibleEnd !== null && possibleEnd > start) {
          end = possibleEnd;
        } else {
          label = cols[1];
        }
      } else {
        const firstSpace = line.indexOf(' ');
        if (firstSpace > -1) {
          start = this.utils.parseTime(line.substring(0, firstSpace));
          if (start !== null) {
            let rawLabel = line.substring(firstSpace + 1).trim();
            if (rawLabel.startsWith('-')) rawLabel = rawLabel.substring(1).trim();
            label = rawLabel;
          }
        }
      }

      if (start !== null) {
        this.addSegment(start, end, label);
        addedCount++;
      }
    });

    return addedCount;
  }

  _sortSegments() { this.segments.sort((a, b) => a.start - b.start); }
  _emitChange() { this.bus.emit('segments:changed', this.getSegments()); }
}

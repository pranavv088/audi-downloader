/* ============================================================
   AUDI — UI Module
   DOM interactions, table rendering, modals, toasts
   ============================================================ */

class UIController {
  constructor(bus, utils) {
    this.bus = bus;
    this.utils = utils;
    this.elements = {};
    
    // Bind methods
    this.renderSegments = this.renderSegments.bind(this);
    
    // Init directly since we are already instantiated after DOM load
    this.init();
  }

  init() {
    console.log('[DEBUG] UIController: init() called');
    this.cacheDOM();
    this.bindEvents();
    this.initBusListeners();
  }

  cacheDOM() {
    this.elements = {
      // Dropzone
      dropzone: document.getElementById('dropzone'),
      fileInput: document.getElementById('fileInput'),
      appOverlay: document.getElementById('dragOverlay'),
      youtubeUrl: document.getElementById('youtubeUrl'),
      btnYoutube: document.getElementById('btnYoutube'),
      
      // Main UI
      mainWorkspace: document.getElementById('mainWorkspace'),
      fileInfoStr: document.getElementById('fileInfoStr'),
      
      // Transport (Removed)
      // Segments
      tbody: document.getElementById('segmentsBody'),
      emptyState: document.getElementById('segmentsEmpty'),
      btnAutoDetect: document.getElementById('btnAutoDetect'),
      btnAddSegment: document.getElementById('btnAddSegment'),
      btnPaste: document.getElementById('btnPaste'),
      
      // Split
      btnSplit: document.getElementById('btnSplit'),
      selFormat: document.getElementById('selFormat'),
      selFade: document.getElementById('selFade'),
      
      // Modals
      modalPaste: document.getElementById('modalPaste'),
      pasteText: document.getElementById('pasteText'),
      btnConfirmPaste: document.getElementById('btnConfirmPaste'),
      btnCloseModal: document.querySelectorAll('.modal-close'),
      
      // Processing Overlay
      processingOverlay: document.getElementById('processingOverlay'),
      processingStatus: document.getElementById('processingStatus'),
      processingFill: document.getElementById('processingFill'),
      
      // Settings
      btnSettings: document.getElementById('btnSettings'),
      modalSettings: document.getElementById('modalSettings'),
      namingTemplate: document.getElementById('namingTemplate'),
      silenceNoise: document.getElementById('silenceNoise'),
      silenceDuration: document.getElementById('silenceDuration'),
      
      // Tabs
      tabSplitter: document.getElementById('tabSplitter'),
      tabDownloader: document.getElementById('tabDownloader'),
      viewSplitter: document.getElementById('viewSplitter'),
      viewDownloader: document.getElementById('viewDownloader'),

      // Bulk Downloader
      bulkUrlsBody: document.getElementById('bulkUrlsBody'),
      btnBulkAddRow: document.getElementById('btnBulkAddRow'),
      bulkFormat: document.getElementById('bulkFormat'),
      btnBulkDownload: document.getElementById('btnBulkDownload'),
      bulkTableBody: document.getElementById('bulkTableBody'),
      bulkEmpty: document.getElementById('bulkEmpty'),

      // Toast container
      toastContainer: document.getElementById('toastContainer')
    };
  }

  bindEvents() {
    const { elements, bus } = this;
    
    // File Drop
    window.addEventListener('dragover', e => {
      e.preventDefault();
      elements.appOverlay.classList.add('visible');
    });
    
    window.addEventListener('dragleave', e => {
      if (!e.clientX && !e.clientY) {
        elements.appOverlay.classList.remove('visible');
      }
    });

    window.addEventListener('drop', e => {
      e.preventDefault();
      elements.appOverlay.classList.remove('visible');
      if (e.dataTransfer.files.length) {
        bus.emit('file:dropped', e.dataTransfer.files[0]);
      }
    });

    elements.dropzone.addEventListener('click', (e) => {
      if(e.target === elements.youtubeUrl || e.target === elements.btnYoutube) return;
      elements.fileInput.click();
    });
    elements.fileInput.addEventListener('change', e => {
      if (e.target.files.length) bus.emit('file:dropped', e.target.files[0]);
    });
    
    // YouTube
    elements.btnYoutube.addEventListener('click', () => {
      const url = elements.youtubeUrl.value.trim();
      if (url) {
        bus.emit('youtube:fetch', url);
        elements.youtubeUrl.value = '';
      }
    });

    // Transport (Removed)

    // Segments Panel
    elements.btnAutoDetect.addEventListener('click', () => {
      bus.emit('action:detect_silences', {
        noise: `${elements.silenceNoise.value}dB`,
        duration: parseFloat(elements.silenceDuration.value)
      });
    });
    elements.btnAddSegment.addEventListener('click', () => bus.emit('segment:add_new'));
    elements.btnPaste.addEventListener('click', () => this.openModal(elements.modalPaste));
    elements.btnConfirmPaste.addEventListener('click', () => {
      bus.emit('segment:paste', elements.pasteText.value);
      elements.pasteText.value = '';
      this.closeModal(elements.modalPaste);
    });

    // Close Modals
    elements.btnCloseModal.forEach(btn => {
      btn.addEventListener('click', e => {
        const modal = e.target.closest('.modal-overlay');
        if (modal) this.closeModal(modal);
      });
    });

    // Split
    elements.btnSplit.addEventListener('click', () => {
      bus.emit('action:split', {
        format: elements.selFormat.value,
        fade: parseFloat(elements.selFade.value),
        namingTemplate: elements.namingTemplate.value || '{index}_{label}'
      });
    });

    // Tab Switching
    const switchTab = (activeTab, inactiveTab, showView, hideView) => {
      activeTab.classList.add('active');
      activeTab.classList.remove('text-tertiary');
      activeTab.style.color = 'var(--color-primary)';
      
      inactiveTab.classList.remove('active');
      inactiveTab.classList.add('text-tertiary');
      inactiveTab.style.color = '';
      
      showView.classList.remove('hidden');
      hideView.classList.add('hidden');
      
      // If we switch to downloader, we don't strictly hide the dropzone if it's there
      // but maybe it handles itself.
    };

    elements.tabSplitter.addEventListener('click', () => {
      switchTab(elements.tabSplitter, elements.tabDownloader, elements.viewSplitter, elements.viewDownloader);
    });

    elements.tabDownloader.addEventListener('click', () => {
      switchTab(elements.tabDownloader, elements.tabSplitter, elements.viewDownloader, elements.viewSplitter);
      if (elements.bulkUrlsBody.children.length === 0) {
        this.addBulkUrlRow();
      }
    });

    elements.btnBulkAddRow.addEventListener('click', () => {
      this.addBulkUrlRow();
    });

    // Bulk Downloader
    elements.btnBulkDownload.addEventListener('click', () => {
      const inputs = elements.bulkUrlsBody.querySelectorAll('input.bulk-url-input');
      const urls = Array.from(inputs).map(inp => inp.value.trim()).filter(u => u);
      
      if (urls.length === 0) {
        this.showToast('warning', 'Please enter at least one YouTube link.');
        return;
      }
      bus.emit('action:bulk_download', { urls, format: elements.bulkFormat.value });
    });
    
    // Settings
    elements.btnSettings.addEventListener('click', () => this.openModal(elements.modalSettings));

    // Global keyboard
    // Removed spacebar playback since playback is removed
  }

  initBusListeners() {
    this.bus.on('file:loaded', file => {
      this.elements.dropzone.classList.add('hidden');
      this.elements.mainWorkspace.classList.remove('hidden');
      this.elements.fileInfoStr.textContent = `${file.name} • ${this.utils.formatFileSize(file.size)}`;
    });

    this.bus.on('audio:ready', duration => {
      // No longer updating totalTime
    });

    this.bus.on('ui:openPasteModal', () => {
      this.openModal(this.elements.modalPaste);
    });
    
    this.bus.on('ui:hidePasteModal', () => {
      this.closeModal(this.elements.modalPaste);
    });

    this.bus.on('segments:changed', segments => {
      this.renderSegments(segments);
    });

    this.bus.on('toast', ({ type, message }) => {
      this.showToast(type, message);
    });

    // Processing Overlay
    this.bus.on('engine:loading', () => this.showProcessing('Initializing Engine...'));
    this.bus.on('engine:ready', () => this.hideProcessing());
    this.bus.on('ui:showProcessing', (msg) => this.showProcessing(msg));
    this.bus.on('engine:status', msg => {
      this.elements.processingStatus.textContent = msg;
    });
    this.bus.on('engine:progress', ({ progress }) => {
      this.elements.processingFill.style.width = `${progress}%`;
    });
    this.bus.on('engine:done', () => this.hideProcessing());
  }

  // updateTransportTime removed

  renderSegments(segments) {
    console.log('[DEBUG] UIController: renderSegments() called with', segments.length, 'segments');
    const { tbody, emptyState, btnSplit } = this.elements;
    
    tbody.innerHTML = '';
    
    if (segments.length === 0) {
      emptyState.classList.remove('hidden');
      btnSplit.disabled = true;
      return;
    }
    
    emptyState.classList.add('hidden');
    btnSplit.disabled = false;

    segments.forEach((seg, i) => {
      const tr = document.createElement('tr');
      tr.className = `segment-row region-color-${seg.colorIndex}`;
      tr.dataset.id = seg.id;

      // Handle input blurs for saving
      const makeInput = (val, field, cls) => `
        <input type="text" class="input ${cls}" value="${val}" data-field="${field}" />
      `;

      tr.innerHTML = `
        <td><div class="segment-num">${i + 1}</div></td>
        <td>${makeInput(seg.label, 'label', 'segment-label-input')}</td>
        <td>${makeInput(this.utils.formatTime(seg.start), 'start', 'input-timestamp')}</td>
        <td>${makeInput(this.utils.formatTime(seg.end), 'end', 'input-timestamp')}</td>
        <td><div class="segment-duration">${this.utils.formatDuration(seg.end - seg.start)}</div></td>
        <td>
          <div class="segment-actions">
            <button class="segment-action-btn danger" data-action="delete" title="Delete">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </button>
          </div>
        </td>
      `;

      // Event delegation inside row
      tr.addEventListener('change', e => {
        if (e.target.tagName === 'INPUT') {
          const field = e.target.dataset.field;
          this.bus.emit('segment:update', { id: seg.id, updates: { [field]: e.target.value } });
        }
      });
      
      tr.addEventListener('click', e => {
        const btn = e.target.closest('.segment-action-btn');
        if (btn) {
          if (btn.dataset.action === 'delete') this.bus.emit('segment:delete', seg.id);
        }
      });

      tbody.appendChild(tr);
    });
  }

  renderBulkQueue(queue) {
    if (!queue || queue.length === 0) {
      this.elements.bulkEmpty.classList.remove('hidden');
      this.elements.bulkTableBody.innerHTML = '';
      return;
    }
    
    this.elements.bulkEmpty.classList.add('hidden');
    this.elements.bulkTableBody.innerHTML = '';
    
    queue.forEach((item, index) => {
      const tr = document.createElement('tr');
      
      // Determine status badge
      let badgeClass = 'bg-surface-elevated text-secondary';
      if (item.status === 'downloading') badgeClass = 'bg-primary text-white';
      if (item.status === 'completed') badgeClass = 'bg-success text-white';
      if (item.status === 'error') badgeClass = 'bg-danger text-white';

      const progressColor = item.status === 'error' ? 'var(--color-danger)' : 
                            item.status === 'completed' ? 'var(--color-success)' : 'var(--color-primary)';
      
      tr.innerHTML = `
        <td class="text-tertiary">${index + 1}</td>
        <td class="font-medium truncate" style="max-width: 300px;" title="${item.title || item.url}">
          ${item.title || '<span class="text-tertiary italic">Fetching metadata...</span>'}
        </td>
        <td>
          <div class="flex items-center gap-sm w-full">
            <div class="progress-bar-container" style="flex: 1; height: 8px; background: var(--bg-surface-elevated); border-radius: 4px; overflow: hidden;">
              <div class="progress-bar-fill" style="width: ${item.progress || 0}%; height: 100%; background: ${progressColor}; transition: width 0.3s ease;"></div>
            </div>
            <span class="text-xs font-mono" style="width: 40px; text-align: right;">${Math.round(item.progress || 0)}%</span>
          </div>
        </td>
        <td>
          <span class="badge text-xs px-2 py-0.5 rounded-full ${badgeClass}" style="text-transform: capitalize;">${item.status}</span>
        </td>
      `;
      this.elements.bulkTableBody.appendChild(tr);
    });
  }

  addBulkUrlRow() {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="padding: 4px;">
        <input type="text" class="input w-full bulk-url-input" placeholder="https://youtu.be/..." style="height: 36px;" />
      </td>
      <td style="width: 48px; padding: 4px; text-align: center;">
        <button class="btn-icon text-danger bulk-btn-delete" title="Remove Link">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </td>
    `;
    
    tr.querySelector('.bulk-btn-delete').addEventListener('click', () => {
      tr.remove();
      if (this.elements.bulkUrlsBody.children.length === 0) {
        this.addBulkUrlRow(); // keep at least 1
      }
    });
    
    this.elements.bulkUrlsBody.appendChild(tr);
  }

  showToast(type, message) {
    console.log(`[DEBUG] UIController: showToast() type='${type}' message='${message}'`);
    const icons = {
      success: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`,
      error: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`,
      info: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <div class="toast-icon">${icons[type] || icons.info}</div>
      <div class="toast-message">${message}</div>
      <div class="toast-close"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></div>
    `;

    toast.querySelector('.toast-close').addEventListener('click', () => {
      toast.classList.add('toast-leaving');
      setTimeout(() => toast.remove(), 300);
    });

    this.elements.toastContainer.appendChild(toast);
    
    // Auto remove
    setTimeout(() => {
      if (toast.parentNode) {
        toast.classList.add('toast-leaving');
        setTimeout(() => toast.remove(), 300);
      }
    }, 4000);
  }

  openModal(modal) {
    modal.classList.remove('hidden');
  }

  closeModal(modal) {
    modal.classList.add('hidden');
  }

  showProcessing(status) {
    this.elements.processingOverlay.classList.remove('hidden');
    this.elements.processingStatus.textContent = status;
    this.elements.processingFill.style.width = '0%';
  }

  hideProcessing() {
    this.elements.processingOverlay.classList.add('hidden');
  }
}

window.UIController = UIController;

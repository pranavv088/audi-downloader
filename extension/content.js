/* ============================================================
   AUDI Chrome Extension — Content Script
   Detects YouTube video pages and extracts URL/title
   ============================================================ */

(() => {
  let lastUrl = '';
  let isYouTubePage = false;

  function extractVideoData() {
    const url = window.location.href;

    // Only trigger on actual video pages
    if (!url.includes('/watch') && !url.includes('youtu.be/')) {
      if (isYouTubePage) {
        chrome.runtime.sendMessage({ type: 'YOUTUBE_PAGE_LEFT' });
        isYouTubePage = false;
        lastUrl = '';
      }
      return;
    }

    // Don't re-send for the same URL
    if (url === lastUrl) return;
    lastUrl = url;
    isYouTubePage = true;

    // Wait a moment for the page title to update
    setTimeout(() => {
      const title = document.title
        .replace(' - YouTube', '')
        .replace(' — YouTube', '')
        .trim();

      chrome.runtime.sendMessage({
        type: 'YOUTUBE_PAGE_DETECTED',
        url: url,
        title: title
      });
    }, 1500);
  }

  // Initial check
  extractVideoData();

  // YouTube is an SPA — watch for navigation changes
  const observer = new MutationObserver(() => {
    if (window.location.href !== lastUrl) {
      extractVideoData();
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  // Also listen for popstate (back/forward navigation)
  window.addEventListener('popstate', () => {
    setTimeout(extractVideoData, 500);
  });

  // Listen for yt-navigate-finish (YouTube's custom event)
  window.addEventListener('yt-navigate-finish', () => {
    setTimeout(extractVideoData, 500);
  });
})();

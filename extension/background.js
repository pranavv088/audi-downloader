/* ============================================================
   AUDI Chrome Extension — Background Service Worker
   Handles message passing, badge management, YouTube detection
   ============================================================ */

// Track the current YouTube URL from content scripts
let currentYouTubeData = null;

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'YOUTUBE_PAGE_DETECTED') {
    currentYouTubeData = {
      url: message.url,
      title: message.title,
      tabId: sender.tab?.id
    };

    // Set badge to indicate YouTube is detected
    if (sender.tab?.id) {
      chrome.action.setBadgeText({ text: '♪', tabId: sender.tab.id });
      chrome.action.setBadgeBackgroundColor({ color: '#8B5CF6', tabId: sender.tab.id });
    }

    sendResponse({ success: true });
  }

  if (message.type === 'YOUTUBE_PAGE_LEFT') {
    currentYouTubeData = null;
    if (sender.tab?.id) {
      chrome.action.setBadgeText({ text: '', tabId: sender.tab.id });
    }
    sendResponse({ success: true });
  }

  if (message.type === 'GET_YOUTUBE_DATA') {
    sendResponse({ data: currentYouTubeData });
  }

  return true; // Keep the message channel open for async responses
});

// Clear badge when tab is updated/navigated away
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url && currentYouTubeData?.tabId === tabId) {
    if (!changeInfo.url.includes('youtube.com') && !changeInfo.url.includes('youtu.be')) {
      currentYouTubeData = null;
      chrome.action.setBadgeText({ text: '', tabId });
    }
  }
});

// Clear data when tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  if (currentYouTubeData?.tabId === tabId) {
    currentYouTubeData = null;
  }
});

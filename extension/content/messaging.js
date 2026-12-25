// content/messaging.js -- Background script communication, message handlers, iframe support, markdown helpers
// Depends on: init.js, utils.js, dom-state.js, selectors.js, visual-feedback.js, accessibility.js, actions.js, dom-analysis.js
(function() {
  if (window.__FSB_SKIP_INIT__) return;

  const FSB = window.FSB;
  const logger = FSB.logger;

  // Local aliases for cross-module dependencies
  const getClassName = FSB.getClassName;

  async function executeContentAction(tool, params) {
    // pointerClickAndHoldAt is the Safari DOM fallback for click_and_hold: it
    // sleeps for the caller's holdMs in-page, where the CDP original holds in
    // the service worker with no cap, so the default 10s would fail any hold
    // at or above that.
    const longTimeoutTools = ['fillsheet', 'readsheet', 'sheetsSession', 'pointerClickAndHoldAt'];
    const actionTimeout = longTimeoutTools.includes(tool) ? 120000 : 10000;
    let actionTimer;
    const timeout = new Promise((_, reject) => {
      actionTimer = setTimeout(() => reject(Object.assign(
        new Error(`Action ${tool} exceeded its response deadline and may still be running.`),
        { errorCode: 'ACTION_RESPONSE_TIMEOUT',
          outcome: tool === 'readsheet' ? 'failed' : 'unknown',
          mayHaveExecuted: tool !== 'readsheet' }
      )), actionTimeout);
    });
    try {
      return await Promise.race([FSB.tools[tool](params), timeout]);
    } finally {
      clearTimeout(actionTimer);
    }
  }

  // Safari has no debugger to hold a JavaScript dialog open while an agent
  // decides, so in a tab an agent owns a guard in the page answers alert,
  // confirm and prompt at once (background.js fsbDialogGuardInPage) and
  // reports each on document as an fsb-dialog-answered event. The last 20 are
  // kept, so an action's answer can say which opened while it ran.
  const fsbDialogsSeen = [];
  let fsbDialogSeq = 0;
  let fsbDialogListening = false;

  function fsbListenForDialogs() {
    if (fsbDialogListening || typeof document === 'undefined' || !document
        || typeof document.addEventListener !== 'function') return;
    fsbDialogListening = true;
    document.addEventListener('fsb-dialog-answered', (event) => {
      let dialog = null;
      try { dialog = JSON.parse(event.detail); } catch (_e) { return; }
      if (!dialog || !['alert', 'confirm', 'prompt'].includes(dialog.type)) return;
      const seen = {
        seq: ++fsbDialogSeq,
        type: dialog.type,
        message: String(dialog.message || '').slice(0, 200),
        answer: dialog.type === 'alert' ? 'closed' : (dialog.answer === 'accepted' ? 'accepted' : 'dismissed')
      };
      if (dialog.type === 'prompt') seen.defaultPrompt = String(dialog.defaultPrompt || '').slice(0, 200);
      fsbDialogsSeen.push(seen);
      while (fsbDialogsSeen.length > 20) fsbDialogsSeen.shift();
    });
  }

  // Before an action: arms the guard when the agent asked to accept the next
  // dialog (the request's dialogPolicy, from utils/dialog-watch.js
  // takeArmed), and returns the mark the action's dialogs count from.
  function fsbDialogMark(policy) {
    fsbListenForDialogs();
    if (policy && typeof policy === 'object' && policy.accept === true && typeof document !== 'undefined'
        && document && typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      const arm = { ttlMs: 60000 };
      if (typeof policy.promptText === 'string') arm.promptText = policy.promptText;
      try {
        document.dispatchEvent(new CustomEvent('fsb-dialog-arm', { detail: JSON.stringify(arm) }));
      } catch (_e) { /* the guard keeps its default answer */ }
    }
    return fsbDialogSeq;
  }

  function fsbDialogName(dialog) {
    const text = dialog.message ? ` ("${dialog.message}")` : '';
    if (dialog.type === 'confirm') return `A JavaScript confirm dialog${text}`;
    if (dialog.type === 'prompt') return `A JavaScript prompt${text}`;
    return `A JavaScript alert${text}`;
  }

  // After an action: the dialogs answered while it ran, and a note saying
  // how each was answered and how to accept one; {} when none opened.
  function fsbDialogsSince(mark) {
    const dialogs = fsbDialogsSeen.filter((dialog) => dialog.seq > mark).map((dialog) => {
      const shown = { type: dialog.type, message: dialog.message, answer: dialog.answer };
      if (dialog.type === 'prompt') shown.defaultPrompt = dialog.defaultPrompt;
      return shown;
    });
    if (dialogs.length === 0) return {};
    const note = dialogs.map((dialog) => {
      if (dialog.type === 'alert') return `${fsbDialogName(dialog)} opened and was closed.`;
      if (dialog.answer === 'accepted') return `${fsbDialogName(dialog)} opened and was accepted, as asked.`;
      return `${fsbDialogName(dialog)} opened and was answered with Cancel, so the page went on as if it was cancelled. `
        + `To accept it instead, ${dialog.type === 'prompt' ? 'set the reply with insert_text if one is needed, then ' : ''}`
        + 'call press_key Enter, then repeat this action.';
    }).join(' ');
    return { dialogs, note };
  }

  // An action's answer with the dialogs that opened while it ran. A dialog
  // is the action's effect, so an action that was dispatched but could not
  // confirm an effect otherwise (outcome unknown: a click whose button only
  // calls confirm()) did run, and answers as a success, as Chrome's debugger
  // flow does for an action that opens a dialog. Any other failure keeps its
  // error and lists them too, so utils/dialog-watch.js still hears of them.
  function fsbWithDialogs(result, report) {
    const note = [result.note, report.note].filter(Boolean).join(' ');
    if (result.success === false && (result.outcome === 'unknown' || result.mayHaveExecuted === true)) {
      const { error: _error, outcome: _outcome, mayHaveExecuted: _mayHaveExecuted, ...rest } = result;
      return {
        ...rest,
        success: true,
        ...('hadEffect' in result ? { hadEffect: true } : {}),
        dialogs: report.dialogs,
        note
      };
    }
    return { ...result, dialogs: report.dialogs, note };
  }

  // True while a visual session (MCP or autopilot) owns the status pill.
  function fsbVisualSessionRunning() {
    return Boolean(FSB.overlayState && FSB.overlayState.lifecycle === 'running');
  }

  function fsbShouldReplaceFinalOverlay(previousOverlayState, overlayState) {
    if (previousOverlayState?.lifecycle !== 'final' ||
        !overlayState || overlayState.lifecycle === 'cleared') return false;
    if (overlayState.lifecycle === 'running') return true;
    const previousSessionToken = previousOverlayState.sessionToken || null;
    const nextSessionToken = overlayState.sessionToken || null;
    return Boolean(previousSessionToken || nextSessionToken) &&
      previousSessionToken !== nextSessionToken;
  }

  // An action that failed because the hidden tab never rendered its target
  // carries the note from accessibility.js. The code tells the MCP server to
  // advise bringing the tab forward instead of reading the page again.
  function hiddenTabCode(result) {
    const note = FSB.HIDDEN_TAB_NOTE;
    if (!note || !result || result.success !== false || result.errorCode || result.code) return null;
    return String(result.error || '').includes(note) ? { errorCode: 'TAB_HIDDEN' } : null;
  }

  // ============================================================================
  // IFRAME SUPPORT - Detect if running in iframe and manage cross-frame comms
  // ============================================================================

  // Detect if content script is running inside an iframe
  const isInIframe = window !== window.top;
  const frameId = isInIframe ? `frame_${Math.random().toString(36).substr(2, 9)}` : 'main';

  // Frame context for communicating iframe hierarchy
  const frameContext = {
    isIframe: isInIframe,
    frameId: frameId,
    frameOrigin: window.location.origin,
    frameSrc: window.location.href,
    parentOrigin: null,
    isCrossOrigin: false
  };

  // Try to get parent origin (will fail for cross-origin iframes)
  if (isInIframe) {
    try {
      frameContext.parentOrigin = window.parent.location.origin;
      frameContext.isCrossOrigin = false;
    } catch (e) {
      // Cross-origin iframe - can't access parent
      frameContext.isCrossOrigin = true;
      logger.logInit('content_script', 'cross_origin_iframe', { url: window.location.href });
    }
  }

  // Log frame context on initialization
  if (isInIframe) {
    logger.logInit('content_script', 'iframe_loaded', frameContext);
  } else {
    logger.logInit('content_script', 'main_frame_loaded', {});
  }

  // Generate frame-aware selector prefix for elements in iframes
  function getFrameAwareSelector(selector) {
    if (!isInIframe) {
      return selector;
    }

    // Create a unique frame identifier for the selector
    // Format: iframe[src*="domain"] >>> selector
    try {
      const frameUrl = new URL(window.location.href);
      const frameDomain = frameUrl.hostname;
      const framePathPart = frameUrl.pathname.split('/').slice(0, 2).join('/');

      // Use CSS-like syntax for frame-aware selectors
      return `iframe[src*="${frameDomain}${framePathPart}"] >>> ${selector}`;
    } catch (e) {
      // Fallback to simple frame identifier
      return `[data-fsb-frame="${frameId}"] >>> ${selector}`;
    }
  }

  // Frames whose content FSB does not read. The content scripts run in the
  // top document only, so text and fields inside a frame are missing from
  // read_page and the snapshots, and actions cannot reach them. Tracking
  // pixels and hidden helper frames are not counted.
  function skippedFrames() {
    if (isInIframe) return null;
    const frames = [];
    let count = 0;
    for (const frame of document.querySelectorAll('iframe, frame')) {
      try {
        if (FSB.isFsbElement && FSB.isFsbElement(frame)) continue;
        const rect = frame.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) continue;
        const style = getComputedStyle(frame);
        if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) continue;
      } catch (e) {
        continue;
      }
      count++;
      if (frames.length < 5) {
        frames.push({
          src: String(frame.getAttribute('src') || '').slice(0, 200),
          title: String(frame.getAttribute('title') || frame.getAttribute('name') || '').slice(0, 80)
        });
      }
    }
    return count > 0 ? { count, frames } : null;
  }

  function skippedFramesNote(skipped) {
    return skipped.count === 1
      ? 'This page has 1 frame that FSB does not read: text and fields inside it are not included.'
      : `This page has ${skipped.count} frames that FSB does not read: text and fields inside them are not included.`;
  }

  // An element an action could not find may sit inside a frame.
  function frameNotFoundNote(result) {
    if (!result || result.success !== false || !/not found/i.test(String(result.error || ''))) return null;
    const skipped = skippedFrames();
    if (!skipped) return null;
    const error = String(result.error).trim();
    return {
      error: `${error}${/[.!?]$/.test(error) ? '' : '.'} The element may be inside a frame on this page, which FSB cannot reach.`,
      framesSkipped: skipped
    };
  }

  // "navigation, header and other content": the unnamed rest comes last.
  function leftOutNames(leftOut) {
    const names = [...leftOut].filter((name) => name !== 'other content');
    if (leftOut.has('other content')) names.push('other content');
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  }

  // framesRead: the caller reads the frames itself and says what it could not.
  function withFramesNote(fields, notes, framesRead) {
    const skipped = framesRead === true ? null : skippedFrames();
    if (skipped) {
      fields.framesSkipped = skipped;
      notes.push(skippedFramesNote(skipped));
    }
    if (notes.length > 0) fields.note = notes.join(' ');
    return fields;
  }

  function fsbClassifyTriggerReadBlockedPage() {
    const href = (window.location && window.location.href) ? String(window.location.href) : '';
    const title = (document && document.title) ? String(document.title) : '';
    const haystack = (href + ' ' + title).toLowerCase();

    if (/\/(login|signin|auth|challenge)(\/|[?#:]|$)/i.test(href) || /(captcha|challenge|verify)/i.test(haystack)) {
      return { blocked_reason: haystack.includes('captcha') ? 'captcha' : (haystack.includes('challenge') || haystack.includes('verify') ? 'challenge' : 'login') };
    }

    try {
      if (document.querySelector('input[type="password"]')) {
        return { blocked_reason: 'login' };
      }
      if (document.querySelector('.g-recaptcha, [data-sitekey], iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .cf-turnstile')) {
        return { blocked_reason: 'captcha' };
      }
    } catch (_err) {
      return null;
    }

    return null;
  }

  // Handle messages from parent frame for coordinated DOM extraction
  window.addEventListener('message', (event) => {
    // Only process FSB-specific messages
    if (!event.data || event.data.type !== 'FSB_FRAME_REQUEST') {
      return;
    }

    // Validate origin: only accept messages from same origin
    if (event.origin !== window.location.origin) {
      return;
    }

    const { action, requestId } = event.data;

    if (action === 'getFrameDOM') {
      // Parent is requesting this frame's DOM
      try {
        const domData = FSB.getStructuredDOM({
          maxElements: 500, // Limit elements per frame
          prioritizeViewport: true
        });

        // Add frame context to response
        domData.frameContext = frameContext;

        // Prefix all selectors with frame context
        if (domData.elements) {
          domData.elements = domData.elements.map(el => ({
            ...el,
            selectors: el.selectors?.map(sel => getFrameAwareSelector(sel)) || [],
            _frameId: frameId
          }));
        }

        // Send response back to parent (restrict to same origin)
        window.parent.postMessage({
          type: 'FSB_FRAME_RESPONSE',
          requestId: requestId,
          success: true,
          data: domData
        }, window.location.origin);
      } catch (error) {
        window.parent.postMessage({
          type: 'FSB_FRAME_RESPONSE',
          requestId: requestId,
          success: false,
          error: error.message
        }, window.location.origin);
      }
    }
  });

  // Collect DOM from child iframes (only run in main frame)
  async function collectChildFramesDom(timeout = 3000) {
    if (isInIframe) {
      // Child frames don't collect from other frames
      return [];
    }

    const iframes = document.querySelectorAll('iframe');
    if (iframes.length === 0) {
      return [];
    }

    logger.logDOMOperation(FSB.sessionId, 'collect_iframes', { iframeCount: iframes.length });

    const framePromises = [];
    const pendingRequests = new Map();

    // Set up message listener for responses
    const responseHandler = (event) => {
      // Validate origin of frame responses
      if (event.origin !== window.location.origin) {
        return;
      }
      if (event.data?.type === 'FSB_FRAME_RESPONSE') {
        const { requestId, success, data, error } = event.data;
        const resolver = pendingRequests.get(requestId);
        if (resolver) {
          resolver({ success, data, error });
          pendingRequests.delete(requestId);
        }
      }
    };

    window.addEventListener('message', responseHandler);

    for (const iframe of iframes) {
      const requestId = `req_${Math.random().toString(36).substr(2, 9)}`;

      // Create promise for this iframe's response
      const framePromise = new Promise((resolve) => {
        pendingRequests.set(requestId, resolve);

        // Set timeout for this frame
        setTimeout(() => {
          if (pendingRequests.has(requestId)) {
            pendingRequests.delete(requestId);
            resolve({ success: false, error: 'timeout' });
          }
        }, timeout);

        // Send request to iframe (use iframe's origin instead of wildcard)
        try {
          const iframeOrigin = iframe.src ? new URL(iframe.src).origin : window.location.origin;
          iframe.contentWindow.postMessage({
            type: 'FSB_FRAME_REQUEST',
            action: 'getFrameDOM',
            requestId: requestId
          }, iframeOrigin);
        } catch (e) {
          // Cross-origin iframe or invalid URL, can't send message directly
          resolve({ success: false, error: 'cross-origin' });
        }
      });

      framePromises.push(framePromise.then(result => ({
        iframe: {
          src: iframe.src,
          id: iframe.id,
          name: iframe.name,
          title: iframe.title
        },
        ...result
      })));
    }

    // Wait for all responses
    const results = await Promise.all(framePromises);

    // Clean up listener
    window.removeEventListener('message', responseHandler);

    // Filter successful results
    const successfulFrames = results.filter(r => r.success);
    logger.logDOMOperation(FSB.sessionId, 'iframes_collected', { successful: successfulFrames.length, total: iframes.length });

    return results;
  }

  // ============================================================================
  // CANVAS-BASED EDITOR DETECTION AND MARKDOWN UTILITIES
  // ============================================================================

  /**
   * Detect canvas-based editors (Google Docs, Sheets, Slides, Excalidraw, etc.)
   */
  function isCanvasBasedEditor() {
    const host = window.location.hostname;
    if (host === 'docs.google.com') return true;
    // Check for Excalidraw canvas editor
    if (host === 'excalidraw.com' || host.endsWith('.excalidraw.com')) return true;
    // Check for Excalidraw DOM markers (self-hosted instances)
    if (document.querySelector('.excalidraw, canvas.interactive')) return true;
    // Check for Google Docs kix classes or the text event target iframe
    if (document.querySelector('.kix-appview-editor, .kix-page, .docs-texteventtarget-iframe')) return true;
    // Check for Google Sheets waffle classes
    if (document.querySelector('.waffle-comments-provider, .waffle-selection-handle')) return true;
    return false;
  }

  /**
   * Detect whether a string contains markdown formatting that should be rendered.
   */
  function hasMarkdownFormatting(text) {
    if (!text || typeof text !== 'string') return false;
    const patterns = [
      /^#{1,6}\s+/m,           // Headings
      /\*\*[^*]+\*\*/,         // Bold
      /\*[^*]+\*/,             // Italic
      /__[^_]+__/,             // Bold
      /_[^_]+_/,               // Italic
      /^\s*[-*+]\s+/m,         // Unordered lists
      /^\s*\d+\.\s+/m,         // Ordered lists
      /\[([^\]]+)\]\(([^)]+)\)/, // Links
      /`[^`]+`/,               // Inline code
      /^>\s+/m,                // Blockquotes
      /^---$/m,                // Horizontal rules
      /~~[^~]+~~/              // Strikethrough
    ];
    let matchCount = 0;
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        matchCount++;
        if (matchCount >= 2) return true;
      }
    }
    if (/^#{1,6}\s+/m.test(text)) return true;
    if (/\*\*[^*]{3,}\*\*/.test(text)) return true;
    return false;
  }

  /**
   * Convert markdown text to clean HTML suitable for pasting into Google Docs.
   */
  function markdownToHTML(markdown) {
    if (!markdown || typeof markdown !== 'string') return '';

    let html = markdown;

    // Normalize line endings
    html = html.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Split into lines for block-level processing
    const lines = html.split('\n');
    const outputBlocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Empty line -- paragraph separator
      if (trimmed === '') {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(---|\*\*\*|___)$/.test(trimmed)) {
        outputBlocks.push('<hr>');
        i++;
        continue;
      }

      // Headings
      const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = applyInlineFormatting(headingMatch[2]);
        outputBlocks.push(`<h${level}>${text}</h${level}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s*/, ''));
          i++;
        }
        const quoteContent = applyInlineFormatting(quoteLines.join('<br>'));
        outputBlocks.push(`<blockquote>${quoteContent}</blockquote>`);
        continue;
      }

      // Unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const listItems = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const itemText = lines[i].replace(/^\s*[-*+]\s+/, '');
          listItems.push(`<li>${applyInlineFormatting(itemText)}</li>`);
          i++;
        }
        outputBlocks.push(`<ul>${listItems.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const listItems = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const itemText = lines[i].replace(/^\s*\d+\.\s+/, '');
          listItems.push(`<li>${applyInlineFormatting(itemText)}</li>`);
          i++;
        }
        outputBlocks.push(`<ol>${listItems.join('')}</ol>`);
        continue;
      }

      // Table (markdown pipe table)
      if (/^\|.+\|$/.test(trimmed)) {
        const tableRows = [];
        while (i < lines.length && /^\|.+\|$/.test(lines[i].trim())) {
          tableRows.push(lines[i].trim());
          i++;
        }
        if (tableRows.length >= 2) {
          const parseRow = (row) => row.split('|').slice(1, -1).map(cell => cell.trim());
          const headerCells = parseRow(tableRows[0]);
          const isSeparator = (row) => /^\|[\s\-:|]+\|$/.test(row);
          let bodyStartIdx = 1;
          if (tableRows.length > 1 && isSeparator(tableRows[1])) {
            bodyStartIdx = 2;
          }
          let tableHTML = '<table style="border-collapse:collapse;width:100%">';
          tableHTML += '<thead><tr>';
          for (const cell of headerCells) {
            tableHTML += `<th style="border:1px solid #ccc;padding:6px 12px;background:#f0f0f0;font-weight:bold">${applyInlineFormatting(cell)}</th>`;
          }
          tableHTML += '</tr></thead>';
          if (bodyStartIdx < tableRows.length) {
            tableHTML += '<tbody>';
            for (let r = bodyStartIdx; r < tableRows.length; r++) {
              const cells = parseRow(tableRows[r]);
              tableHTML += '<tr>';
              for (let c = 0; c < headerCells.length; c++) {
                tableHTML += `<td style="border:1px solid #ccc;padding:6px 12px">${applyInlineFormatting(cells[c] || '')}</td>`;
              }
              tableHTML += '</tr>';
            }
            tableHTML += '</tbody>';
          }
          tableHTML += '</table>';
          outputBlocks.push(tableHTML);
        } else {
          outputBlocks.push(`<p>${applyInlineFormatting(tableRows[0])}</p>`);
        }
        continue;
      }

      // Regular paragraph
      const paraLines = [];
      while (i < lines.length) {
        const pLine = lines[i];
        const pTrimmed = pLine.trim();
        if (pTrimmed === '') break;
        if (/^#{1,6}\s+/.test(pTrimmed)) break;
        if (/^(---|\*\*\*|___)$/.test(pTrimmed)) break;
        if (pTrimmed.startsWith('>')) break;
        if (/^\s*[-*+]\s+/.test(pLine)) break;
        if (/^\s*\d+\.\s+/.test(pLine)) break;
        if (/^\|.+\|$/.test(pTrimmed)) break;
        paraLines.push(pTrimmed);
        i++;
      }
      if (paraLines.length > 0) {
        const paraText = applyInlineFormatting(paraLines.join('<br>'));
        outputBlocks.push(`<p>${paraText}</p>`);
      }
    }

    return outputBlocks.join('\n');
  }

  /**
   * Apply inline markdown formatting (bold, italic, code, links, strikethrough).
   */
  function applyInlineFormatting(text) {
    // Inline code (must come first)
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Bold + italic
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    text = text.replace(/___([^_]+)___/g, '<strong><em>$1</em></strong>');
    // Bold
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    // Italic
    text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    text = text.replace(/_([^_]+)_/g, '<em>$1</em>');
    // Strikethrough
    text = text.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    // Links
    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
    return text;
  }

  /**
   * Write HTML to the system clipboard and simulate paste via CDP.
   * nothingInserted is true only when the paste provably left the document
   * unchanged, so the caller can fall back to a plain insert without duplicating text.
   */
  async function clipboardPasteHTML(html, plainText, options = {}) {
    let pasteDispatched = false;
    try {
      const ready = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: 'keyboardDebuggerAction', method: 'checkForeground' }, response => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(response);
        });
      });
      if (!ready?.success) return { ...ready, success: false, nothingInserted: true };

      // Saved text can confirm a paste, but an unchanged response can still be awaiting autosave.
      const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
      const verificationDeadline = Date.now() + 7500;
      let preferSavedHtml = false;
      const readSavedText = async () => {
        const here = globalThis.location;
        const doc = here?.pathname?.match(/^\/document\/(u\/\d+\/)?d\/([^/]+)/);
        if (here?.hostname !== 'docs.google.com' || !doc) return null;
        const read = async (suffix, htmlResponse) => {
          if (Date.now() >= verificationDeadline) return null;
          const url = new URL(`/document/${doc[1] || ''}d/${encodeURIComponent(doc[2])}/${suffix}`, here.origin);
          if (!htmlResponse) url.searchParams.set('format', 'txt');
          const account = new URL(here.href).searchParams.get('authuser');
          if (account) url.searchParams.set('authuser', account);
          try {
            const response = await fetch(url.href, { credentials: 'include', cache: 'no-store',
              signal: AbortSignal.timeout(Math.max(1, Math.min(1000, verificationDeadline - Date.now()))) });
            if (!response.ok) return null;
            const type = response.headers.get('content-type') || '';
            if (!htmlResponse) return /text\/html/i.test(type) ? null : normalize(await response.text());
            // The export endpoint can redirect across origins. The mobile view stays
            // on docs.google.com and contains the saved document as ordinary HTML.
            const saved = new DOMParser().parseFromString(await response.text(), 'text/html');
            const content = saved.querySelector('.doc-content');
            if (!content) return null;
            for (const br of content.querySelectorAll('br')) br.replaceWith(saved.createTextNode('\n'));
            for (const block of content.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,tr')) {
              block.appendChild(saved.createTextNode('\n'));
            }
            return normalize(content.textContent || '');
          } catch (_error) { return null; }
        };
        if (preferSavedHtml) return read('mobilebasic', true);
        const exported = await read('export', false);
        if (exported !== null) return exported;
        const mobile = await read('mobilebasic', true);
        if (mobile !== null) preferSavedHtml = true;
        return mobile;
      };
      const savedBefore = await readSavedText();
      const htmlBlob = new Blob([html], { type: 'text/html' });
      const textBlob = new Blob([plainText], { type: 'text/plain' });
      const clipboardItem = new ClipboardItem({
        'text/html': htmlBlob,
        'text/plain': textBlob
      });

      try {
        await navigator.clipboard.write([clipboardItem]);
      } catch (clipErr) {
        logger.warn('clipboardPasteHTML: clipboard.write() failed', { error: clipErr.message });
        return { success: false, method: 'clipboard_paste_html', error: 'Clipboard write failed: ' + clipErr.message,
          nothingInserted: true };
      }

      logger.debug('clipboardPasteHTML: clipboard written', { htmlLength: html.length, plainTextLength: plainText.length });

      await new Promise(r => setTimeout(r, 150));

      // Canvas-rendered Docs have no paragraph elements, so unchanged text there proves nothing.
      const measureDocText = () => {
        const pageElements = document.querySelectorAll('.kix-paragraphrenderer');
        let text = '';
        for (const el of pageElements) {
          text += el.textContent || '';
        }
        return { text, length: text.length, measurable: pageElements.length > 0 };
      };
      const before = measureDocText();
      const textLenBefore = before.length;

      const isMac = navigator.userAgent?.includes('Macintosh') || navigator.platform?.includes('Mac');
      pasteDispatched = true;
      const pasteResult = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
          action: 'keyboardDebuggerAction',
          method: 'pressKey',
          key: 'v',
          commands: isMac ? ['paste'] : [],
          modifiers: {
            ctrl: !isMac,
            meta: isMac,
            shift: false,
            alt: false
          }
        }, (response) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else if (response && response.success) resolve(response);
          else {
            // The emulator reports keyDownDispatched once it sends the key; with
            // no result, only a retryable refusal (a busy debugger) precedes it.
            const result = response && response.result;
            const neverSent = result
              ? !result.keyDownDispatched && !result.mayHaveExecuted
              : response?.retryable === true;
            if (neverSent) pasteDispatched = false;
            reject(new Error(response?.error || 'Paste key simulation failed'));
          }
        });
      });

      logger.debug('clipboardPasteHTML: paste key dispatched', { pasteResult: pasteResult.success });

      await new Promise(r => setTimeout(r, 800));

      // A large paste can land late; recheck before treating it as absent.
      let after = measureDocText();
      for (let recheck = 0; recheck < 3 && after.length <= textLenBefore; recheck++) {
        await new Promise(r => setTimeout(r, 400));
        after = measureDocText();
      }
      const textLenAfter = after.length;
      const textInserted = textLenAfter > textLenBefore;

      if (!before.measurable || !after.measurable || !textInserted) {
        const expected = normalize(plainText);
        for (let attempt = 0; attempt < 4; attempt++) {
          const savedAfter = await readSavedText();
          if (expected && savedAfter !== null && (options.replaceAll
            ? savedAfter === expected
            : savedBefore !== null && savedAfter !== savedBefore && savedAfter.includes(expected))) {
            return { success: true, method: 'clipboard_paste_html', textLenBefore,
              textLenAfter: savedAfter.length, verifiedVia: 'saved_document' };
          }
          if (savedAfter === null) break;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }

      logger.debug('clipboardPasteHTML: verification', {
        textLenBefore,
        textLenAfter,
        textInserted,
        measurable: before.measurable && after.measurable,
        expectedMinChars: Math.min(plainText.length, 10)
      });

      if (!textInserted) {
        logger.warn('clipboardPasteHTML: paste key succeeded but no text appeared in editor');
        return {
          success: false,
          method: 'clipboard_paste_html',
          error: 'Paste dispatched but no text appeared in editor (cursor may not be in editable area)',
          textLenBefore,
          textLenAfter,
          // A paste over an equally long selection keeps the length, so only
          // identical text proves nothing landed.
          nothingInserted: before.measurable && after.measurable && after.text === before.text
        };
      }

      return { success: true, method: 'clipboard_paste_html', textLenBefore, textLenAfter };
    } catch (error) {
      logger.warn('clipboardPasteHTML failed', { error: error.message });
      return { success: false, method: 'clipboard_paste_html', error: error.message, nothingInserted: !pasteDispatched };
    }
  }

  /**
   * Strip markdown formatting to produce clean plain text.
   */
  function stripMarkdown(markdown) {
    if (!markdown) return '';
    let text = markdown;
    text = text.replace(/^#{1,6}\s+/gm, '');
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '$1');
    text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
    text = text.replace(/\*([^*]+)\*/g, '$1');
    text = text.replace(/___([^_]+)___/g, '$1');
    text = text.replace(/__([^_]+)__/g, '$1');
    text = text.replace(/_([^_]+)_/g, '$1');
    text = text.replace(/~~([^~]+)~~/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    text = text.replace(/`([^`]+)`/g, '$1');
    text = text.replace(/^>\s*/gm, '');
    text = text.replace(/^(---|\*\*\*|___)$/gm, '');
    return text.trim();
  }

  // ============================================================================
  // UNIVERSAL MESSAGE INPUT DETECTION AND MESSAGING SELECTORS
  // ============================================================================

  /**
   * Enhanced universal message input detection for all platforms
   */
  function isUniversalMessageInput(element) {
    const className = getClassName(element).toLowerCase();
    const id = (element.id || '').toLowerCase();
    const ariaLabel = (element.getAttribute('aria-label') || '').toLowerCase();
    const placeholder = (element.getAttribute('placeholder') || '').toLowerCase();
    const dataTestId = (element.getAttribute('data-testid') || '').toLowerCase();
    const dataTestid = (element.getAttribute('data-testid') || '').toLowerCase();
    const role = (element.getAttribute('role') || '').toLowerCase();
    const name = (element.getAttribute('name') || '').toLowerCase();
    const parentClass = getClassName(element.parentElement).toLowerCase();
    const grandParentClass = getClassName(element.parentElement?.parentElement).toLowerCase();

    const messagingKeywords = [
      'message', 'msg', 'chat', 'compose', 'write', 'text', 'comment', 'reply',
      'post', 'tweet', 'status', 'update', 'note', 'memo', 'send', 'typing',
      'input', 'editor', 'content', 'body', 'description', 'caption'
    ];

    const platformPatterns = {
      linkedin: ['msg-form__contenteditable', 'msg-form__placeholder', 'compose-publisher', 'ql-editor'],
      twitter: ['tweet-box', 'rich-editor', 'notranslate', 'draftjs-editor', 'tweet-compose'],
      facebook: ['notranslate', '_1mf', 'composerInput', 'UFIAddCommentInput', '_5rpu'],
      whatsapp: ['selectable-text', 'copyable-text', '_3FRCZ', '_1awRl'],
      discord: ['textArea-', 'slateTextArea-', 'markup-', 'editor-'],
      slack: ['ql-editor', 'msg_input', 'p-message_input'],
      telegram: ['input-message-input', 'composer_rich_textarea'],
      generic: ['input-field', 'text-input', 'message-input', 'chat-input', 'compose-input']
    };

    // Check for contenteditable div
    if (element.contentEditable === 'true' || element.hasAttribute('contenteditable')) {
      const allText = [className, id, ariaLabel, placeholder, dataTestId, parentClass, grandParentClass].join(' ');

      if (messagingKeywords.some(keyword => allText.includes(keyword))) {
        return true;
      }

      for (const [platform, patterns] of Object.entries(platformPatterns)) {
        if (patterns.some(pattern => allText.includes(pattern))) {
          return true;
        }
      }
    }

    // Check role and ARIA attributes
    if (role === 'textbox' || role === 'combobox') {
      return true;
    }

    const messagingAriaPatterns = [
      'message', 'compose', 'write', 'chat', 'comment', 'reply', 'post', 'tweet',
      'happening', 'mind', 'think', 'share', 'status', 'update', 'note'
    ];

    if (messagingAriaPatterns.some(pattern => ariaLabel.includes(pattern))) {
      return true;
    }

    const messagingPlaceholders = [
      'message', 'type', 'write', 'compose', 'chat', 'comment', 'reply', 'post',
      'happening', 'mind', 'think', 'share', 'status', 'say', 'tell'
    ];

    if (messagingPlaceholders.some(pattern => placeholder.includes(pattern))) {
      return true;
    }

    const testIdPatterns = [
      'message', 'compose', 'chat', 'input', 'editor', 'text', 'comment', 'reply',
      'post', 'tweet', 'status', 'dm-', 'msg-', 'chat-'
    ];

    if (testIdPatterns.some(pattern => dataTestId.includes(pattern) || dataTestid.includes(pattern))) {
      return true;
    }

    const classPatterns = [
      'message', 'msg', 'chat', 'compose', 'editor', 'input', 'text', 'comment',
      'reply', 'post', 'tweet', 'status', 'contenteditable', 'rich-text', 'wysiwyg'
    ];

    if (classPatterns.some(pattern => className.includes(pattern))) {
      return true;
    }

    const namePatterns = [
      'message', 'msg', 'text', 'comment', 'content', 'body', 'description', 'caption'
    ];

    if (namePatterns.some(pattern => name.includes(pattern))) {
      return true;
    }

    if (parentClass.includes('message') || parentClass.includes('compose') ||
        parentClass.includes('chat') || parentClass.includes('input')) {
      return true;
    }

    const wrapperPatterns = ['input-wrapper', 'text-wrapper', 'editor-wrapper', 'compose-wrapper'];
    if (wrapperPatterns.some(pattern => parentClass.includes(pattern) || grandParentClass.includes(pattern))) {
      return true;
    }

    return false;
  }

  /**
   * Enhanced selector generation for messaging interfaces
   */
  function generateMessagingSelectors(baseSelector) {
    const fallbacks = [];

    if (baseSelector && !fallbacks.includes(baseSelector)) {
      fallbacks.push(baseSelector);
    }

    const messagingSelectors = [
      // Universal patterns
      '[contenteditable="true"]',
      '[role="textbox"]',
      'div[contenteditable]',
      'div[data-testid*="message"]',
      'div[data-testid*="compose"]',
      'div[data-testid*="input"]',
      'div[aria-label*="message"]',
      'div[aria-label*="compose"]',
      'div[aria-label*="write"]',
      'div[aria-label*="type"]',

      // LinkedIn specific
      '.msg-form__contenteditable',
      '.msg-form__placeholder',
      '.compose-publisher [contenteditable]',
      '.ql-editor',

      // Twitter/X specific
      '.tweet-box',
      '.rich-editor',
      '.notranslate[contenteditable]',
      '.draftjs-editor',

      // Facebook specific
      '.notranslate._1mf',
      '.composerInput',
      '.UFIAddCommentInput',
      '._5rpu',

      // WhatsApp Web specific
      '.selectable-text[contenteditable]',
      '._3FRCZ[contenteditable]',
      '._1awRl',

      // Discord specific
      '[class*="textArea-"]',
      '[class*="slateTextArea-"]',
      '[class*="editor-"]',

      // Slack specific
      '.ql-editor',
      '.msg_input',
      '.p-message_input',

      // Generic patterns
      '.message-input',
      '.chat-input',
      '.compose-input',
      '.text-input[contenteditable]',
      'textarea[placeholder*="message"]',
      'input[placeholder*="message"]',
      'textarea[placeholder*="type"]',
      'input[placeholder*="type"]'
    ];

    messagingSelectors.forEach(selector => {
      if (!fallbacks.includes(selector)) {
        fallbacks.push(selector);
      }
    });

    return fallbacks;
  }

  // ============================================================================
  // ASYNC MESSAGE HANDLER
  // ============================================================================

  // Async message handler with timeout support
  async function handleAsyncMessage(request, sendResponse) {
    logger.logComm(FSB.sessionId, 'handle', request.action, true, { type: 'async' });

    try {
      let result;
      const startTime = Date.now();

      switch (request.action) {
        case 'getDOM':
          logger.logDOMOperation(FSB.sessionId, 'get_dom_start', {});
          const domOptions = {
            ...request.options,
            useIncrementalDiff: request.options?.useIncrementalDiff !== false
          };
          const domStart = Date.now();
          result = FSB.getStructuredDOM(domOptions);
          const domTime = Date.now() - domStart;
          logger.logTiming(FSB.sessionId, 'DOM', 'getStructuredDOM', domTime, { elements: result.elements?.length || result._totalElements || 0 });
          if (result._isDelta) {
            logger.logDOMOperation(FSB.sessionId, 'delta_diff_used', {
              compressionRatio: (result.optimization?.compressionRatio * 100).toFixed(1) + '%'
            });
          }
          sendResponse({ success: true, structuredDOM: result, ...withFramesNote({}, []) });
          break;

        case 'getMarkdownSnapshot':
          const mdGuideSelectors = request.options?.guideSelectors || null;
          const mdStart = Date.now();
          FSB.lastElementFilter = null;
          const mdResult = FSB.buildMarkdownSnapshot({
            guideSelectors: mdGuideSelectors,
            charBudget: request.options?.charBudget || 12000,
            maxElements: request.options?.maxElements || 80
          });
          // Written by the element filter during the synchronous call above:
          // how many elements qualified and how many the snapshot kept.
          const mdFilter = FSB.lastElementFilter || null;
          // The snapshot starts the refs over, and with them what an outline
          // diff compares with. baseline: note the page as it is now, so the
          // result of the next action can say what that action changed.
          if (request.options?.baseline === true && typeof FSB.buildOutline === 'function') {
            try { FSB.buildOutline({ texts: true }); } catch (_baselineError) { /* the snapshot stands without it */ }
          }
          const mdTime = Date.now() - mdStart;
          logger.logTiming(FSB.sessionId, 'DOM', 'buildMarkdownSnapshot', mdTime, {
            elements: mdResult.elementCount
          });
          sendResponse({
            success: true,
            markdownSnapshot: mdResult.snapshot,
            refGeneration: mdResult.refGeneration,
            elementCount: mdResult.elementCount,
            ...(mdFilter ? { truncated: mdFilter.total > mdFilter.kept, totalElements: mdFilter.total } : {}),
            ...withFramesNote({}, [])
          });
          break;

        case 'getOutline': {
          // The page as one line per element (content/dom-analysis.js buildOutline).
          const outlineStart = Date.now();
          // An outline asked for the result of another call (notAfter) is of
          // no use once that call has answered without it, and taking it
          // would move what the page's next diff compares with.
          const outlineNotAfter = Number(request.options && request.options.notAfter);
          if (Number.isFinite(outlineNotAfter) && outlineNotAfter > 0 && outlineStart > outlineNotAfter) {
            sendResponse({ success: false, late: true, error: 'The outline was asked for too late to be of use.' });
            break;
          }
          const outline = FSB.buildOutline(request.options || {});
          logger.logTiming(FSB.sessionId, 'DOM', 'buildOutline', Date.now() - outlineStart, {
            elements: outline.elementCount || 0
          });
          // An outline that lists the page's frames (frames: true) is put
          // together with theirs by the background; one that skips them says so.
          const listsFrames = !!(request.options && request.options.frames === true);
          sendResponse(outline.success === false || listsFrames ? outline : { ...outline, ...withFramesNote({}, []) });
          break;
        }

        case 'getCanvasPixelFallback':
          const fallbackExpr = FSB.getCanvasPixelFallback ? FSB.getCanvasPixelFallback() : null;
          if (fallbackExpr) {
            sendResponse({ success: true, expression: fallbackExpr });
          } else {
            sendResponse({ success: false, error: 'getCanvasPixelFallback not available' });
          }
          break;

        case 'readPage':
          const rpStart = Date.now();
          const rpSelector = request.params?.selector || null;
          const rpFull = request.params?.flags?.full || request.params?.full || false;
          const rpMaxChars = request.params?.maxChars || 50000;
          // The main content unless the caller asks for everything. A read of
          // one selector is already as narrow as the caller wants it.
          const rpScope = rpSelector || request.params?.scope === 'all' ? 'all' : 'main';
          const rpRoot = rpSelector ? document.querySelector(rpSelector) : document.body;
          if (!rpRoot) {
            sendResponse({ success: true, text: '[Selector not found: ' + rpSelector + ']', charCount: 0 });
            break;
          }

          // Step 0: Proactively dismiss cookie consent overlays before extraction (OVLY-03)
          if (FSB.dismissCookieConsent) {
            try {
              const cookieResult = await FSB.dismissCookieConsent();
              if (cookieResult.dismissed) {
                logger.logAction(FSB.sessionId, 'dismissCookieConsent', 'readPage-proactive', true, {
                  cmp: cookieResult.cmp,
                  method: cookieResult.method
                });
              }
            } catch (cookieErr) {
              logger.logComm(FSB.sessionId, 'warn', 'readPage-cookieDismiss-failed', false, {
                error: cookieErr.message
              });
            }
          }

          const rpLeftOut = new Set();
          const rpExtract = (scope) => {
            rpLeftOut.clear();
            return FSB.extractPageText(rpRoot, {
              viewportOnly: !rpFull,
              format: 'markdown-lite',
              maxChars: rpMaxChars,
              scope,
              leftOut: rpLeftOut
            });
          };

          // A main area with next to nothing in it is not where this page keeps
          // its content (or the screen is below it), so read it all.
          let rpText = '';
          let rpWidened = false;
          const rpRead = () => {
            rpText = rpExtract(rpScope);
            rpWidened = false;
            if (rpText.length >= 200 || rpLeftOut.size === 0) return;
            const rpMainText = rpText;
            const rpMainLeftOut = [...rpLeftOut];
            rpText = rpExtract('all');
            rpWidened = rpText.length > rpMainText.length;
            if (!rpWidened) {
              rpText = rpMainText;
              rpMainLeftOut.forEach((name) => rpLeftOut.add(name));
            }
          };

          // Step 1: Quick extract (no stability wait) -- per D-01
          rpRead();
          let rpStabilityWaited = false;

          // Step 2: If sparse, wait for DOM stability and re-extract -- per D-02, D-03
          // Sparse means the whole page, not its main area alone: a sign-in page
          // under a full header has loaded, and a wait would only delay it.
          // Sparse threshold: <200 chars (per D-02: Airbnb=0, Booking=173, Kayak=233)
          // Guard: only retry if page has non-trivial DOM (>5 child elements)
          // to avoid waiting on genuinely empty pages like about:blank
          // A frame is often this short (a card form, a consent box), and
          // each is read after the page's own wait, so none waits again.
          if (rpText.length < 200 && document.body.childElementCount > 5 && !isInIframe) {
            try {
              const stabilityResult = await FSB.waitForPageStability({
                maxWait: 3000,     // per D-03: 3 second max wait
                stableTime: 300,   // DOM stable for 300ms
                networkQuietTime: 200 // network quiet for 200ms
              });
              rpStabilityWaited = true;
              logger.logTiming(FSB.sessionId, 'DOM', 'readPage-stabilityWait', stabilityResult.waitTime, {
                stable: stabilityResult.stable,
                timedOut: stabilityResult.timedOut
              });
            } catch (stabilityErr) {
              // Non-fatal: proceed with whatever we have
              rpStabilityWaited = true;
              logger.logComm(FSB.sessionId, 'warn', 'readPage-stabilityWait-failed', false, {
                error: stabilityErr.message
              });
            }
            // Re-extract after stability wait, from the main content again: it
            // may have filled in.
            rpRead();
          }

          const rpTime = Date.now() - rpStart;
          logger.logTiming(FSB.sessionId, 'DOM', 'extractPageText', rpTime, {
            selector: rpSelector,
            full: rpFull,
            scope: rpWidened ? 'all' : rpScope,
            maxChars: rpMaxChars,
            charCount: rpText.length,
            stabilityWaited: rpStabilityWaited
          });
          // A default read covers the screen only. Say so when the page holds
          // more than one screen, so a caller does not take it for the page.
          const rpNotes = [];
          const rpFields = {};
          const rpPageHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
          if (!rpFull && rpPageHeight > window.innerHeight + 1) {
            rpFields.viewportOnly = true;
            rpNotes.push('Only the part of the page on screen was read. Call read_page with full: true to read the whole page.');
          }
          if (rpWidened) {
            rpNotes.push('The main content holds little text, so navigation and other parts were read too.');
          } else if (rpLeftOut.size > 0) {
            rpNotes.push(`Only the main content was read. Call read_page with scope: "all" to include ${leftOutNames(rpLeftOut)}.`);
          }
          sendResponse({
            success: true,
            text: rpText || '[No readable text content on page]',
            charCount: rpText ? rpText.length : 0,
            stabilityWaited: rpStabilityWaited,
            ...withFramesNote(rpFields, rpNotes, !!(request.params && request.params.frames === true))
          });
          break;

        case 'executeAction':
          const { tool, params, visualContext, source } = request;
          const isManualMCP = source === 'mcp-manual';
          // The service worker can hand an MCP action the wait its change
          // report would add after it (ws/mcp-tool-dispatcher.js
          // wrapWithChangeReport). The action's last wait then stands for
          // that one (actions.js waitForPageStability, option settle), and
          // the answer says so with _fsbSettled. One window at a time: an
          // action that arrives while another holds one runs without.
          const settleWindow = isManualMCP && request.settleWindow && !FSB._mcpSettleWindow
            && Number.isFinite(request.settleWindow.minMs)
            ? {
                minMs: Math.min(Math.max(0, request.settleWindow.minMs), 2000),
                // Adaptive waits: how long the page has to be quiet, and how
                // long an action that sees no effect keeps looking (actions.js).
                ...(Number.isFinite(request.settleWindow.quietMs)
                  ? { quietMs: Math.min(Math.max(50, request.settleWindow.quietMs), 2000) } : {}),
                ...(Number.isFinite(request.settleWindow.fullMs)
                  ? { fullMs: Math.min(Math.max(0, request.settleWindow.fullMs), 2000) } : {}),
                consumed: false
              }
            : null;
          const SENSITIVE_TOOLS = new Set([
            'fillCredentialFields',
            'fillPaymentFields',
            'fillsheet',
            'readsheet',
            'sheetsSession'
          ]);
          const safeParams = SENSITIVE_TOOLS.has(tool) ? '***' : params;
          logger.logActionExecution(FSB.sessionId, tool, 'start', safeParams);

          // MCP manual tools: show viewport glow without progress overlay
          if (isManualMCP) {
            try { FSB.viewportGlow.show('acting'); } catch (e) { /* non-blocking */ }
          }

          // VIS-02: Initialize/update progress overlay on action start (autopilot only)
          if (visualContext && !isManualMCP && (!FSB.overlayState || FSB.overlayState.lifecycle !== 'running')) {
            try {
              FSB.progressOverlay.create();
              FSB.progressOverlay.update({
                taskName: visualContext.taskName,
                stepNumber: visualContext.stepNumber,
                stepText: `${tool}: Preparing...`,
                progress: ((visualContext.stepNumber - 1) / visualContext.totalSteps) * 100
              });
              FSB.progressOverlay.show();
            } catch (overlayError) {
              console.warn('[FSB] Progress overlay error (non-blocking):', overlayError.message);
            }
          }

          // Snapshot refs ("e12") reach here as `selector`: tool-calling models
          // and MCP clients only have a selector parameter. No page element is
          // named e12, so querying it as CSS can only fail; resolve it as a ref.
          if (params && !params.ref && typeof params.selector === 'string'
              && /^e\d+$/i.test(params.selector.trim())) {
            params.ref = params.selector.trim().toLowerCase();
            delete params.selector;
          }

          // COMPACT REF RESOLUTION
          if (params && params.ref && !params.selector) {
            const resolvedElement = FSB.resolveRef(params.ref);
            if (resolvedElement) {
              const refInfo = FSB.refMap.getInfo(params.ref);
              params.selector = refInfo?.selector;
              if (!params.selector) {
                const sels = FSB.generateSelectors(resolvedElement);
                const cssSel = sels.find(s => typeof s === 'string' ? !s.startsWith('//') : !s.selector?.startsWith('//'));
                params.selector = typeof cssSel === 'string' ? cssSel : (cssSel?.selector || sels[0]?.selector || sels[0] || '');
              }
              if (params.selector) FSB.elementCache.set(params.selector, resolvedElement);
              logger.debug('Resolved ref to selector', {
                sessionId: FSB.sessionId, ref: params.ref, selector: params.selector, role: refInfo?.role
              });
            } else {
              const refInfo = FSB.refMap.getInfo(params.ref);
              const errorMsg = refInfo
                ? `Element ref "${params.ref}" (${refInfo.role} "${refInfo.name}") is stale. The page has changed. Use elements from the current snapshot.`
                : `Unknown ref "${params.ref}". Use refs from the latest page snapshot.`;
              logger.warn('Stale or unknown ref', { sessionId: FSB.sessionId, ref: params.ref });
              sendResponse({ success: false, error: errorMsg, tool, refStale: true });
              return;
            }
          }

          // REF-LESS ACTION FALLBACK: target focused element when no ref and no selector provided
          // Supports type-without-ref (Sheets active cell) and pressEnter-without-ref
          if (FSB.tools[tool] && (!params || (!params.selector && !params.ref))) {
            const refLessTools = ['type', 'pressEnter', 'keyPress'];
            if (refLessTools.includes(tool)) {
              const focused = document.activeElement;
              if (focused && focused !== document.body && focused !== document.documentElement) {
                const sels = FSB.generateSelectors(focused);
                const cssSel = sels.find(s => typeof s === 'string' ? !s.startsWith('//') : !s.selector?.startsWith('//'));
                params.selector = typeof cssSel === 'string' ? cssSel : (cssSel?.selector || '');
                if (params.selector) FSB.elementCache.set(params.selector, focused);
              } else if (tool === 'keyPress') {
                // keyPress can use Chrome Debugger API (CDP) without a focused element.
                // Let it through - the debugger API dispatches browser-level trusted events
                // that work for fullscreen, shortcuts, etc. without needing DOM focus.
              } else {
                sendResponse({ success: false, error: 'No element is currently focused. Use click to focus an element first, then retry.' });
                return;
              }
            }
          }

          if (FSB.tools[tool]) {
            // VIS-01/VIS-03: Show highlight on target element
            if (params && (params.selector || params.ref)) {
              try {
                const targetElement = params.ref ? FSB.resolveRef(params.ref) : FSB.querySelectorWithShadow(params.selector);
                if (targetElement) {
                  if (visualContext?.animatedHighlights !== false) {
                    FSB.actionGlowOverlay.show(targetElement);
                    try { FSB.viewportGlow.setState('acting'); } catch (e) { /* non-blocking */ }
                  }
                }
              } catch (highlightError) {
                console.warn('[FSB] Highlight error (non-blocking):', highlightError.message);
              }
            }

            // Update progress
            if (visualContext && (!FSB.overlayState || FSB.overlayState.lifecycle !== 'running')) {
              try {
                FSB.progressOverlay.update({
                  stepText: `${tool}: Executing...`,
                  progress: (visualContext.stepNumber / visualContext.totalSteps) * 100
                });
              } catch (updateError) {
                // Non-blocking
              }
            }

            try {
              const execStart = Date.now();
              // The status pill stays open while the action runs and folds a
              // little after it ends.
              try { FSB.progressOverlay.noteAction(true); } catch (e) { /* non-blocking */ }
              if (settleWindow) FSB._mcpSettleWindow = settleWindow;
              const dialogMark = fsbDialogMark(request.dialogPolicy);
              try {
                result = await executeContentAction(tool, params);
              } finally {
                if (settleWindow && FSB._mcpSettleWindow === settleWindow) FSB._mcpSettleWindow = null;
                try { FSB.progressOverlay.noteAction(false); } catch (e) { /* non-blocking */ }
              }
              logger.logTiming(FSB.sessionId, 'ACTION', tool, Date.now() - execStart, { success: result?.success });

              // Invalidate cached element indexes
              FSB.invalidateElementIndexes();

              // Clean up highlights
              try { FSB.actionGlowOverlay.hide(); } catch (e) { /* non-blocking */ }
              FSB.highlightManager.hide();
              if (isManualMCP && !fsbVisualSessionRunning()) {
                // Manual MCP with no session to return to: fade the glow out
                try { FSB.viewportGlow.dismiss(); } catch (e) { /* non-blocking */ }
              } else {
                // The glow stays with the status pill for as long as the session runs
                try { FSB.viewportGlow.setState('thinking'); } catch (e) { /* non-blocking */ }
              }

              if (result === undefined || result === null) {
                logger.warn('Action returned null/undefined result', { sessionId: FSB.sessionId, tool });
                sendResponse({
                  success: false,
                  error: `Action ${tool} returned no result`,
                  tool: tool,
                  executionTime: Date.now() - startTime
                });
              } else {
                const dialogReport = fsbDialogsSince(dialogMark);
                if (dialogReport.dialogs) result = fsbWithDialogs(result, dialogReport);
                sendResponse({
                  ...result,
                  ...hiddenTabCode(result),
                  ...frameNotFoundNote(result),
                  ...(settleWindow && settleWindow.consumed ? { _fsbSettled: true } : {}),
                  // The page began to leave while the action ran, so what it
                  // answers is the old page's: the service worker waits for
                  // the new one (ws/mcp-tool-dispatcher.js
                  // runActionAcrossNavigation), which takes the mark off.
                  ...(isManualMCP && FSB._unloadStartedAt >= execStart ? {
                    _fsbUnloading: true,
                    ...(typeof FSB.askedToLeave === 'function' && FSB.askedToLeave() ? { _fsbAskedToLeave: true } : {})
                  } : {}),
                  // Adaptive waits: how much of the window the action's own
                  // waits have used (ws/mcp-tool-dispatcher.js).
                  ...(settleWindow && settleWindow.consumed && Number.isFinite(settleWindow.fullMs)
                    && Number.isFinite(settleWindow.startedAt)
                    ? { _fsbSettledMs: Math.max(0, Date.now() - settleWindow.startedAt) } : {}),
                  tool: tool,
                  executionTime: Date.now() - startTime
                });
              }
            } catch (actionError) {
              try {
                FSB.actionGlowOverlay.destroy();
                FSB.highlightManager.hide();
                if (isManualMCP && !fsbVisualSessionRunning()) { FSB.viewportGlow.dismiss(); }
              } catch (cleanupError) {
                // Ignore cleanup errors
              }
              throw actionError;
            }
          } else {
            try {
              FSB.actionGlowOverlay.destroy();
              if (isManualMCP) { FSB.viewportGlow.destroy(); }
            } catch (e) { /* ignore */ }
            logger.error('Unknown tool requested', { sessionId: FSB.sessionId, tool });
            sendResponse({ success: false, error: `Unknown tool: ${tool}` });
          }
          break;

        default:
          logger.error('Unknown async action', { sessionId: FSB.sessionId, action: request.action });
          sendResponse({ success: false, error: `Unknown action: ${request.action}` });
      }
    } catch (error) {
      try {
        FSB.actionGlowOverlay.destroy();
        FSB.highlightManager.hide();
      } catch (cleanupError) {
        // Ignore cleanup errors
      }
      logger.error('Error in async message handler', { sessionId: FSB.sessionId, action: request.action, error: error.message });
      sendResponse({
        success: false,
        ...(error.errorCode === 'ACTION_RESPONSE_TIMEOUT' ? {
          errorCode: error.errorCode, outcome: error.outcome, mayHaveExecuted: error.mayHaveExecuted
        } : {}),
        error: error.message || 'Unknown error in async handler',
        stack: error.stack,
        action: request.action,
        executionTime: Date.now() - (request.startTime || Date.now())
      });
    }
  }

  // ============================================================================
  // MAIN MESSAGE HANDLER
  // ============================================================================

  // Answers by delivery id, shared by every instance of this script in the
  // page: a re-injection clears window.FSB, not this.
  function fsbDeliveries() {
    if (!(globalThis.__fsbDeliveries instanceof Map)) globalThis.__fsbDeliveries = new Map();
    return globalThis.__fsbDeliveries;
  }

  // A Safari message carries a delivery id (background.js
  // fsbSendToMainFrame). The first handler to see it carries it out, and its
  // answer is kept for the last 20 ids. null when another handler already
  // has it: a second instance of this script left by a re-injection.
  function fsbClaimDelivery(request, sendResponse) {
    const id = request && typeof request._fsbDeliveryId === 'string' ? request._fsbDeliveryId : '';
    if (!id) return sendResponse;
    const deliveries = fsbDeliveries();
    if (deliveries.has(id)) return null;
    let settle;
    deliveries.set(id, new Promise((resolve) => { settle = resolve; }));
    while (deliveries.size > 20) deliveries.delete(deliveries.keys().next().value);
    let answered = false;
    return (response) => {
      if (!answered) {
        answered = true;
        settle(response);
      }
      sendResponse(response);
    };
  }

  // Named message handler function - allows Chrome to dedupe on re-injection
  function handleBackgroundMessage(request, sender, sendResponse) {
    // Inside a frame this script is here to answer what the background sends
    // to this frame by name (_fsbFrame). A message sent to the tab at large is
    // the top document's to answer.
    if (isInIframe && !(request && request._fsbFrame === true)) return false;
    sendResponse = fsbClaimDelivery(request, sendResponse);
    if (!sendResponse) return false;

    // Store sessionId from any incoming message for logging
    if (request.sessionId) {
      FSB.sessionId = request.sessionId;
    }

    logger.logComm(FSB.sessionId, 'receive', request.action, true, { hasSessionId: !!request.sessionId });

    // Handle async operations properly
    if (request.action === 'executeAction' || request.action === 'getDOM' || request.action === 'getMarkdownSnapshot' || request.action === 'getOutline' || request.action === 'readPage') {
      handleAsyncMessage(request, sendResponse);
      return true; // Keep message channel open for async response
    }

    // Direct login handler
    if (request.action === 'executeDirectLogin') {
      (async () => {
        try {
          const result = await FSB.executeDirectLogin(request);
          sendResponse(result);
        } catch (error) {
          sendResponse({ success: false, error: 'Login execution failed' });
        }
      })();
      return true;
    }

    switch (request.action) {
      case 'healthCheck':
        const readiness = FSB.checkDocumentReady();
        sendResponse({
          success: true,
          healthy: true,
          ready: readiness.isReady,
          readyState: readiness.readyState,
          isLoading: readiness.isLoading,
          hasBlockingOverlay: readiness.hasBlockingOverlay,
          timestamp: Date.now()
        });
        break;

      case 'checkPageReady':
        const pageReadiness = FSB.checkDocumentReady();
        sendResponse({ success: true, ...pageReadiness });
        break;

      case 'actionIconMotion':
        try {
          FSB.iconMotion = request.motion || null;
          FSB.progressOverlay.setMotion(FSB.iconMotion);
          sendResponse({ success: true });
        } catch (e) {
          sendResponse({ success: false, error: e.message });
        }
        break;

      // The vault status pill and the sheet that asks the user
      // (vault-pill.js). Only the top frame draws it.
      case 'vaultPill':
        if (window !== window.top || !FSB.vaultPill) {
          sendResponse({ success: false, shown: false });
          break;
        }
        try {
          const pillResult = FSB.vaultPill.apply(request.state);
          sendResponse({ success: true, shown: !!(pillResult && pillResult.shown) });
        } catch (pillError) {
          sendResponse({ success: false, shown: false });
        }
        break;

      case 'sessionStatus':
        try {
          // [FSB Field Audit] Consumer: content script overlay renderer
          // Reads: request.overlayState (full normalized object from buildOverlayState)
          // Display-filtered: overlayState.display.detail (CLI syntax sanitized by overlay-state.js)
          // Pass-through: overlayState.progress, overlayState.phase, overlayState.lifecycle (used for rendering)
          const overlayState = request.overlayState;
          const shouldApply = (window.FSBOverlayStateUtils && typeof window.FSBOverlayStateUtils.shouldApplyOverlayState === 'function')
            ? window.FSBOverlayStateUtils.shouldApplyOverlayState(FSB.overlayState, overlayState)
            : true;

          if (!overlayState || !shouldApply) {
            sendResponse({ success: true, ignored: true });
            break;
          }

          const previousOverlayState = FSB.overlayState;
          const replacesFinalSession = fsbShouldReplaceFinalOverlay(previousOverlayState, overlayState);
          if (replacesFinalSession) {
            // The finished pill morphs back for the new session instead of respawning.
            FSB.progressOverlay.reset();
            FSB.replayPlayerOverlay.destroy();
          }
          if (overlayState.iconMotion !== undefined) {
            FSB.iconMotion = overlayState.iconMotion || null;
            FSB.progressOverlay.setMotion(FSB.iconMotion);
          }

          FSB.overlayState = overlayState;

          if (FSB._overlayOrphanTimer) {
            clearTimeout(FSB._overlayOrphanTimer);
            FSB._overlayOrphanTimer = null;
          }

          if (overlayState.lifecycle === 'cleared') {
            if (FSB._overlayWatchdogTimer) {
              clearTimeout(FSB._overlayWatchdogTimer);
              FSB._overlayWatchdogTimer = null;
            }
            FSB.viewportGlow.dismiss();
            FSB.progressOverlay.dismiss();
            FSB.replayPlayerOverlay.destroy();
            FSB.actionGlowOverlay.destroy();
            FSB.lastActionStatusText = null;
          } else {
            if (overlayState.highlight?.animated) {
              const glowState = overlayState.phase === 'calling'
                ? 'calling'
                : (overlayState.phase === 'acting' || overlayState.phase === 'writing' || overlayState.phase === 'switching_tab')
                  ? 'acting'
                  : 'thinking';
              FSB.viewportGlow.show(glowState);
            } else if (overlayState.lifecycle !== 'final') {
              // A final status fades the glow out below instead of cutting it here.
              FSB.viewportGlow.destroy();
            }

            FSB.progressOverlay.create();
            FSB.progressOverlay.update(overlayState);
            FSB.progressOverlay.show();
            if (overlayState.replay) {
              FSB.replayPlayerOverlay.create();
              FSB.replayPlayerOverlay.update(overlayState.replay, overlayState.lifecycle);
              FSB.replayPlayerOverlay.show();
            } else {
              FSB.replayPlayerOverlay.destroy();
            }

            if (overlayState.lifecycle === 'final') {
              if (FSB._overlayWatchdogTimer) {
                clearTimeout(FSB._overlayWatchdogTimer);
                FSB._overlayWatchdogTimer = null;
              }
              FSB.actionGlowOverlay.destroy();
              FSB.viewportGlow.dismiss();
            } else {
              if (FSB._overlayWatchdogTimer) {
                clearTimeout(FSB._overlayWatchdogTimer);
              }
              FSB._overlayWatchdogTimer = setTimeout(() => {
                FSB._overlayWatchdogTimer = null;
                try {
                  var currentOverlayState = FSB.overlayState;
                  if (!currentOverlayState || currentOverlayState.lifecycle !== 'running') {
                    FSB.viewportGlow.dismiss();
                    FSB.progressOverlay.dismiss();
                    FSB.replayPlayerOverlay.destroy();
                    FSB.actionGlowOverlay.destroy();
                    FSB.overlayState = null;
                    FSB.lastActionStatusText = null;
                    return;
                  }

                  console.warn('[FSB] Overlay watchdog: no session status for 60s, degrading active overlay');

                  var degradedState = Object.assign({}, currentOverlayState, {
                    display: Object.assign({}, currentOverlayState.display || {}, {
                      detail: currentOverlayState.reconnecting
                        ? 'Reconnecting to the active page'
                        : 'Waiting for next automation update'
                    }),
                    progress: Object.assign({}, currentOverlayState.progress || {}, {
                      mode: 'indeterminate',
                      percent: null,
                      label: currentOverlayState.reconnecting ? 'Reconnecting' : 'Waiting'
                    }),
                    reconnecting: true
                  });

                  FSB.overlayState = degradedState;
                  FSB.progressOverlay.create();
                  FSB.progressOverlay.update(degradedState);
                  FSB.progressOverlay.show();
                  if (degradedState.replay) {
                    FSB.replayPlayerOverlay.create();
                    FSB.replayPlayerOverlay.update(degradedState.replay, degradedState.lifecycle);
                    FSB.replayPlayerOverlay.show();
                  } else {
                    FSB.replayPlayerOverlay.destroy();
                  }
                  try { FSB.actionGlowOverlay.hide(); } catch (_hideErr) { /* non-blocking */ }
                  try { FSB.viewportGlow.show('thinking'); } catch (_glowErr) { /* non-blocking */ }

                  FSB._overlayOrphanTimer = setTimeout(() => {
                    FSB._overlayOrphanTimer = null;
                    console.warn('[FSB] Overlay watchdog: extended silence, cleaning up orphaned overlays');
                    try {
                      FSB.viewportGlow.dismiss();
                      FSB.progressOverlay.dismiss();
                      FSB.replayPlayerOverlay.destroy();
                      FSB.actionGlowOverlay.destroy();
                      FSB.overlayState = null;
                      FSB.lastActionStatusText = null;
                    } catch (_cleanupErr) { /* non-blocking */ }
                  }, 120000);
                } catch (e) { /* non-blocking */ }
              }, 60000);
            }
          }
          sendResponse({ success: true });
        } catch (e) {
          console.warn('[FSB] sessionStatus handler error (non-blocking):', e.message);
          sendResponse({ success: false, error: e.message });
        }
        break;

      case 'getDOM':
        // Handled above in async handler
        break;

      case 'executeAction':
        // Handled above in async handler
        break;

      case 'highlightElement':
        (async () => {
          try {
            const element = FSB.querySelectorWithShadow(request.selector);
            if (element) {
              await FSB.highlightManager.show(element, { duration: request.duration || 2000 });
              sendResponse({ success: true });
            } else {
              sendResponse({ success: false, error: 'Element not found' });
            }
          } catch (error) {
            sendResponse({ success: false, error: error.message });
          }
        })();
        return true;

      case 'triggerObserveStart':
        (async () => {
          try {
            if (!FSB.triggerObserve || typeof FSB.triggerObserve.start !== 'function') {
              sendResponse({ success: false, error: 'triggerObserve unavailable' });
              return;
            }
            const result = FSB.triggerObserve.start(
              request.trigger_id,
              request.selector,
              request.extract,
              request.attrName || request.attribute
            );
            sendResponse(result || { ok: false, reason: 'no_result' });
          } catch (error) {
            sendResponse({ success: false, error: error.message });
          }
        })();
        return true;

      case 'triggerObserveStop':
        (async () => {
          try {
            if (!FSB.triggerObserve || typeof FSB.triggerObserve.stop !== 'function') {
              sendResponse({ success: false, error: 'triggerObserve unavailable' });
              return;
            }
            FSB.triggerObserve.stop(request.trigger_id);
            sendResponse({ success: true });
          } catch (error) {
            sendResponse({ success: false, error: error.message });
          }
        })();
        return true;

      case 'triggerRead':
        (async () => {
          try {
            const reader = FSB.triggerObserve && FSB.triggerObserve['read' + 'Value'];
            if (!FSB.triggerObserve || typeof reader !== 'function') {
              sendResponse({ success: false, error: 'triggerObserve unavailable' });
              return;
            }
            const blockedPage = fsbClassifyTriggerReadBlockedPage();
            if (blockedPage) {
              sendResponse({
                success: false,
                ok: false,
                code: 'TRIGGER_PAGE_BLOCKED',
                reason: 'blocked',
                blocked_reason: blockedPage.blocked_reason,
                url: window.location.href
              });
              return;
            }
            const selector = request.selector;
            const leaf = selector ? FSB.querySelectorWithShadow(selector) : null;
            if (!leaf) {
              sendResponse({
                success: false,
                ok: false,
                code: 'ELEMENT_NOT_FOUND',
                reason: 'element_not_found',
                selector
              });
              return;
            }
            const value = FSB.triggerObserve.readValue(leaf, request.extract, request.attrName || request.attribute);
            sendResponse({ success: true, ok: true, value });
          } catch (error) {
            sendResponse({ success: false, error: error.message });
          }
        })();
        return true;

      case 'triggerPulseStart':
        (async () => {
          try {
            if (!FSB.actionGlowOverlay || typeof FSB.actionGlowOverlay.showPulse !== 'function') {
              sendResponse({ success: false, error: 'actionGlowOverlay pulse unavailable' });
              return;
            }
            const overlayState = FSB.overlayState || null;
            const activeActionGlow = overlayState
              && overlayState.lifecycle === 'running'
              && overlayState.mode !== 'trigger-watch'
              && (overlayState.phase === 'acting'
                || overlayState.phase === 'writing'
                || overlayState.phase === 'switching_tab');
            if (activeActionGlow) {
              sendResponse({ success: false, error: 'Action glow active' });
              return;
            }
            const el = FSB.querySelectorWithShadow(request.selector);
            if (el) {
              FSB.actionGlowOverlay.showPulse(el);

              // Drive the broader trigger-watch chrome: viewport-edge glow,
              // labeled progress caption, and badge tally. Each guarded so a
              // concurrent action tool's overlay state is not stomped.
              try {
                if (FSB.viewportGlow && typeof FSB.viewportGlow.show === 'function') {
                  if (FSB.viewportGlow.state !== 'acting') {
                    FSB.viewportGlow.show('watching');
                  }
                }
              } catch (_e) { /* best-effort */ }

              try {
                if (FSB.progressOverlay && typeof FSB.progressOverlay.update === 'function') {
                  FSB.progressOverlay.update({
                    lifecycle: 'running',
                    phase: 'trigger-watch',
                    mode: 'trigger-watch',
                    display: {
                      title: 'FSB Trigger',
                      subtitle: '',
                      detail: request.caption || 'Watching DOM for change'
                    },
                    progress: { mode: 'indeterminate', percent: null, label: 'Watching', eta: null }
                  });
                }
              } catch (_e) { /* best-effort */ }

              try {
                if (FSB.triggerBadge && typeof FSB.triggerBadge.show === 'function') {
                  const counts = (request.counts && typeof request.counts === 'object')
                    ? request.counts
                    : { watching: 1, fired: 0 };
                  FSB.triggerBadge.show(counts);
                }
              } catch (_e) { /* best-effort */ }

              sendResponse({ success: true });
            } else {
              sendResponse({ success: false, error: 'Element not found' });
            }
          } catch (error) {
            sendResponse({ success: false, error: error.message });
          }
        })();
        return true;

      case 'triggerPulseStop':
        (async () => {
          try {
            if (!FSB.actionGlowOverlay || typeof FSB.actionGlowOverlay.clearPulse !== 'function') {
              sendResponse({ success: false, error: 'actionGlowOverlay pulse unavailable' });
              return;
            }
            FSB.actionGlowOverlay.clearPulse();

            const counts = (request.counts && typeof request.counts === 'object')
              ? request.counts
              : { watching: 0, fired: 0 };
            const stillWatching = Number(counts.watching) > 0;

            // Badge always reflects the latest counts; hides itself when both
            // tallies are zero (handled inside TriggerBadge.show).
            try {
              if (FSB.triggerBadge && typeof FSB.triggerBadge.show === 'function') {
                FSB.triggerBadge.show(counts);
              }
            } catch (_e) { /* best-effort */ }

            if (!stillWatching) {
              // Last watcher gone -> tear down trigger-only chrome but leave
              // any ongoing action overlay alone.
              try {
                if (FSB.viewportGlow && FSB.viewportGlow.state === 'watching'
                    && typeof FSB.viewportGlow.dismiss === 'function') {
                  FSB.viewportGlow.dismiss();
                }
              } catch (_e) { /* best-effort */ }

              try {
                if (FSB.progressOverlay && typeof FSB.progressOverlay.update === 'function') {
                  const cur = FSB.overlayState || null;
                  if (!cur || cur.mode === 'trigger-watch' || cur.phase === 'trigger-watch') {
                    FSB.progressOverlay.update({
                      lifecycle: 'cleared',
                      phase: 'cleared',
                      mode: 'trigger-watch',
                      display: { title: '', subtitle: '', detail: '' },
                      progress: null
                    });
                  }
                }
              } catch (_e) { /* best-effort */ }
            }

            sendResponse({ success: true });
          } catch (error) {
            sendResponse({ success: false, error: error.message });
          }
        })();
        return true;

      case 'resetDOMState':
        try {
          logger.logDOMOperation(FSB.sessionId, 'reset_state', { reason: 'new_session' });
          FSB.domStateManager.reset();
          FSB._previousDOMState = null;
          FSB.domStateCache.clear();
          sendResponse({ success: true, message: 'DOM state reset successfully' });
        } catch (error) {
          logger.error('Error resetting DOM state', { sessionId: FSB.sessionId, error: error.message });
          sendResponse({ success: false, error: error.message });
        }
        break;

      case 'getFrameContext':
        sendResponse({
          success: true,
          frameContext: frameContext,
          isMainFrame: !isInIframe
        });
        break;

      case 'detectActionOutcome':
        try {
          const outcome = FSB.detectActionOutcome(
            request.preState,
            request.postState,
            request.actionResult
          );
          sendResponse(outcome);
        } catch (error) {
          logger.error('Error detecting action outcome', {
            sessionId: FSB.sessionId,
            error: error.message
          });
          sendResponse({ type: 'noChange', confidence: 'LOW', error: error.message });
        }
        break;

      case 'waitForPageStability':
        (async () => {
          try {
            const stabilityResult = await FSB.waitForPageStability(request.options || {});
            sendResponse(stabilityResult);
          } catch (error) {
            logger.error('waitForPageStability message handler error', {
              sessionId: FSB.sessionId,
              error: error.message
            });
            sendResponse({ stable: false, error: error.message, timedOut: true });
          }
        })();
        return true;

      case 'waitForInteractiveElements':
        (async () => {
          const timeout = request.timeout || 3000;
          const startTime = Date.now();
          const interactiveSelector = 'button, input, a[href], [role="button"], textarea, select, [contenteditable="true"]';

          try {
            const existing = document.querySelectorAll(interactiveSelector);
            if (existing.length > 0) {
              sendResponse({ success: true, found: true, elementCount: existing.length, waitTime: 0 });
              return;
            }

            const result = await new Promise((resolve) => {
              const observer = new MutationObserver(() => {
                const found = document.querySelectorAll(interactiveSelector);
                if (found.length > 0) {
                  observer.disconnect();
                  resolve({ found: true, elementCount: found.length, waitTime: Date.now() - startTime });
                }
              });

              observer.observe(document.body || document.documentElement, {
                childList: true,
                subtree: true
              });

              setTimeout(() => {
                observer.disconnect();
                const found = document.querySelectorAll(interactiveSelector);
                resolve({ found: found.length > 0, elementCount: found.length, waitTime: Date.now() - startTime });
              }, timeout);
            });

            sendResponse({ success: true, ...result });
          } catch (error) {
            sendResponse({ success: false, found: false, elementCount: 0, waitTime: Date.now() - startTime, error: error.message });
          }
        })();
        return true;

      case 'capturePageState':
        try {
          const pageState = {
            url: window.location.href,
            bodyTextLength: document.body?.innerText?.length || 0,
            elementCount: document.querySelectorAll('*').length,
            activeElement: document.activeElement?.tagName || null,
            urlChanged: false,
            timestamp: Date.now()
          };
          sendResponse(pageState);
        } catch (error) {
          logger.error('Error capturing page state', {
            sessionId: FSB.sessionId,
            error: error.message
          });
          sendResponse({ error: error.message });
        }
        break;

      case 'toggleInspectionMode':
        try {
          if (FSB.elementInspector.isActive) {
            FSB.elementInspector.disable();
          } else {
            FSB.elementInspector.enable();
          }
          sendResponse({ success: true, active: FSB.elementInspector.isActive });
        } catch (error) {
          logger.error('Error toggling inspection mode', {
            sessionId: FSB.sessionId,
            error: error.message
          });
          sendResponse({ success: false, error: error.message });
        }
        break;

      case 'getInspectionModeStatus':
        sendResponse({ active: FSB.elementInspector.isActive });
        break;

      // Handle heuristic fix requests from background.js (parallel debug fallback)
      case 'HEURISTIC_FIX':
        if (FSB.runHeuristicFix) {
          FSB.runHeuristicFix(request.failedAction).then(result => {
            sendResponse(result);
          }).catch(err => {
            sendResponse({ resolved: false, error: err.message });
          });
        } else {
          sendResponse({ resolved: false, error: 'runHeuristicFix not available' });
        }
        break;

      default:
        sendResponse({ error: 'Unknown action' });
    }

    return true;
  }

  // Register the named function - Chrome deduplicates identical function references
  chrome.runtime.onMessage.addListener(handleBackgroundMessage);

  // Safari can answer the service worker's messages with nothing while this
  // script still runs. The worker then calls this through
  // scripting.executeScript and awaits its promise (background.js
  // fsbCallContentScriptDirectly). A global of its own, because a
  // re-injection clears window.FSB; the newest instance answers. A message
  // that already arrived gets the answer it got and is not carried out twice.
  globalThis.__fsbDirectMessage = (request) => {
    const id = request && typeof request._fsbDeliveryId === 'string' ? request._fsbDeliveryId : '';
    const known = id ? fsbDeliveries().get(id) : null;
    if (known) return known.then((response) => (response === undefined ? null : response));
    return new Promise((resolve) => {
      let answered = false;
      const respond = (response) => {
        if (answered) return;
        answered = true;
        resolve(response === undefined ? null : response);
      };
      try {
        if (handleBackgroundMessage(request, { direct: true }, respond) !== true) respond(null);
      } catch (error) {
        respond({ success: false, error: error && error.message ? error.message : String(error) });
      }
    });
  };

  // ============================================================================
  // EXPORT TO NAMESPACE
  // ============================================================================

  FSB.isInIframe = isInIframe;
  FSB.frameId = frameId;
  FSB.frameContext = frameContext;
  FSB.getFrameAwareSelector = getFrameAwareSelector;
  FSB.collectChildFramesDom = collectChildFramesDom;
  FSB.isCanvasBasedEditor = isCanvasBasedEditor;
  FSB.hasMarkdownFormatting = hasMarkdownFormatting;
  FSB.markdownToHTML = markdownToHTML;
  FSB.applyInlineFormatting = applyInlineFormatting;
  FSB.clipboardPasteHTML = clipboardPasteHTML;
  FSB.stripMarkdown = stripMarkdown;
  FSB.isUniversalMessageInput = isUniversalMessageInput;
  FSB.generateMessagingSelectors = generateMessagingSelectors;
  FSB.handleAsyncMessage = handleAsyncMessage;
  FSB.handleBackgroundMessage = handleBackgroundMessage;

  window.FSB._modules['messaging'] = { loaded: true, timestamp: Date.now() };
})();

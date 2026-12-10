# When a site behaves differently

## Reading and capturing

- `read_page` reads viewport text, capped at 50,000 characters. It tries to dismiss
  cookie dialogs and can click Accept when rejection is unavailable. For a read that
  must preserve the consent decision, use `get_text` on the intended section.
- A site can block page JavaScript evaluation through CSP or Trusted Types. After an
  unsafe-eval or TrustedScript error, use `get_text`, snapshots and the typed actions.
  Do the same for a GitHub page that enforces those policies.
- A hidden tab may be throttled. Before native keyboard/mouse input or a screenshot,
  use `switch_tab` with the returned tab ID and active set to true. For a section, select
  element mode and pass its CSS selector. For a region, measure in CSS pixels, use the
  matching viewport or page coordinate space and keep the rectangle within its bounds.
- Browser-internal URLs, the Web Store, extension pages and local files can block
  injection. Open an ordinary site. For a local page use an HTTP server on localhost.
- A navigation to a download can end in ERR_ABORTED even when the browser saved the
  file. Check Downloads for the expected filename and completion before retrying.
- A JavaScript alert, confirm or prompt can stall the tab and its reads. Ask the user
  to dismiss it. Avoid creating dialogs in page scripts.

## Forms and editors

- Inspect native select options for their values. For a styled dropdown, click its
  trigger, read the newly visible options and click the unique label. Check the displayed
  selection. For a styled checkbox, click its visible label and verify the checked state.
- Click the visible submit button on a form. If Enter is the only way to submit, focus
  the intended field and use foreground `press_key`. Verify the receipt or validation
  message before any retry.
- For Google Docs, bring the editor forward and use `type_text` in the document.
  It supports Markdown input. For Google Sheets ranges use `fill_sheet` and
  `read_sheet`. For a single cell the Name Box accepts an A1 address; press Enter
  and verify the selection before typing. Code editors can need foreground input too.
- A synthetic `hover` may leave a CSS-only menu closed. Try its keyboard or click
  trigger and inspect the menu. On Gmail with shortcuts enabled, foreground the tab,
  focus outside a text field and use `press_key` with key c to open a draft.
- When the page scrolls but the list stays put, target the list's scroll pane.
  Send `scroll_at` inside its viewport rectangle, then get a fresh snapshot.
- For an open shadow root use a selector such as `host-element >>> button` on tools
  supporting shadow traversal. An outer document cannot read a cross-origin iframe's
  DOM. Inspect the visible frame and use foreground coordinates for an authorized action.
- For a real file, target the file input with `upload_file` and an absolute path on
  the browser's machine. For a dropzone accepting generated content use `drop_file`.
  Verify the filename or upload indicator before submitting.

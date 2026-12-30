# When a site behaves differently

## Reading and capturing

- `read_page` reads the main content on screen, capped at 50,000 characters. It tries to dismiss
  cookie dialogs and can click Accept when rejection is unavailable. For a read that
  must preserve the consent decision, use `get_text` on the intended section.
- A site can block page JavaScript evaluation through CSP or Trusted Types. After an
  unsafe-eval or TrustedScript error, use `get_text`, snapshots and the typed actions.
  Do the same for a GitHub page that enforces those policies.
- A tab that does not render in the background (`rendersInBackground: false` from
  `open_tab` or `switch_tab`) is throttled. Before native keyboard/mouse input or a
  screenshot there, use `switch_tab` with the tab ID and active set to true. For a section, select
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
  the intended field and use `press_key`. Verify the receipt or validation
  message before any retry.
- For Google Docs, use `type_text` in the document; bring the editor forward first if the
  tab does not render in the background.
  It supports Markdown input. For Google Sheets ranges use `fill_sheet` and
  `read_sheet`. For a single cell the Name Box accepts an A1 address; press Enter
  and verify the selection before typing. Code editors can need native input too.
- A `hover` result with a warning fell back to synthetic events, which leave a CSS-only
  menu closed. Try its keyboard or click trigger and inspect the menu. On Gmail with shortcuts enabled, focus outside a text
  field and use `press_key` with key c to open a draft.
- When the page scrolls but the list stays put, target the list's scroll pane.
  Send `scroll_at` inside its viewport rectangle, then get a fresh snapshot.
- Plain selectors, `text` and snapshots reach into open shadow roots; a selector such as
  `host-element >>> button` names one path exactly. Closed shadow roots stay out of reach of
  selectors and `text`; in Chrome, `click_at` at the element's position still lands there.
  An outer document cannot read a cross-origin iframe's
  DOM. Inspect the visible frame and use native coordinate input for an authorized action.
- For a real file, target the file input with `upload_file` and an absolute path on
  the browser's machine. For a dropzone accepting generated content use `drop_file`.
  Verify the filename or upload indicator before submitting.

## On an Android phone

- Android hides some controls from FSB: many switches in its Settings, and protected parts
  of some apps, such as a sign-in. A screenshot shows them, the snapshot does not list
  them, and `click` with their text answers that FSB cannot see it.
- `click_at` on such a spot answers with a `note`: FSB cannot tell if the tap did anything.
  Check with `capture_screenshot`. If nothing changed, newer Android versions drop these
  taps, so other coordinates will not help: ask the user to tap the control.
- After such a switch in Settings changes, also by the user's own tap, the whole page can
  go blank for FSB: the snapshot names Full Self Browsing as the app and has nothing of
  the page, and screenshots are refused. Call `go_back` and open the page again.

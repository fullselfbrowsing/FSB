---
quick_id: 261229-u7k
status: incomplete  # not run on a phone or an emulator
date: 2026-12-29
commits:
  - 49685e075
---

# Quick Task 261229-u7k: where a link leads

- **The read.** On a web page `get_attribute` answers `href` for a link and `src` for an image or a video, from the address
  Chrome puts on the element. A link that holds one picture answers for it too, because a row takes what is inside it and
  the picture has no line of its own. The phone's `get_dom_snapshot` carries the same two keys after `selectors`, as the
  browser's does. `get_page_snapshot` and `read_page` did not change, and only the DOM snapshot works addresses out. The
  voice agent has `get_attribute` and so the addresses; it is not offered the DOM snapshot.
- **One guard for both reads** (`safety/WebAddress.kt`). An address is given only when it is a web, mail or phone
  address of at most 2,048 printable ASCII characters. It is read as written and after each round of percent-decoding,
  up to four, and held back when one of these holds:
  - a mask changes the text of its element or of anything inside it;
  - it names a one-time code and then, at once or after one word, a number of 4 to 8 digits, in one piece or two groups;
  - the text around its element names a code, and it holds any such number;
  - it holds a vault value: in any case, as its words with anything between them, a card number with anything between
    its digits, a CVV as a whole part;
  - its words do not pass the check for planted instructions, or they end a sentence the element's own text begins.
- **Held back whole, and read as empty.** The plan said to hide a vault value inside an address by value and to cut a
  long one. Two reviews before the push showed that part of an address is another address, and that an encoded value
  passes a literal replacement. So nothing is cut or dotted. An address that is held back reads as empty, as one the
  element lacks, and as the browser answers: a call that failed would have ended the rest of a voice agent's reply and
  counted against it.
- **Both reads give one answer.** A read of one element masks any number shaped like a code, since it never knew what
  was around the element. For an address it now asks the snapshot's own question (`PasswordMask.codeAround`).
- **Planted words drop the address only.** The same words in a screen's text stop the agent and end the pairing. An
  address is not text a person reads, so only that address is left out and the screen is read as before.
- **What this costs.** These are lost: a postal code after the word "code"; an issue or page number one word after a
  code's name, as in `claude-code/issues/12345`; an address with a character outside ASCII as Chrome hands it over; and
  an address with "agent" or "assistant" beside a verb such as "install" or "read", as the screen's own text is refused
  for the same pair.
- **What it does not see.** An opaque token, such as the one in a sign-in link, is given: the phone cannot tell it from
  an id, and the browser gives it too. So is a code that stands before its name (`?v=482913&type=otp`) where nothing
  around the link names a code, and an instruction split over the addresses of two links.
- **The words.** `attribute_unavailable` names href and src among what the phone reads, and the voice agent's tool text
  says that an address can read as empty.
- **Not built:** a script in the owner's own Chrome, and FSB's extension in a second browser. Both wait for the owner's
  word and a phone (`261229-u7k-PLAN.md`).

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,382 run, none failed, 1 skipped |
| The unsigned release APK, as CI builds it | Builds, with the ARM libraries only |
| 78 bugs put into the new code, one at a time | The tests noticed each |
| Server phone tests | 373 run, none failed |
| Tool table, README, spike, vault and version checks | Passed |
| A review by eight agents, then an attack on the guard by four | What they confirmed is fixed and has a test, or is listed above |

**Not seen on a phone.** Whether Chrome gives the address everywhere, and what a video answers, is left to check there:
`DEVICE-GAP.md`.

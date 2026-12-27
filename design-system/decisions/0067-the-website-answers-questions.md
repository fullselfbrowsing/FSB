# 0067. The website answers questions, in the look of FSB on a page

- Status: Accepted
- Date: 2026-12-25

## Context and problem statement

Support listed eight questions and still missed most of what people ask. The owner asked for an assistant that knows the whole website and can take a visitor to the place that answers them, on the same model provider as FSB but with its own key and budget, and for a short list of obvious questions beside it. The design draws it as FSB's own bar: black glass and `#ff8c00`. On the website every other part uses the site palette.

## Considered options

1. The bar FSB draws on pages, in the overlay palette, on the website too.
2. The same bar in the site palette.
3. A chat window in a corner.

## Decision outcome

Chosen option: 1, by the owner, in the design. The bar is a sample of the product: it reads, acts and marks what it shows as FSB does on any page. It is the one part of the website that uses the overlay palette, and it lives in a shadow root, so neither side's rules reach the other. Changed in part by [0080](0080-the-websites-assistant-wears-the-sites-orange.md): its orange is the site's.

## Consequences

- **English only.** The bar exists on English pages alone, by the owner. The other locales do not load it. Its text is not translated.
- **Where it stands.** On Support, except over the site index. On the other pages of the shell it comes when a mouse or the keyboard reaches the logo, and leaves again unless it is in use. Changed in part by [0081](0081-the-websites-assistant-stays-off-phones.md): it stays off phones.
- **Its model and key are the free trial's** since [0071](0071-a-free-trial-is-the-default-provider.md). The budget is still its own.
- **It costs a visitor nothing until it is used.** It is a separate chunk, and it shows only after the server says the assistant is on.
- **It shows, it does not do.** It can open a page of this website, a section or a question, and it marks the place for a few seconds (`.fsb-shown`). A link that leaves the website is a card with its full address, and opens only after the visitor presses Open. There is no other action.
- **Nothing is kept.** The conversation lives in the page until it is reloaded. The server stores counts and cost by day, and a scrambled form of the address, deleted within three days, to hold the limits. The Privacy Policy says so.
- **No microphone.** The bar takes typed questions; FSB's hosted transcription stays with the extension ([0053](0053-fsb-hosted-voice-transcription.md)). Replaced by [0079](0079-visitors-can-talk-to-the-websites-assistant.md): visitors can talk to it, too.
- **Support keeps five questions**, chosen by the owner's rule: the most obvious ones across the extension, the MCP server, Android and Safari. Safari has no question of its own. What the shorter list left out moved into the assistant's knowledge.
- **An answer that opens rests above the bar**: while the bar is there, a plane that holds an open answer keeps 200px free at the bottom.
- **A plane can ask to stay legible on phones** (`[data-depth-legible]`). Common Issues has six cards; shrunk to one screen they could not be read above the bar, so that plane scrolls. It is the second exception to one screen per plane in [0007](0007-depth-pages-on-phones.md), after the Privacy Policy.

## Evidence

[Showcase surface](../surfaces/showcase.md#assistant) · [`core/assistant`](../../showcase/angular/src/app/core/assistant/assistant-bar.component.ts) · [`concierge.js`](../../showcase/server/src/routes/concierge.js) · [`concierge-assistant-server.test.js`](../../tests/concierge-assistant-server.test.js)

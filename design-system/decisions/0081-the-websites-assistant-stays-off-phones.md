# 0081. The website's assistant stays off phones

- Status: Accepted
- Date: 2026-12-27

It changes one part of [0067](0067-the-website-answers-questions.md), which showed the assistant on Support at every size.

## Context and problem statement

On a phone the assistant's bar stood over the foot of Support, above the page list, where a section has the least room. The owner asked for it to be off on the mobile website.

## Considered options

1. The shell does not load the bar on a phone.
2. The bar is loaded and hidden with CSS.
3. The server turns phones away.

## Decision outcome

Option 1. With option 2 a phone would still fetch the code, ask the server whether the assistant is on, and keep room for a bar nobody sees. With option 3 it would fetch the code only to be refused, and the server would have to guess the device from the browser's name.

## Consequences

- **A phone is a window up to 768px wide,** where the shell changes to its phone layout, or a touch screen at most 500px high, which is a phone held sideways (`MOBILE` in the shell).
- **Wider tablets keep it.** On Support it is there at once, as on a computer.
- **A window that is made that narrow loses the bar,** and gets it back with the room. The chat is gone then, as after a reload, a running answer stops, and the microphone goes off.
- **A phone asks the server nothing** and loads none of the assistant's code.
- **The bar has no phone layout any more.** The place of its Stop button and the room Support kept under a section are removed.
- **Common Issues still scrolls on a phone** (`[data-depth-legible]`): without the bar, too, its six cards would be too small to read on one screen.

## Evidence

[Showcase surface](../surfaces/showcase.md#assistant) · [`showcase-shell.component.ts`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.ts) · [`showcase-shell.component.spec.ts`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.spec.ts)

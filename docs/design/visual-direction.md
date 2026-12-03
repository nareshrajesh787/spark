# Visual direction (chosen by the author, 2026-12-02)

**Direction: "Warm Room"** layout and type: Bricolage Grotesque (display, 600/800) + Figtree (body); friendly and bold; big colour blocks, chunky controls, round voice bloom on the recording screen.

Mockups: `directions/warm-room-deep-cobalt.html` (active), `directions/warm-room-sage-forest.html` (saved alternative).

## Active palette: Deep Cobalt
One navy-cobalt hue does text and colour blocks; tints derive from it; warm coral action colour.

| Token | Light | Dark |
|---|---|---|
| bg | #E1EAF7 | #0C1530 |
| surf | #F1F6FD | #162248 |
| ink | #14296B | #E1EAF7 |
| muted | #3F5285 | #A2B3DA |
| coral | #F5845F | #FF9B78 |
| oncoral | #14296B | #0C1530 |
| block | #14296B | #22397F |
| onblock | #E1EAF7 | #EFF4FF |
| line | #B7C8E8 | #324477 |
| focus | #14296B | #FF9B78 |

## Saved alternative: Sage & Forest
Keep it switchable: all colour must come from tokens, so swapping this table in is the whole change.

| Token | Light | Dark |
|---|---|---|
| bg | #E6EFDC | #101C14 |
| surf | #F4F8EE | #1A2A1E |
| ink | #14301F | #E6EFDC |
| muted | #3F5C48 | #A5BDAA |
| coral | #F0805A | #FF9B78 |
| oncoral | #14301F | #101C14 |
| block | #14301F | #244732 |
| onblock | #E6EFDC | #F1F7EA |
| line | #BFD0B4 | #34503C |
| focus | #14301F | #FF9B78 |

Note: input borders need 3:1 contrast for accessibility; `line` is decorative only, so add a stronger control-border token.

# UI prompt: "Aurora" for Northlight Studio

Redesign the look of the whole Northlight Studio site (home page, helpdesk, CRM, staff sign-in, automation, troubleshooting) with one shared stylesheet, `northlight.css`. Keep every feature, id and test working. Change only how things look and feel.

## 1. Who and what
Visitors and clients of a 25-person design studio, plus staff who use the demo tools. The site should feel like a calm night sky with northern lights: confident, crafted and a little magical, but still a serious place to get work done. Theme name: **Aurora**.

## 2. Mood words
Calm, luminous, precise, warm, crafted. It must never look like: a default Bootstrap blue admin page, a neon cyberpunk poster, a cluttered dashboard, or grey text on a grey background.

## 3. Colours
- Background (night): `#0a1024`, with soft glowing gradients of aurora green and violet behind the content.
- Surfaces (cards): `#131d3d`, raised surfaces `#1a2750`, borders `#2b3a6b`.
- Main accent, aurora green: `#3ef0c3`, with dark ink `#03231c` on top of it.
- Second accent, violet: `#a99cff`. Warm highlight, the logo sun: `#ffd36b`, also used for the keyboard focus ring.
- Text `#eaf0ff`, muted text `#a9b8dc`. Error `#ff8f87`, success `#74e6a9`, warning `#ffc46b`.

## 4. Fonts
No downloaded fonts. Headings use a classic serif stack (Iowan Old Style, Palatino, Georgia); body text uses the system sans-serif stack. Body 17px with a 1.6 line height. The H1 scales fluidly from about 2.2rem on phones to 4rem on desktops; H2 is 1.75rem; small print is 0.875rem.

## 5. Layout
One sticky top bar on every page: logo and name on the left, the page links on the right, with the current page marked. On phones the bar is not sticky and the links scroll sideways in a single row. Content sits in a column about 64rem wide on an 8px spacing scale. Services are three cards that become one column on phones, the contact form has two columns on desktop and one on phones, and tables turn into stacked cards on phones.

## 6. Pieces
Cards with 18px rounded corners, a thin translucent border and a soft shadow. Pill-shaped buttons: solid green for the main action, outlined for secondary actions, red outline for dangerous ones. Dark form fields with a clear border and a bright focus ring. Badges are small pills. Errors always carry the word "Error" and not only a colour. The CRM chart uses the same palette.

## 7. Motion
A very slow drifting glow behind the page (about 24 seconds per cycle), content that fades up gently on load (about 0.45 seconds), and cards that lift two or three pixels on hover. Buttons change colour in 150 milliseconds. When the visitor prefers reduced motion, switch all animation and transitions off.

## 8. Rules
- Text contrast of at least 4.5 to 1, checked by a test that reads the colours from the stylesheet.
- Works on a 375px phone with no sideways scrolling, and tap targets at least 44px high.
- No outside fonts, scripts or images, and no inline styles, so the content security policy can be strict.
- Visible keyboard focus everywhere.
- No feature breaks: all existing unit tests and Playwright tests keep passing.

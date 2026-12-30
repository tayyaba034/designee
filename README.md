# Designee

A private Chrome extension that saves the design of one page as a ZIP. Nothing is sent anywhere.

## Install
1. Open `chrome://extensions` and turn on Developer mode.
2. Press "Load unpacked" and choose this folder.
3. Pin Designee from the puzzle icon.

## Use
Press the Designee icon. A panel opens beside the page. The first time, press "Allow access" and allow it.

- Styles: colours, fonts and page details. Click anything to copy it.
- Assets: images, SVGs, icons and videos. Click one to save it, or save them all as a ZIP.
- Inspect: pick an element, then copy its CSS, Tailwind, HTML or an AI prompt.
- Design: DESIGN.md, Tailwind v4, CSS variables or JSON for the page as it is now.
- Save: one ZIP with everything, read at desktop and phone width. Leave the tab in front and do not cancel the debugging bar.

After a change to the code, press the reload arrow on `chrome://extensions`.

## Files
- `panel.*` the side panel, `inspect.js` the element picker, `run.*` the whole save
- `page.js` functions that read the page, `css.js` stylesheets and fonts, `docs.js` DESIGN.md and Tailwind, `zip.js` the ZIP, `net.js` shared helpers, `icons.js` Tabler Icons (MIT)
- `test/panel.mjs` checks every tab, `test/run.mjs` saves a page in a throwaway Chromium, `test/offline.mjs` opens the result with the internet blocked

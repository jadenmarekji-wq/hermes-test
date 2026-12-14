# hermes-test

Corner Cup is a one-page website for a made-up coffee cart, showing its menu with prices and its opening hours. The page is a single file, index.html, that works on phones and computers and needs nothing else to open.

## Order pad

Tap a drink to add it to your order; the total stays at the bottom of the screen. The order is kept only in this browser (drink names and counts, no prices), so anyone using the same browser can see it, and clearing the browser's data removes it. Nothing is sent anywhere.

## Checks

The automatic checks need Node.js 18 or newer:

    npm ci
    npm test

`npm test` first downloads Chromium if it isn't there yet (one time, about 130 MB), then runs every check: the page logic, and real-browser checks at phone and desktop size (the bottom bar covers nothing at the end of the page, quick taps, reload, reopening, a second tab, the save warning).

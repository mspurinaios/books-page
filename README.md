# Books page

A private reading log: a static page that keeps its data in a private GitHub repository you own. This repository holds only the page's code, never any books, notes or keys.

- `store.js`: all loading and saving
- `app.js`, `style.css`, `index.html`: the page
- When a script or style changes, raise its `?v=` number in `index.html` (and `make-preview.js`) so browsers don't keep the old one.
- `make-preview.js`: builds a one-file preview with invented books
- `test.js`: tests the page against a pretend GitHub

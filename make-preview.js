// Makes one self-contained file with invented books: node make-preview.js <output.html>
const fs = require('fs'), path = require('path');
const get = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const b = (id, title, author, type, status, dateRead, notes = {}, hallOfFame = false) =>
  ({ id: String(id), title, author, type, status, dateAdded: '2026-01-0' + id, dateRead, hallOfFame, private: notes });
const demo = { books: [
  b(1, 'The Lamplighter\'s Ledger', 'Ada Penhallow', 'fiction', 'reading', '', { misc: '12 Dec 2026: The harbour scene is very clear. I could draw it.' }),
  b(2, 'A Short Walk to Winter', 'Tomas Reeve', 'fiction', 'read', '2026-11-30', { overall: 'Quiet and quick. Made me care about the sister in about four pages.', prose: 'Plain, good rhythm.' }, true),
  b(3, 'Salt Roads', 'Imogen Achebe-Clarke', 'narrative', 'read', '2026-09-14', { overall: 'Fascinating first half, then repeats itself. Would have been better at two thirds of the length, and the last voyage hardly needed telling at all.' }),
  b(4, 'The Glass Parliament', 'Edwin Marsh', 'fiction', 'dnf', '2026-08-02', { overall: 'Still didn\'t know who anyone was by page 80.' }),
  b(5, 'How Joints Hold', 'Petra Lindqvist', 'nonfiction', 'read', '2026-05-21'),
  b(6, 'An Orchard in Orbit', 'Yusuf Calder', 'fiction', 'want', ''),
  b(7, 'The Cartographer\'s Apology', 'Nell Abbott', 'narrative', 'want', ''),
] };
demo.books[5].upNext = true;
const html = get('index.html')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '')
  .replace('<link rel="stylesheet" href="style.css?v=6">', () => `<style>${get('style.css')}</style>`)
  .replace('<script src="store.js?v=6"></script>', () => `<script>window.DEMO=${JSON.stringify(demo)}</script><script>${get('store.js')}</script>`)
  .replace('<script src="app.js?v=6"></script>', () => `<script>${get('app.js')}</script>`);
fs.writeFileSync(process.argv[2], html);

'use strict';
const TYPES = { fiction: 'Fiction', narrative: 'Narrative non-fiction', nonfiction: 'Non-fiction' };
const STATUSES = { want: 'Want to read', reading: 'Reading', read: 'Read', dnf: 'Did not finish', researched: 'Researched' };
const BOXES = { overall: 'Overall reaction', content: 'Content', prose: 'Prose', structure: 'Structure', misc: 'Misc' };
const view = { status: 'all', type: 'all', fame: false, q: '', sort: 'date', desc: true };

const $ = (id) => document.getElementById(id);
// Text only ever goes in as text, never as HTML, so a note can't run code.
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node && k !== 'list') node[k] = v; else node.setAttribute(k, v);
  }
  node.append(...kids.filter((k) => k != null && k !== false));
  return node;
}
const button = (text, onclick, className = '') => el('button', { type: 'button', onclick, className }, text);
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nice = (iso) => new Date(iso + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// dateRead is a date, '' (not known) or 'old' (read before tracking began).
const when = (d) => (d === 'old' ? 'before tracking' : nice(d));
const rank = (d) => (d === 'old' ? '0' : d || '');
const plain = (s) => (s || '').replace(/^(the|an?)\s+/i, '');
const surname = (s) => (s || '').trim().split(/\s+/).pop();
const find = (id) => Store.books().find((b) => b.id === id);

/* ---------- main page ---------- */
function render() {
  const main = $('main');
  $('add').hidden = $('disconnect').hidden = !Store.connected();
  if (Store.isDemo()) $('disconnect').hidden = true;
  if (!Store.connected()) { main.replaceChildren(connectForm()); return; }
  const all = Store.books();
  // A save finishing mustn't throw you out of the search box.
  const typing = document.activeElement?.id === 'search' && !dialog.open;
  const caret = typing && document.activeElement.selectionStart;
  const next = all.filter(isNext).sort(byTitle);
  main.replaceChildren(current(all.filter((b) => b.status === 'reading')), ...(next.length ? [upNext(next)] : []), library(all));
  if (typing) { $('search').focus(); $('search').setSelectionRange(caret, caret); }
}

function current(books) {
  const section = el('section', { className: 'current' }, el('h2', {}, 'Reading now'));
  if (!books.length) section.append(el('p', { className: 'quiet' }, 'Nothing at the moment. Open a book and set it to Reading, or add one.'));
  for (const b of books) {
    section.append(el('article', {},
      el('button', { type: 'button', className: 'title', onclick: () => openBook(b.id) }, b.title),
      el('p', { className: 'quiet' }, b.author),
      el('div', { className: 'actions' },
        button('Add a note', () => openNote(b), 'primary'),
        button('Finished', () => openBook(b.id, 'read')),
        el('button', { type: 'button', title: 'Did not finish', 'aria-label': 'DNF: did not finish', onclick: () => openBook(b.id, 'dnf') }, 'DNF'))));
  }
  return section;
}

// A shortlist within Want to read; a book leaves it when its status changes.
const isNext = (b) => b.status === 'want' && !!b.upNext;
const upNext = (books) => el('section', { className: 'next' }, el('h2', {}, 'Up next'),
  el('ul', {}, ...books.map((b) => el('li', {},
    el('button', { type: 'button', className: 'name', onclick: () => openBook(b.id) }, b.title),
    el('span', { className: 'quiet' }, ' ' + (b.author || ''))))));

// What each column sorts by, and which way round the first click goes.
const COLUMNS = {
  title: { label: 'Title', cmp: (a, b) => byTitle(a, b) },
  author: { label: 'Author', cmp: (a, b) => text(surname(a.author), surname(b.author)) || text(a.author || '', b.author || '') },
  status: { label: 'Status', cmp: (a, b) => order(STATUSES, a.status) - order(STATUSES, b.status) },
  type: { label: 'Type', cmp: (a, b) => order(TYPES, a.type) - order(TYPES, b.type) },
  date: { label: 'Read date', short: 'Read', desc: true, cmp: (a, b) => rank(shownDate(a)).localeCompare(rank(shownDate(b))), blank: (b) => !shownDate(b) },
};
const order = (list, key) => Object.keys(list).indexOf(key);
const shownDate = (b) => (b.status === 'read' || b.status === 'dnf' ? b.dateRead || '' : '');
const text = (a, b) => a.localeCompare(b, 'en-GB', { sensitivity: 'base', numeric: true });
const byTitle = (a, b) => text(plain(a.title), plain(b.title));
function compare(a, b) {
  const col = COLUMNS[view.sort];
  // Books with no date stay at the bottom whichever way round you sort.
  const gap = col.blank ? col.blank(a) - col.blank(b) : 0;
  return gap || col.cmp(a, b) * (view.desc ? -1 : 1) || (b.dateAdded || '').localeCompare(a.dateAdded || '') || byTitle(a, b);
}

// Ignore case and accents, so "carre" finds "Carré".
const fold = (s) => (s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();
function matches(b) {
  const words = fold(view.q).split(/\s+/).filter(Boolean);
  const all = fold([b.title, b.author, b.series, ...Object.values(b.private || {})].join(' '));
  return words.every((w) => all.includes(w));
}

function library(books) {
  const search = el('input', { type: 'search', id: 'search', value: view.q, placeholder: 'Search titles, authors, notes', 'aria-label': 'Search', autocomplete: 'off' });
  const results = el('div');
  search.addEventListener('input', () => { view.q = search.value; draw(); });

  // Redraws only what's under the search box, so typing is never interrupted.
  function draw() {
    const found = books.filter((b) => matches(b) && (!view.fame || b.hallOfFame));
    // Researched books aren't on my list, so "All" leaves them out unless I'm searching.
    const is = (name, b) => (view[name] !== 'all' ? b[name] === view[name]
      : name !== 'status' || b.status !== 'researched' || !!view.q.trim());
    // Each row of filters counts what you'd get by pressing it, given the other row.
    const chips = (name, other, label, options) => {
      const group = el('div', { className: 'chips', role: 'group', 'aria-label': label });
      const words = (key) => (key === 'all' ? both(name === 'type' ? 'All types' : 'All', 'All') : both(options[key], name === 'status' && key === 'reading' ? 'Reading' : SHORT[name][key]));
      for (const key of ['all', ...Object.keys(options)]) {
        const n = found.filter((b) => is(other, b) && (key === 'all' ? name !== 'status' || b.status !== 'researched' || !!view.q.trim() : b[name] === key)).length;
        group.append(el('button', { type: 'button', id: `${name}-${key}`, 'aria-pressed': view[name] === key,
          onclick: () => { view[name] = key; draw(); $(`${name}-${key}`).focus(); } }, ...words(key), ' ', el('span', { className: 'count' }, n)));
      }
      return group;
    };
    const statuses = chips('status', 'type', 'Status', STATUSES);
    statuses.append(el('button', { type: 'button', id: 'fame', 'aria-pressed': view.fame, onclick: () => { view.fame = !view.fame; draw(); $('fame').focus(); } }, ...both('Hall of Fame', '★ Fame')));
    const shown = found.filter((b) => is('status', b) && is('type', b)).sort(compare);
    results.replaceChildren(statuses, chips('type', 'status', 'Type of book', TYPES),
      shown.length ? table(shown, draw) : el('p', { className: 'quiet empty' }, books.length ? 'No books match.' : 'No books yet. Add your first one.'));
  }
  draw();
  return el('section', {}, el('h2', {}, 'My books'), search, results);
}

// Phones get shorter words, so five columns fit.
const SHORT = { status: { want: 'Want', reading: 'Now', read: 'Read', dnf: 'DNF', researched: 'Res.' }, type: { fiction: 'Fic', narrative: 'Narr NF', nonfiction: 'NF' } };
const both = (long, short) => [el('span', { className: 'wide' }, long), el('span', { className: 'narrow' }, short)];

function table(books, draw) {
  const head = el('tr');
  for (const [key, col] of Object.entries(COLUMNS)) {
    const on = view.sort === key;
    const th = el('th', { className: 'c-' + key, scope: 'col' },
      el('button', { type: 'button', id: 'sort-' + key, onclick: () => {
        view.desc = on ? !view.desc : !!col.desc;
        view.sort = key;
        draw();
        $('sort-' + key).focus();
      } }, ...(col.short ? both(col.label, col.short) : [col.label]), el('span', { className: 'arrow', 'aria-hidden': 'true' }, on ? (view.desc ? '▼' : '▲') : '')));
    if (on) th.setAttribute('aria-sort', view.desc ? 'descending' : 'ascending');
    head.append(th);
  }
  const body = el('tbody');
  for (const b of books) body.append(row(b));
  return el('table', {}, el('thead', {}, head), body);
}

function row(b) {
  const d = shownDate(b);
  const date = !d ? ['–'] : d === 'old' ? both('Before tracking', 'Earlier')
    : both(nice(d), new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' }));
  const type = TYPES[b.type];
  // The whole row opens the book; the title is the button for keyboards and screen readers.
  return el('tr', { onclick: () => openBook(b.id) },
    el('td', {}, el('button', { type: 'button', className: 'name' }, b.title),
      b.hallOfFame && el('span', { className: 'fame', title: 'Hall of Fame', 'aria-label': 'Hall of Fame' }, ' ★')),
    el('td', {}, b.author),
    el('td', {}, ...both(STATUSES[b.status], SHORT.status[b.status])),
    el('td', {}, ...(type ? both(type, SHORT.type[b.type]) : ['–'])),
    el('td', {}, ...date));
}

/* ---------- dialogs ---------- */
// Facts and Claude's research: read-only here, and kept apart from my own comments.
function about(b) {
  const r = b.research || {};
  const line = (label, words) => words && el('p', {}, el('strong', {}, label + ': '), words);
  const asked = () => !!find(b.id)?.researchRequested;
  const ask = button('', () => {
    const was = find(b.id)?.researchRequested || '';
    Store.change({ id: b.id, set: { researchRequested: { from: was, to: was ? '' : today() } } });
    label();
  });
  const note = el('p', { className: 'quiet' });
  function label() {
    ask.textContent = asked() ? 'Cancel request' : b.research ? 'Research again' : 'Ask for research';
    note.textContent = asked() ? 'Research requested. It\'s picked up overnight.' : '';
  }
  label();
  return el('section', { className: 'about' },
    line('Series', b.series),
    b.synopsis && el('h3', {}, 'Synopsis'), b.synopsis && el('p', { className: 'synopsis' }, b.synopsis),
    line('Length', b.wordCount && 'about ' + b.wordCount.toLocaleString('en-GB') + ' words'),
    b.research && el('h3', {}, "Claude's research"),
    line('Will you like it?', r.liking && r.liking + (r.why ? '. ' + r.why : '')),
    line('About', r.about), line('Style', r.style), line('Format', r.format),
    b.lessons?.length && el('h3', {}, 'What it can teach'),
    ...(b.lessons || []).map((l) => line(l.goal, l.note)),
    el('div', { className: 'actions' }, ask), note);
}

// The date field plus its "before I started tracking" tick box.
function dateRead(value) {
  const date = el('input', { type: 'date', name: 'dateRead', value: value === 'old' ? '' : value, disabled: value === 'old' });
  const old = el('input', { type: 'checkbox', name: 'old', checked: value === 'old' });
  old.addEventListener('change', () => { date.disabled = old.checked; if (old.checked) date.value = ''; else date.value = today(); });
  const label = el('span', {}, 'Date read');
  const node = el('div', { className: 'pair' }, el('label', { className: 'field' }, label, date),
    el('label', { className: 'chip' }, old, el('span', {}, 'Before I started tracking')));
  return {
    node,
    get: () => (old.checked ? 'old' : date.value),
    // Shown only for finished books; a newly finished one starts at today.
    status(s) {
      node.hidden = s !== 'read' && s !== 'dnf';
      label.textContent = s === 'dnf' ? 'Date stopped' : 'Date read';
      if (!node.hidden && !old.checked && !date.value) date.value = today();
    },
  };
}
const dialog = $('dialog');
let onCancel = null;
function show(form, cancel) {
  onCancel = cancel;
  dialog.replaceChildren(form);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
const close = () => { onCancel = null; dialog.close(); dialog.replaceChildren(); };
dialog.addEventListener('cancel', (e) => { e.preventDefault(); if (onCancel) onCancel(); });

function area(name, value, rows) {
  const t = el('textarea', { name, value: value || '', rows, id: 'f-' + name });
  const fit = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
  t.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return t;
}
const field = (label, control) => el('label', { className: 'field' }, el('span', {}, label), control);
function radios(name, label, options, value) {
  const set = el('fieldset', {}, el('legend', {}, label));
  const row = el('div', { className: 'chips' });
  for (const [v, t] of Object.entries(options)) {
    row.append(el('label', { className: 'chip' }, el('input', { type: 'radio', name, value: v, checked: v === value }), el('span', {}, t)));
  }
  set.append(row);
  return set;
}
const bar = (title, cancel, saveText) => el('div', { className: 'bar' },
  button('Cancel', cancel), el('strong', {}, title), el('button', { type: 'submit', className: 'primary' }, saveText));

function openNote(b) {
  const id = 'note:' + b.id;
  const box = area('note', Store.draft(id), 6);
  box.setAttribute('aria-label', 'Note');
  box.addEventListener('input', () => Store.setDraft(id, box.value));
  // Cancelling keeps the draft, so a half-written note is still there next time.
  const form = el('form', { onsubmit: (e) => {
    e.preventDefault();
    const words = box.value.trim();
    Store.setDraft(id, null);
    close();
    if (words) Store.change({ id: b.id, note: nice(today()) + ': ' + words });
  } }, bar('Add a note', close, 'Save'),
  el('p', { className: 'quiet' }, `${b.title}. Goes into Misc with today's date.`), box);
  show(form, close);
  box.focus();
}

function openAdd() {
  const title = el('input', { name: 'title', required: true, autocomplete: 'off' });
  const author = el('input', { name: 'author', autocomplete: 'off' });
  const twin = el('p', { className: 'warn', hidden: true });
  title.addEventListener('input', () => {
    const t = plain(title.value.trim()).toLowerCase();
    const hit = t && Store.books().find((b) => plain(b.title).toLowerCase() === t);
    twin.hidden = !hit;
    if (hit) twin.textContent = `Already in your list: ${hit.title}, ${hit.author} (${STATUSES[hit.status]}).`;
  });
  const read = dateRead('');
  const cancel = () => { if (!title.value.trim() || confirm('Discard this book?')) close(); };
  const form = el('form', { onsubmit: (e) => {
    e.preventDefault();
    const f = new FormData(form), status = f.get('status');
    if (!title.value.trim()) return;
    const id = crypto.randomUUID();
    const done = status === 'read' || status === 'dnf';
    const book = { id, title: title.value.trim(), author: author.value.trim(), type: f.get('type'), status,
      dateAdded: today(), dateRead: done ? read.get() : '', hallOfFame: false, private: {} };
    close();
    Store.change({ add: book });
    if (done) openBook(id); // straight on to your thoughts
  } }, bar('Add a book', cancel, 'Add'), field('Title', title), twin, field('Author', author),
  radios('status', 'Status', STATUSES, 'want'), read.node, radios('type', 'Type', TYPES, 'fiction'));
  form.addEventListener('change', (e) => { if (e.target.name === 'status') read.status(e.target.value); });
  read.node.hidden = true;
  show(form, cancel);
  title.focus();
}

const TICKS = ['hallOfFame', 'upNext'];
const PATHS = ['title', 'author', 'series', 'type', 'status', 'dateRead', 'hallOfFame', 'upNext', ...Object.keys(BOXES).map((k) => 'private.' + k)];
function openBook(id, newStatus) {
  const b = find(id);
  if (!b) return;
  const draft = Store.draft(id);
  const start = { ...Object.fromEntries(PATHS.map((p) => [p, Store.read(b, p) ?? ''])), ...draft };
  if (newStatus) { start.status = newStatus; start.dateRead = today(); }

  const read = dateRead(start.dateRead);
  const values = () => {
    const f = new FormData(form);
    return Object.fromEntries(PATHS.map((p) => [p, p === 'upNext' ? f.has(p) && f.get('status') === 'want' : p === 'hallOfFame' ? f.has(p) : p === 'dateRead' ? read.get() : (f.get(p) ?? '')]));
  };
  const changed = () => {
    const now = values(), set = {};
    for (const p of PATHS) {
      const from = Store.read(b, p) ?? (TICKS.includes(p) ? false : '');
      if (now[p] !== from) set[p] = { from, to: now[p] };
    }
    return set;
  };
  const leave = () => { Store.setDraft(id, null); close(); };
  const cancel = () => { if (!Object.keys(changed()).length || confirm('Discard your changes to this book?')) leave(); };

  const boxes = Object.entries(BOXES).map(([k, label]) => field(label, area('private.' + k, start['private.' + k], k === 'overall' ? 3 : 2)));
  // Before reading, what the book is comes first; afterwards, what I thought of it.
  const unread = b.status === 'want' || b.status === 'researched';
  const next = el('label', { className: 'chip next-chip' }, el('input', { type: 'checkbox', name: 'upNext', checked: !!start.upNext }), el('span', {}, 'Up next'));
  const form = el('form', { onsubmit: (e) => {
    e.preventDefault();
    const set = changed();
    leave();
    if (Object.keys(set).length) Store.change({ id, set });
  } }, bar(b.title, cancel, 'Save'),
  draft && el('p', { className: 'warn' }, 'Restored changes you hadn\'t saved. Cancel discards them.'),
  radios('status', 'Status', STATUSES, start.status),
  next,
  read.node,
  el('label', { className: 'chip fame-chip' }, el('input', { type: 'checkbox', name: 'hallOfFame', checked: !!start.hallOfFame }), el('span', {}, 'Hall of Fame')),
  ...(unread ? [about(b), ...boxes] : [...boxes, about(b)]),
  el('details', { open: !b.type }, el('summary', {}, 'Book details'),
    field('Title', el('input', { name: 'title', value: start.title, required: true })),
    field('Author', el('input', { name: 'author', value: start.author })),
    field('Series info', el('input', { name: 'series', value: start.series, autocomplete: 'off' })),
    radios('type', 'Type', TYPES, start.type),
    button('Remove this book', () => {
      if (confirm(`Remove "${b.title}" and all your notes on it?`)) { leave(); Store.change({ id, remove: true }); }
    }, 'danger')));

  // Opening a finished book mustn't invent a date; only changing its status does.
  const refresh = () => {
    const s = values().status;
    next.hidden = s !== 'want';
    read.node.hidden = s !== 'read' && s !== 'dnf';
    read.node.querySelector('.field span').textContent = s === 'dnf' ? 'Date stopped' : 'Date read';
  };
  form.addEventListener('change', (e) => { if (e.target.name === 'status') { read.status(e.target.value); next.hidden = e.target.value !== 'want'; } });
  for (const type of ['input', 'change']) form.addEventListener(type, () => Store.setDraft(id, values()));
  show(form, cancel);
  refresh();
  form.querySelector('.bar button').focus();
}

/* ---------- connecting ---------- */
function connectForm() {
  const repo = el('input', { name: 'repo', required: true, placeholder: 'username/repository', autocapitalize: 'off', autocomplete: 'off', spellcheck: false });
  const key = el('input', { name: 'key', type: 'password', required: true, autocomplete: 'off' });
  const problem = el('p', { className: 'warn', role: 'alert', hidden: true });
  return el('form', { className: 'connect', onsubmit: async (e) => {
    e.preventDefault();
    problem.hidden = true;
    try { await Store.connect(repo.value.trim(), key.value.trim()); render(); Store.sync(); }
    catch (err) {
      problem.textContent = err.status ? 'GitHub refused. Check the repository name and that the key covers it.' : err.message;
      problem.hidden = false;
    }
  } }, el('h2', {}, 'Connect to your books'),
  el('p', { className: 'quiet' }, 'The key stays in this browser and is only sent to GitHub.'),
  field('Private repository', repo), field('Key', key), problem,
  el('button', { type: 'submit', className: 'primary' }, 'Connect'));
}

$('add').onclick = openAdd;
$('disconnect').onclick = () => {
  const n = Store.waiting();
  if (confirm(n ? `${n} change(s) haven't reached GitHub and will be lost. Disconnect anyway?` : 'Remove the key and the copy of your books from this device?')) { Store.disconnect(); $('sync').textContent = ''; render(); }
};
Store.onEvent((what, err) => {
  const s = $('sync');
  s.className = what === 'failed' ? 'warn' : '';
  if (what === 'saving') s.textContent = Store.waiting() ? 'Saving…' : 'Checking for updates…';
  if (what === 'failed') {
    const why = [401, 403, 404].includes(err.status) ? 'GitHub refused the key; it may have expired.' : err instanceof TypeError ? 'Can\'t reach GitHub.' : err.message + '.';
    s.textContent = why + (Store.waiting() ? ' Your changes are safe on this device and will be sent later.' : '');
  }
  if (what === 'saved') s.textContent = 'Saved to GitHub';
  if (what !== 'saving') render();
});
addEventListener('online', () => Store.sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) Store.sync(); });
if (window.DEMO) { Store.startDemo(window.DEMO); $('sync').textContent = 'Preview with made-up books. Changes vanish when you close it.'; }
render();
Store.sync();

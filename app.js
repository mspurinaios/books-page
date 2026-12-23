'use strict';
const TYPES = { fiction: 'Fiction', narrative: 'Narrative non-fiction', nonfiction: 'Non-fiction' };
const STATUSES = { want: 'Want to read', reading: 'Reading', read: 'Read', dnf: 'Did not finish' };
const BOXES = { overall: 'Overall reaction', content: 'Content', prose: 'Prose', structure: 'Structure', misc: 'Misc' };
const view = { status: 'all', type: 'all', fame: false, sort: 'date' };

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
  main.replaceChildren(current(all.filter((b) => b.status === 'reading')), library(all.filter((b) => b.status !== 'reading')));
}

function current(books) {
  const section = el('section', { className: 'current' }, el('h2', {}, 'Reading now'));
  if (!books.length) section.append(el('p', { className: 'quiet' }, 'Nothing at the moment. Press Start on a book you want to read, or add one.'));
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

function library(books) {
  const byType = books.filter((b) => (view.type === 'all' || (b.type || '') === view.type) && (!view.fame || b.hallOfFame));
  const chips = el('div', { className: 'chips', role: 'group', 'aria-label': 'Filter' });
  for (const [key, label] of [['all', 'All'], ...Object.entries(STATUSES).filter(([k]) => k !== 'reading')]) {
    const n = key === 'all' ? byType.length : byType.filter((b) => b.status === key).length;
    chips.append(el('button', { type: 'button', 'aria-pressed': view.status === key, onclick: () => { view.status = key; render(); } },
      label + ' ', el('span', {}, n)));
  }
  chips.append(el('button', { type: 'button', 'aria-pressed': view.fame, onclick: () => { view.fame = !view.fame; render(); } }, 'Hall of Fame'));
  const choose = (name, label, options) => {
    const s = el('select', { id: 'pick-' + name, 'aria-label': label, onchange: () => { view[name] = s.value; render(); $('pick-' + name).focus(); } });
    for (const [v, t] of options) s.append(el('option', { value: v, selected: view[name] === v }, t));
    return s;
  };
  const unset = books.some((b) => !b.type) || view.type === '' ? [['', 'Type not set']] : [];
  const tools = el('div', { className: 'tools' },
    choose('type', 'Type of book', [['all', 'All types'], ...Object.entries(TYPES), ...unset]),
    choose('sort', 'Sort by', [['date', 'Date read'], ['title', 'Title A–Z'], ['author', 'Author A–Z']]));

  const shown = byType.filter((b) => view.status === 'all' || b.status === view.status).sort(sorters[view.sort]);
  const list = el('ul', { className: 'list' });
  for (const b of shown) list.append(row(b));
  return el('section', {}, el('h2', {}, 'My books'), chips, tools,
    shown.length ? list : el('p', { className: 'quiet empty' }, books.length ? 'No books match these filters.' : 'No books yet. Add your first one.'));
}

const text = (a, b) => a.localeCompare(b, 'en-GB', { sensitivity: 'base', numeric: true });
const byTitle = (a, b) => text(plain(a.title), plain(b.title));
const sorters = {
  // Dated books, newest first; then ones read before tracking; then the rest. Ties go to the most recently added.
  date: (a, b) => rank(b.dateRead).localeCompare(rank(a.dateRead)) || (b.dateAdded || '').localeCompare(a.dateAdded || '') || byTitle(a, b),
  title: byTitle,
  author: (a, b) => text(surname(a.author), surname(b.author)) || text(a.author || '', b.author || '') || byTitle(a, b),
};

function row(b) {
  const facts = [STATUSES[b.status] + (b.dateRead && b.status !== 'want' ? ' ' + when(b.dateRead) : ''), TYPES[b.type]].filter(Boolean).join(' · ');
  const overall = Store.read(b, 'private.overall');
  return el('li', {},
    el('button', { type: 'button', className: 'row', onclick: () => openBook(b.id) },
      el('span', { className: 'title' }, b.title),
      b.hallOfFame && el('span', { className: 'fame' }, 'Hall of Fame'),
      el('span', { className: 'author' }, b.author),
      overall && el('span', { className: 'reaction' }, overall),
      el('span', { className: 'facts' }, facts)),
    b.status === 'want' && button('Start', () => Store.change({ id: b.id, set: { status: { from: 'want', to: 'reading' } } }), 'start'));
}

/* ---------- dialogs ---------- */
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

const PATHS = ['title', 'author', 'type', 'status', 'dateRead', 'hallOfFame', ...Object.keys(BOXES).map((k) => 'private.' + k)];
function openBook(id, newStatus) {
  const b = find(id);
  if (!b) return;
  const draft = Store.draft(id);
  const start = { ...Object.fromEntries(PATHS.map((p) => [p, Store.read(b, p) ?? ''])), ...draft };
  if (newStatus) { start.status = newStatus; start.dateRead = today(); }

  const read = dateRead(start.dateRead);
  const values = () => {
    const f = new FormData(form);
    return Object.fromEntries(PATHS.map((p) => [p, p === 'hallOfFame' ? f.has(p) : p === 'dateRead' ? read.get() : (f.get(p) ?? '')]));
  };
  const changed = () => {
    const now = values(), set = {};
    for (const p of PATHS) {
      const from = Store.read(b, p) ?? (p === 'hallOfFame' ? false : '');
      if (now[p] !== from) set[p] = { from, to: now[p] };
    }
    return set;
  };
  const leave = () => { Store.setDraft(id, null); close(); };
  const cancel = () => { if (!Object.keys(changed()).length || confirm('Discard your changes to this book?')) leave(); };

  const form = el('form', { onsubmit: (e) => {
    e.preventDefault();
    const set = changed();
    leave();
    if (Object.keys(set).length) Store.change({ id, set });
  } }, bar(b.title, cancel, 'Save'),
  draft && el('p', { className: 'warn' }, 'Restored changes you hadn\'t saved. Cancel discards them.'),
  radios('status', 'Status', STATUSES, start.status),
  read.node,
  el('label', { className: 'chip fame-chip' }, el('input', { type: 'checkbox', name: 'hallOfFame', checked: !!start.hallOfFame }), el('span', {}, 'Hall of Fame')),
  ...Object.entries(BOXES).map(([k, label]) => field(label, area('private.' + k, start['private.' + k], k === 'overall' ? 3 : 2))),
  el('details', { open: !b.type }, el('summary', {}, 'Book details'),
    field('Title', el('input', { name: 'title', value: start.title, required: true })),
    field('Author', el('input', { name: 'author', value: start.author })),
    radios('type', 'Type', TYPES, start.type),
    button('Remove this book', () => {
      if (confirm(`Remove "${b.title}" and all your notes on it?`)) { leave(); Store.change({ id, remove: true }); }
    }, 'danger')));

  // Opening a finished book mustn't invent a date; only changing its status does.
  const refresh = () => {
    const s = values().status;
    read.node.hidden = s !== 'read' && s !== 'dnf';
    read.node.querySelector('.field span').textContent = s === 'dnf' ? 'Date stopped' : 'Date read';
  };
  form.addEventListener('change', (e) => { if (e.target.name === 'status') read.status(e.target.value); });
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

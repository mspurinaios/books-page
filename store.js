'use strict';
// All loading and saving lives here. Swap this file to move away from GitHub.
//
// Books are one file, books.json. Each change is kept on this device as a small
// "patch" until GitHub accepts it, so nothing is lost offline, and patches are
// re-applied to the newest copy if someone else saved in between.
const Store = (() => {
  const FILE = 'books.json';
  const mem = {};
  const local = {
    get(k) { try { return JSON.parse(localStorage.getItem('books.' + k)); } catch { return mem[k] ?? null; } },
    set(k, v) { mem[k] = v; try { localStorage.setItem('books.' + k, JSON.stringify(v)); } catch { /* memory only */ } },
    del(k) { delete mem[k]; try { localStorage.removeItem('books.' + k); } catch { /* memory only */ } },
  };
  let demo = null, running = null, again = false, listener = () => {};

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const read = (book, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), book);
  const write = (book, path, value) => {
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((o, k) => (o[k] ??= {}), book)[last] = value;
  };
  const same = (a, b) => (a || '') === (b || '');

  function apply(doc, patches) {
    const out = clone(doc);
    for (const p of patches) {
      if (p.add) { if (!out.books.some((b) => b.id === p.add.id)) out.books.push(clone(p.add)); continue; }
      const i = out.books.findIndex((b) => b.id === p.id);
      if (i < 0) continue;
      if (p.remove) { out.books.splice(i, 1); continue; }
      const book = out.books[i];
      if (p.note) {
        const old = read(book, 'private.misc');
        write(book, 'private.misc', old ? old.trimEnd() + '\n\n' + p.note : p.note);
      }
      for (const [path, { from, to }] of Object.entries(p.set || {})) {
        const now = read(book, path);
        // Same box changed in two places: keep both rather than lose either.
        const clash = path.startsWith('private.') && now && to && !same(now, from) && !same(now, to);
        write(book, path, clash ? now + '\n\n[Also written elsewhere]\n' + to : to);
      }
    }
    return out;
  }

  const base = () => demo || local.get('base') || { books: [] };
  const pending = () => local.get('pending') || [];
  const books = () => apply(base(), pending()).books;

  async function call(path, options = {}) {
    const { key } = local.get('login');
    const res = await fetch('https://api.github.com/repos/' + path, {
      cache: 'no-store', ...options,
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + key },
    });
    if (res.ok) return res.json();
    const err = new Error('GitHub said ' + res.status);
    err.status = res.status;
    throw err;
  }
  const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  const encode = (text) => {
    let s = '';
    for (const byte of new TextEncoder().encode(text)) s += String.fromCharCode(byte);
    return btoa(s);
  };

  async function fetchDoc(repo) {
    let file;
    try { file = await call(`${repo}/contents/${FILE}`); }
    catch (e) {
      if (e.status !== 404) throw e;
      await call(repo); // a real "no file yet" still lets us see the repository
      if (local.get('base')?.books.length) throw new Error('books.json is missing from GitHub');
      return { doc: { books: [] } };
    }
    if (file.encoding !== 'base64') file.content = (await call(`${repo}/git/blobs/${file.sha}`)).content; // over 1 MB
    const doc = JSON.parse(decode(file.content));
    if (!Array.isArray(doc.books)) throw new Error('books.json is not in the expected form');
    return { doc, sha: file.sha };
  }

  async function syncOnce() {
    const { repo } = local.get('login');
    for (let attempt = 0; ; attempt++) {
      const { doc, sha } = await fetchDoc(repo);
      const sending = pending();
      if (!sending.length) { local.set('base', doc); return; }
      const next = apply(doc, sending);
      try {
        await call(`${repo}/contents/${FILE}`, {
          method: 'PUT',
          body: JSON.stringify({ message: 'Update books from the page', content: encode(JSON.stringify(next, null, 2) + '\n'), sha }),
        });
      } catch (e) {
        if ((e.status === 409 || e.status === 422) && attempt < 4) continue; // someone saved first
        throw e;
      }
      local.set('base', next);
      const done = new Set(sending.map((p) => p.key));
      local.set('pending', pending().filter((p) => !done.has(p.key)));
      return;
    }
  }

  function sync() {
    if (demo || !local.get('login')) return Promise.resolve();
    if (running) { again = true; return running; }
    listener('saving');
    running = (async () => {
      try {
        do { again = false; await syncOnce(); } while (again);
        listener('saved');
      } catch (e) { listener('failed', e); }
      finally { running = null; }
    })();
    return running;
  }

  function change(patch) {
    if (demo) demo = apply(demo, [patch]);
    else local.set('pending', [...pending(), { ...patch, key: crypto.randomUUID() }]);
    listener('changed');
    return sync();
  }

  return {
    books, change, sync, read,
    waiting: () => pending().length,
    connected: () => !!demo || !!local.get('login'),
    isDemo: () => !!demo,
    startDemo(doc) { demo = doc; },
    onEvent(fn) { listener = fn; },
    async connect(repo, key) {
      local.set('login', { repo, key });
      try {
        const info = await call(repo);
        if (!info.private) throw new Error('That repository is public. Your books need a private one.');
      } catch (e) { local.del('login'); throw e; }
    },
    disconnect() { ['login', 'base', 'pending', 'drafts'].forEach(local.del); },
    draft: (id) => (local.get('drafts') || {})[id],
    setDraft(id, value) {
      const all = local.get('drafts') || {};
      if (value) all[id] = value; else delete all[id];
      local.set('drafts', all);
    },
  };
})();

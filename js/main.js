/* Flash Hindi
 * - Deck comes from data/cards.json (edit that file any time).
 * - Words added in the app are kept in localStorage until written to cards.json.
 * - "Known" cards, the shuffle order and preferences are kept in localStorage.
 */

const DATA_URL = 'data/cards.json';
const STORE = {
   known: 'hindi.known',
   local: 'hindi.localCards',
   order: 'hindi.order',
   front: 'hindi.frontSide',
   category: 'hindi.category',
   level: 'hindi.level',
   removed: 'hindi.removed',
   restored: 'hindi.restored',
   edits: 'hindi.edits',
};

let fileCards = [];               // from cards.json
let localCards = load(STORE.local, []);   // added in the app, not yet in cards.json
let known = new Set(load(STORE.known, []));
let order = load(STORE.order, null);      // array of ids, or null = file order
let frontSide = load(STORE.front, 'english');
let category = load(STORE.category, '');
let level = load(STORE.level, 500);       // "most common N" words; 0 = all
let removed = new Set(load(STORE.removed, []));   // cards taken out of the deck in the app
let restored = new Set(load(STORE.restored, [])); // cards marked "hidden" in cards.json that were brought back in the app
let edits = load(STORE.edits, {});       // changes made with the pencil button: { original id in cards.json: edited card }
let fileHandle = null;            // File System Access handle for cards.json (Chrome/Edge)

// ---------- storage helpers ----------

function load(key, fallback) {
   try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
   } catch (e) {
      return fallback;
   }
}

function save(key, value) {
   try {
      localStorage.setItem(key, JSON.stringify(value));
   } catch (e) { /* storage unavailable: app still works for this visit */ }
}

// ---------- data ----------

// A card is identified by category + Hindi, so the letter न and the word न ("not") can both exist
const idOf = card => `${(card.category || '').trim()}|${card.hindi.trim()}`;

// Earlier versions stored ids as the Hindi text alone; convert any saved ones
function migrateLegacyIds() {
   const legacy = [...known].filter(id => !id.includes('|'));
   if (legacy.length) {
      const byHindi = new Map();
      allCards().forEach(c => byHindi.set(c.hindi.trim(), idOf(c)));
      legacy.forEach(h => {
         known.delete(h);
         if (byHindi.has(h)) known.add(byHindi.get(h));
      });
      save(STORE.known, [...known]);
   }
   if (order && order.some(id => !id.includes('|'))) {
      order = null;
      save(STORE.order, null);
   }
}

// cards.json with any edits made in the app laid on top
function editedFileCards() {
   if (Object.keys(edits).length === 0) return fileCards;
   return fileCards.map(c => edits[idOf(c)] || c);
}

function allCards() {
   const seen = new Set();
   return [...editedFileCards(), ...localCards].filter(c => {
      const id = idOf(c);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
   });
}

async function fetchFileCards() {
   const res = await fetch(DATA_URL, { cache: 'no-store' });
   if (!res.ok) throw new Error(`Could not load ${DATA_URL} (HTTP ${res.status})`);
   const data = await res.json();
   if (!Array.isArray(data)) throw new Error(`${DATA_URL} must contain a JSON array`);
   return data.filter(c => c && c.hindi && c.english);
}

async function loadDeck() {
   const errorEl = document.getElementById('load-error');
   try {
      fileCards = await fetchFileCards();
      errorEl.classList.add('d-none');
   } catch (err) {
      console.error(err);
      fileCards = [];
      errorEl.textContent = `${err.message}. Open this page through MAMP (http://localhost/...) rather than as a file.`;
      errorEl.classList.remove('d-none');
   }
   // Drop local cards that have since been added to cards.json
   const inFile = new Set(fileCards.map(idOf));
   localCards = localCards.filter(c => !inFile.has(idOf(c)));
   save(STORE.local, localCards);
   // Drop edits that are now in cards.json (or whose card no longer exists there)
   const fileById = new Map(fileCards.map(c => [idOf(c), c]));
   for (const [id, card] of Object.entries(edits)) {
      const original = fileById.get(id);
      if (!original || sameCard(original, card)) delete edits[id];
   }
   save(STORE.edits, edits);
   migrateLegacyIds();

   populateCategories();
   renderDeck();
   renderPending();
   renderRemoved();
}

// The set being studied: the chosen category, then its N most common cards.
// "Most common 100" + verbs = the 100 most common verbs, so the count always matches what's shown.
// Cards without a rank (letters, starter phrases, words you add) come after ranked ones,
// so they appear when a category has fewer than N ranked cards (e.g. devanagari, phrases).
// A removed card never shows. Removal comes from the app (localStorage) or "hidden": true in cards.json.
function isRemoved(c) {
   const id = idOf(c);
   return removed.has(id) || (c.hidden === true && !restored.has(id));
}

function scopedCards() {
   const cards = allCards().filter(c => !isRemoved(c) && (!category || (c.category || '') === category));
   if (!level || cards.length <= level) return cards;
   const keep = new Set(
      cards.map((c, i) => [c, i])
         .sort((a, b) => ((a[0].rank ?? Infinity) - (b[0].rank ?? Infinity)) || (a[1] - b[1]))
         .slice(0, level)
         .map(([c]) => c));
   return cards.filter(c => keep.has(c)); // keep file order
}

// Cards to study right now, in display order
function currentDeck() {
   const cards = scopedCards().filter(c => !known.has(idOf(c)));
   if (order) {
      const pos = new Map(order.map((id, i) => [id, i]));
      cards.sort((a, b) => (pos.get(idOf(a)) ?? Infinity) - (pos.get(idOf(b)) ?? Infinity));
   }
   return cards;
}

// ---------- rendering ----------

const esc = s => String(s ?? '').replace(/[&<>"']/g, ch =>
   ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// Shrink the text as it gets longer so it fits on the card
function sizeClass(text, longAt) {
   const n = text.length;
   if (n > 90) return ' is-xxlong';
   if (n > 36) return ' is-xlong';
   if (n > longAt) return ' is-long';
   return '';
}

function faceHindi(card) {
   return `
      <div class="term-main${sizeClass(card.hindi, 10)}" lang="hi">${esc(card.hindi)}</div>`;
}

// English text is one size on every card; only the handful of very long definitions step down so they still fit
function faceEnglish(card) {
   const size = card.english.length > 130 ? 'is-xlong' : 'is-english';
   return `
      <div class="term-main ${size}">${esc(card.english)}</div>`;
}

function cardHTML(card) {
   const hindiFirst = frontSide === 'hindi';
   const front = hindiFirst ? faceHindi(card) : faceEnglish(card);
   const answer = hindiFirst ? faceEnglish(card) : faceHindi(card);
   const translit = card.transliteration
      ? `<div class="term-translit mt-1">${esc(card.transliteration)}</div>` : '';
   const notes = card.notes ? `<div class="term-notes mt-2">${esc(card.notes)}</div>` : '';
   const literal = card.literal
      ? `<div class="term-literal mt-2"><span class="text-uppercase small me-1">Literally:</span>“${esc(card.literal)}”</div>` : '';
   const hasBreakdown = Array.isArray(card.breakdown) && card.breakdown.length > 0;
   // One chip per word: Hindi on top, transliteration, then its meaning
   const breakdown = hasBreakdown ? `
      <div class="breakdown mt-2">
         ${card.breakdown.map(w => `
            <div class="word-chip">
               <div class="chip-hindi" lang="hi">${esc(w.hindi)}</div>
               <div class="chip-translit">${esc(w.transliteration)}</div>
               <div class="chip-english">${esc(w.english)}</div>
            </div>`).join('')}
      </div>` : '';
   const cat = card.category ? esc(card.category) : '&nbsp;';
   // Back of the card only: faded red trash (bottom left) removes the card, faded blue pencil (bottom right) edits it
   const cornerBtns = `
                  <button type="button" class="btn btn-corner btn-remove-card" aria-label="Remove this card from the deck" title="Remove from deck">
                     <i class="bi bi-trash3"></i>
                  </button>
                  <button type="button" class="btn btn-corner btn-edit-card" aria-label="Edit this card" title="Edit card">
                     <i class="bi bi-pencil"></i>
                  </button>`;

   return `
   <div class="col-12 col-sm-6 col-lg-4 col-xl-3">
      <div class="flashcard-wrapper${hasBreakdown ? ' has-breakdown' : ''}" tabindex="0" role="button" aria-label="Flashcard: ${esc(hindiFirst ? card.hindi : card.english)}. Press to flip."
           data-id="${esc(idOf(card))}">
         <div class="flashcard">
            <div class="card card-front">
               <div class="card-header text-center">${cat}</div>
               <div class="card-body">
                  ${front}
               </div>
            </div>
            <div class="card card-back">
               <div class="card-body">
                  ${answer}
                  ${translit}
                  ${literal}
                  ${breakdown}
                  ${notes}
                  <button type="button" class="btn btn-success btn-known mt-3" aria-label="I know this — remove card">
                     <i class="bi bi-check-lg"></i>
                  </button>
               </div>${cornerBtns}
            </div>
         </div>
      </div>
   </div>`;
}

// Cards are drawn in batches: the deck can hold thousands, far too many for the page at once.
// The page always shows the first N cards of currentDeck(), in order.
const BATCH = 48;

function renderDeck() {
   document.getElementById('flashcard-container').innerHTML = '';
   appendCards(BATCH);
   updateCounter();
}

function appendCards(count) {
   const container = document.getElementById('flashcard-container');
   const deck = currentDeck();
   const start = container.children.length;
   const next = deck.slice(start, start + count);
   if (next.length) container.insertAdjacentHTML('beforeend', next.map(cardHTML).join(''));
   const remaining = deck.length - (start + next.length);
   const moreBtn = document.getElementById('btn-more');
   moreBtn.classList.toggle('d-none', remaining <= 0);
   moreBtn.innerHTML = `<i class="bi bi-chevron-down me-2"></i>Show more cards (${remaining.toLocaleString()} more)`;
}

document.getElementById('btn-more').addEventListener('click', () => appendCards(BATCH));

// Load the next batch automatically when the button scrolls into view
new IntersectionObserver(entries => {
   if (entries.some(e => e.isIntersecting)) appendCards(BATCH);
}, { rootMargin: '400px' }).observe(document.getElementById('btn-more'));

function updateCounter() {
   const scoped = scopedCards();
   const total = scoped.length;
   const knownCount = scoped.filter(c => known.has(idOf(c))).length;
   const remaining = total - knownCount;

   // When a category is selected, say so next to the count, with a button to clear it
   const catBadge = category
      ? `<span class="category-badge ms-4 p-2"><i class="bi bi-filter me-1"></i>${esc(category)}<button type="button" class="btn-clear-category ms-4" data-clear-category aria-label="Show all categories"><i class="bi bi-x-lg"></i></button></span>`
      : '';

   document.getElementById('card-counter').innerHTML = total
      ? `${remaining} of ${total} cards left <span class="fw-normal ms-2">· <i class="bi bi-check-circle-fill text-success"></i> ${knownCount} known</span>${catBadge}`
      : (category ? `No cards${catBadge}` : '');
   document.getElementById('filter-category').classList.toggle('is-filtered', !!category);
   document.getElementById('all-done').classList.toggle('d-none', !(total > 0 && remaining === 0));
}

document.getElementById('card-counter').addEventListener('click', e => {
   if (!e.target.closest('[data-clear-category]')) return;
   const select = document.getElementById('filter-category');
   select.value = '';
   select.dispatchEvent(new Event('change'));
});

function populateCategories() {
   const cats = [...new Set(allCards().map(c => c.category).filter(Boolean))];
   const select = document.getElementById('filter-category');
   if (category && !cats.includes(category)) category = '';
   select.innerHTML = '<option value="">All categories</option>' +
      cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
   select.value = category;
   document.getElementById('category-list').innerHTML =
      cats.map(c => `<option value="${esc(c)}">`).join('');
}

// ---------- card interactions ----------

const container = document.getElementById('flashcard-container');

container.addEventListener('click', e => {
   const wrapper = e.target.closest('.flashcard-wrapper');
   if (!wrapper) return;
   if (e.target.closest('.btn-remove-card')) {
      askToRemove(wrapper);
   } else if (e.target.closest('.btn-edit-card')) {
      openEditor(wrapper);
   } else if (e.target.closest('.btn-known')) {
      markKnown(wrapper);
   } else {
      wrapper.querySelector('.flashcard').classList.toggle('is-flipped');
   }
});

container.addEventListener('keydown', e => {
   const wrapper = e.target.closest('.flashcard-wrapper');
   if (!wrapper || e.target !== wrapper) return;
   if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      wrapper.querySelector('.flashcard').classList.toggle('is-flipped');
   }
});

function markKnown(wrapper) {
   known.add(wrapper.dataset.id);
   save(STORE.known, [...known]);
   wrapper.classList.add('is-leaving');
   setTimeout(() => {
      wrapper.parentElement.remove();
      appendCards(1); // pull in the next card so the page stays full
      updateCounter();
   }, 400);
}

// ---------- removing cards from the deck ----------

const removeModalEl = document.getElementById('remove-modal');
const removeModal = new bootstrap.Modal(removeModalEl);
let pendingRemoval = null; // the card wrapper waiting for confirmation

function askToRemove(wrapper) {
   const card = allCards().find(c => idOf(c) === wrapper.dataset.id);
   if (!card) return;
   pendingRemoval = wrapper;
   document.getElementById('remove-modal-hindi').textContent = card.hindi;
   document.getElementById('remove-modal-english').textContent = card.english;
   removeModal.show();
}

document.getElementById('btn-confirm-remove').addEventListener('click', () => {
   const wrapper = pendingRemoval;
   pendingRemoval = null;
   removeModal.hide();
   if (!wrapper) return;
   setRemoved(wrapper.dataset.id, true);
   wrapper.classList.add('is-leaving');
   setTimeout(() => {
      // Redraw the same number of cards: removing a card can pull a new one into a "most common" set
      const shown = document.getElementById('flashcard-container').children.length;
      document.getElementById('flashcard-container').innerHTML = '';
      appendCards(Math.max(shown, BATCH));
      updateCounter();
   }, 400);
});

removeModalEl.addEventListener('hidden.bs.modal', () => { pendingRemoval = null; });

// ---------- editing a card (pencil button) ----------

const editModalEl = document.getElementById('edit-modal');
const editModal = new bootstrap.Modal(editModalEl);
const editForm = document.getElementById('edit-form');
const editError = document.getElementById('edit-error');
const TEXT_FIELDS = ['hindi', 'transliteration', 'english', 'category', 'notes', 'literal'];
let editing = null; // { card, wrapper }

// Compare two cards regardless of key order
function sameCard(a, b) {
   const norm = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
   return norm(a) === norm(b);
}

// Where a card lives: added in the app (localCards) or in cards.json (keyed by its id in the file)
function originOf(card) {
   const localIndex = localCards.indexOf(card);
   if (localIndex !== -1) return { local: true, index: localIndex };
   const editedKey = Object.keys(edits).find(k => edits[k] === card);
   return { local: false, fileId: editedKey || idOf(card) };
}

function openEditor(wrapper) {
   const card = allCards().find(c => idOf(c) === wrapper.dataset.id);
   if (!card) return;
   editing = { card, wrapper };
   TEXT_FIELDS.forEach(f => { document.getElementById(`edit-${f}`).value = card[f] ?? ''; });
   document.getElementById('edit-breakdown').value = card.breakdown ? JSON.stringify(card.breakdown, null, 2) : '';
   document.getElementById('edit-rank').textContent = card.rank ? `#${card.rank.toLocaleString()}` : 'not ranked';
   document.getElementById('edit-json').textContent = JSON.stringify(card, null, 2);
   const origin = originOf(card);
   const isEdited = !origin.local && edits[origin.fileId];
   document.getElementById('edit-status').innerHTML = origin.local
      ? '<span class="badge text-bg-success">added in this browser</span>'
      : isEdited ? '<span class="badge text-bg-primary">edited — not yet written to cards.json</span>'
         : '<span class="badge text-bg-light border">from cards.json</span>';
   document.getElementById('btn-edit-undo').classList.toggle('d-none', !isEdited);
   editError.classList.add('d-none');
   editForm.classList.remove('was-validated');
   editModal.show();
}

function migrateId(oldId, newId) {
   if (oldId === newId) return;
   for (const [set, key] of [[known, STORE.known], [removed, STORE.removed], [restored, STORE.restored]]) {
      if (set.delete(oldId)) { set.add(newId); save(key, [...set]); }
   }
   if (order) { order = order.map(id => (id === oldId ? newId : id)); save(STORE.order, order); }
}

// Swap the card on the page for its updated version, still showing the back
function redrawCard(wrapper, card) {
   const col = wrapper.parentElement;
   col.insertAdjacentHTML('afterend', cardHTML(card));
   const fresh = col.nextElementSibling;
   col.remove();
   fresh.querySelector('.flashcard').classList.add('is-flipped');
}

function showEditError(msg) {
   editError.textContent = msg;
   editError.classList.remove('d-none');
}

editForm.addEventListener('submit', e => {
   e.preventDefault();
   if (!editing) return;
   const { card, wrapper } = editing;
   editForm.classList.add('was-validated');
   const updated = { ...card };
   for (const f of TEXT_FIELDS) {
      const v = document.getElementById(`edit-${f}`).value.trim();
      if (v) updated[f] = v; else delete updated[f];
   }
   if (!updated.hindi || !updated.english) return showEditError('Hindi and English are required.');

   const breakdownText = document.getElementById('edit-breakdown').value.trim();
   if (breakdownText) {
      try {
         const parsed = JSON.parse(breakdownText);
         if (!Array.isArray(parsed)) throw new Error('it must be a list [ ... ]');
         updated.breakdown = parsed;
      } catch (err) {
         return showEditError(`Word-by-word breakdown isn't valid JSON: ${err.message}`);
      }
   } else {
      delete updated.breakdown;
   }

   const oldId = idOf(card), newId = idOf(updated);
   if (newId !== oldId && allCards().some(c => idOf(c) === newId)) {
      return showEditError(`There's already a card for ${updated.hindi} in “${updated.category || 'no category'}”.`);
   }

   const origin = originOf(card);
   if (origin.local) {
      localCards[origin.index] = updated;
      save(STORE.local, localCards);
   } else {
      const original = fileCards.find(c => idOf(c) === origin.fileId);
      if (original && sameCard(original, updated)) delete edits[origin.fileId];
      else edits[origin.fileId] = updated;
      save(STORE.edits, edits);
   }
   migrateId(oldId, newId);

   editing = null;
   editModal.hide();
   populateCategories();
   if (document.body.contains(wrapper)) redrawCard(wrapper, updated);
   updateCounter();
   renderPending();
});

// Throw away this card's changes and go back to what's in cards.json
document.getElementById('btn-edit-undo').addEventListener('click', () => {
   if (!editing) return;
   const { card, wrapper } = editing;
   const origin = originOf(card);
   if (origin.local || !edits[origin.fileId]) return;
   delete edits[origin.fileId];
   save(STORE.edits, edits);
   const original = fileCards.find(c => idOf(c) === origin.fileId);
   migrateId(idOf(card), origin.fileId);
   editing = null;
   editModal.hide();
   populateCategories();
   if (original && document.body.contains(wrapper)) redrawCard(wrapper, original);
   updateCounter();
   renderPending();
});

editModalEl.addEventListener('hidden.bs.modal', () => { editing = null; });

function setRemoved(id, isOut) {
   if (isOut) {
      removed.add(id);
      restored.delete(id);
   } else {
      removed.delete(id);
      const card = allCards().find(c => idOf(c) === id);
      if (card && card.hidden === true) restored.add(id); // overrides "hidden": true in cards.json
   }
   save(STORE.removed, [...removed]);
   save(STORE.restored, [...restored]);
   renderRemoved();
}

// List of removed cards on the Add Words page, each with a Restore button
function renderRemoved() {
   const list = document.getElementById('removed-list');
   const cards = allCards().filter(isRemoved);
   document.getElementById('removed-count').textContent = cards.length.toLocaleString();
   document.getElementById('btn-restore-all').classList.toggle('d-none', cards.length === 0);
   list.innerHTML = cards.length === 0
      ? '<li class="list-group-item text-muted">No cards removed.</li>'
      : cards.map(c => `
         <li class="list-group-item d-flex justify-content-between align-items-center">
            <span><span lang="hi" class="fs-5 me-2">${esc(c.hindi)}</span><span class="text-muted">${esc(c.english)}</span></span>
            <button class="btn btn-sm btn-outline-primary text-nowrap" data-restore="${esc(idOf(c))}"><i class="bi bi-arrow-counterclockwise me-1"></i>Restore</button>
         </li>`).join('');
}

document.getElementById('removed-list').addEventListener('click', e => {
   const btn = e.target.closest('[data-restore]');
   if (!btn) return;
   setRemoved(btn.dataset.restore, false);
   renderDeck();
});

document.getElementById('btn-restore-all').addEventListener('click', () => {
   if (!confirm('Put every removed card back in the deck?')) return;
   allCards().filter(c => c.hidden === true).forEach(c => restored.add(idOf(c)));
   removed.clear();
   save(STORE.removed, []);
   save(STORE.restored, [...restored]);
   renderRemoved();
   renderDeck();
});

// ---------- controls ----------

// Shuffle is a toggle: on = random order (solid button), off = original order and a fresh read of cards.json
const shuffleBtn = document.getElementById('btn-shuffle');

function showShuffleState() {
   const on = !!order;
   shuffleBtn.classList.toggle('btn-primary', on);
   shuffleBtn.classList.toggle('btn-outline-primary', !on);
   shuffleBtn.setAttribute('aria-pressed', String(on));
}

shuffleBtn.addEventListener('click', async () => {
   if (order) {
      // Turn off: back to file order, re-read cards.json (picks up words you added)
      order = null;
      save(STORE.order, null);
      showShuffleState();
      await loadDeck();
      return;
   }
   const ids = allCards().map(idOf);
   for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
   }
   order = ids;
   save(STORE.order, order);
   showShuffleState();
   renderDeck();
});
showShuffleState();

function resetKnown() {
   known.clear();
   save(STORE.known, []);
   renderDeck();
}
document.getElementById('btn-reset-known').addEventListener('click', () => {
   if (known.size === 0) return;
   if (confirm(`Bring back all ${known.size} card(s) you marked as known?`)) resetKnown();
});
document.getElementById('btn-reset-known-2').addEventListener('click', resetKnown);

document.getElementById('filter-category').addEventListener('change', e => {
   category = e.target.value;
   save(STORE.category, category);
   renderDeck();
});

const levelSelect = document.getElementById('filter-level');
levelSelect.value = String(level);
if (levelSelect.selectedIndex < 0) { level = 500; levelSelect.value = '500'; }
levelSelect.addEventListener('change', e => {
   level = Number(e.target.value);
   save(STORE.level, level);
   renderDeck();
});

document.querySelectorAll('input[name="front-side"]').forEach(radio => {
   radio.checked = radio.value === frontSide;
   radio.addEventListener('change', e => {
      frontSide = e.target.value;
      save(STORE.front, frontSide);
      renderDeck();
      jumpToCards();
   });
});

// ---------- sticky filter bar + back-to-top ----------

const controls = document.getElementById('controls');
const topBtn = document.getElementById('btn-top');

function onScroll() {
   const stuck = controls.offsetParent !== null && controls.getBoundingClientRect().top <= 0.5 && window.scrollY > 0;
   controls.classList.toggle('is-stuck', stuck);
   topBtn.classList.toggle('is-visible', window.scrollY > 400);
}
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll);

// "instant" overrides Bootstrap's smooth scrolling, so this is a jump, not an animation
topBtn.addEventListener('click', () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));

// After changing a filter while scrolled down, show the new set from its first card
function jumpToCards() {
   if (!controls.classList.contains('is-stuck')) return;
   const cardsTop = document.getElementById('flashcard-container').getBoundingClientRect().top + window.scrollY;
   window.scrollTo({ top: cardsTop - controls.offsetHeight - 16, behavior: 'instant' });
}
['filter-category', 'filter-level'].forEach(id =>
   document.getElementById(id).addEventListener('change', jumpToCards));

// ---------- views (Study / Add) ----------

function showView() {
   const view = location.hash === '#add' ? 'add' : 'study';
   document.querySelectorAll('.app-view').forEach(el =>
      el.classList.toggle('d-none', el.id !== `view-${view}`));
   document.querySelectorAll('[data-view]').forEach(a =>
      a.classList.toggle('active', a.dataset.view === view));
   // Collapse the mobile menu after choosing
   const nav = document.getElementById('main-nav');
   if (nav.classList.contains('show')) bootstrap.Collapse.getOrCreateInstance(nav).hide();
}
window.addEventListener('hashchange', showView);

// ---------- add words ----------

const form = document.getElementById('add-form');
const addStatus = document.getElementById('add-status');

form.addEventListener('submit', e => {
   e.preventDefault();
   const val = id => document.getElementById(id).value.trim();
   const card = { hindi: val('in-hindi'), transliteration: val('in-translit'), english: val('in-english'), category: val('in-category') };
   const notes = val('in-notes');
   if (notes) card.notes = notes;
   Object.keys(card).forEach(k => card[k] === '' && delete card[k]);

   form.classList.add('was-validated');
   if (!card.hindi || !card.english) return;

   if (allCards().some(c => idOf(c) === idOf(card))) {
      addStatus.innerHTML = `<div class="alert alert-warning mb-0"><span lang="hi">${esc(card.hindi)}</span> is already in the deck${card.category ? ` under “${esc(card.category)}”` : ''}.</div>`;
      return;
   }

   localCards.push(card);
   save(STORE.local, localCards);
   form.reset();
   form.classList.remove('was-validated');
   document.getElementById('in-hindi').focus();
   addStatus.innerHTML = `<div class="alert alert-success mb-0"><i class="bi bi-check-circle me-2"></i>Added <span lang="hi">${esc(card.hindi)}</span> — ${esc(card.english)}.</div>`;

   populateCategories();
   renderDeck();
   renderPending();
});

function renderPending() {
   const list = document.getElementById('pending-list');
   const editedIds = Object.keys(edits);
   if (localCards.length === 0 && editedIds.length === 0) {
      list.innerHTML = '<li class="list-group-item text-muted">Nothing waiting — everything is in cards.json.</li>';
      return;
   }
   const added = localCards.map((c, i) => `
         <li class="list-group-item d-flex justify-content-between align-items-center">
            <span><span class="badge text-bg-success me-2">new</span><span lang="hi" class="fs-5 me-2">${esc(c.hindi)}</span><span class="text-muted">${esc(c.english)}</span></span>
            <button class="btn btn-sm btn-outline-danger" data-remove="${i}" aria-label="Remove ${esc(c.hindi)}"><i class="bi bi-trash"></i></button>
         </li>`);
   const changed = editedIds.map(id => {
      const c = edits[id];
      return `
         <li class="list-group-item d-flex justify-content-between align-items-center">
            <span><span class="badge text-bg-primary me-2">edited</span><span lang="hi" class="fs-5 me-2">${esc(c.hindi)}</span><span class="text-muted">${esc(c.english)}</span></span>
            <button class="btn btn-sm btn-outline-secondary text-nowrap" data-revert="${esc(id)}" title="Undo my changes to this card"><i class="bi bi-arrow-counterclockwise me-1"></i>Undo</button>
         </li>`;
   });
   list.innerHTML = [...added, ...changed].join('');
}

document.getElementById('pending-list').addEventListener('click', e => {
   const revert = e.target.closest('[data-revert]');
   if (revert) {
      const id = revert.dataset.revert;
      if (edits[id]) migrateId(idOf(edits[id]), id);
      delete edits[id];
      save(STORE.edits, edits);
      populateCategories();
      renderDeck();
      renderPending();
      return;
   }
   const btn = e.target.closest('[data-remove]');
   if (!btn) return;
   localCards.splice(Number(btn.dataset.remove), 1);
   save(STORE.local, localCards);
   populateCategories();
   renderDeck();
   renderPending();
});

// The file to save: cards.json with your edits, plus words added here, with "hidden": true on every removed card
function mergeForFile(existing) {
   const ids = new Set(existing.map(idOf));
   const withEdits = existing.map(c => edits[idOf(c)] || c);
   return [...withEdits, ...localCards.filter(c => !ids.has(idOf(c)))].map(c => {
      const copy = { ...c };
      if (isRemoved(c)) copy.hidden = true; else delete copy.hidden;
      return copy;
   });
}

function toJSON(cards) {
   return '[\n' + cards.map(c => '   ' + JSON.stringify(c)).join(',\n') + '\n]\n';
}

// Chrome / Edge on desktop: write straight into data/cards.json on disk
const canWriteFiles = 'showOpenFilePicker' in window;
const writeHelp = document.getElementById('write-help');

if (canWriteFiles) {
   document.getElementById('btn-write-file').classList.remove('d-none');
   writeHelp.innerHTML = 'Click <strong>Write to cards.json</strong> and choose the file at ' +
      '<code>flash-hindi/data/cards.json</code>. The browser will ask once per visit for permission to save.';
} else {
   writeHelp.innerHTML = 'This browser can\'t save files directly (that needs Chrome or Edge on a computer). ' +
      'Use <strong>Download cards.json</strong> and replace <code>flash-hindi/data/cards.json</code> with the downloaded file.';
}

document.getElementById('btn-write-file').addEventListener('click', async () => {
   try {
      if (!fileHandle) {
         [fileHandle] = await window.showOpenFilePicker({
            types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
         });
      }
      if ((await fileHandle.requestPermission({ mode: 'readwrite' })) !== 'granted') return;

      const existing = JSON.parse(await (await fileHandle.getFile()).text());
      if (!Array.isArray(existing)) throw new Error('That file is not a JSON array of cards.');

      const merged = mergeForFile(existing);
      const writable = await fileHandle.createWritable();
      await writable.write(toJSON(merged));
      await writable.close();

      const added = merged.length - existing.length;
      addStatus.innerHTML = `<div class="alert alert-success mb-0"><i class="bi bi-save me-2"></i>Wrote ${added} new card(s) to ${esc(fileHandle.name)}.</div>`;
      await loadDeck(); // re-reads cards.json and clears the local copies that are now saved
   } catch (err) {
      if (err.name === 'AbortError') return; // user cancelled the picker
      console.error(err);
      fileHandle = null;
      addStatus.innerHTML = `<div class="alert alert-danger mb-0">Couldn't write the file: ${esc(err.message)}</div>`;
   }
});

document.getElementById('btn-download').addEventListener('click', async () => {
   let existing = fileCards;
   try { existing = await fetchFileCards(); } catch (e) { /* use what we have */ }
   const blob = new Blob([toJSON(mergeForFile(existing))], { type: 'application/json' });
   const link = document.createElement('a');
   link.href = URL.createObjectURL(blob);
   link.download = 'cards.json';
   link.click();
   setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

// ---------- start ----------

showView();
loadDeck();

/* Hindi Flashcards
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
};

let fileCards = [];               // from cards.json
let localCards = load(STORE.local, []);   // added in the app, not yet in cards.json
let known = new Set(load(STORE.known, []));
let order = load(STORE.order, null);      // array of ids, or null = file order
let frontSide = load(STORE.front, 'english');
let category = load(STORE.category, '');
let level = load(STORE.level, 500);       // "most common N" words; 0 = all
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

function allCards() {
   const seen = new Set();
   return [...fileCards, ...localCards].filter(c => {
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
   migrateLegacyIds();

   populateCategories();
   renderDeck();
   renderPending();
}

// Does a card pass the category and "most common" filters?
// Cards without a rank (letters, starter phrases, words you add) show at every level.
function inScope(c) {
   if (category && (c.category || '') !== category) return false;
   if (level && c.rank && c.rank > level) return false;
   return true;
}

// Cards to study right now, in display order
function currentDeck() {
   const cards = allCards().filter(c => inScope(c) && !known.has(idOf(c)));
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

function faceEnglish(card) {
   return `
      <div class="term-main${sizeClass(card.english, 14)}">${esc(card.english)}</div>`;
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
               </div>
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
   const scoped = allCards().filter(inScope);
   const total = scoped.length;
   const knownCount = scoped.filter(c => known.has(idOf(c))).length;
   const remaining = total - knownCount;

   document.getElementById('card-counter').innerHTML = total
      ? `${remaining} of ${total} cards left <span class="fw-normal ms-2">· <i class="bi bi-check-circle-fill text-success"></i> ${knownCount} known</span>`
      : '';
   document.getElementById('all-done').classList.toggle('d-none', !(total > 0 && remaining === 0));
}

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
   if (e.target.closest('.btn-known')) {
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

// ---------- controls ----------

document.getElementById('btn-shuffle').addEventListener('click', () => {
   const ids = allCards().map(idOf);
   for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
   }
   order = ids;
   save(STORE.order, order);
   renderDeck();
});

// Refresh: re-read cards.json (picks up words you added), restore file order, flip everything face-up
document.getElementById('btn-refresh').addEventListener('click', async () => {
   order = null;
   save(STORE.order, null);
   await loadDeck();
});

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
   });
});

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
   if (localCards.length === 0) {
      list.innerHTML = '<li class="list-group-item text-muted">Nothing waiting — everything is in cards.json.</li>';
   } else {
      list.innerHTML = localCards.map((c, i) => `
         <li class="list-group-item d-flex justify-content-between align-items-center">
            <span><span lang="hi" class="fs-5 me-2">${esc(c.hindi)}</span><span class="text-muted">${esc(c.english)}</span></span>
            <button class="btn btn-sm btn-outline-danger" data-remove="${i}" aria-label="Remove ${esc(c.hindi)}"><i class="bi bi-trash"></i></button>
         </li>`).join('');
   }
   document.getElementById('btn-write-file').disabled = localCards.length === 0;
}

document.getElementById('pending-list').addEventListener('click', e => {
   const btn = e.target.closest('[data-remove]');
   if (!btn) return;
   localCards.splice(Number(btn.dataset.remove), 1);
   save(STORE.local, localCards);
   populateCategories();
   renderDeck();
   renderPending();
});

function mergeForFile(existing) {
   const ids = new Set(existing.map(idOf));
   return [...existing, ...localCards.filter(c => !ids.has(idOf(c)))];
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
      '<code>hindi-course/data/cards.json</code>. The browser will ask once per visit for permission to save.';
} else {
   writeHelp.innerHTML = 'This browser can\'t save files directly (that needs Chrome or Edge on a computer). ' +
      'Use <strong>Download cards.json</strong> and replace <code>hindi-course/data/cards.json</code> with the downloaded file.';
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

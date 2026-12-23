'use strict';

/* Shopping lists: one for each prep day, worked out from the plan every time. */

const SHOP_KEY = 'mealprep.shop';

let shopFailed = false;
let shop = loadShop();
let shopDay = null;   // which prep day's list is on screen

/* ---------- Saving and loading ---------- */

function cleanShop(s) {
  const out = { staples: {}, lists: {} };
  if (!s || typeof s !== 'object') return out;
  for (const [key, label] of Object.entries(s.staples || {})) {
    if (typeof label === 'string') out.staples[key] = label;
  }
  for (const [day, list] of Object.entries(s.lists || {})) {
    if (!isDate(day) || !list) continue;
    const marks = {};
    for (const [key, m] of Object.entries(list.marks || {})) {
      if (m && (m.s === 'got' || m.s === 'have')) marks[key] = { s: m.s, amount: String(m.amount || '') };
    }
    const extra = (Array.isArray(list.extra) ? list.extra : [])
      .filter(x => x && typeof x.id === 'string' && typeof x.text === 'string' && x.text.trim())
      .map(x => ({ id: x.id, text: x.text.trim() }));
    out.lists[day] = { marks, extra };
  }
  return out;
}

function loadShop() {
  try {
    return cleanShop(JSON.parse(localStorage.getItem(SHOP_KEY) || '{}'));
  } catch (e) {
    shopFailed = true;
    return cleanShop(null);
  }
}

function saveShop(next) {
  if (shopFailed) {
    alert('Your saved shopping lists could not be read, so nothing was changed.');
    return false;
  }
  // Forget lists from more than a month ago.
  const oldest = addDays(dateKey(new Date()), -31);
  for (const day of Object.keys(next.lists)) if (day < oldest) delete next.lists[day];
  try {
    localStorage.setItem(SHOP_KEY, JSON.stringify(next));
  } catch (e) {
    alert('Could not save. Your device may be out of storage, or private browsing is on.');
    return false;
  }
  shop = next;
  return true;
}

// A backup adds to what is here. It never removes or unchecks anything.
function mergeShop(incoming) {
  const other = cleanShop(incoming);
  const next = JSON.parse(JSON.stringify(shop));
  next.staples = { ...other.staples, ...next.staples };
  for (const [day, list] of Object.entries(other.lists)) {
    const mine = next.lists[day] || { marks: {}, extra: [] };
    mine.marks = { ...list.marks, ...mine.marks };
    mine.extra = [...mine.extra, ...list.extra.filter(x => !mine.extra.some(y => y.id === x.id))];
    next.lists[day] = mine;
  }
  return next;
}

/* ---------- Reading an ingredient line ---------- */

const FRACTIONS = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };

// Volume is counted in teaspoons and weight in ounces.
const UNITS = {};
function unit(kind, size, metric, ...names) {
  for (const n of names) UNITS[n] = { kind, size, metric, name: names[0] };
}
unit('volume', 1, false, 'tsp', 'tsps', 'teaspoon', 'teaspoons');
unit('volume', 3, false, 'tbsp', 'tbsps', 'tbs', 'tablespoon', 'tablespoons');
unit('volume', 48, false, 'cup', 'cups', 'c');
unit('volume', 6, false, 'fl oz', 'fluid ounce', 'fluid ounces');
unit('volume', 0.202884, true, 'ml', 'milliliter', 'milliliters');
unit('volume', 202.884, true, 'l', 'liter', 'liters', 'litre', 'litres');
unit('weight', 1, false, 'oz', 'ounce', 'ounces');
unit('weight', 16, false, 'lb', 'lbs', 'pound', 'pounds');
unit('weight', 0.035274, true, 'g', 'gram', 'grams');
unit('weight', 35.274, true, 'kg', 'kilogram', 'kilograms');
for (const [one, many] of [['can', 'cans'], ['clove', 'cloves'], ['package', 'packages'], ['bag', 'bags'], ['jar', 'jars'],
  ['bunch', 'bunches'], ['slice', 'slices'], ['head', 'heads'], ['stick', 'sticks'], ['bottle', 'bottles'],
  ['box', 'boxes'], ['pinch', 'pinches'], ['dash', 'dashes'], ['sprig', 'sprigs'], ['stalk', 'stalks']]) {
  unit(one, 1, false, one, many);
}
UNITS.pkg = UNITS.package;

const NUMBER = '(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d*\\.\\d+|\\d+)';
const AMOUNT = new RegExp(`^(${NUMBER})(?:\\s*(?:-|–|to)\\s*(${NUMBER}))?\\s*`);
const PREP = /,\s*(?:(?:finely|roughly|thinly|freshly)\s+)?(?:diced|chopped|minced|sliced|shredded|grated|crushed|melted|softened|divided|drained|rinsed|peeled|cut|thawed|cooked|uncooked|to taste|for serving|optional|plus)\b.*$/;

// Words like these at the end of a line don't change what you buy.
const TRIM = /,\s*(?:boneless|skinless)(?:(?:,| and)?\s*(?:boneless|skinless))?$/;

const toNumber = text => text.split(/\s+/).reduce((sum, part) => {
  const [a, b] = part.split('/');
  return sum + (b ? Number(a) / Number(b) : Number(a));
}, 0);

// "tomatoes" and "tomato" are the same thing on a shopping list.
function singular(word) {
  if (/(ss|us|is)$/.test(word) || word.length < 4) return word;
  if (/ies$/.test(word)) return word.slice(0, -3) + 'y';
  if (/(oes|ches|shes)$/.test(word)) return word.slice(0, -2);
  return word.replace(/s$/, '');
}

function nameKey(name) {
  const words = name.toLowerCase().replace(PREP, '').replace(TRIM, '').replace(/\s+(to taste|for serving)$/, '').trim().split(/\s+/);
  words.push(singular(words.pop()));
  return words.join(' ');
}

function parseLine(line) {
  const text = line.replace(/[½⅓⅔¼¾⅛⅜⅝⅞]/g, f => ' ' + FRACTIONS[f]).replace(/^[\s•*·-]+/, '').replace(/\s+/g, ' ').trim();
  const found = text.match(AMOUNT);
  let amount = found ? toNumber(found[2] || found[1]) : 0;
  if (!found || !(amount > 0) || !isFinite(amount)) {
    return { key: nameKey(text), name: text, amount: null };
  }
  let rest = text.slice(found[0].length);

  // Package sizes, as in "1 (15 oz) can beans", stay with the name.
  let size = '';
  const sized = rest.match(/^\(([^)]*)\)\s*/) || rest.match(/^(\d+(?:\.\d+)?[\s-]?(?:oz|ounce)\.?)\s+(?=(?:can|jar|bag|package|pkg|bottle|box)s?\b)/i);
  if (sized) { size = sized[1].replace('-', ' '); rest = rest.slice(sized[0].length); }

  let u = null;
  const two = rest.match(/^(fl\.? oz\.?|fluid ounces?)(?=\s|$)/i);
  const one = rest.match(/^([a-z]+)\.?(?=\s|$)/i);
  if (two) { u = UNITS[two[1].toLowerCase().startsWith('fluid') ? 'fluid ounce' : 'fl oz']; rest = rest.slice(two[0].length); }
  else if (one && UNITS[one[1].toLowerCase()]) { u = UNITS[one[1].toLowerCase()]; rest = rest.slice(one[0].length); }

  const name = rest.trim().replace(/^of\s+/i, '').replace(PREP, '').replace(TRIM, '').trim();
  if (!name) return { key: nameKey(text), name: text, amount: null };
  const full = size ? `${name} (${size})` : name;
  return { key: nameKey(full), name: full, amount, unit: u };
}

/* ---------- Adding up and showing amounts ---------- */

// Rounds up to a fraction you could actually measure.
function nice(x) {
  const whole = Math.floor(x + 0.02);
  const part = x - whole;
  if (part <= 0.02) return String(whole || '1/8');
  const steps = [[1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4']];
  const step = steps.find(s => part <= s[0] + 0.02);
  if (!step) return String(whole + 1);
  return (whole ? whole + ' ' : '') + step[1];
}

function amountText(t) {
  if (t.kind === 'volume') {
    if (t.metric) return Math.ceil(t.total / UNITS.ml.size - 0.01) + ' ml';
    if (t.total >= 12) { const c = nice(t.total / 48); return c + (c === '1' || !c.includes(' ') && c.includes('/') ? ' cup' : ' cups'); }
    if (t.total >= 3) return nice(t.total / 3) + ' tbsp';
    return nice(t.total) + ' tsp';
  }
  if (t.kind === 'weight') {
    if (t.metric) return Math.ceil(t.total / UNITS.g.size - 0.01) + ' g';
    return t.total >= 16 ? nice(t.total / 16) + ' lb' : nice(t.total) + ' oz';
  }
  const count = Math.max(1, Math.ceil(t.total - 0.001));
  if (t.kind === 'count') return String(count);
  const plural = /(ch|sh|x)$/.test(t.kind) ? t.kind + 'es' : t.kind + 's';
  return count + ' ' + (count === 1 ? t.kind : plural);
}

// Everything needed for the batches cooked on one day.
function itemsFor(day) {
  const items = new Map();
  for (const batch of plan.batches.filter(b => b.cookDate === day)) {
    const recipe = recipeFor(batch.recipeId);
    if (!recipe) continue;
    const scale = batch.servings / recipe.servings;
    for (const line of recipe.ingredients) {
      const p = parseLine(line);
      if (!p.key) continue;
      if (!items.has(p.key)) items.set(p.key, { key: p.key, name: p.name, totals: {}, loose: false, recipes: new Set() });
      const item = items.get(p.key);
      item.recipes.add(recipe.name);
      if (p.amount == null) { item.loose = true; continue; }
      // Prefer the wording of a line that has an amount ("salt", not "salt to taste").
      if (!Object.keys(item.totals).length) item.name = p.name;
      const kind = p.unit ? p.unit.kind : 'count';
      const t = item.totals[kind] || (item.totals[kind] = { kind, total: 0, metric: true });
      t.total += p.amount * scale * (p.unit ? p.unit.size : 1);
      t.metric = t.metric && !!(p.unit && p.unit.metric);
    }
  }
  return [...items.values()].map(item => {
    const amount = Object.values(item.totals).map(amountText).join(' + ');
    return {
      key: item.key,
      name: item.name,
      amount,
      label: amount ? `${amount} ${item.name}` + (item.loose ? ' (+ more to taste)' : '') : item.name,
      from: [...item.recipes].join(', ')
    };
  }).sort((a, b) => a.key.localeCompare(b.key));
}

// Sorts a day's items into: still to buy, ticked off, already at home, staples.
function listFor(day) {
  const saved = shop.lists[day] || { marks: {}, extra: [] };
  const all = [
    ...itemsFor(day),
    ...saved.extra.map(x => ({ key: 'extra:' + x.id, name: x.text, amount: '', label: x.text, from: '', extraId: x.id }))
  ];
  const out = { buy: [], got: [], have: [], staples: [] };
  for (const item of all) {
    const mark = saved.marks[item.key];
    if (shop.staples[item.key]) out.staples.push(item);
    // A tick only counts while the amount is the same as when you ticked it.
    else if (mark && mark.amount === item.amount) out[mark.s].push(item);
    else out.buy.push(item);
  }
  return out;
}

// Prep days still in play, plus the next two so you can always add your own items.
function shopDays() {
  const today = dateKey(new Date());
  const days = new Set(plan.batches
    .filter(b => recipeFor(b.recipeId) && (b.cookDate >= today || b.meals.some(s => s.date >= today)))
    .map(b => b.cookDate));
  for (let i = 0, found = 0; i < 14 && found < 2; i++) {
    const day = addDays(today, i);
    if (plan.prepDays.includes(toDate(day).getDay())) { days.add(day); found++; }
  }
  for (const [day, list] of Object.entries(shop.lists)) {
    if (day >= today && list.extra.length) days.add(day);
  }
  return [...days].sort();
}

/* ---------- Screen ---------- */

function changeList(day, change) {
  const next = JSON.parse(JSON.stringify(shop));
  if (!next.lists[day]) next.lists[day] = { marks: {}, extra: [] };
  change(next.lists[day], next);
  const ok = saveShop(next);
  const y = window.scrollY;     // stay where you are in the list
  showShop();
  window.scrollTo(0, y);
  return ok;
}

const setMark = (day, item, s) => changeList(day, list => {
  if (s) list.marks[item.key] = { s, amount: item.amount };
  else delete list.marks[item.key];
});

async function sendToNotes(day) {
  const items = listFor(day).buy;
  if (!items.length) return alert('There is nothing left to buy on this list.');
  const text = ['Shopping for ' + niceDate(day), '', ...items.map(i => i.label)].join('\n');
  try {
    if (navigator.share) return await navigator.share({ text });
    await navigator.clipboard.writeText(text);
    alert('List copied. Paste it into your notes.');
  } catch (e) {
    if (e.name !== 'AbortError') alert('Could not share the list from this browser.');
  }
}

function showShop() {
  const today = dateKey(new Date());
  const days = shopDays();
  if (!days.includes(shopDay)) shopDay = days.find(d => d >= today) || days[0];
  const day = shopDay;
  const list = listFor(day);

  const small = (label, onclick, name) =>
    el('button', { type: 'button', class: 'button small', 'aria-label': label + ': ' + name, onclick }, label);

  const text = item => el('span', { class: 'item-text' },
    el('span', { class: 'item-name' }, item.label),
    item.from && el('span', { class: 'muted item-from' }, item.from));

  const checkRow = (item, checked) => {
    const box = el('input', { type: 'checkbox', onchange: () => setMark(day, item, checked ? null : 'got') });
    box.checked = checked;
    return el('li', { class: checked ? 'done' : '' },
      el('label', null, box, text(item)),
      !checked && small('Have it', () => setMark(day, item, 'have'), item.name),
      !checked && item.extraId && small('Remove', () => changeList(day, l => {
        l.extra = l.extra.filter(x => x.id !== item.extraId);
      }), item.name));
  };

  const haveRow = item => el('li', null,
    text(item),
    small('Need it', () => setMark(day, item, null), item.name),
    !item.extraId && small('Always have', () => changeList(day, (l, all) => { all.staples[item.key] = item.name; }), item.name));

  const section = (title, rows) => rows.length > 0 && el('section', null,
    el('h2', null, title), el('ul', { class: 'shop' }, ...rows));

  const input = el('input', { type: 'text', id: 'extra', autocomplete: 'off', placeholder: 'Paper towels' });
  const addForm = el('form', {
    class: 'add-extra',
    onsubmit: event => {
      event.preventDefault();
      const value = input.value.trim();
      if (value) changeList(day, l => l.extra.push({ id: newId(), text: value }));
    }
  }, input, el('button', { type: 'submit', class: 'button' }, 'Add'));

  const nothing = !list.buy.length && !list.got.length && !list.have.length && !list.staples.length;
  const staples = Object.entries(shop.staples);

  show(
    tabs('Shop'),
    el('h1', null, 'Shopping list'),
    shopFailed && el('p', { class: 'message error' }, 'Your saved shopping lists could not be read. Nothing has been deleted.'),
    el('div', { class: 'days' }, ...days.map(d => el('button', {
      type: 'button', class: 'button', 'aria-pressed': String(d === day),
      onclick: () => { shopDay = d; showShop(); }
    }, niceDate(d)))),
    el('p', { class: 'muted' }, (day < today ? 'Earlier prep day. ' : '') + list.buy.length + ' left to buy.'),
    button('Send to Notes', () => sendToNotes(day), 'primary'),
    nothing && el('p', { class: 'muted' }, 'Nothing planned for this prep day yet. Add meals on the Plan tab.'),
    section('To buy', list.buy.map(i => checkRow(i, false))),
    section('Checked off', list.got.map(i => checkRow(i, true))),
    section('Already have', list.have.map(haveRow)),
    el('label', { class: 'field', for: 'extra' }, 'Add your own item'),
    addForm,
    staples.length > 0 && el('section', null,
      el('h2', null, 'Always have'),
      el('p', { class: 'muted' }, 'Left off every list.'),
      el('ul', { class: 'shop' }, ...staples.map(([key, name]) => el('li', null,
        el('span', { class: 'item-text' }, name),
        small('Put back', () => changeList(day, (l, all) => { delete all.staples[key]; delete l.marks[key]; }), name)))))
  );
}

/* ---------- Start the app ---------- */

window.addEventListener('hashchange', render);
render();
// Photos load a moment later; redraw then, but never over a form you're typing in.
const photosReady = loadPhotos().then(() => {
  if (Object.keys(photos).length && !/^#\/(new|edit)/.test(location.hash)) render();
});

// Keeps a copy of the app on the device so it opens without a signal.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

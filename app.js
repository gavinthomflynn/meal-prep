'use strict';

const STORE_KEY = 'mealprep.recipes';
const MEALS = ['breakfast', 'lunch', 'dinner'];
const app = document.getElementById('app');

let filter = 'all';
let notice = null;      // a one-time message shown on the next screen
let loadFailed = false; // true if saved data can't be read, so we never overwrite it
let recipes = load();

/* ---------- Saving and loading ---------- */

function load() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (!saved) return [];
    const list = JSON.parse(saved);
    if (!Array.isArray(list)) throw new Error('not a list');
    return list.map(clean).filter(Boolean);
  } catch (e) {
    loadFailed = true;
    return [];
  }
}

function save(list) {
  if (loadFailed) {
    alert('Your saved recipes could not be read, so nothing was changed.');
    return false;
  }
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch (e) {
    alert('Could not save. Your device may be out of storage, or private browsing is on.');
    return false;
  }
  recipes = list;
  return true;
}

// Turns anything (saved or imported) into a well-formed recipe, or null.
function clean(r) {
  if (!r || typeof r.name !== 'string' || !r.name.trim()) return null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : newId(),
    name: r.name.trim(),
    link: cleanLink(r.link) || '',
    mealTypes: MEALS.filter(m => Array.isArray(r.mealTypes) && r.mealTypes.includes(m)),
    servings: Number(r.servings) > 0 ? Number(r.servings) : 1,
    ingredients: Array.isArray(r.ingredients)
      ? r.ingredients.filter(i => typeof i === 'string').map(i => i.trim()).filter(Boolean)
      : [],
    keeps: Number(r.keeps) >= 1 ? Math.min(30, Math.floor(Number(r.keeps))) : 0,  // 0 = not set
    storage: typeof r.storage === 'string' ? r.storage.trim() : '',
    freezes: r.freezes === true
  };
}

// Returns a safe web address, '' if blank, or null if it isn't a web address.
function cleanLink(text) {
  let value = typeof text === 'string' ? text.trim() : '';
  if (!value) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = 'https://' + value;
  try {
    const url = new URL(value);
    const web = url.protocol === 'http:' || url.protocol === 'https:';
    return web && url.hostname.includes('.') ? url.href : null;
  } catch (e) {
    return null;
  }
}

function newId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/* ---------- Building the screen ---------- */

// el('p', {class: 'muted'}, 'text') — text is never treated as HTML.
function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.filter(c => c != null && c !== false));
  return node;
}

function button(label, onclick, extra) {
  return el('button', { type: 'button', class: 'button ' + (extra || ''), onclick }, label);
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function show(...nodes) {
  const message = notice && el('p', { class: 'message' + (notice.error ? ' error' : ''), role: 'status' }, notice.text);
  notice = null;
  app.replaceChildren(...[message, ...nodes].filter(Boolean));
  window.scrollTo(0, 0);
}

function render() {
  const [, page, id] = location.hash.split('/');
  const recipe = recipes.find(r => r.id === id);
  const [, , , third, fourth] = location.hash.split('/');
  const batch = page === 'meal' && plan.batches.find(b => b.id === id);
  if (page === 'plan') showPlan();
  else if (page === 'shop') showShop();
  else if (page === 'nutrition' && recipe) showNutrition(recipe);
  else if (page === 'match' && recipe && recipe.ingredients[third]) showMatch(recipe, Number(third));
  else if (page === 'newfood' && recipe && recipe.ingredients[third]) showNewFood(recipe, Number(third));
  else if (page === 'add' && isDate(id) && MEALS.includes(third)) showAdd(id, third);
  else if (batch && recipes.some(r => r.id === batch.recipeId)
           && batch.meals.some(s => s.date === third && s.meal === fourth)) showMeal(batch, third, fourth);
  else if (page === 'new') showForm(null);
  else if (page === 'edit' && recipe) showForm(recipe);
  else if (page === 'recipe' && recipe) showRecipe(recipe);
  else showList();
}

const capital = word => word[0].toUpperCase() + word.slice(1);
const mealText = r => r.mealTypes.map(capital).join(', ');
const servingText = r => r.servings + (r.servings === 1 ? ' serving' : ' servings');

function showList() {
  const shown = recipes
    .filter(r => filter === 'all' || r.mealTypes.includes(filter))
    .sort((a, b) => a.name.localeCompare(b.name));

  const filters = el('div', { class: 'filters' }, ...['all', ...MEALS].map(m =>
    el('button', {
      type: 'button', class: 'button', 'aria-pressed': String(filter === m),
      onclick: () => { filter = m; showList(); }
    }, capital(m))));

  const list = el('ul', { class: 'recipes' }, ...shown.map(r =>
    el('li', null, el('a', { href: '#/recipe/' + r.id },
      thumb(r),
      el('span', { class: 'card-text' },
        el('strong', null, r.name),
        el('span', { class: 'muted' }, mealText(r) + ' · ' + servingText(r)),
        r.keeps ? el('span', { class: 'pill' }, 'Lasts ' + dayText(r.keeps) + (r.freezes ? ' · Freezes' : '')) : null)))));

  const empty = !shown.length && el('p', { class: 'muted' },
    recipes.length ? 'No ' + filter + ' recipes yet.' : 'No recipes yet. Tap “Add recipe” to start.');

  const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: '', onchange: importBackup });

  show(
    tabs('Recipes'),
    el('h1', null, 'Recipes'),
    loadFailed && el('p', { class: 'message error' }, 'Your saved recipes could not be read. Nothing has been deleted.'),
    button('Add recipe', () => go('#/new'), 'primary'),
    recipes.length ? filters : null,
    list,
    empty,
    el('section', { class: 'backup' },
      el('h2', null, 'Backup'),
      el('p', { class: 'muted' }, 'Recipes, your plan and shopping lists are saved only on this device. Export a backup now and then.'),
      button('Export backup', exportBackup),
      button('Import backup', () => picker.click()),
      picker)
  );
}

function showRecipe(r) {
  const panels = {
    Ingredients: el('div', null,
      r.ingredients.length
        ? el('ul', { class: 'ingredients' }, ...r.ingredients.map(i => el('li', null, i)))
        : el('p', { class: 'muted' }, 'No ingredients listed.'),
      r.ingredients.length ? button(nutri.published[r.id] ? 'Nutrition facts' : 'Nutrition estimate', () => go('#/nutrition/' + r.id)) : null),
    Storage: el('div', null,
      el('p', { class: 'note' }, (r.keeps ? 'Lasts ' + dayText(r.keeps) + ' in the fridge.' : 'How long it lasts isn’t set.')
        + (r.freezes ? ' Can be frozen.' : '')),
      r.storage ? el('p', { class: 'note' }, r.storage) : null)
  };
  const choices = Object.keys(panels).map(label => button(label, () => pick(label)));
  function pick(label) {
    for (const b of choices) b.setAttribute('aria-pressed', String(b.textContent === label));
    for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== label;
  }
  pick('Ingredients');

  show(
    ...hero(r, mealText(r) + ' · ' + servingText(r) + (r.keeps ? ' · Fridge ' + dayText(r.keeps) : ''),
      button('‹ Recipes', () => go('#/'), 'back')),
    r.link && el('a', { class: 'button primary', href: r.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open original recipe ↗'),
    el('div', { class: 'segments' }, ...choices),
    ...Object.values(panels),
    button('Edit', () => go('#/edit/' + r.id)),
    button('Delete', () => {
      if (!confirm('Delete “' + r.name + '”? It will also be removed from your plan. This cannot be undone.')) return;
      if (save(recipes.filter(x => x.id !== r.id))) {
        removeRecipeFromPlan(r.id);
        if (photos[r.id]) savePhotos({ [r.id]: null });
        if (nutri.published[r.id]) {
          const { [r.id]: gone, ...published } = nutri.published;
          saveNutrition({ ...nutri, published });
        }
        notice = { text: 'Recipe deleted.' };
        location.replace('#/');
      }
    }, 'danger')
  );
}

function showForm(existing) {
  const r = existing || { name: '', link: '', mealTypes: [], servings: 4, ingredients: [] };
  const name = el('input', { type: 'text', id: 'name', autocomplete: 'off' });
  const link = el('input', { type: 'text', id: 'link', inputmode: 'url', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const servings = el('input', { type: 'number', id: 'servings', min: '1', step: 'any', inputmode: 'decimal' });
  const ingredients = el('textarea', { id: 'ingredients', placeholder: '2 cups rice\n1 lb chicken thighs' });
  const keeps = el('input', { type: 'number', id: 'keeps', min: '1', max: '30', step: '1', inputmode: 'numeric' });
  const storage = el('textarea', { id: 'storage', class: 'short', placeholder: 'Airtight container, sauce on the side' });
  const freezes = el('input', { type: 'checkbox' });
  keeps.value = r.keeps || '';
  storage.value = r.storage || '';
  freezes.checked = r.freezes === true;
  name.value = r.name;
  link.value = r.link;
  servings.value = r.servings;
  ingredients.value = r.ingredients.join('\n');

  const boxes = MEALS.map(m => {
    const box = el('input', { type: 'checkbox', value: m });
    box.checked = r.mealTypes.includes(m);
    return box;
  });

  let photo = existing ? photos[existing.id] || null : null;
  let photoChanged = false;
  let reading = false;
  const preview = el('img', { class: 'preview', alt: 'Recipe photo' });
  const picker = el('input', { type: 'file', accept: 'image/*', hidden: '' });
  const choose = button('', () => picker.click());
  const remove = button('Remove photo', () => { photo = null; photoChanged = true; drawPhoto(); }, 'danger');
  function drawPhoto() {
    preview.hidden = remove.hidden = !photo;
    if (photo) preview.src = photo;
    choose.textContent = reading ? 'Reading photo…' : photo ? 'Change photo' : 'Add a photo';
  }
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    reading = true;
    drawPhoto();
    try {
      photo = await shrinkPhoto(file);
      photoChanged = true;
    } catch (e) {
      alert('That file could not be opened as a picture.');
    }
    reading = false;
    drawPhoto();
  });
  drawPhoto();

  const error = el('p', { class: 'message error', role: 'alert', hidden: '' });
  const fail = text => {
    error.textContent = text;
    error.hidden = false;
    error.scrollIntoView({ block: 'center' });
  };

  const back = existing ? '#/recipe/' + existing.id : '#/';

  const form = el('form', {
    novalidate: '',
    onsubmit: async event => {
      event.preventDefault();
      if (reading) return fail('The photo is still loading. Try again in a moment.');
      const mealTypes = boxes.filter(b => b.checked).map(b => b.value);
      if (!name.value.trim()) return fail('Give the recipe a name.');
      if (!mealTypes.length) return fail('Pick at least one meal type.');
      if (!(Number(servings.value) > 0)) return fail('Servings must be a number above 0.');
      if (cleanLink(link.value) === null) return fail('That link doesn’t look like a web address.');
      const days = Number(keeps.value);
      if (keeps.validity.badInput || (keeps.value && !(Number.isInteger(days) && days >= 1 && days <= 30))) {
        return fail('Days it lasts must be a whole number from 1 to 30, or blank.');
      }

      const recipe = clean({
        id: existing ? existing.id : newId(),
        name: name.value,
        link: link.value,
        mealTypes,
        servings: servings.value,
        ingredients: ingredients.value.split('\n'),
        keeps: keeps.value,
        storage: storage.value,
        freezes: freezes.checked
      });
      const list = existing
        ? recipes.map(x => (x.id === recipe.id ? recipe : x))
        : [...recipes, recipe];
      if (!save(list)) return;
      existing = recipe;   // a second tap must not add it twice
      if (photoChanged) await savePhotos({ [recipe.id]: photo });
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      notice = { text: 'Recipe saved.' };
      location.replace('#/recipe/' + recipe.id);
    }
  },
    preview, choose, remove, picker,
    el('label', { class: 'field', for: 'name' }, 'Name'), name,
    el('label', { class: 'field', for: 'link' }, 'Link to original (optional)'), link,
    el('fieldset', null,
      el('legend', null, 'Meal type'),
      el('div', { class: 'checks' }, ...boxes.map(b => el('label', null, b, capital(b.value))))),
    el('label', { class: 'field', for: 'servings' }, 'Servings'), servings,
    el('label', { class: 'field', for: 'ingredients' }, 'Ingredients (one per line)'), ingredients,
    el('label', { class: 'field', for: 'keeps' }, 'Days it lasts in the fridge (optional)'), keeps,
    el('p', { class: 'muted' }, 'Days after cooking. Cooked Sunday with 3 days is good through Wednesday.'),
    el('label', { class: 'check' }, freezes, 'Can be frozen'),
    el('label', { class: 'field', for: 'storage' }, 'Best way to store it (optional)'), storage,
    error,
    el('button', { type: 'submit', class: 'button primary' }, 'Save recipe'),
    button('Cancel', () => go(back))
  );

  show(el('h1', null, existing ? 'Edit recipe' : 'Add recipe'), form);
}

/* ---------- Backup ---------- */

async function exportBackup() {
  if (loadFailed || planFailed || shopFailed || nutriFailed) return alert('Your saved data could not be read, so there is nothing safe to export.');
  await photosReady;
  if (photosFailed) alert('Your photos could not be read, so this backup won’t include them.');
  const kept = Object.fromEntries(recipes.filter(r => photos[r.id]).map(r => [r.id, photos[r.id]]));
  const data = { app: 'meal-prep', version: 6, exportedAt: new Date().toISOString(), recipes, plan, shop, nutrition: nutri, photos: kept };
  const now = new Date();
  const two = n => String(n).padStart(2, '0');
  const filename = `meal-prep-backup-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
  const file = new File([JSON.stringify(data, null, 2)], filename, { type: 'application/json' });

  // On a phone, use the share sheet so you can choose "Save to Files".
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // you closed the share sheet
    }
  }
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    const data = JSON.parse(await file.text());
    if (!data || data.app !== 'meal-prep' || !Array.isArray(data.recipes)) throw new Error('wrong file');
    const merged = new Map(recipes.map(r => [r.id, r]));
    let added = 0, updated = 0, skipped = 0;
    for (const raw of data.recipes) {
      const r = clean(raw);
      if (!r) { skipped++; continue; }
      const old = merged.get(r.id);
      if (!old) added++;
      else if (JSON.stringify(old) !== JSON.stringify(r)) updated++;
      merged.set(r.id, r);
    }
    const merge = data.plan ? mergePlan(data.plan, new Set(merged.keys())) : null;
    await photosReady;
    const incoming = Object.fromEntries(Object.entries(data.photos || {})
      .filter(([id, picture]) => merged.has(id) && isPhoto(picture) && photos[id] !== picture));
    const replaced = Object.keys(incoming).filter(id => photos[id]).length;
    const changes = [];
    if (updated) changes.push(`${updated} recipe(s)`);
    if (replaced) changes.push(`${replaced} photo(s)`);
    if (merge && merge.updated) changes.push(`${merge.updated} planned batch(es)`);
    if (merge && merge.daysChanged) changes.push('your prep days');
    if (changes.length && !confirm(`This backup will replace ${changes.join(', ')} with its version. Continue?`)) return;
    if (!save([...merged.values()])) return;
    if (merge && !savePlan(merge.next)) return;
    if (data.shop && !saveShop(mergeShop(data.shop))) return;
    if (data.nutrition && !saveNutrition(mergeNutrition(data.nutrition))) return;
    if (Object.keys(incoming).length && !(await savePhotos(incoming))) return;
    notice = { text: `Import done: ${added} added, ${updated} updated` + (skipped ? `, ${skipped} unreadable and skipped.` : '.')
      + (merge && merge.added + merge.updated ? ` Planned batches: ${merge.added} added, ${merge.updated} updated.` : '') };
  } catch (e) {
    notice = { text: 'That file isn’t a Meal Prep backup. Nothing was changed.', error: true };
  }
  filter = 'all';
  showList();
}


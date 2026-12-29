'use strict';

/* Nutrition estimates, using the USDA food table in foods.json.
   Food values are per 100 grams, so every ingredient is converted to grams. */

const NUTRITION_KEY = 'mealprep.nutrition';

// [name, unit, daily value, indent] in the same order as the numbers in foods.json
const NUTRIENTS = [
  ['Calories', '', 0], ['Total Fat', 'g', 78], ['Saturated Fat', 'g', 20, 1], ['Trans Fat', 'g', 0, 1],
  ['Cholesterol', 'mg', 300], ['Sodium', 'mg', 2300], ['Total Carbohydrate', 'g', 275], ['Dietary Fiber', 'g', 28, 1],
  ['Total Sugars', 'g', 0, 1], ['Added Sugars', 'g', 50, 2], ['Protein', 'g', 50], ['Vitamin D', 'mcg', 20],
  ['Calcium', 'mg', 1300], ['Iron', 'mg', 18], ['Potassium', 'mg', 4700]
];

let foodData = null;       // loaded the first time it is needed
let nutriFailed = false;
let nutri = loadNutrition();

/* ---------- Saving and loading ---------- */

function cleanFood(f) {
  if (!f || typeof f.id !== 'number' || !(f.id < 0) || typeof f.name !== 'string' || !Array.isArray(f.per100)) return null;
  const positive = x => (Number(x) > 0 ? Number(x) : null);
  return {
    id: f.id, name: f.name,
    per100: NUTRIENTS.map((n, i) => (typeof f.per100[i] === 'number' && f.per100[i] >= 0 ? f.per100[i] : null)),
    perTsp: positive(f.perTsp), each: positive(f.each)
  };
}

// Nutrition facts printed on a recipe's own page, per serving, in the order of NUTRIENTS.
// Anything the page doesn't give is null, and the estimate fills it in.
function cleanPublished(p) {
  if (!p || !(Number(p.servings) > 0) || !Array.isArray(p.perServing)) return null;
  const perServing = NUTRIENTS.map((n, i) => (typeof p.perServing[i] === 'number' && p.perServing[i] >= 0 ? p.perServing[i] : null));
  return perServing.some(v => v != null) ? { servings: Number(p.servings), perServing } : null;
}

function cleanNutrition(n) {
  const out = { matches: {}, grams: {}, foods: [], published: {} };
  if (!n || typeof n !== 'object') return out;
  for (const [k, v] of Object.entries(n.matches || {})) if (v === 'skip' || Number.isInteger(v)) out.matches[k] = v;
  for (const [k, v] of Object.entries(n.grams || {})) if (Number(v) > 0) out.grams[k] = Number(v);
  out.foods = (Array.isArray(n.foods) ? n.foods : []).map(cleanFood).filter(Boolean);
  for (const [k, v] of Object.entries(n.published || {})) {
    const facts = cleanPublished(v);
    if (facts) out.published[k] = facts;
  }
  return out;
}

function loadNutrition() {
  try {
    return cleanNutrition(JSON.parse(localStorage.getItem(NUTRITION_KEY) || '{}'));
  } catch (e) {
    nutriFailed = true;
    return cleanNutrition(null);
  }
}

function saveNutrition(next) {
  if (nutriFailed) {
    alert('Your saved nutrition choices could not be read, so nothing was changed.');
    return false;
  }
  try {
    localStorage.setItem(NUTRITION_KEY, JSON.stringify(next));
  } catch (e) {
    alert('Could not save. Your device may be out of storage, or private browsing is on.');
    return false;
  }
  nutri = next;
  return true;
}

// A backup adds to what is here; your current choices win.
// Facts from a recipe's page aren't a choice, so the backup's copy replaces them.
function mergeNutrition(incoming) {
  const other = cleanNutrition(incoming);
  return {
    matches: { ...other.matches, ...nutri.matches },
    grams: { ...other.grams, ...nutri.grams },
    foods: [...nutri.foods, ...other.foods.filter(f => !nutri.foods.some(g => g.id === f.id))],
    published: { ...nutri.published, ...other.published }
  };
}

async function loadFoods() {
  if (foodData) return foodData;
  const response = await fetch('foods.json');
  if (!response.ok) throw new Error('foods.json missing');
  const data = await response.json();
  const foods = new Map(data.foods.map(([id, name, per100, perTsp, each]) => [id, { id, name, per100, perTsp, each }]));
  const aliases = new Map(Object.entries(data.aliases).map(([name, id]) => [nameKey(name), id]));
  foodData = { foods, aliases };
  return foodData;
}

const foodById = id => (id < 0 ? nutri.foods.find(f => f.id === id) : foodData.foods.get(id));

/* ---------- Matching and working out weights ---------- */

const plainName = name => nameKey(name.replace(/\([^)]*\)/g, ' ').replace(/,/g, ' ').replace(/\s+/g, ' ').trim());
const DESCRIBERS = /\b(large|medium|small|fresh|organic|boneless|skinless|chopped|diced|minced|sliced|shredded|grated|ripe)\b/g;

function matchFor(p) {
  if (p.key in nutri.matches) return nutri.matches[p.key];
  const name = plainName(p.name);
  if (foodData.aliases.has(name)) return foodData.aliases.get(name);
  const bare = nameKey(name.replace(DESCRIBERS, ' ').replace(/\s+/g, ' ').trim());
  return foodData.aliases.get(bare) || null;
}

function gramsFor(p, food) {
  if (p.amount == null) return null;
  const u = p.unit;
  if (!u) return food.each ? p.amount * food.each : null;
  if (u.kind === 'weight') return p.amount * u.size * 28.3495;
  if (u.kind === 'volume') return food.perTsp ? p.amount * u.size * food.perTsp : null;
  if (u.kind === 'pinch' || u.kind === 'dash') return food.perTsp ? p.amount * food.perTsp / (u.kind === 'pinch' ? 16 : 8) : null;
  if (u.kind === 'can') {
    const size = p.name.match(/(\d*\.?\d+)\s*(?:oz|ounce)/i);
    if (!size) return null;
    // Some of a can is liquid that gets drained off.
    const kept = /bean|chickpea/i.test(food.name) ? 0.6 : /tuna|corn/i.test(food.name) ? 0.75 : 1;
    return p.amount * Number(size[1]) * 28.3495 * kept;
  }
  if (u.kind === 'stick') return /^butter/i.test(food.name) ? p.amount * 113 : null;
  if (['clove', 'slice', 'stalk'].includes(u.kind)) return food.each ? p.amount * food.each : null;
  return null;
}

function analyse(recipe) {
  const rows = recipe.ingredients.map((line, index) => {
    const p = parseLine(line);
    const match = matchFor(p);
    const food = typeof match === 'number' ? foodById(match) : null;
    const override = nutri.grams[line];
    const grams = food ? override || gramsFor(p, food) : null;
    let problem = '';
    if (match === 'skip') problem = 'You chose not to count this.';
    else if (!food) problem = 'No food matched.';
    else if (!grams) problem = p.amount == null ? 'No amount given.' : 'Can’t turn this amount into a weight.';
    return { line, index, p, food, grams, problem };
  });
  const counted = rows.filter(r => !r.problem);
  const totals = NUTRIENTS.map((n, i) => {
    let sum = 0, known = 0, missing = 0;
    for (const r of counted) {
      const value = r.food.per100[i];
      if (value == null) missing++;
      else { known++; sum += value * r.grams / 100; }
    }
    return { value: known ? sum / recipe.servings : null, incomplete: known > 0 && missing > 0 };
  });
  const facts = nutri.published[recipe.id];
  if (facts) usePublished(totals, facts, recipe.servings);
  return { rows, totals, counted: counted.length, published: Boolean(facts) };
}

// Puts the recipe page's own figures in place of the estimates it covers.
function usePublished(totals, facts, servings) {
  // The page's figures are for its number of servings, which you may have changed.
  facts.perServing.forEach((value, i) => {
    if (value != null) totals[i] = { value: value * facts.servings / servings, incomplete: false, published: true };
  });
  // An estimated part can't be more than the whole it belongs to: [part, whole].
  for (const [part, whole] of [[2, 1], [3, 1], [7, 6], [8, 6], [9, 8]]) {
    const p = totals[part], w = totals[whole];
    if (!p.published && p.value != null && w.value != null && p.value > w.value) totals[part] = { ...p, value: w.value };
  }
}

/* ---------- Screens ---------- */

// Loads the food table first, then draws, unless you have moved on meanwhile.
function withFoods(draw) {
  if (foodData) return draw();
  const hash = location.hash;
  show(el('p', { class: 'muted' }, 'Loading food data…'));
  loadFoods().then(() => { if (location.hash === hash) draw(); }, () => {
    if (location.hash !== hash) return;
    show(button('‹ Recipes', () => go('#/'), 'back'),
      el('p', { class: 'message error' }, 'The food data could not be loaded. Connect to the internet and try again.'));
  });
}

const tidy = (value, unit) => (unit === '' || unit === 'mg' || value >= 10 ? String(Math.round(value)) : String(Math.round(value * 10) / 10));

function label(recipe, result) {
  const row = ([name, unit, daily, indent], i) => {
    const t = result.totals[i];
    const amount = t.value == null ? 'not available' : tidy(t.value, unit) + unit + (t.incomplete ? '+' : '')
      + (result.published && !t.published && t.value != null ? ' (est.)' : '');
    return el('div', { class: 'fact indent' + (indent || 0) },
      el('span', null, el('b', null, name), ' ' + amount),
      el('span', null, daily && t.value != null ? Math.round(t.value / daily * 100) + '%' : ''));
  };
  const calories = result.totals[0].value;
  return el('div', { class: 'facts' },
    el('h2', null, 'Nutrition Facts'),
    el('p', { class: 'estimate' }, result.published ? 'From the recipe page' : 'Estimate'),
    el('p', null, `${servingText(recipe)} per recipe`),
    el('div', { class: 'calories' }, el('span', null, 'Calories per serving' + (result.published && !result.totals[0].published ? ' (est.)' : '')), el('span', null, calories == null ? '—' : String(Math.round(calories)))),
    el('div', { class: 'fact head' }, el('span'), el('span', null, '% Daily Value')),
    ...NUTRIENTS.slice(1).map((n, i) => row(n, i + 1)),
    el('p', { class: 'foot' }, '% Daily Value is based on a 2,000 calorie diet.'),
    result.published && el('p', { class: 'foot' }, '(est.) means the page doesn’t give this figure, so it is estimated from the ingredients.'),
    result.totals.some(t => t.incomplete) && el('p', { class: 'foot' }, '+ means at least this much: some foods have no figure for it.'));
}

function showNutrition(recipe) {
  withFoods(() => {
    const result = analyse(recipe);
    const left = result.rows.length - result.counted;
    show(
      button('‹ Recipe', () => go('#/recipe/' + recipe.id), 'back'),
      el('h1', null, recipe.name),
      nutriFailed && el('p', { class: 'message error' }, 'Your saved nutrition choices could not be read. Nothing has been deleted.'),
      left > 0 && el('p', { class: 'message error' }, `${left} of ${result.rows.length} ingredients not counted, so the ${result.published ? 'estimated figures (est.)' : 'real totals'} are probably ${result.published ? 'too low' : 'higher'}. See below.`),
      result.counted > 0 || result.published ? label(recipe, result) : el('p', { class: 'muted' }, 'Nothing could be counted yet.'),
      el('h2', null, result.published ? 'What the estimates count' : 'What was counted'),
      el('ul', { class: 'shop' }, ...result.rows.map(r => el('li', null,
        el('span', { class: 'item-text' },
          el('span', { class: 'item-name' }, r.line),
          el('span', { class: 'muted item-from' }, r.problem ? 'Not counted. ' + r.problem : `${r.food.name} · ${Math.round(r.grams)} g`)),
        el('a', { class: 'button small', href: `#/match/${recipe.id}/${r.index}`, 'aria-label': 'Change: ' + r.line }, 'Change')))),
      el('p', { class: 'muted' }, 'Food data: USDA FoodData Central.')
    );
  });
}

function searchFoods(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = f => words.every(w => f.name.toLowerCase().includes(w));
  const rank = f => (f.name.toLowerCase().startsWith(words[0]) ? 0 : 1000) + (/\braw\b/.test(f.name) ? 0 : 100) + f.name.length;
  const mine = nutri.foods.filter(hit);
  if (!words.length) return mine;
  return [...mine, ...[...foodData.foods.values()].filter(hit).sort((a, b) => rank(a) - rank(b)).slice(0, 30)];
}

function showMatch(recipe, index) {
  withFoods(() => {
    const row = analyse(recipe).rows[index];
    const back = '#/nutrition/' + recipe.id;
    const change = edit => {
      const next = JSON.parse(JSON.stringify(nutri));
      edit(next);
      if (saveNutrition(next)) location.replace(back);
    };
    // A new food choice forgets any weight typed for the old one.
    const choose = id => change(n => { n.matches[row.p.key] = id; delete n.grams[row.line]; });

    const results = el('ul', { class: 'shop' });
    const search = el('input', { type: 'text', id: 'search', autocomplete: 'off' });
    search.value = plainName(row.p.name);
    const list = () => {
      const found = searchFoods(search.value);
      results.replaceChildren(...found.map(f => el('li', null,
        el('button', { type: 'button', class: 'pick food', onclick: () => choose(f.id) }, f.name + (f.id < 0 ? ' (yours)' : '')),
        f.id < 0 && el('button', {
          type: 'button', class: 'button small', 'aria-label': 'Delete ' + f.name,
          onclick: () => {
            if (!confirm(`Delete your food “${f.name}”?`)) return;
            const next = JSON.parse(JSON.stringify(nutri));
            next.foods = next.foods.filter(x => x.id !== f.id);
            for (const k of Object.keys(next.matches)) if (next.matches[k] === f.id) delete next.matches[k];
            if (saveNutrition(next)) list();
          }
        }, 'Delete'))));
      if (!found.length) results.append(el('li', { class: 'muted' }, 'Nothing found. Try fewer words, or add it from a package label.'));
    };
    search.addEventListener('input', list);

    const grams = el('input', { type: 'number', id: 'grams', min: '0', step: 'any', inputmode: 'decimal' });
    grams.value = row.grams ? Math.round(row.grams) : '';

    show(
      button('‹ Nutrition', () => go(back), 'back'),
      el('h1', null, row.line),
      el('p', { class: 'muted' }, row.food ? 'Matched to: ' + row.food.name : row.problem),
      row.food && el('label', { class: 'field', for: 'grams' }, 'Total weight in this recipe (grams)'),
      row.food && grams,
      row.food && button('Save weight', () => {
        if (!(Number(grams.value) > 0)) return alert('Enter a weight above 0.');
        change(n => { n.grams[row.line] = Number(grams.value); });
      }),
      el('label', { class: 'field', for: 'search' }, 'Choose a different food'),
      search,
      results,
      el('a', { class: 'button', href: `#/newfood/${recipe.id}/${index}` }, 'Add a food from a package label'),
      button('Don’t count this ingredient', () => choose('skip')),
      button('Use the automatic match', () => change(n => { delete n.matches[row.p.key]; delete n.grams[row.line]; }))
    );
    list();
  });
}

function showNewFood(recipe, index) {
  const line = recipe.ingredients[index];
  const number = id => el('input', { type: 'number', id, min: '0', step: 'any', inputmode: 'decimal' });
  const name = el('input', { type: 'text', id: 'food-name', autocomplete: 'off', placeholder: 'Brand and food' });
  const serving = number('food-grams');
  const measure = el('input', { type: 'text', id: 'food-measure', autocomplete: 'off', placeholder: '1/4 cup' });
  const inputs = NUTRIENTS.map((n, i) => number('food-n' + i));
  const error = el('p', { class: 'message error', role: 'alert', hidden: '' });
  const field = (input, text) => [el('label', { class: 'field', for: input.id }, text), input];

  const save = event => {
    event.preventDefault();
    const fail = text => { error.textContent = text; error.hidden = false; error.scrollIntoView({ block: 'center' }); };
    const grams = Number(serving.value);
    if (!name.value.trim()) return fail('Give the food a name.');
    if (!(grams > 0)) return fail('Enter the serving size in grams, as printed on the label.');
    if (inputs[0].value === '') return fail('Enter the calories.');

    const food = { id: -Date.now(), name: name.value.trim(), perTsp: null, each: null,
      per100: inputs.map(i => (i.value === '' ? null : Number(i.value) * 100 / grams)) };
    if (measure.value.trim()) {
      const m = parseLine(measure.value.trim() + (/[a-z]\s*$/i.test(measure.value) ? ' x' : ' item'));
      if (m.amount && m.unit && m.unit.kind === 'volume') food.perTsp = grams / (m.amount * m.unit.size);
      else if (m.amount) food.each = grams / m.amount;
      else return fail('Write the measure like “1/4 cup” or “1 slice”, or leave it blank.');
    }
    const next = JSON.parse(JSON.stringify(nutri));
    next.foods.push(food);
    next.matches[parseLine(line).key] = food.id;
    delete next.grams[line];
    if (saveNutrition(next)) location.replace('#/nutrition/' + recipe.id);
  };

  show(
    button('‹ Back', () => go(`#/match/${recipe.id}/${index}`), 'back'),
    el('h1', null, 'Add a food'),
    el('p', { class: 'muted' }, 'Copy the numbers for one serving from the package. Leave blank anything the label doesn’t show.'),
    el('form', { novalidate: '', onsubmit: save },
      ...field(name, 'Name'),
      ...field(serving, 'Serving size in grams'),
      ...field(measure, 'Same serving as a measure (optional)'),
      ...NUTRIENTS.flatMap(([n, unit], i) => field(inputs[i], unit ? `${n} (${unit})` : n)),
      error,
      el('button', { type: 'submit', class: 'button primary' }, 'Save food'))
  );
}

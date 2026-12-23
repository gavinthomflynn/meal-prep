'use strict';

/* The weekly plan.
   A "batch" is one cooking session of one recipe: the day it is cooked, how many
   servings it makes, and which meals eat it (one serving each). */

const PLAN_KEY = 'mealprep.plan';
const DEFAULT_PREP_DAYS = [0, 4];  // Sunday and Thursday (0 = Sunday)
const KEEP_DAYS = 4;               // used when a recipe doesn't say how long it lasts
const FREEZER_DAYS = 14;           // how far ahead frozen portions can be planned
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

let planFailed = false;
let plan = loadPlan();
let weekStart = mondayOf(dateKey(new Date()));

/* ---------- Dates (kept as "2026-03-09" text) ---------- */

function dateKey(d) {
  const two = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
function toDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
function addDays(key, n) {
  const d = toDate(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
function mondayOf(key) {
  return addDays(key, -((toDate(key).getDay() + 6) % 7));
}
function isDate(key) {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && dateKey(toDate(key)) === key;
}
const niceDate = key => toDate(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/* ---------- Saving and loading ---------- */

function cleanPrepDays(days) {
  const good = Array.isArray(days) ? [...new Set(days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
  return good.length === 2 ? good : [...DEFAULT_PREP_DAYS];
}

function cleanBatch(b) {
  if (!b || typeof b.id !== 'string' || typeof b.recipeId !== 'string' || !isDate(b.cookDate)) return null;
  const meals = (Array.isArray(b.meals) ? b.meals : [])
    .filter(s => s && isDate(s.date) && MEALS.includes(s.meal))
    .map(s => ({ date: s.date, meal: s.meal }));
  if (!meals.length) return null;
  return { id: b.id, recipeId: b.recipeId, cookDate: b.cookDate, servings: Number(b.servings) > 0 ? Number(b.servings) : meals.length, meals,
    frozen: b.frozen === true };
}

function loadPlan() {
  try {
    const saved = JSON.parse(localStorage.getItem(PLAN_KEY) || '{}');
    return {
      prepDays: cleanPrepDays(saved.prepDays),
      batches: (saved.batches || []).map(cleanBatch).filter(Boolean)
    };
  } catch (e) {
    planFailed = true;
    return { prepDays: [...DEFAULT_PREP_DAYS], batches: [] };
  }
}

function savePlan(next) {
  if (planFailed) {
    alert('Your saved plan could not be read, so nothing was changed.');
    return false;
  }
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify(next));
  } catch (e) {
    alert('Could not save. Your device may be out of storage, or private browsing is on.');
    return false;
  }
  plan = next;
  return true;
}

/* ---------- Planning rules ---------- */

const batchAt = (batches, date, meal) =>
  batches.find(b => b.meals.some(s => s.date === date && s.meal === meal));

// The latest prep day before this date: you start eating the day after you cook.
function cookDateFor(date) {
  for (let back = 1; back <= 7; back++) {
    const day = addDays(date, -back);
    if (plan.prepDays.includes(toDate(day).getDay())) return day;
  }
  return null;
}

// Empty meals, from the tapped one onwards, until the servings or the days run out.
function fillMeals(date, meal, wanted, lastDay, servings) {
  const slots = [];
  const count = Math.max(1, Math.floor(servings));
  for (let day = date; day <= lastDay; day = addDays(day, 1)) {
    for (const m of MEALS) {
      if (slots.length >= count) return slots;
      const beforeStart = day === date && MEALS.indexOf(m) < MEALS.indexOf(meal);
      if (!beforeStart && wanted.includes(m) && !batchAt(plan.batches, day, m)) slots.push({ date: day, meal: m });
    }
  }
  return slots;
}

/* ---------- Is it still good? ---------- */

const keepDays = recipe => recipe.keeps || KEEP_DAYS;
const goodUntil = (recipe, cookDate) => addDays(cookDate, keepDays(recipe));
const weekday = key => DAY_NAMES[toDate(key).getDay()].slice(0, 3);
const dayText = n => n + (n === 1 ? ' day' : ' days');

// One line about a planned meal: still good, coming from the freezer, or too old.
function freshness(recipe, batch, date) {
  const last = goodUntil(recipe, batch.cookDate);
  const unset = recipe.keeps ? '' : ' (days not set)';
  if (date <= last) return { text: 'Good until ' + weekday(last) + unset, late: false };
  if (batch.frozen && recipe.freezes) return { text: 'From the freezer. Freeze it by ' + weekday(last) + unset, late: false };
  return { text: '⚠ Too old: only good until ' + niceDate(last) + unset, late: true };
}

const extraServings = b => Math.max(0, Math.floor(b.servings) - b.meals.length);
const extraText = n => n + (n === 1 ? ' extra serving' : ' extra servings') + ' to freeze or share';

function removeRecipeFromPlan(recipeId) {
  if (plan.batches.some(b => b.recipeId === recipeId)) {
    savePlan({ ...plan, batches: plan.batches.filter(b => b.recipeId !== recipeId) });
  }
}

// Adds a backup's plan to this one without deleting anything.
function mergePlan(incoming, knownIds) {
  const batches = new Map(plan.batches.map(b => [b.id, b]));
  let added = 0, updated = 0;
  for (const raw of Array.isArray(incoming.batches) ? incoming.batches : []) {
    const b = cleanBatch(raw);
    if (!b || !knownIds.has(b.recipeId)) continue;
    const old = batches.get(b.id);
    if (old) {
      if (JSON.stringify(old) === JSON.stringify(b)) continue;
      updated++;
      batches.set(b.id, b);
    } else {
      b.meals = b.meals.filter(s => !batchAt([...batches.values()], s.date, s.meal));
      if (!b.meals.length) continue;
      added++;
      batches.set(b.id, b);
    }
  }
  const prepDays = cleanPrepDays(incoming.prepDays);
  const same = (a, b) => [...a].sort().join() === [...b].sort().join();
  // Only worth asking about if you have set something up on this device.
  const inUse = plan.batches.length > 0 || !same(plan.prepDays, DEFAULT_PREP_DAYS);
  const daysChanged = inUse && !same(prepDays, plan.prepDays);
  return { next: { prepDays, batches: [...batches.values()] }, added, updated, daysChanged };
}

/* ---------- Screens ---------- */

const TAB_ICONS = {
  Recipes: '<path d="M12 6C9.5 4 6 4 3.5 5v13c2.500-1 6-1 8.500 1 2.500-2 6-2 8.500-1V5C18 4 14.500 4 12 6zM12 6v13"/>',
  Plan: '<rect x="3.500" y="5" width="17" height="15.500" rx="3"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  Shop: '<path d="M3 4h2.500l2 11h11l2-8H6.200"/><circle cx="9" cy="19.500" r="1.300"/><circle cx="17" cy="19.500" r="1.300"/>'
};

function tabs(current) {
  return el('nav', { class: 'tabs' },
    ...[['Recipes', '#/'], ['Plan', '#/plan'], ['Shop', '#/shop']].map(([label, hash]) => {
      const link = el('a', { class: 'tab', href: hash, 'aria-current': current === label ? 'page' : false });
      // Fixed drawings from the table above, never anything you typed.
      link.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + TAB_ICONS[label] + '</svg>';
      link.append(label);
      return link;
    }));
}

const recipeFor = id => recipes.find(r => r.id === id);

function showPlan() {
  const today = dateKey(new Date());
  const move = n => () => { weekStart = addDays(weekStart, n); showPlan(); };

  const days = [0, 1, 2, 3, 4, 5, 6].map(i => {
    const date = addDays(weekStart, i);
    const isPrep = plan.prepDays.includes(toDate(date).getDay());
    const cooking = plan.batches.filter(b => b.cookDate === date && recipeFor(b.recipeId));

    const rows = MEALS.map(meal => {
      const batch = batchAt(plan.batches, date, meal);
      const recipe = batch && recipeFor(batch.recipeId);
      const href = recipe ? `#/meal/${batch.id}/${date}/${meal}` : `#/add/${date}/${meal}`;
      const state = recipe && freshness(recipe, batch, date);
      if (!recipe) return el('a', { class: 'slot empty', href }, '+ Add ' + meal);
      const tone = state.late ? ' late' : state.text.startsWith('From') ? ' frozen' : '';
      return el('a', { class: 'slot' + tone, href },
        thumb(recipe),
        el('span', { class: 'card-text' },
          el('strong', null, recipe.name),
          el('span', { class: 'muted' }, capital(meal)),
          el('span', { class: 'pill' }, state.text)));
    });

    return el('section', { class: 'day' + (date === today ? ' today' : '') },
      el('h2', null, niceDate(date) + (date === today ? ' · Today' : '')),
      isPrep && el('p', { class: 'prep' }, 'Prep day'),
      cooking.length > 0 && el('p', { class: 'muted cook' }, 'Cook: ' + cooking.map(b => {
        const extra = extraServings(b);
        return recipeFor(b.recipeId).name + ' (' + b.servings + ' servings' + (extra ? ', ' + extra + ' extra' : '') + ')';
      }).join('; ')),
      el('div', { class: 'group' }, ...rows));
  });

  const prepSelect = index => {
    const select = el('select', {
      'aria-label': 'Prep day ' + (index + 1),
      onchange: () => {
        const prepDays = [...plan.prepDays];
        const day = Number(select.value);
        if (prepDays[1 - index] === day) {
          notice = { text: 'Pick two different prep days.', error: true };
        } else {
          prepDays[index] = day;
          savePlan({ ...plan, prepDays });
        }
        showPlan();
      }
    }, ...DAY_NAMES.map((n, i) => el('option', { value: i }, n)));
    select.value = plan.prepDays[index];
    return select;
  };

  show(
    tabs('Plan'),
    el('h1', { class: 'center' }, 'Weekly plan'),
    planFailed && el('p', { class: 'message error' }, 'Your saved plan could not be read. Nothing has been deleted.'),
    el('p', { class: 'muted center' }, 'Week of ' + niceDate(weekStart) + ' – ' + niceDate(addDays(weekStart, 6))),
    el('div', { class: 'weeks' },
      button('‹ Previous', move(-7)),
      button('This week', () => { weekStart = mondayOf(today); showPlan(); }),
      button('Next ›', move(7))),
    ...days,
    el('h2', null, 'Prep days'),
    el('div', { class: 'preps' }, prepSelect(0), prepSelect(1)),
    el('p', { class: 'muted' }, 'Changing these affects meals you add from now on.')
  );
}

function showAdd(date, meal) {
  const cookDate = cookDateFor(date);
  const matching = recipes.filter(r => r.mealTypes.includes(meal)).sort((a, b) => a.name.localeCompare(b.name));
  const heading = [
    button('‹ Plan', () => go('#/plan'), 'back'),
    el('h1', null, capital(meal) + ', ' + niceDate(date))
  ];

  if (!cookDate) {
    return show(...heading, el('p', { class: 'message error' },
      'There is no prep day before this meal. Change your prep days at the bottom of the plan.'));
  }

  show(
    ...heading,
    el('p', { class: 'muted' }, 'Cooked ' + niceDate(cookDate) + '. Pick a recipe.'),
    matching.length
      ? el('ul', { class: 'recipes' }, ...matching.map(r => {
          const tooOld = date > goodUntil(r, cookDate) && !r.freezes;
          return el('li', null,
            el('button', { type: 'button', class: 'pick', disabled: tooOld ? '' : false, onclick: () => showFill(r, date, meal, cookDate) },
              el('strong', null, r.name),
              el('span', { class: 'muted' }, servingText(r)),
              el('span', { class: 'fresh' }, tooOld ? 'Won’t last: good until ' + niceDate(goodUntil(r, cookDate))
                : date > goodUntil(r, cookDate) ? 'Would need freezing'
                : r.keeps ? 'Lasts ' + dayText(r.keeps) : 'Days not set')));
        }))
      : el('p', { class: 'muted' }, `You have no ${meal} recipes yet.`),
    matching.length ? null : button('Add a recipe', () => go('#/new'), 'primary')
  );
}

function showFill(recipe, date, meal, cookDate) {
  const servings = el('input', { type: 'number', id: 'batch-servings', min: '1', step: 'any', inputmode: 'decimal' });
  servings.value = recipe.servings;
  const choices = MEALS.filter(m => m === meal || recipe.mealTypes.includes(m));
  const boxes = choices.map(m => {
    const box = el('input', { type: 'checkbox', value: m, onchange: () => preview() });
    box.checked = m === meal;
    return box;
  });

  const last = goodUntil(recipe, cookDate);
  const freeze = recipe.freezes && el('input', { type: 'checkbox', onchange: () => preview() });
  if (freeze) freeze.checked = date > last;

  const summary = el('div', { role: 'status' });
  const add = el('button', { type: 'button', class: 'button primary' }, 'Add to plan');
  let slots = [];

  function preview() {
    const count = Number(servings.value);
    const wanted = boxes.filter(b => b.checked).map(b => b.value);
    const frozen = Boolean(freeze && freeze.checked);
    slots = count > 0 ? fillMeals(date, meal, wanted, frozen ? addDays(cookDate, FREEZER_DAYS) : last, count) : [];
    add.disabled = !slots.length;
    const extra = slots.length ? extraServings({ servings: count, meals: slots }) : 0;
    summary.replaceChildren(
      el('h2', null, slots.length ? 'This will fill' : 'Nothing to fill. Check the meals, servings and freezing.'),
      el('ul', { class: 'ingredients' }, ...slots.map(s => el('li', null,
        niceDate(s.date) + ' · ' + capital(s.meal) + (s.date > last ? ' · from the freezer' : '')))),
      ...(extra ? [el('p', { class: 'muted' }, extraText(extra) + '.')] : []));
  }

  servings.addEventListener('input', preview);
  add.addEventListener('click', () => {
    const batch = { id: newId(), recipeId: recipe.id, cookDate, servings: Number(servings.value), meals: slots,
      frozen: slots.some(s => s.date > last) };
    if (!savePlan({ ...plan, batches: [...plan.batches, batch] })) return;
    notice = { text: 'Added to your plan.' };
    location.replace('#/plan');
  });

  show(
    button('‹ Back', () => showAdd(date, meal), 'back'),
    el('h1', null, recipe.name),
    el('p', { class: 'muted' }, 'Cooked ' + niceDate(cookDate) + '. One serving per meal. Good until ' + niceDate(last)
      + (recipe.keeps ? '.' : ' (days not set, so using ' + KEEP_DAYS + ').')),
    el('label', { class: 'field', for: 'batch-servings' }, 'Servings you will cook'), servings,
    el('fieldset', null,
      el('legend', null, 'Which meals should it fill?'),
      el('div', { class: 'checks' }, ...boxes.map(b => el('label', null, b, capital(b.value))))),
    freeze ? el('label', { class: 'check' }, freeze, 'Freeze portions eaten after ' + weekday(last)) : null,
    summary,
    add
  );
  preview();
}

function showMeal(batch, date, meal) {
  const recipe = recipeFor(batch.recipeId);
  const finish = (batches, text) => {
    if (!savePlan({ ...plan, batches })) return;
    notice = { text };
    location.replace('#/plan');
  };
  const extra = extraServings(batch);
  const state = freshness(recipe, batch, date);

  show(
    ...hero(recipe, capital(meal) + ', ' + niceDate(date), button('‹ Plan', () => go('#/plan'), 'back')),
    el('p', null, `Cooked ${niceDate(batch.cookDate)}: ${batch.servings} servings.` + (extra ? ` ${extraText(extra)}.` : '')),
    el('p', { class: state.late ? 'message error' : 'message' }, state.text),
    el('h2', null, 'How to store it'),
    el('p', { class: recipe.storage ? 'note' : 'muted' }, recipe.storage || 'No storage note yet. Add one by editing the recipe.'),
    recipe.freezes ? button(batch.frozen ? 'I didn’t freeze this batch' : 'I froze the later portions', () => {
      if (savePlan({ ...plan, batches: plan.batches.map(b => (b.id === batch.id ? { ...b, frozen: !batch.frozen } : b)) })) render();
    }) : null,
    el('a', { class: 'button primary', href: '#/recipe/' + recipe.id }, 'View recipe'),
    el('h2', null, 'This batch is planned for'),
    el('ul', { class: 'ingredients' }, ...batch.meals.map(s => el('li', null, niceDate(s.date) + ' · ' + capital(s.meal)))),
    button('Remove this meal only', () => {
      const meals = batch.meals.filter(s => !(s.date === date && s.meal === meal));
      finish(meals.length
        ? plan.batches.map(b => (b.id === batch.id ? { ...b, meals } : b))
        : plan.batches.filter(b => b.id !== batch.id), 'Meal removed.');
    }),
    button('Remove the whole batch', () => {
      if (!confirm('Remove all meals from this batch of “' + recipe.name + '”?')) return;
      finish(plan.batches.filter(b => b.id !== batch.id), 'Batch removed.');
    }, 'danger')
  );
}

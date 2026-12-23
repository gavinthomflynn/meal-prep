'use strict';

/* Recipe ideas: a hand-picked collection in ideas.json. */

const IDEAS_KEY = 'mealprep.ideas';
// Too common to say two recipes have something in common.
const EVERYDAY = /^(salt|pepper|black pepper|ground black pepper|water|cooking spray|nonstick cooking spray|oil|olive oil|vegetable oil|sugar|ice cube)\b/;

let ideaData = null;
let ideaFilter = 'all';
let hiddenIdeas = loadHidden();

function loadHidden() {
  try {
    const saved = JSON.parse(localStorage.getItem(IDEAS_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter(x => typeof x === 'string') : [];
  } catch (e) {
    return [];
  }
}

function saveHidden(list) {
  try {
    localStorage.setItem(IDEAS_KEY, JSON.stringify(list));
  } catch (e) {
    alert('Could not save. Your device may be out of storage, or private browsing is on.');
    return false;
  }
  hiddenIdeas = list;
  return true;
}

function withIdeas(draw) {
  if (ideaData) return draw();
  const hash = location.hash;
  show(tabs('Ideas'), el('p', { class: 'muted' }, 'Loading ideas…'));
  fetch('ideas.json')
    .then(r => { if (!r.ok) throw new Error('missing'); return r.json(); })
    .then(data => { ideaData = data; if (location.hash === hash) render(); }, () => {
      if (location.hash === hash) show(tabs('Ideas'), el('p', { class: 'message error' }, 'Ideas could not be loaded. Connect to the internet and try again.'));
    });
}

const mainName = line => plainName(parseLine(line).name).replace(DESCRIBERS, ' ').replace(/\s+/g, ' ').trim();
const isSaved = idea => recipes.some(r => r.link === idea.link);

// The ingredients of an idea that also appear in your recipes.
function shared(idea, yours) {
  return [...new Set(idea.ingredients.map(mainName))].filter(n => n && !EVERYDAY.test(n) && yours.has(n));
}

function showIdeas() {
  withIdeas(() => {
    const yours = new Set(recipes.flatMap(r => r.ingredients.map(mainName)));
    const open = ideaData.recipes.filter(i => !isSaved(i));
    const shown = open
      .filter(i => !hiddenIdeas.includes(i.id) && (ideaFilter === 'all' || i.mealTypes.includes(ideaFilter)))
      .map(i => ({ idea: i, common: shared(i, yours) }))
      .sort((a, b) => b.common.length - a.common.length || a.idea.name.localeCompare(b.idea.name));
    const hiddenCount = open.filter(i => hiddenIdeas.includes(i.id)).length;

    show(
      tabs('Ideas'),
      el('h1', null, 'Ideas'),
      el('div', { class: 'filters' }, ...['all', ...MEALS].map(m => el('button', {
        type: 'button', class: 'button', 'aria-pressed': String(ideaFilter === m),
        onclick: () => { ideaFilter = m; showIdeas(); }
      }, capital(m)))),
      el('ul', { class: 'recipes' }, ...shown.map(({ idea, common }) => el('li', null,
        el('a', { href: '#/idea/' + idea.id },
          el('strong', null, idea.name),
          el('span', { class: 'muted' }, mealText(idea) + ' · ' + servingText(idea)),
          common.length > 0 && el('span', { class: 'uses' }, 'You already use: ' + common.slice(0, 3).join(', ') + (common.length > 3 ? '…' : '')))))),
      !shown.length && el('p', { class: 'muted' }, 'No more ideas here.'),
      hiddenCount > 0 && button(`Show ${hiddenCount} hidden`, () => { if (saveHidden([])) showIdeas(); }),
      el('p', { class: 'muted' }, 'Recipes from: ' + ideaData.source + ' Also the U.S. Department of Veterans Affairs (nutrition.va.gov). Meat dishes only, with no fish, and no cheese except cheddar or American.')
    );
  });
}

function showIdea(id) {
  withIdeas(() => {
    const idea = ideaData.recipes.find(i => i.id === id);
    if (!idea) return showIdeas();
    const saved = recipes.find(r => r.link === idea.link);
    show(
      button('‹ Ideas', () => go('#/ideas'), 'back'),
      el('h1', null, idea.name),
      el('p', { class: 'muted' }, mealText(idea) + ' · ' + servingText(idea)),
      el('a', { class: 'button', href: idea.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open original recipe ↗'),
      saved
        ? el('a', { class: 'button primary', href: '#/recipe/' + saved.id }, 'Saved. View in your recipes')
        : button('Save to my recipes', () => {
            const recipe = clean({ ...idea, id: newId() });
            if (!save([...recipes, recipe])) return;
            notice = { text: 'Saved to your recipes.' };
            location.replace('#/recipe/' + recipe.id);
          }, 'primary'),
      !saved && button('Not for me', () => {
        if (saveHidden([...new Set([...hiddenIdeas, idea.id])])) location.replace('#/ideas');
      }),
      el('h2', null, 'Ingredients'),
      el('ul', { class: 'ingredients' }, ...idea.ingredients.map(i => el('li', null, i))),
      el('p', { class: 'muted' }, 'Source: ' + (idea.source || ideaData.source))
    );
  });
}

'use strict';

/* Recipe photos. They are kept in the browser's larger store (IndexedDB),
   one small JPEG per recipe, so they don't crowd out your recipes. */

let photos = {};            // recipe id -> picture as text ("data:image/jpeg;base64,...")
let photosFailed = false;

const isPhoto = v => typeof v === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(v);

function photoStore(mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('mealprep', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('photos');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('photos', mode);
      const result = work(tx.objectStore('photos'));
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function loadPhotos() {
  try {
    const found = {};
    await photoStore('readonly', store => {
      store.openCursor().onsuccess = event => {
        const cursor = event.target.result;
        if (!cursor) return;
        if (isPhoto(cursor.value)) found[cursor.key] = cursor.value;
        cursor.continue();
      };
    });
    photos = { ...found, ...photos };
  } catch (e) {
    photosFailed = true;
  }
}

// Saves (or, with no picture, removes) the photos given as { recipeId: picture }.
async function savePhotos(changes) {
  try {
    await photoStore('readwrite', store => {
      for (const [id, picture] of Object.entries(changes)) {
        if (picture) store.put(picture, id);
        else store.delete(id);
      }
    });
  } catch (e) {
    alert('The photo could not be saved. Your device may be out of storage, or private browsing is on.');
    return false;
  }
  for (const [id, picture] of Object.entries(changes)) {
    if (picture) photos[id] = picture;
    else delete photos[id];
  }
  return true;
}

// Shrinks a picture from your phone to at most 900 pixels on its long side.
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.78));
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not a picture')); };
    image.src = url;
  });
}

// The small square beside a recipe: its photo, or a bowl if it has none.
function thumb(recipe) {
  if (photos[recipe.id]) return el('img', { class: 'thumb', src: photos[recipe.id], alt: '' });
  const blank = el('span', { class: 'thumb blank', 'aria-hidden': 'true' });
  // A fixed drawing, never anything you typed.
  blank.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3.5 12h17a8.500 7.500 0 0 1-17 0zM9 3.500c-1 1.500 1 2.500 0 4.500M13 3.500c-1 1.500 1 2.500 0 4.500"/></svg>';
  return blank;
}

// The top of a recipe or meal screen: a large photo with the name on it.
function hero(recipe, detail, back) {
  if (!photos[recipe.id]) return [back, el('h1', null, recipe.name), el('p', { class: 'muted' }, detail)];
  return [el('div', { class: 'hero' },
    el('img', { src: photos[recipe.id], alt: '' }),
    back,
    el('div', { class: 'hero-text' }, el('h1', null, recipe.name), el('p', null, detail)))];
}

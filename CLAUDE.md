# Meal prep app: overall goals

## Rule

Only build the step I ask for, and don't start the next one until I say so.

## About

- For one person, used on my iPhone from a home screen icon
- Hosted free on GitHub Pages
- Plain HTML, CSS and JavaScript
- My data stays on my device, with export and import for backup
- No paid services. No API keys or personal data in the code.

## Step 1: Recipes

- Add, view, edit and delete recipes
- Name, link to the original, meal type, servings, ingredients

## Step 2: Weekly plan

- Breakfast, lunch and dinner for each day
- Two prep days a week (Thursday and Sunday, changeable)
- Spread leftovers across days based on servings

## Step 3: Shopping list

- One list per prep day, made from the plan
- Combine matching ingredients and scale the amounts
- Check off items and mark what I already have

## Step 4: Deals

- 4A: Food Lion and Publix deals, typed in or pasted as text
- Review screen before saving, and expired deals hidden
- 4B: Rank my saved recipes by what's on sale

## Step 5: Nutrition

- Full nutrition label per serving, marked as an estimate

## Step 6: Suggestions

- Suggest new recipes with links to the originals
- Let me save the ones I like

## Note for updates

The app keeps an offline copy. After changing any app file, raise VERSION in sw.js (and the ?v= numbers in index.html), or phones will keep showing the old one.

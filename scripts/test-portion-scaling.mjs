import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadStaticData, RecipeRepository } from '../js/data/loader.js';
import { ShoppingListAggregator } from '../js/core/shopping-list.js';
import { formatStepInputText, producerMap } from '../js/utils/derived-inputs.js';
import { formatNiceAmount } from '../js/utils/helpers.js';
import { isScalable } from '../js/utils/catalog-ui.js';

globalThis.fetch = async (input) => {
  const url = new URL(input);
  assert.equal(url.protocol, 'file:');
  url.search = '';
  try { return new Response(await readFile(url)); }
  catch (error) {
    if (error.code === 'ENOENT') return new Response(null, { status: 404 });
    throw error;
  }
};
let missingMixes = [];
globalThis.localStorage = { getItem: key =>
  key === 'yessy.spiceMixMissing.v1' ? JSON.stringify(missingMixes) : null,
};

const { unitMap, baseIngredientMap, ingredientTagsData, catalog, spiceData } = await loadStaticData();
const repo = () => new RecipeRepository(unitMap, baseIngredientMap, spiceData);
const kåldolmar = 'kaldolmar_graddsas_potatismos';
const { graph, basePortions } = await repo().loadMaster(kåldolmar);
const approx = (actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) <= Math.max(1, Math.abs(expected)) * 1e-10,
    `${label}: expected ${expected}, got ${actual}`);
};

for (const [portions, label] of [[2, '630 g'], [4, '1,3 kg'], [6, '1,9 kg'], [8, '2,5 kg']]) {
  const scale = portions / basePortions;
  const g = graph.scaleAll(scale);
  const list = new ShoppingListAggregator(unitMap, baseIngredientMap, ingredientTagsData);
  list.addRecipe(g.get(kåldolmar), g);
  const items = Object.values(list.getByTag()).flat();
  const cabbage = items.find(row => row.ingredientId === 'white_cabbage');
  const expected = `1 helt huvud (ca ${label})`;
  assert.equal(list.formatAmount(cabbage.amount, cabbage.unit), expected);
  approx(cabbage.amount, 1900 * scale, 'cabbage mass');
  approx(items.find(row => row.ingredientId === 'mixed_mince').amount, 800 * scale, 'mince');
  approx(items.find(row => row.ingredientId === 'potato').amount, 1500 * scale, 'potatoes');
  const prep = g.get(kåldolmar + '__cored_cabbage');
  const producers = producerMap(g.recipes);
  assert.equal(formatStepInputText(prep.inputs[0], producers), expected + ' Vitkål');
  const bakedId = kåldolmar + '__baked_dolmar';
  const splits = g.recipes.flatMap(recipe => recipe.inputs.filter(i => i.ingredient.id === bakedId));
  assert.deepEqual(splits.map(i => formatStepInputText(i, producers).split(' ')[0]).sort(), ['⅕', '⅘'].sort());
}
assert.equal(formatNiceAmount(0.5, 'huvud'), '½ huvud', 'fractional heads still supported elsewhere');

assert.equal(formatNiceAmount(0.17, 'tsk'), '0,17 tsk');

const scalable = catalog.filter(isScalable);
for (const mixMode of [[], Object.keys(spiceData.mixIngredients)]) {
  missingMixes = mixMode;
  const repository = repo();
  for (const entry of scalable) {
    const { graph: base, root, basePortions: servings } = await repository.loadMaster(entry.id);
    const ref = base.computeBaseIngredientTotals(root);
    for (let n = 2; n <= 8; n++) {
      const mult = n / servings;
      const scaled = base.scaleAll(mult);
      const got = scaled.computeBaseIngredientTotals(scaled.get(entry.id));
      assert.deepEqual(got.units, ref.units, entry.id);
      for (const [id, quantity] of Object.entries(ref.totals)) {
        approx(got.totals[id], quantity * mult, `${entry.id} @ ${n}: ${id}`);
      }
    }
  }
}
console.log(`Kåldolmar and ${scalable.length} scalable recipes passed (both mix preferences, 2–8 portions).`);

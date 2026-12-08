import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadStaticData, RecipeRepository } from '../js/data/loader.js';
import { Scheduler } from '../js/models/scheduler.js';
import { ShoppingListAggregator } from '../js/core/shopping-list.js';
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
globalThis.localStorage = { getItem: () => null };

const data = await loadStaticData();
const id = 'pralinask_fyra_smaker';
const catalog = data.catalog.find(entry => entry.id === id);
assert.equal(isScalable(catalog), false);
assert.equal(catalog.basePortions, 48);
const repository = new RecipeRepository(data.unitMap, data.baseIngredientMap, data.spiceData);
const { graph, root } = await repository.loadMaster(id);
const list = new ShoppingListAggregator(data.unitMap, data.baseIngredientMap, data.ingredientTagsData);
list.addRecipe(root, graph);
const items = Object.values(list.getByTag()).flat();
const item = id => items.find(entry => entry.ingredientId === id);
assert.equal(item('dark_couverture').amount, 880); // 750 shared + 55 raspberry + 75 saffron
assert.equal(item('white_chocolate').amount, 55); // elderflower filling only
assert.equal(item('lemon').amount, 1);
const cabbageId = 'kaldolmar_graddsas_potatismos';
const cabbage = await repository.loadMaster(cabbageId);
const twoPortions = cabbage.graph.scaleAll(2 / cabbage.basePortions);
for (const pair of [
  [[root, graph], [twoPortions.get(cabbageId), twoPortions]],
  [[twoPortions.get(cabbageId), twoPortions], [root, graph]],
]) {
  const joint = new ShoppingListAggregator(data.unitMap, data.baseIngredientMap, data.ingredientTagsData);
  for (const [recipe, g] of pair) joint.addRecipe(recipe, g);
  const cream = [...joint.aggregated.values()].filter(e => e.ingredientId === 'whipping_cream');
  assert.equal(cream.length, 2);
  const weight = cream.find(e => e.unit.type === 'weight');
  assert.ok(Math.abs(weight.unit.toBaseUnit(weight.amount) - 108) < 1e-8);
  const volume = cream.find(e => e.unit.type === 'volume');
  assert.ok(Math.abs(volume.unit.toBaseUnit(volume.amount) - 100) < 1e-8);
  assert.deepEqual(cream.map(e => e.sources.size), [1, 1]);
}
const key = name => id + '__' + name;
const shell = graph.get(key('shells'));
assert.equal(shell.inputs[0].amount, 750);
assert.equal(shell.equipment.find(e => e.type === 'pralinform').count, 2);
const filled = graph.get(key('filled'));
assert.deepEqual(filled.inputs.map(i => i.ingredient.id), [
  'shells', 'caramel', 'raspberry_ganache', 'lime_curd', 'elderflower', 'saffron',
].map(key));
assert.deepEqual(graph.get(key('capped')).inputs.map(i => i.ingredient.id), [filled.id]);

for (const cooks of [1, 2]) {
  const result = new Scheduler(root, graph.getSubtreeRecipes(root), { cooks, prepFirst: false }).getSchedule();
  const byId = new Map(result.nodes.map(node => [node.id, node]));
  assert.equal(byId.size, 10);
  const fill = byId.get(filled.id);
  for (const id of fill.deps) {
    const prep = byId.get(id);
    assert.ok(fill.start >= prep.start + prep.totalDuration);
  }
  const cap = byId.get(key('capped'));
  assert.ok(cap.start >= fill.start + fill.totalDuration);
  assert.ok(Number.isFinite(result.totalTime));
}
console.log('Pralinask: 48 praliner, en chokladsats för skal och lock, fyra grupper och korrekt ordning med en eller två kockar.');

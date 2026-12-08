import { AppState } from './core/state.js?v=20261113g27';
import { parseHash, setHash } from './core/router.js?v=20261113g27';
import { loadStaticData, RecipeRepository } from './data/loader.js?v=20261208praliner54';
import { AppShell } from './views/app-shell.js?v=20261113g27';
import { RecipeChrome } from './views/recipe-selector.js?v=20261113g27';
import { isScalable } from './utils/catalog-ui.js?v=20261113g27';
import { BrowseView } from './views/browse-view.js?v=20261113g27';
import { OverviewModal } from './views/overview-modal.js?v=20261113g27';
import { FlowGraph } from './views/flow-graph.js?v=20261113g27';
import { CookingView } from './views/cooking-view.js?v=20261208yessy';
import { ShoppingSidebar } from './views/shopping-view.js?v=20261208yessy';
import { Timer } from './views/timer.js';
import { spiceMixTogglesHtml } from './views/spice-mix-ui.js?v=20261113g27';
import { setMixMissing } from './core/spice-prefs.js?v=20261113g27';
import { SpiceView } from './views/spice-view.js?v=20261113g27';
import { PantryView } from './views/pantry-view.js?v=20261113g27';
import { onLikelyHaveChange } from './core/pantry-have.js?v=20261113g27';
import * as UserState from './core/user-recipe-state.js?v=20261113g27';
import { initSync, hasAuthRedirect, onAuthChange } from './core/sync.js?v=20261113g27';
import * as Household from './core/household.js?v=20261113g27';
import { AccountView } from './views/account-view.js?v=20261113g27';
import { InboxView } from './views/inbox-view.js?v=20261113g27';
import { WeekView } from './views/week-view.js?v=20261113g27';
import { ShoppingPage } from './views/shopping-page.js?v=20261208yessy';
import { renderCookExtras, bindCookExtras } from './views/journal-ui.js?v=20261113g27';
import { initAuthUi } from './views/auth-ui.js?v=20261113g27';
import { initThemeToggle } from './utils/theme.js?v=20261113g27';
import { initBackToTop } from './utils/back-to-top.js?v=20261113g27';
import { initCookFocus } from './core/cook-focus.js?v=20261113g27';

initThemeToggle(null);
initBackToTop();
initCookFocus();

async function bootstrap() {
  const { unitMap, baseIngredientMap, ingredientTagsData, catalog, spiceData } = await loadStaticData();
  const repository = new RecipeRepository(unitMap, baseIngredientMap, spiceData);
  const baseIngredients = Object.values(baseIngredientMap);
  const catalogById = Object.fromEntries(catalog.map(c => [c.id, c]));
  UserState.loadCatalogMarks(catalog);

  const state = new AppState();
  state.currentPhase = 'browse';

  // Account sync (optional). If we are returning from a magic link, wait for the
  // session exchange and URL cleanup before the hash router runs.
  const syncReady = initSync({ state });
  initAuthUi(document.getElementById('auth'));
  if (hasAuthRedirect()) {
    await Promise.race([syncReady, new Promise(r => setTimeout(r, 6000))]);
  }

  const shell = new AppShell(state);
  const spiceView = new SpiceView(document.getElementById('view-spices'));
  const pantryView = new PantryView(document.getElementById('view-pantry'), { ingredients: baseIngredientMap });
  const mixNames = Object.fromEntries(Object.entries(spiceData.mixIngredients || {}).map(([id, m]) => [id, m.name]));
  const accountView = new AccountView(document.getElementById('view-account'), { state, catalog, mixNames });
  state.on('phase', (p) => { if (p !== 'account') accountView.hide(); });
  const inboxView = new InboxView(document.getElementById('view-inbox'), { catalog });
  state.on('phase', (p) => { if (p !== 'inbox') inboxView.hide(); });
  const weekView = new WeekView(document.getElementById('view-week'), {
    state, catalog, onOpenOverview: (id) => modal.open(id),
  });
  state.on('phase', (p) => { if (p !== 'week') weekView.hide(); });
  const shopPage = new ShoppingPage(document.getElementById('view-shop'), {
    state, catalog, unitMap, baseIngredientMap, tagsData: ingredientTagsData, repository, onOpenOverview: (id) => modal.open(id),
  });
  state.on('phase', (p) => { if (p !== 'shop') shopPage.hide(); });
  const cookingView = new CookingView(state);
  const flowGraph = new FlowGraph({
    onNodeClick: (recipeId) => cookingView.scrollToGroup(recipeId),
  });
  const shoppingSidebar = new ShoppingSidebar(
    state, catalog, unitMap, baseIngredientMap, ingredientTagsData, repository
  );
  const chrome = new RecipeChrome(state, catalog);

  let current = null;
  let lastScalablePortions = null;
  let loadToken = 0;
  /** Guard: ignore syncHash while applying a URL hash (avoids loops). */
  let applyingHash = false;
  /** False until initial hash applied — prevents boot phase reset from clobbering deep links. */
  let routingReady = false;

  async function ensureLoaded(masterId) {
    if (!masterId) return null;
    const token = ++loadToken;
    const loaded = await repository.loadMaster(masterId);
    if (token !== loadToken) return null;
    const previous = current;
    const wasFixed = previous && !isScalable(catalogById[previous.masterId]);
    const scalable = isScalable(catalogById[masterId]);
    if (!scalable && previous && !wasFixed) {
      lastScalablePortions = state.currentPortions;
    }
    state.setBasePortions(loaded.basePortions);
    // A fixed batch yield (e.g. 48 pralines) is not a dinner portion choice.
    if (!scalable) state.portionScale = 1;
    else if (wasFixed) state.portionScale = (lastScalablePortions ?? loaded.basePortions) / loaded.basePortions;
    chrome.setScalable(scalable);
    current = loaded;
    return loaded;
  }

  function applyPortions(portions) {
    if (!Number.isFinite(portions) || portions < 2) return;
    if (!isScalable(catalogById[state.selectedRecipeId])) return;
    const base = state.basePortions || 4;
    state.portionScale = portions / base;
  }

  /**
   * @param {{ softUpdate?: boolean, autoScroll?: boolean, preserveScroll?: boolean }} [opts]
   */
  function updateUI(opts = {}) {
    if (!current || !state.selectedRecipeId) return;
    if (current.masterId !== state.selectedRecipeId) return;

    const preserveScroll = opts.preserveScroll !== false;
    const scrollY = preserveScroll ? window.scrollY : 0;

    const scale = state.portionScale;
    const scaledGraph = current.graph.scaleAll(scale);
    const root = scaledGraph.get(state.selectedRecipeId);
    if (!root) return;

    const subtree = scaledGraph.getSubtreeRecipes(root);
    const schedOpts = state.schedulerOptions;
    const entry = catalogById[state.selectedRecipeId] || null;

    if (state.currentPhase === 'cooking') {
      // Flow graph at top of Matlagning; updates with prep-first / 2-cooks and step progress
      const { schedule, progress } = cookingView.render(root, subtree, scaledGraph, baseIngredients, schedOpts, {
        images: current.images,
        nutrition: current.nutrition,
        recipeName: root.name,
        portionScale: scale,
        currentPortions: state.currentPortions,
        catalogEntry: entry,
        softUpdate: !!opts.softUpdate,
        autoScroll: !!opts.autoScroll,
      }) || {};
      flowGraph.render(root, schedule, schedOpts, progress);
      $('#cook-spice-mixes').html(spiceMixTogglesHtml(current.spiceMixes, scale));
      renderCookExtras(state.selectedRecipeId, { cooks: schedOpts.cooks });
      Timer.initAll($('#cooking-steps'));
    }

    if (preserveScroll) {
      // Restore after DOM rebuild so Preppa först / 2 kockar don't jump the page.
      // Double-rAF beats focus/layout clamping that can run after synchronous scrollTo.
      const y = scrollY;
      const restore = () => { window.scrollTo(0, y); };
      restore();
      requestAnimationFrame(() => {
        restore();
        requestAnimationFrame(restore);
      });
    }
  }

  function handleStepChange(recipeId) {
    if (!current) return;
    const scale = state.portionScale;
    const scaledGraph = current.graph.scaleAll(scale);
    const root = scaledGraph.get(state.selectedRecipeId);
    if (!root) return;
    const subtree = scaledGraph.getSubtreeRecipes(root);
    const recipe = subtree.find(r => r.outputIngredient.id === recipeId);
    if (!recipe) return;

    const allDone = state.areAllRecipeStepsComplete(recipeId, recipe);
    const isChecked = state.isIngredientChecked(recipeId);

    if (allDone && !isChecked) {
      state.addCheckedIngredient(recipeId);
    } else if (!allDone && isChecked) {
      state.removeCheckedIngredient(recipeId);
    }

    // Soft patch: keep step images/timers; preserve scroll
    updateUI({ softUpdate: true, preserveScroll: true });
  }

  async function selectAndGo(id, phase, portions) {
    if (state.selectedRecipeId !== id) {
      state.resetCookingState();
      state.selectedRecipeId = id;
    }
    await ensureLoaded(id);
    if (portions != null) applyPortions(portions);
    state.currentPhase = phase;
    // Initial cook entry: allow scroll-to-current; later updates preserve scroll
    updateUI({ autoScroll: phase === 'cooking', preserveScroll: false });
    syncHashFromApp({ replace: false });
  }

  /**
   * Reflect current app view in the URL hash (shareable deep links).
   * @param {{ replace?: boolean }} [opts]
   */
  function syncHashFromApp(opts = {}) {
    if (applyingHash || !routingReady) return;
    const replace = opts.replace !== false;

    if (state.currentPhase === 'spices') {
      setHash('kryddor', null, { replace });
      return;
    }
    if (state.currentPhase === 'pantry') {
      setHash('skafferi', null, { replace });
      return;
    }
    if (state.currentPhase === 'account') {
      setHash('konto', null, { replace });
      return;
    }
    if (state.currentPhase === 'inbox') {
      setHash('inkorg', null, { replace });
      return;
    }
    // Översikt opened from the Inköpslista page stays on top of it; closing returns there
    if (state.currentPhase === 'shop') {
      if (modal.isOpen() && modal.recipeId) setHash('overview', modal.recipeId, { replace });
      else setHash('inkop', shopPage.code, { replace });
      return;
    }
    // Översikt opened from Veckoplaneraren stays on top of it; closing returns to #vecka
    if (state.currentPhase === 'week') {
      if (modal.isOpen() && modal.recipeId) setHash('overview', modal.recipeId, { replace });
      else setHash('vecka', null, { replace });
      return;
    }
    if (state.currentPhase === 'cooking' && state.selectedRecipeId) {
      setHash('cook', state.selectedRecipeId, { replace });
      return;
    }
    if (modal.isOpen() && modal.recipeId) {
      setHash('overview', modal.recipeId, { replace });
      return;
    }
    setHash('browse', null, { replace });
  }

  /**
   * Apply location.hash → app state (boot + hashchange / back-forward).
   */
  async function applyHashFromLocation({ replaceUnknown = true } = {}) {
    const { route, masterId } = parseHash();
    applyingHash = true;
    try {
      if (route === 'cook') {
        if (!masterId || !catalogById[masterId]) {
          console.warn('[router] Unknown cook masterId:', masterId);
          if (modal.isOpen()) modal.close({ silent: true });
          state.currentPhase = 'browse';
          if (replaceUnknown) setHash('browse', null, { replace: true });
          return;
        }
        if (modal.isOpen()) modal.close({ silent: true });
        try {
          await selectAndGo(masterId, 'cooking');
        } catch (err) {
          console.warn('[router] Failed to open cook for', masterId, err);
          state.currentPhase = 'browse';
          if (replaceUnknown) setHash('browse', null, { replace: true });
        }
        return;
      }

      // Invite links: #join/CODE (household) and #friend/CODE open Mitt konto with the invite on top
      if (route === 'join' || route === 'friend') {
        if (modal.isOpen()) modal.close({ silent: true });
        state.currentPhase = 'account';
        accountView.showInvite(route, masterId);
        window.scrollTo(0, 0);
        return;
      }

      if (route === 'konto') {
        if (modal.isOpen()) modal.close({ silent: true });
        const was = state.currentPhase === 'account';
        state.currentPhase = 'account';
        accountView.show();
        if (!was) window.scrollTo(0, 0);
        return;
      }

      if (route === 'inkorg') {
        if (modal.isOpen()) modal.close({ silent: true });
        const was = state.currentPhase === 'inbox';
        state.currentPhase = 'inbox';
        inboxView.show();
        if (!was) window.scrollTo(0, 0);
        return;
      }

      if (route === 'inkop') {
        if (modal.isOpen()) modal.close({ silent: true });
        const was = state.currentPhase === 'shop';
        const prevCode = shopPage.code;
        state.currentPhase = 'shop';
        await shopPage.render(masterId);
        if (!was || prevCode !== masterId) window.scrollTo(0, 0);
        return;
      }

      if (route === 'vecka') {
        if (modal.isOpen()) modal.close({ silent: true });
        const was = state.currentPhase === 'week';
        state.currentPhase = 'week';
        await weekView.render();
        if (!was) window.scrollTo(0, 0);
        return;
      }

      if (route === 'skafferi') {
        if (modal.isOpen()) modal.close({ silent: true });
        const was = state.currentPhase === 'pantry';
        state.currentPhase = 'pantry';
        await pantryView.render();
        if (!was) window.scrollTo(0, 0);
        return;
      }

      if (route === 'kryddor') {
        if (modal.isOpen()) modal.close({ silent: true });
        const wasSpices = state.currentPhase === 'spices';
        state.currentPhase = 'spices';
        await spiceView.render();
        if (!wasSpices) window.scrollTo(0, 0);
        return;
      }

      if (route === 'overview') {
        if (!masterId || !catalogById[masterId]) {
          console.warn('[router] Unknown overview masterId:', masterId);
          if (modal.isOpen()) modal.close({ silent: true });
          state.currentPhase = 'browse';
          if (replaceUnknown) setHash('browse', null, { replace: true });
          return;
        }
        state.currentPhase = 'browse';
        try {
          await modal.open(masterId);
        } catch (err) {
          console.warn('[router] Failed to open overview for', masterId, err);
          if (modal.isOpen()) modal.close({ silent: true });
          if (replaceUnknown) setHash('browse', null, { replace: true });
        }
        return;
      }

      // browse / empty / unknown shape
      if (modal.isOpen()) modal.close({ silent: true });
      state.currentPhase = 'browse';
    } finally {
      applyingHash = false;
      // Ensure hash matches what we settled on (e.g. after selectAndGo)
      syncHashFromApp({ replace: true });
    }
  }

  const modal = new OverviewModal(state, catalog, repository, baseIngredients, {
    onCook: (id, portions) => selectAndGo(id, 'cooking', portions),
    // Prev/next inside the modal replaces the hash, so Back closes the översikt instead of stepping through recipes.
    onOpen: (_id, o) => {
      if (!applyingHash) syncHashFromApp({ replace: !!o?.nav });
    },
    getNavList: () => (state.currentPhase === 'week' ? weekView.pickIds()
      : state.currentPhase === 'shop' ? shopPage.recipeIds() : browse.filteredIds()),
    onClose: () => {
      if (!applyingHash) syncHashFromApp({ replace: false });
    },
  });

  const browse = new BrowseView(state, catalog, {
    onOpenOverview: (id) => modal.open(id),
  });

  // "Har inte mixen": remember per mix, rebuild graphs (mix step ↔ Blanda step) everywhere
  $(document).on('change', '.spice-mix-missing', function () {
    setMixMissing(String(this.getAttribute('data-mix')), this.checked);
  });
  window.addEventListener('spicemixchange', async () => {
    repository.cache.clear();
    try {
      if (modal.isOpen()) await modal.reload();
      if (state.currentPhase === 'cooking' && state.selectedRecipeId) {
        const loaded = await repository.loadMaster(state.selectedRecipeId);
        current = loaded;
        updateUI({ softUpdate: false, preserveScroll: true });
      } else if (current) {
        current = await repository.loadMaster(current.masterId);
      }
    } catch (err) {
      console.warn('[kryddmix] reload failed', err);
    }
    shoppingSidebar.render();
  });

  // Kitchen profile (plåtar / varmluft) changes the cook schedule and oven temperatures
  window.addEventListener('kitchenchange', () => {
    modal.refreshEquipment();
    if (state.currentPhase === 'cooking') updateUI({ softUpdate: false, preserveScroll: true });
  });

  // Skafferiet "Har hemma" (or Kryddskåpet) changed: re-mark rows as "hemma" everywhere
  onLikelyHaveChange(() => {
    modal.refreshHave();
    if (state.currentPhase === 'cooking') updateUI({ softUpdate: true, preserveScroll: true });
    shoppingSidebar.render();
    if (state.currentPhase === 'shop' && shopPage.visible) shopPage.render(shopPage.code);
  });

  bindCookExtras();
  shell.setFocusShoppingHandler(() => shoppingSidebar.focus());

  state.on('selectedRecipeId', async (id) => {
    if (!id) return;
    // Avoid double-work when selectAndGo already loaded
    if (!current || current.masterId !== id) {
      await ensureLoaded(id);
    }
    updateUI();
  });
  state.on('portionScale', () => updateUI());
  state.on('schedulerOptions', () => updateUI());
  state.on('phase', () => {
    updateUI();
    // Tab switches (Recept / Matlagning) update the hash
    if (!applyingHash) syncHashFromApp({ replace: false });
  });
  state.on('stepChange', (recipeId) => handleStepChange(recipeId));

  $(document).on('click', '.timer-minus', function () {
    Timer.fromRow($(this).closest('.timer-row'))?.adjustTime(-30);
  });
  $(document).on('click', '.timer-plus', function () {
    Timer.fromRow($(this).closest('.timer-row'))?.adjustTime(30);
  });
  $(document).on('click', '.timer-start', function () {
    Timer.fromRow($(this).closest('.timer-row'))?.toggle();
  });
  $(document).on('click', '.timer-reset', function () {
    Timer.fromRow($(this).closest('.timer-row'))?.reset();
  });
  $(document).on('click', '.timer-turnoff', function () {
    Timer.fromRow($(this).closest('.timer-row'))?.turnOff();
  });

  await shoppingSidebar.render();

  // Default landing is browse; the hash route below can open a recipe.
  state.currentPhase = 'browse';
  browse.render();

  // Deep links: apply initial hash, then listen for back/forward / pasted URLs
  await applyHashFromLocation({ replaceUnknown: true });
  routingReady = true;
  // Re-sync once ready (covers empty hash → #browse without clobbering cook/overview)
  syncHashFromApp({ replace: true });

  let routeApplyQueued = false;
  function onRouteUrlChange() {
    if (applyingHash) return;
    if (routeApplyQueued) return;
    routeApplyQueued = true;
    queueMicrotask(() => {
      routeApplyQueued = false;
      applyHashFromLocation({ replaceUnknown: true });
    });
  }
  window.addEventListener('hashchange', onRouteUrlChange);
  window.addEventListener('popstate', onRouteUrlChange);

  // Back from the sign-in link with an invite waiting: reopen it
  onAuthChange((u) => {
    if (!u) return;
    const p = Household.takePending();
    if (p) location.hash = `#${p.kind}/${p.code}`;
  });
}

bootstrap().catch(err => {
  console.error('Failed to start app:', err);
  document.body.insertAdjacentHTML(
    'afterbegin',
    `<div style="padding:1rem;background:var(--danger-bg, #fee);color:var(--danger, #900);font-family:sans-serif;">
       Kunde inte ladda appen: ${err.message}
     </div>`
  );
});

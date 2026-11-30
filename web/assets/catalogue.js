"use strict";
(() => {
  const {byId, read, save, element, confirmClear} = window.Dilemma;
  const byNumber = new Map(window.DILEMMA_CARDS.map(card => [card.id, card]));
  const ids = [...byNumber.keys()].sort((a, b) => a - b);
  const families = [...document.querySelectorAll("[data-family]")];
  const fields = families.map(group => group.dataset.family);
  const pageSizeSelect = byId("page-size");
  const saved = read("catalogue");
  const params = new URLSearchParams(location.search);
  const shared = ["1", "2"].includes(params.get("zestaw"));
  const queryKey = field => field === "labels" ? "etykieta" : field;
  const urlIds = key => (params.get(key) || "").split(".").map(Number);
  const source = shared ? {
    version: Number(params.get("zestaw")),
    filters: Object.fromEntries(fields.map(field => [field, params.getAll(queryKey(field))])),
    added: urlIds("dodane"), removed: urlIds("usuniete"), filtered: params.get("baza") !== "pusta",
    order: urlIds("kolejnosc"), customOrder: params.has("kolejnosc"), showNames: params.get("nazwy") === "1",
    search: params.get("q"), numbers: params.get("nr"), allLabels: params.get("lacznie") === "1",
    page: Number(params.get("strona") || 1) - 1, pageSize: params.get("na_strone")
  } : saved;
  const knownIds = values => [...new Set((Array.isArray(values) ? values : []).filter(id => byNumber.has(id)))];
  const order = [...new Set([...knownIds(source.order), ...ids])];
  const state = {
    version: 2, filtered: source.filtered !== false, added: knownIds(source.added), removed: knownIds(source.removed),
    order, customOrder: Boolean(source.customOrder || source.shuffled || order.some((id, i) => id !== ids[i])),
    filters: {}, showNames: source.showNames === true,
    page: Number.isInteger(source.page) ? source.page : 0,
    pageSize: [...pageSizeSelect.options].some(option => option.value === source.pageSize) ? source.pageSize : "10",
    current: byNumber.has(saved.current) ? saved.current : null, choices: {}, commentFor: saved.commentFor || null,
    // Keep the precise result of older links with a title, ID filter or label intersection.
    search: typeof source.search === "string" ? source.search : "",
    numbers: typeof source.numbers === "string" ? source.numbers : "", allLabels: source.allLabels === true
  };
  for (const [id, choice] of Object.entries(saved.choices || {})) {
    if (byNumber.has(Number(id)) && ["A", "B", "C", "D"].includes(choice)) state.choices[id] = choice;
  }
  for (const group of families) {
    const field = group.dataset.family;
    const options = [...group.querySelectorAll("[data-filter]")];
    const valid = new Set(options.map(input => input.value));
    const old = source.filters?.[field] ?? (field === "labels" ? source.labels : []);
    const values = Array.isArray(old) ? old : [old];
    const renamed = values.map(value => field === "labels" && ["Dydaktyka informatyki", "Dydaktyka matematyki"].includes(value) ? "Dydaktyka" : value);
    state.filters[field] = [...new Set(renamed.filter(name => valid.has(name)))];
  }
  if ((source.version ?? 1) === 1 && state.filters.labels.length > 1) state.allLabels = true;
  byId("show-names").checked = state.showNames;
  if (matchMedia("(max-width: 767px)").matches) byId("filter-box").open = false;

  function pageSize() {
    return state.pageSize === "all" ? Math.max(ids.length, 1) : Number(state.pageSize);
  }

  function shareURL(base = location.href) {
    const url = new URL(base);
    url.search = "";
    const set = url.searchParams;
    set.set("zestaw", "2");
    if (!state.filtered) set.set("baza", "pusta");
    if (state.added.length) set.set("dodane", state.added.join("."));
    if (state.removed.length) set.set("usuniete", state.removed.join("."));
    for (const field of fields) {
      for (const value of state.filters[field]) set.append(queryKey(field), value);
    }
    if (state.search) set.set("q", state.search);
    if (state.numbers) set.set("nr", state.numbers);
    if (state.allLabels) set.set("lacznie", "1");
    if (state.customOrder) set.set("kolejnosc", state.order.join("."));
    if (state.showNames) set.set("nazwy", "1");
    if (state.pageSize !== "10") set.set("na_strone", state.pageSize);
    if (state.page > 0) set.set("strona", String(state.page + 1));
    url.hash = state.current ? "karta-" + state.current : "spis";
    return url;
  }
  function persist() {
    save("catalogue", state);
    // On a shared HTTP URL, refresh must also retain edits made since it was opened.
    if (["1", "2"].includes(new URLSearchParams(location.search).get("zestaw")) && location.protocol !== "file:") {
      const url = shareURL();
      if (location.href !== url.href) history.replaceState(null, "", url);
    }
  }
  const fold = text => text.toLocaleLowerCase("pl").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l");
  function matching() {
    const added = new Set(state.added);
    const removed = new Set(state.removed);
    const oldTitle = fold(state.search.trim());
    const oldTokens = state.numbers.split(/[\s,;]+/).filter(Boolean);
    const oldNumbers = new Set(oldTokens.filter(token => /^\d+$/.test(token)).map(Number));
    return state.order.filter(id => {
      if (removed.has(id)) return false;
      if (added.has(id)) return true;
      if (!state.filtered || (oldTokens.length && !oldNumbers.has(id))) return false;
      const card = byNumber.get(id);
      if (oldTitle && !String(id).startsWith(oldTitle) && !fold(card.title).includes(oldTitle)) return false;
      if (state.allLabels && !state.filters.labels.every(label => card.labels.includes(label))) return false;
      return fields.every(field => !state.filters[field].length || state.filters[field].some(value => card[field].includes(value)));
    });
  }
  function renderFilters() {
    byId("include-matches").checked = state.filtered;
    for (const group of families) {
      const field = group.dataset.family;
      const selected = state.filters[field];
      group.querySelector("[data-family-all]").checked = !selected.length;
      for (const box of group.querySelectorAll("[data-filter]")) box.checked = selected.includes(box.value);
      group.querySelector("[data-filter-summary]").textContent = selected.length ? String(selected.length) : "Wszystkie";
    }
    const carried = byId("carried-filters");
    carried.replaceChildren();
    const old = [["search", "Dawne wyszukiwanie: " + state.search], ["numbers", "Wybrane numery: " + state.numbers],
                 ["allLabels", "Wspólna część dawnych etykiet"]];
    for (const [key, name] of old) {
      if (!state[key]) continue;
      const button = element("button", "", name + " ×");
      button.type = "button";
      button.setAttribute("aria-label", "Usuń ograniczenie: " + name);
      button.onclick = () => { state[key] = key === "allLabels" ? false : ""; refreshSet(); };
      carried.append(button);
    }
  }
  function refreshSet(page = 0) {
    state.page = page;
    byId("list-share-status").textContent = "";
    renderList();
  }
  function clearNarrowing() {
    for (const field of fields) state.filters[field] = [];
    state.search = state.numbers = "";
    state.allLabels = false;
  }
  for (const group of families) group.addEventListener("change", event => {
    const field = group.dataset.family;
    const options = [...group.querySelectorAll("[data-filter]")];
    const selected = options.filter(box => box.checked).map(box => box.value);
    state.filters[field] = event.target.hasAttribute("data-family-all") || selected.length === options.length ? [] : selected;
    if (field === "labels") state.allLabels = false;
    state.filtered = true;
    refreshSet();
  });
  byId("include-matches").onchange = event => { state.filtered = event.target.checked; refreshSet(); };
  byId("clear-filters").onclick = () => { clearNarrowing(); state.filtered = true; refreshSet(); };
  byId("empty-set").onclick = () => {
    clearNarrowing();
    state.filtered = false;
    state.added = [];
    state.removed = [];
    state.order = ids.slice();
    state.customOrder = false;
    refreshSet();
    byId("picker-status").textContent = "Zestaw jest pusty.";
    byId("card-numbers").focus();
  };
  byId("show-names").onchange = event => { state.showNames = event.target.checked; refreshSet(state.page); };
  pageSizeSelect.onchange = () => {
    const start = state.page * pageSize();
    state.pageSize = pageSizeSelect.value;
    refreshSet(Math.floor(start / pageSize()));
  };

  function pickerMatches() {
    const value = byId("card-numbers").value.trim();
    if (!value) return {found: [], missing: [], numeric: false};
    if (/^[\d\s,;]+$/.test(value)) {
      const tokens = [...new Set(value.split(/[\s,;]+/).filter(Boolean).map(Number))];
      return {found: knownIds(tokens), missing: tokens.filter(id => !byNumber.has(id)), numeric: true};
    }
    const query = fold(value);
    return {found: ids.filter(id => fold(byNumber.get(id).title).includes(query)), missing: [], numeric: false};
  }
  function renderPicker(matches) {
    const {found, missing, numeric} = pickerMatches();
    const current = new Set(matches);
    const available = found.filter(id => !current.has(id));
    const add = byId("add-cards");
    add.disabled = !available.length || (!numeric && available.length !== 1);
    const list = byId("card-suggestions");
    list.hidden = !found.length;
    list.replaceChildren();
    const suggestions = numeric ? found : [...available, ...found.filter(id => current.has(id))];
    for (const id of suggestions) {
      const contained = current.has(id);
      const row = element("li");
      const button = element("button", "cat-suggestion");
      button.type = "button";
      button.disabled = contained;
      const description = id + ". " + byNumber.get(id).title;
      button.setAttribute("aria-label", (contained ? "W zestawie: " : "Dodaj kartę: ") + description);
      button.append(element("span", "", description), element("span", "cat-suggestion-action", contained ? "W zestawie" : "Dodaj"));
      button.onclick = () => addCards([id], false);
      row.append(button);
      list.append(row);
    }
    const note = byId("picker-note");
    if (missing.length) note.textContent = "Poza talią: " + missing.join(", ") + ".";
    else if (byId("card-numbers").value.trim() && !found.length) note.textContent = "Brak kart o takim tytule lub numerze.";
    else note.textContent = "";
  }
  function addCards(picked, clearInput) {
    const active = new Set(matching());
    const fresh = picked.filter(id => !active.has(id));
    if (!fresh.length) return;
    const incoming = new Set(fresh);
    state.removed = state.removed.filter(id => !incoming.has(id));
    state.added = [...new Set([...state.added, ...fresh])];
    state.order = [...state.order.filter(id => !incoming.has(id)), ...fresh];
    state.customOrder = state.order.some((id, i) => id !== ids[i]);
    if (clearInput) byId("card-numbers").value = "";
    const first = matching().indexOf(fresh[0]);
    refreshSet(Math.floor(first / pageSize()));
    byId("picker-status").textContent = (fresh.length === 1 ? "Dodano kartę " : "Dodano karty ") + fresh.join(", ") + ".";
    byId("card-numbers").focus();
  }
  byId("card-numbers").oninput = () => {
    byId("picker-status").textContent = "";
    renderPicker(matching());
  };
  byId("card-picker").onsubmit = event => {
    event.preventDefault();
    if (byId("add-cards").disabled) return;
    addCards(pickerMatches().found, true);
  };
  function reorderMatches(previous, updated) {
    const included = new Set(previous);
    let index = 0;
    state.order = state.order.map(id => included.has(id) ? updated[index++] : id);
    state.customOrder = true;
  }
  function moveCard(id, targetId) {
    const previous = matching();
    const from = previous.indexOf(id), to = previous.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return;
    const moved = previous.slice();
    moved.splice(from, 1);
    moved.splice(to, 0, id);
    reorderMatches(previous, moved);
    refreshSet(Math.floor(to / pageSize()));
    byId("order-status").textContent = `Karta ${id} zajmuje teraz miejsce ${to + 1} w zestawie.`;
  }
  function removeCard(id) {
    state.added = state.added.filter(value => value !== id);
    if (!state.removed.includes(id)) state.removed.push(id);
    refreshSet(state.page);
    byId("order-status").textContent = "Usunięto kartę " + id + " z zestawu.";
  }

  function renderList() {
    const matches = matching();
    const perPage = pageSize();
    pageSizeSelect.value = state.pageSize;
    const pages = Math.ceil(matches.length / perPage);
    state.page = Math.max(0, Math.min(state.page, pages - 1));
    const start = state.page * perPage;
    const visible = matches.slice(start, start + perPage);
    byId("result-count").textContent = matches.length ? `Karty ${start + 1}–${start + visible.length} z ${matches.length}` : "Kart w zestawie: 0";
    byId("open-set").disabled = !matches.length;
    byId("shuffle").disabled = matches.length < 2;
    const sort = byId("sort");
    const ascending = matches.every((id, index) => index === 0 || id > matches[index - 1]);
    sort.disabled = matches.length < 2;
    sort.dataset.direction = ascending ? "desc" : "asc";
    sort.title = ascending ? "Sortuj malejąco według numeru karty" : "Sortuj rosnąco według numeru karty";
    sort.setAttribute("aria-label", sort.title);
    byId("empty-results").hidden = matches.length > 0;
    byId("list-pager").hidden = pages < 2;
    byId("first-page").disabled = byId("prev-page").disabled = state.page === 0;
    byId("last-page").disabled = byId("next-page").disabled = state.page >= pages - 1;
    byId("page-counter").textContent = pages ? `${state.page + 1} / ${pages}` : "";
    window.renderCatalogueList({list: byId("results"), visible, matches, byNumber, page: state.page, pageSize: perPage,
      showNames: state.showNames, onMove: moveCard, onRemove: removeCard});
    renderFilters();
    renderPicker(matches);
    persist();
  }
  function goToPage(page) { refreshSet(page); byId("result-count").focus(); }
  byId("first-page").onclick = () => goToPage(0);
  byId("prev-page").onclick = () => goToPage(state.page - 1);
  byId("next-page").onclick = () => goToPage(state.page + 1);
  byId("last-page").onclick = () => goToPage(Math.ceil(matching().length / pageSize()) - 1);
  byId("open-set").onclick = () => { const id = matching()[0]; if (id) location.hash = "karta-" + id; };
  byId("shuffle").onclick = () => {
    const previous = matching();
    if (previous.length < 2) return;
    const shuffled = previous.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (shuffled.every((id, i) => id === previous[i])) shuffled.push(shuffled.shift());
    reorderMatches(previous, shuffled);
    refreshSet();
    byId("order-status").textContent = "Zestaw został wymieszany.";
  };
  byId("sort").onclick = event => {
    const descending = event.currentTarget.dataset.direction === "desc";
    state.order = ids.slice();
    if (descending) state.order.reverse();
    state.customOrder = descending;
    refreshSet();
    byId("order-status").textContent = descending ? "Karty posortowano malejąco." : "Karty posortowano rosnąco.";
  };

  function renderReader(id) {
    const card = byNumber.get(id);
    const matches = matching();
    const position = matches.indexOf(id);
    if (state.current !== id) state.commentFor = null;
    state.current = id;
    if (position >= 0) state.page = Math.floor(position / pageSize());
    byId("catalogue").hidden = true;
    byId("reader").hidden = false;
    window.renderDilemmaCard(card, {
      choice: state.choices[id],
      onChoose: letter => { state.choices[id] = letter; persist(); }
    });
    byId("reader-progress").textContent = position < 0 ? "Poza zestawem" : `${position + 1} / ${matches.length}`;
    const targets = {
      "first-card": matches[0], "last-card": matches.at(-1),
      "previous-card": position >= 1 ? matches[position - 1] : null,
      "next-card": position >= 0 ? matches[position + 1] : null
    };
    for (const [key, target] of Object.entries(targets)) {
      const button = byId(key);
      button.disabled = !target || target === id;
      button.onclick = () => { if (target) location.hash = "karta-" + target; };
    }
    const meta = byId("card-classification");
    meta.replaceChildren();
    for (const [field, name] of Object.entries(window.DILEMMA_GROUPS)) {
      meta.append(element("dt", "", name), element("dd", "", card[field].join(", ")));
    }
    byId("card-comment").textContent = card.comment;
    byId("comment-box").open = state.commentFor === id;
    byId("classification").open = false;
    persist();
  }
  function route(focus = false) {
    const hash = location.hash;
    const link = /^#karta-([1-9]\d*)$/.exec(hash);
    const id = link ? Number(link[1]) : null;
    byId("list-share-status").textContent = "";
    if (byNumber.has(id)) {
      renderReader(id);
      if (focus) {
        byId("card-title").focus({preventScroll: true});
        byId("reader").scrollIntoView({block: "start"});
      }
    } else {
      state.current = null;
      state.commentFor = null;
      byId("catalogue").hidden = false;
      byId("reader").hidden = true;
      byId("route-status").hidden = !hash || hash === "#spis";
      document.title = "Katalog kart · Dylematy akademickie";
      renderList();
      if (focus) byId("catalogue-heading").focus();
    }
  }
  function rememberComment() {
    if (!state.current) return;
    state.commentFor = byId("comment-box").open ? state.current : null;
    persist();
  }
  byId("comment-box").addEventListener("toggle", rememberComment);
  window.addEventListener("pagehide", rememberComment);

  let copyNoticeTimer;
  byId("copy-set").onclick = async () => {
    const notice = byId("list-share-status");
    clearTimeout(copyNoticeTimer);
    notice.textContent = "";
    const url = shareURL(location.protocol === "file:" ? byId("catalogue").dataset.publicUrl : location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      notice.textContent = "Skopiowano link do zestawu.";
      copyNoticeTimer = setTimeout(() => { notice.textContent = ""; }, 3000);
    } catch {
      const input = byId("share-url");
      input.value = url;
      byId("share-dialog").showModal();
      input.focus();
      input.select();
    }
  };
  byId("reset-deck").onclick = () => {
    confirmClear("Zresetować katalog?", "Usuniesz zapisane odpowiedzi, własny zestaw i filtry z tego urządzenia.", "Resetuj katalog", () => {
      clearNarrowing();
      state.choices = {};
      state.filtered = true;
      state.added = [];
      state.removed = [];
      state.order = ids.slice();
      state.customOrder = state.showNames = false;
      state.current = state.commentFor = null;
      state.page = 0;
      state.pageSize = "10";
      byId("card-numbers").value = byId("picker-status").textContent = "";
      byId("show-names").checked = false;
      const url = new URL(location.href);
      url.search = "";
      url.hash = "spis";
      if (location.protocol === "file:" && location.search) {
        save("catalogue", state);
        location.replace(url);
        return;
      }
      history.replaceState(null, "", url);
      route(true);
    });
  };
  if (!location.hash) history.replaceState(null, "", "#spis");
  window.addEventListener("hashchange", () => route(true));
  route();
})();

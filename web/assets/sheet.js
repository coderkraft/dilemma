"use strict";
(() => {
  const {byId, read, save, element, confirmClear} = window.Dilemma;
  const deck = new Map(window.DILEMMA_CARDS.map(card => [card.id, card]));
  const letters = ["A", "B", "C", "D"];
  const fields = {
    card: "Nr karty", first: "Prowadzący przed dyskusją", others: "Pozostali przed dyskusją",
    last: "Prowadzący po dyskusji", yes: "TAK", no: "NIE", changed: "Zmieniło zdanie"
  };
  const numberFields = ["card", "yes", "no", "changed"];
  const firstCard = Math.min(...deck.keys());
  const lastCard = Math.max(...deck.keys());
  const digits = /^[0-9]+$/;
  const validNumber = (key, value) => digits.test(value) && (key !== "card" || deck.has(Number(value)));
  function numberHint(key) {
    if (key === "card") return `Wpisz numer karty z talii (${firstCard}–${lastCard}).`;
    return `W polu „${fields[key]}” wpisz nieujemną liczbę całkowitą.`;
  }
  const peersOf = row => row.others.toUpperCase().replace(/[\s,;/]+/g, "");
  const blank = () => Object.fromEntries(Object.keys(fields).map(key => [key, ""]));
  const startingRows = () => Array.from({length: 4}, blank);

  function sheetKey() {
    const url = new URL(location.href);
    let table = url.searchParams.get("stol");
    if (table === "nowy") {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      table = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      url.searchParams.set("stol", table);
      try {
        history.replaceState(history.state, "", url);
      } catch {
        location.replace(url.href);
      }
    }
    return /^[a-f0-9]{32}$/.test(table || "") ? "sheet:" + table : "sheet";
  }

  const storageKey = sheetKey();
  const saved = read(storageKey);
  const rounds = Array.isArray(saved.rounds) ? saved.rounds.map(stored => {
    const row = blank();
    for (const key of Object.keys(row)) {
      if (typeof stored?.[key] === "string" || typeof stored?.[key] === "number") row[key] = String(stored[key]);
    }
    return row;
  }) : startingRows();
  const views = [];
  const persist = () => save(storageKey, {rounds});

  function inspect(row) {
    const errors = new Map();
    for (const key of numberFields) {
      if (row[key] && !validNumber(key, row[key])) {
        errors.set(key, "Zachowano wpis „" + row[key] + "”. " + numberHint(key));
      }
    }
    const card = !errors.has("card") && row.card ? deck.get(Number(row.card)) : null;
    const peers = peersOf(row);
    if (/[^A-D]/.test(peers)) {
      errors.set("others", "W poprzednim wpisie „" + row.others + "” są znaki spoza A–D. Możesz zachować same głosy na te cztery litery.");
    }
    for (const key of ["first", "last"]) {
      if (row[key] && !letters.includes(row[key])) errors.set(key, "W polu „" + fields[key] + "” zachowano „" + row[key] + "”. Wybierz literę A–D.");
    }
    const complete = Boolean(card && row.first && row.last && row.yes && row.no && row.changed && !errors.size);
    return {card, peers, errors, complete};
  }

  function choiceGroup(row, key, label, controlId, commit) {
    const group = element("div", "sheet-choices");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    const refreshButtons = [];
    for (const letter of letters) {
      if (key !== "others") {
        const button = element("button", "choice-key", letter);
        button.type = "button";
        button.dataset.letter = letter;
        button.dataset.playerCard = letter;
        button.onclick = () => {
          row[key] = row[key] === letter ? "" : letter;
          commit();
        };
        group.append(button);
        refreshButtons.push(() => button.setAttribute("aria-pressed", String(row[key] === letter)));
        continue;
      }
      const stepper = element("div", "peer-stepper");
      stepper.dataset.playerCard = letter;
      const add = element("button", "peer-add");
      const value = element("label", "peer-value", letter);
      const quantity = element("span", "peer-quantity");
      quantity.setAttribute("aria-hidden", "true");
      value.append(quantity);
      add.type = "button";
      add.id = controlId + "-" + letter;
      value.htmlFor = add.id;
      add.dataset.letter = letter;
      add.title = "Dodaj głos " + letter;
      const subtract = element("button", "peer-subtract", "−");
      subtract.type = "button";
      subtract.title = "Odejmij głos " + letter;
      add.onclick = () => {
        row.others = peersOf(row) + letter;
        commit();
      };
      subtract.onclick = () => {
        const peers = peersOf(row);
        const index = peers.lastIndexOf(letter);
        if (index < 0) return;
        row.others = peers.slice(0, index) + peers.slice(index + 1);
        commit();
      };
      stepper.append(value, subtract, add);
      group.append(stepper);
      refreshButtons.push(peers => {
        const count = peers.split(letter).length - 1;
        const malformed = /[^A-D]/.test(peers);
        const focus = document.activeElement;
        quantity.textContent = count ? String(count) : "";
        stepper.dataset.active = String(count > 0);
        value.hidden = !count;
        add.textContent = count ? "+" : letter;
        subtract.hidden = !count;
        subtract.disabled = malformed;
        add.disabled = malformed;
        add.setAttribute("aria-label", "Dodaj głos " + letter + " (obecnie " + count + ")");
        subtract.setAttribute("aria-label", "Odejmij głos " + letter + " (obecnie " + count + ")");
        if (focus === subtract && !count && !add.disabled) add.focus({preventScroll: true});
      });
    }
    return {control: group, refresh: peers => refreshButtons.forEach(update => update(peers))};
  }

  function createRow(row, index) {
    const tr = element("tr", "sheet-round");
    const roundHeading = element("th", "round-index");
    roundHeading.scope = "row";
    roundHeading.append(element("span", "round-prefix", "Runda "), String(index + 1));
    tr.append(roundHeading);
    const note = element("tr", "sheet-round-note");
    const cell = element("td");
    cell.colSpan = Object.keys(fields).length + 1;
    const cardLink = element("a", "sheet-card-link");
    const mobileCardLink = element("a", "sheet-card-link mobile-card-link");
    const feedback = element("span", "sheet-feedback");
    feedback.id = "sheet-feedback-" + (index + 1);
    feedback.setAttribute("aria-live", "polite");
    cell.append(cardLink, feedback);
    note.append(cell);
    const widgets = [];
    let inputHint = "";
    function refresh() {
      const {card, peers, errors} = inspect(row);
      for (const link of [cardLink, mobileCardLink]) {
        if (card) {
          link.href = "#karta-" + card.id;
          link.textContent = card.title;
        } else {
          link.removeAttribute("href");
          link.textContent = "";
        }
        link.hidden = !card;
      }
      for (const {key, control, repair, refresh} of widgets) {
        if (control instanceof HTMLInputElement) {
          if (control.validity.badInput) errors.set(key, "W polu „" + fields[key] + "” wpisz liczbę całkowitą.");
          control.setCustomValidity(errors.get(key) || "");
        }
        control.setAttribute("aria-invalid", String(errors.has(key)));
        if (repair) repair.hidden = key === "others" ? !/[^A-D]/.test(peers) : !(row[key] && !control.value);
        if (refresh) refresh(peers);
      }
      feedback.textContent = [...new Set([...errors.values(), inputHint].filter(Boolean))].join(" ");
      feedback.hidden = !feedback.textContent;
      note.classList.toggle("has-feedback", !feedback.hidden);
      note.hidden = !card && feedback.hidden;
    }
    function commit() {
      inputHint = "";
      refresh();
      updateStats();
      persist();
    }
    for (const [key, name] of Object.entries(fields)) {
      const inputCell = element("td", "round-" + key);
      const controlId = "round-" + (index + 1) + "-" + key;
      const label = "Runda " + (index + 1) + " — " + name;
      const isNumber = numberFields.includes(key);
      const mobileLabel = element(isNumber ? "label" : "span", "round-label", name);
      let widget;
      if (isNumber) {
        const input = element("input", "form-control round-number");
        if (key === "yes" || key === "no") input.dataset.playerCard = name;
        input.type = "number";
        input.inputMode = "numeric";
        input.min = key === "card" ? firstCard : 0;
        if (key === "card") input.max = lastCard;
        input.step = "1";
        input.autocomplete = "off";
        input.setAttribute("aria-label", label);
        input.value = row[key];
        function reject() {
          input.value = row[key];
          inputHint = numberHint(key);
          refresh();
        }
        function accept(event) {
          const value = input.value;
          if (input.validity.badInput || (event?.data && !digits.test(event.data)) ||
              (value && !validNumber(key, value))) {
            reject();
          } else if (row[key] !== value) {
            row[key] = value;
            commit();
          }
        }
        // Some browsers temporarily expose a malformed number as an empty string.
        // Check inserted text before it reaches the control and again after composition.
        let composing = false;
        input.onkeydown = event => {
          if (!composing && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
              event.key.length === 1 && !digits.test(event.key)) {
            event.preventDefault();
            reject();
          }
        };
        input.onbeforeinput = event => {
          if (!composing && !event.isComposing && event.inputType.startsWith("insert") && event.data && !digits.test(event.data)) {
            event.preventDefault();
            reject();
          }
        };
        input.onpaste = event => {
          const pasted = event.clipboardData?.getData("text");
          if (pasted && !digits.test(pasted)) {
            event.preventDefault();
            reject();
          }
        };
        input.addEventListener("compositionstart", () => { composing = true; });
        input.addEventListener("compositionend", event => {
          composing = false;
          if (event.data === "" && !input.value) input.value = row[key];
          else accept(event);
        });
        input.oninput = event => { if (!composing && !event.isComposing) accept(event); };
        mobileLabel.htmlFor = controlId;
        widget = {control: input};
      } else {
        widget = choiceGroup(row, key, label, controlId, commit);
      }
      widget.key = key;
      widget.control.id = controlId;
      widget.control.setAttribute("aria-describedby", feedback.id);
      widgets.push(widget);
      inputCell.append(mobileLabel, widget.control);
      if (key === "card") inputCell.append(mobileCardLink);
      // Old free-text fields may contain a value a native number input cannot display.
      if (key === "others" || (isNumber && row[key] && !widget.control.value)) {
        const repair = element("button", "btn btn-outline-secondary sheet-repair", key === "others" ? "Zachowaj tylko głosy A–D" : "Usuń dawny wpis");
        repair.type = "button";
        repair.onclick = () => {
          row[key] = key === "others" ? peersOf(row).replace(/[^A-D]/g, "") : "";
          commit();
        };
        widget.repair = repair;
        inputCell.append(repair);
      }
      tr.append(inputCell);
    }
    byId("rounds").append(tr, note);
    views.push({tr, note});
    refresh();
  }

  const counts = new Intl.NumberFormat("pl-PL");
  const percentage = (part, whole) => counts.format((part * 100n + whole / 2n) / whole) + "%";
  function updateStats() {
    let completed = 0, yes = 0n, no = 0n, changed = 0n, participants = 0n;
    let canShowChangeRate = true;
    for (const row of rounds) {
      const {complete, peers} = inspect(row);
      if (!complete) continue;
      completed++;
      const changes = BigInt(row.changed);
      const roundParticipants = BigInt(peers.length + 1);
      yes += BigInt(row.yes);
      no += BigInt(row.no);
      changed += changes;
      participants += roundParticipants;
      if (changes > roundParticipants) canShowChangeRate = false;
    }
    byId("total-rounds").textContent = completed;
    byId("total-yes").textContent = counts.format(yes);
    byId("total-no").textContent = counts.format(no);
    byId("total-changes").textContent = counts.format(changed);
    const details = [];
    if (yes + no) details.push("Głosy za akceptacją decyzji prowadzących stanowiły " + percentage(yes, yes + no) + " głosów TAK i NIE.");
    if (participants && canShowChangeRate) details.push("Zmianę zdania odnotowano u " + percentage(changed, participants) + " uczestników rund.");
    byId("stats-detail").textContent = details.join(" ");
  }

  function render() {
    byId("rounds").replaceChildren();
    views.length = 0;
    rounds.forEach(createRow);
    byId("remove-round").disabled = !rounds.length;
    updateStats();
  }
  byId("add-round").onclick = () => {
    const index = rounds.length;
    rounds.push(blank());
    createRow(rounds[index], index);
    byId("remove-round").disabled = false;
    persist();
    byId("round-" + (index + 1) + "-card").focus();
  };
  byId("remove-round").onclick = () => {
    const index = rounds.length - 1;
    if (index < 0) return;
    function remove() {
      rounds.pop();
      const {tr, note} = views.pop();
      tr.remove();
      note.remove();
      byId("remove-round").disabled = !rounds.length;
      if (!rounds.length) byId("add-round").focus();
      updateStats();
      persist();
    }
    if (Object.values(rounds[index]).some(Boolean) || views[index].tr.querySelector("input:invalid")) {
      confirmClear("Usunąć rundę " + (index + 1) + "?", "Wpisy z tej rundy znikną z arkusza i z podsumowania.", "Usuń rundę", remove);
    } else {
      remove();
    }
  };
  byId("clear-sheet").onclick = () => confirmClear(
    "Wyczyścić arkusz rozgrywki?", "Usuniesz wszystkie rundy i wyniki zapisane dla tego stołu.", "Wyczyść arkusz",
    () => {
      rounds.splice(0, rounds.length, ...startingRows());
      render();
      persist();
    }
  );
  render();
})();

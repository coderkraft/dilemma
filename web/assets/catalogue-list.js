"use strict";
(() => {
  const {element, confirmClear} = window.Dilemma;
  const svgNamespace = "http://www.w3.org/2000/svg";
  const paths = {
    grip: "M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1",
    up: "m5 14 7-7 7 7",
    down: "m5 10 7 7 7-7",
    eye: "M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    remove: "M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 10.5v6M14 10.5v6"
  };
  function icon(name) {
    const svg = document.createElementNS(svgNamespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("class", "catalogue-symbol");
    const path = document.createElementNS(svgNamespace, "path");
    path.setAttribute("d", paths[name]);
    svg.append(path);
    return svg;
  }
  function action(symbol, label, className) {
    const button = element("button", className);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.append(icon(symbol));
    return button;
  }
  function categoryIcons(card, showNames) {
    const group = element("div", "catalogue-badges");
    for (const field of ["role", "strategy", "phase"]) {
      const name = card[field][0];
      const label = window.DILEMMA_GROUPS[field] + ": " + name;
      const badge = element("span", "catalogue-badge");
      badge.title = label;
      const img = element("img");
      img.src = "assets/icons/" + window.DILEMMA_ICONS[field][name] + ".svg";
      img.width = img.height = 24;
      img.alt = label;
      img.title = label;
      badge.append(img);
      if (showNames) {
        const caption = element("span", "catalogue-badge-name", name);
        caption.setAttribute("aria-hidden", "true");
        badge.append(caption);
      }
      group.append(badge);
    }
    return group;
  }

  // Some browsers send a click after a captured pointer is released over a link.
  function cancelDragClick(list) {
    const pending = new AbortController();
    list.addEventListener("click", event => {
      if (event.detail) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      pending.abort();
    }, {capture: true, signal: pending.signal});
    list.addEventListener("pointerdown", () => pending.abort(), {capture: true, signal: pending.signal});
    setTimeout(() => pending.abort(), 450);
  }
  function enableDrag(grip, row, list, positions, pageDrops, onMove) {
    grip.addEventListener("pointerdown", start => {
      if (!start.isPrimary || start.button !== 0) return;
      const pointerId = start.pointerId;
      const id = Number(row.dataset.cardId);
      grip.setPointerCapture(pointerId);
      const tracking = new AbortController();
      const options = {signal: tracking.signal};
      let x = start.clientX, y = start.clientY;
      let dragging = false, target = null, frame = 0;

      function stop() {
        tracking.abort();
        cancelAnimationFrame(frame);
        row.classList.remove("catalogue-dragging");
        if (pageDrops) pageDrops.hidden = true;
        if (target) delete target.dataset.drop;
        if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
      }
      function markTarget() {
        const hit = document.elementFromPoint(x, y)?.closest(".catalogue-row, [data-page-step]");
        if (target) delete target.dataset.drop;
        target = null;
        if (pageDrops && hit?.parentElement === pageDrops) {
          target = hit;
          target.dataset.drop = "page";
          return;
        }
        if (hit?.parentElement === list && hit !== row) target = hit;
        if (target) {
          const targetIndex = positions.get(Number(target.dataset.cardId));
          target.dataset.drop = positions.get(id) < targetIndex ? "after" : "before";
        }
      }
      function scrollAtEdge() {
        frame = 0;
        if (!row.isConnected) { stop(); return; }
        const edge = 54;
        const offset = y < edge ? y - edge : Math.max(0, y - (window.innerHeight - edge));
        if (!offset || target?.dataset.drop === "page") return;
        const before = window.scrollY;
        const step = Math.sign(offset) * Math.min(16, Math.ceil(Math.abs(offset) / 4));
        window.scrollBy({top: step, behavior: "instant"});
        if (window.scrollY !== before) {
          markTarget();
          frame = requestAnimationFrame(scrollAtEdge);
        }
      }
      grip.addEventListener("pointermove", event => {
        if (event.pointerId !== pointerId) return;
        x = event.clientX;
        y = event.clientY;
        if (!dragging && Math.hypot(x - start.clientX, y - start.clientY) < 6) return;
        dragging = true;
        row.classList.add("catalogue-dragging");
        if (pageDrops) pageDrops.hidden = false;
        markTarget();
        if (!frame) frame = requestAnimationFrame(scrollAtEdge);
      }, options);
      grip.addEventListener("pointerup", event => {
        if (event.pointerId !== pointerId) return;
        x = event.clientX;
        y = event.clientY;
        if (dragging) markTarget();
        const targetId = target ? Number(target.dataset.targetId ?? target.dataset.cardId) : null;
        stop();
        if (dragging) {
          cancelDragClick(list);
          if (targetId !== null) onMove(targetId);
        }
      }, options);
      for (const type of ["pointercancel", "lostpointercapture"]) {
        grip.addEventListener(type, event => {
          if (event.pointerId === pointerId) stop();
        }, options);
      }
    });
  }

  window.renderCatalogueList = ({list, visible, matches, byNumber, page, pageSize, showNames, onMove, onRemove}) => {
    const positions = new Map(matches.map((id, index) => [id, index]));
    const fragment = document.createDocumentFragment();
    const pageCount = Math.ceil(matches.length / pageSize);
    // Moving back places the card at the end of the destination page; moving forward places it first.
    function pageTarget(destination) {
      return matches[destination < page ? (destination + 1) * pageSize - 1 : destination * pageSize];
    }
    const pageDrops = document.getElementById("page-drop-targets");
    pageDrops.hidden = true;
    for (const zone of pageDrops.children) {
      const destination = page + Number(zone.dataset.pageStep);
      zone.hidden = destination < 0 || destination >= pageCount;
      if (!zone.hidden) {
        zone.dataset.targetId = pageTarget(destination);
        zone.textContent = "Upuść na stronę " + (destination + 1);
      }
    }
    list.classList.add("catalogue-results");
    list.tabIndex = -1;
    for (const id of visible) {
      const card = byNumber.get(id);
      const index = positions.get(id);
      const row = element("li", "catalogue-row");
      row.dataset.cardId = id;
      const sort = element("div", "catalogue-sort");
      const grip = action("grip", "Przenieś kartę " + id, "catalogue-grip");
      grip.title = "Przeciągnij kartę lub wybierz kierunek";
      grip.disabled = matches.length < 2;
      grip.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown");
      const menu = element("div", "catalogue-moves");
      menu.id = list.id + "-move-" + id;
      menu.setAttribute("role", "group");
      menu.setAttribute("aria-label", "Pozycja karty " + id);
      grip.setAttribute("aria-controls", menu.id);
      function setOpen(open) {
        menu.hidden = !open;
        grip.setAttribute("aria-expanded", String(open));
      }
      function moveTo(target, direction) {
        if (target === undefined) return;
        onMove(id, target);
        const next = Array.from(list.children).find(item => Number(item.dataset.cardId) === id);
        const newGrip = next?.querySelector(".catalogue-grip");
        if (!newGrip) return;
        newGrip.focus();
        if (direction) {
          if (newGrip.getAttribute("aria-expanded") === "false") newGrip.click();
          next.querySelector('[data-move="' + direction + '"]:enabled')?.focus();
        }
      }
      setOpen(false);
      grip.addEventListener("click", () => {
        grip.focus({preventScroll: true});
        setOpen(menu.hidden);
      });
      grip.addEventListener("keydown", event => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        moveTo(matches[index + (event.key === "ArrowUp" ? -1 : 1)]);
      });
      sort.addEventListener("focusout", event => {
        if (!sort.contains(event.relatedTarget)) setOpen(false);
      });
      sort.addEventListener("keydown", event => {
        if (event.key === "Escape" && !menu.hidden) {
          event.preventDefault();
          setOpen(false);
          grip.focus();
        }
      });
      for (const [direction, label, target] of [["up", "Wyżej", matches[index - 1]], ["down", "Niżej", matches[index + 1]]]) {
        const button = action(direction, "Przenieś kartę " + id + " " + label.toLowerCase(), "catalogue-move");
        button.dataset.move = direction;
        button.append(document.createTextNode(label));
        button.disabled = target === undefined;
        button.addEventListener("click", () => moveTo(target, direction));
        menu.append(button);
      }
      if (pageCount > 1) {
        const label = element("label", "catalogue-move-page", "Przenieś na stronę");
        const select = element("select", "form-select form-select-sm");
        for (let destination = 0; destination < pageCount; destination++) {
          const number = String(destination + 1);
          select.add(new Option(number, number, false, destination === page));
        }
        select.addEventListener("change", () => moveTo(pageTarget(Number(select.value) - 1)));
        label.append(select);
        menu.append(label);
      }
      enableDrag(grip, row, list, positions, pageCount > 1 ? pageDrops : null, moveTo);
      sort.append(grip, menu);

      const content = element("div", "catalogue-entry");
      const link = element("a", "catalogue-link");
      link.href = "#karta-" + id;
      link.setAttribute("aria-label", "Podejrzyj kartę " + id + ": " + card.title);
      const badges = categoryIcons(card, showNames);
      badges.id = list.id + "-categories-" + id;
      link.setAttribute("aria-describedby", badges.id);
      content.append(element("span", "catalogue-title", card.title), badges);
      const peek = element("span", "catalogue-peek");
      peek.setAttribute("aria-hidden", "true");
      peek.append(icon("eye"), element("span", "catalogue-peek-label", "Podejrzyj kartę"));
      link.append(element("span", "catalogue-number", id), content, peek);
      const remove = action("remove", "Usuń kartę " + id + " z zestawu", "catalogue-remove");
      remove.addEventListener("click", () => {
        const neighbor = matches[index + 1] ?? matches[index - 1];
        remove.focus({preventScroll: true});
        confirmClear(
          "Usunąć kartę " + id + " z zestawu?",
          "Kartę „" + card.title + "” możesz później dodać ponownie przez wyszukiwarkę.",
          "Usuń kartę",
          () => {
            onRemove(id);
            const next = list.querySelector('[data-card-id="' + neighbor + '"] .catalogue-remove')
              ?? list.querySelector(".catalogue-remove")
              ?? document.getElementById("card-numbers")
              ?? list;
            next.focus();
          }
        );
      });
      row.append(sort, link, remove);
      fragment.append(row);
    }
    list.replaceChildren(fragment);
  };
})();

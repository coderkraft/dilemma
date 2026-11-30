"use strict";
(() => {
  const {byId, element} = window.Dilemma;
  const icons = byId("card-icons");
  const tip = byId("category-tip");
  let openIcon = null;

  function closeTip() {
    tip.hidden = true;
    if (openIcon) openIcon.setAttribute("aria-expanded", "false");
    openIcon = null;
  }
  icons.addEventListener("click", event => {
    const button = event.target.closest("button");
    const previouslyOpen = openIcon;
    closeTip();
    if (!button || button === previouslyOpen) return;
    openIcon = button;
    tip.textContent = button.title;
    tip.hidden = false;
    button.setAttribute("aria-expanded", "true");
  });
  document.addEventListener("pointerdown", event => { if (!icons.contains(event.target)) closeTip(); });
  icons.addEventListener("focusout", closeTip);
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeTip(); });

  window.renderDilemmaCard = (card, {choice, onChoose} = {}) => {
    byId("card-number").textContent = card.id;
    byId("card-title").textContent = card.title;
    byId("card-scenario").textContent = card.scenario;
    document.title = `${card.id}. ${card.title} · Dylematy akademickie`;
    closeTip();
    icons.replaceChildren();
    for (const field of ["role", "strategy", "phase"]) {
      const name = card[field][0];
      const button = element("button", "cat-category");
      button.type = "button";
      button.title = window.DILEMMA_GROUPS[field] + ": " + name;
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-controls", tip.id);
      button.setAttribute("aria-expanded", "false");
      const image = element("img");
      image.src = "assets/icons/" + window.DILEMMA_ICONS[field][name] + ".svg";
      image.alt = "";
      button.append(image);
      icons.append(button);
    }
    const options = byId("answers");
    options.replaceChildren();
    card.answers.forEach((answer, index) => {
      const letter = "ABCD"[index];
      const item = element(onChoose ? "label" : "p", "cat-answer");
      if (onChoose) {
        const input = element("input", "visually-hidden");
        input.type = "radio";
        input.name = "choice";
        input.value = letter;
        input.checked = choice === letter;
        input.addEventListener("change", () => onChoose(letter));
        item.append(input);
      }
      item.append(element("span", "cat-answer-letter", letter), element("span", "", answer));
      options.append(item);
    });
  };
})();

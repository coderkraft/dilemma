"use strict";
(() => {
  const {byId} = window.Dilemma;
  const sheet = byId("sheet-view");
  const reader = byId("reader");
  const header = document.querySelector(".masthead");
  const sheetTitle = document.title;
  let sourceLink = null;
  let currentId = null;

  sheet.addEventListener("click", event => {
    const link = event.target.closest(".sheet-card-link");
    if (link) sourceLink = link;
  });
  function route() {
    const match = /^#karta-([1-9]\d*)$/.exec(location.hash);
    const card = match && window.DILEMMA_CARDS.find(item => item.id === Number(match[1]));
    sheet.hidden = header.hidden = Boolean(card);
    reader.hidden = !card;
    if (card) {
      currentId = card.id;
      window.renderDilemmaCard(card);
      byId("card-title").focus({preventScroll: true});
      window.scrollTo(0, 0);
    } else if (currentId !== null) {
      document.title = sheetTitle;
      // A reloaded preview may have no in-memory link, or the mobile layout may have changed.
      const links = [...sheet.querySelectorAll(".sheet-card-link")];
      const origin = sourceLink?.getClientRects().length ? sourceLink :
        links.find(link => link.hash === "#karta-" + currentId && link.getClientRects().length);
      origin?.focus();
      currentId = null;
      sourceLink = null;
    }
  }
  window.addEventListener("hashchange", route);
  route();
})();

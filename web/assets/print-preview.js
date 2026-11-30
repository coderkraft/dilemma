"use strict";

const printPreview = document.getElementById("print-preview");
document.querySelector(".print-gallery").addEventListener("click", event => {
  const link = event.target.closest(".card-fan a");
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  printPreview.querySelector("h2").textContent = link.querySelector("img").alt;
  printPreview.querySelector("img").src = link.href;
  printPreview.showModal();
});

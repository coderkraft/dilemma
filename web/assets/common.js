"use strict";
window.Dilemma = (() => {
  const byId = id => document.getElementById(id);
  const prefix = "dilemma:" + new URL(".", document.baseURI).pathname + ":v1:";
  function storageWarning() {
    const note = byId("storage-note");
    if (note) {
      note.hidden = false;
      note.textContent = "Przeglądarka nie pozwala zapisać danych na urządzeniu. Możesz korzystać ze strony w tej karcie.";
    }
  }
  function read(key) {
    try {
      const value = JSON.parse(localStorage.getItem(prefix + key));
      return value && typeof value === "object" ? value : {};
    } catch {
      storageWarning();
      return {};
    }
  }
  function save(key, data) {
    try { localStorage.setItem(prefix + key, JSON.stringify(data)); }
    catch { storageWarning(); }
  }
  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }
  function confirmClear(title, description, action, onConfirm) {
    const dialog = byId("confirm-dialog");
    byId("confirm-title").textContent = title;
    byId("confirm-description").textContent = description;
    byId("confirm-action").textContent = action;
    dialog.returnValue = "";
    dialog.addEventListener("close", () => {
      if (dialog.returnValue === "clear") onConfirm();
    }, {once: true});
    dialog.showModal();
    byId("confirm-action").focus();
  }
  document.querySelectorAll("[data-qr]").forEach(button => {
    button.addEventListener("click", () => {
      byId("large-qr").src = "assets/qr-" + button.dataset.qr + ".svg";
      const link = byId("large-qr-link");
      link.textContent = button.dataset.url;
      link.href = button.dataset.url;
      byId("qr-dialog").showModal();
    });
  });
  return {byId, read, save, element, confirmClear};
})();

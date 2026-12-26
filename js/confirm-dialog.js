import { escapeHtml } from "./utils.js";

let dialog = null;

export function isConfirmDialogOpen() {
  return Boolean(dialog?.open);
}

// Question posée dans la page. Fermer sans répondre revient à refuser.
export function askConfirmation({ title, text, confirmLabel, cancelLabel }) {
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.className = "confirm-dialog";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-labelledby", "confirm-dialog-title");
    document.body.append(dialog);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        dialog.close();
      }
    });
  }
  dialog.returnValue = "";
  dialog.innerHTML = `
    <form method="dialog">
      <div class="confirm-dialog-card">
        <h2 id="confirm-dialog-title">${escapeHtml(title)}</h2>
        <p>${escapeHtml(text)}</p>
        <button class="confirm-dialog-danger" value="confirm">${escapeHtml(confirmLabel)}</button>
      </div>
      <button class="confirm-dialog-cancel" value="" autofocus>${escapeHtml(cancelLabel)}</button>
    </form>
  `;
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
  });
}

import { LIBLATHE_VERSION } from "../services/liblathe-version.mjs";
import { APP_VERSION } from "../services/release-history.mjs";

export function setupAboutDialog(dialog, trigger) {
  dialog.querySelector("#about-revolve-version").textContent = APP_VERSION;
  dialog.querySelector("#about-liblathe-version").textContent = LIBLATHE_VERSION;
  trigger.addEventListener("click", () => dialog.showModal());
  dialog.addEventListener("close", () => trigger.closest("details").querySelector("summary").focus());
}

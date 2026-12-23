import { readLibLatheWheel } from "../services/liblathe-wheel.mjs";
import { APP_VERSION } from "../services/release-history.mjs";

export function setupAboutDialog(dialog, trigger) {
  dialog.querySelector("#about-revolve-version").textContent = APP_VERSION;
  const liblatheVersion = dialog.querySelector("#about-liblathe-version");
  trigger.addEventListener("click", async () => {
    liblatheVersion.textContent = "Reading version...";
    dialog.showModal();
    try {
      const { version } = await readLibLatheWheel();
      liblatheVersion.textContent = version;
    } catch (error) {
      console.warn("Could not read the LibLathe version.", error);
      liblatheVersion.textContent = "Version unavailable";
    }
  });
  dialog.addEventListener("close", () => trigger.closest("details").querySelector("summary").focus());
}

import { readLibLatheWheel } from "../services/liblathe-wheel.mjs";

export function setupAboutDialog(dialog, trigger) {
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

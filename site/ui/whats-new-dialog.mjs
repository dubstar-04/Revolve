export function setupWhatsNewDialog(dialog, trigger, releases) {
  trigger.addEventListener("click", () => showWhatsNewDialog(dialog, releases));
}

export function showWhatsNewDialog(dialog, releases) {
  const content = dialog.querySelector(".whats-new-body");
  content.replaceChildren(...releases.map(({ version, notes }) => {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = `Version ${version}`;
    const list = document.createElement("ul");
    for (const note of notes) {
      const item = document.createElement("li");
      item.textContent = note;
      list.append(item);
    }
    section.append(heading, list);
    return section;
  }));
  dialog.showModal();
}

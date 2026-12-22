export function setupHelpDialog(dialog, openButton, returnFocus) {
  const content = dialog.querySelector(".help-content");
  const articlePane = dialog.querySelector(".help-articles");
  const topicButtons = [...dialog.querySelectorAll("[data-help-topic]")];
  const articles = new Map(
    [...dialog.querySelectorAll("[data-help-article]")].map((article) => [article.dataset.helpArticle, article]),
  );
  const branchToggles = [...dialog.querySelectorAll("[aria-controls^='help-'][aria-expanded]")];
  const backButton = dialog.querySelector("#help-back");
  const currentTopic = dialog.querySelector("#help-current-topic");
  const mobileLayout = window.matchMedia("(max-width: 48rem)");
  let selectedButton;

  function updateBackButton() {
    backButton.hidden = !mobileLayout.matches || content.dataset.view !== "article";
  }

  function setBranchExpanded(toggle, expanded) {
    const branch = dialog.querySelector(`#${toggle.getAttribute("aria-controls")}`);
    if (!branch) throw new Error(`Unknown help branch: ${toggle.getAttribute("aria-controls")}`);
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} ${toggle.dataset.branchName} topics`);
    branch.hidden = !expanded;
  }

  function selectTopic(topicId, focusArticle = true) {
    const button = topicButtons.find((item) => item.dataset.helpTopic === topicId);
    const article = articles.get(topicId);
    if (!button || !article) throw new Error(`Unknown help topic: ${topicId}`);

    const branch = button.closest(".help-topic-children");
    for (const toggle of branchToggles) {
      setBranchExpanded(toggle, toggle.getAttribute("aria-controls") === branch?.id);
    }

    for (const topicButton of topicButtons) topicButton.removeAttribute("aria-current");
    for (const helpArticle of articles.values()) {
      helpArticle.hidden = true;
      helpArticle.classList.remove("is-active");
    }

    selectedButton = button;
    button.setAttribute("aria-current", "page");
    article.hidden = false;
    currentTopic.textContent = article.querySelector("h3").textContent.trim();
    void article.offsetWidth;
    article.classList.add("is-active");

    if (mobileLayout.matches) {
      content.dataset.view = "article";
      if (focusArticle) {
        const heading = article.querySelector("h3");
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    } else {
      content.dataset.view = "topics";
    }
    articlePane.scrollTop = 0;
    updateBackButton();
  }

  for (const toggle of branchToggles) {
    const branch = dialog.querySelector(`#${toggle.getAttribute("aria-controls")}`);
    const parentTopic = toggle.parentElement.querySelector("[data-help-topic]");
    toggle.dataset.branchName = parentTopic.textContent.trim();
    if (!branch) throw new Error(`Unknown help branch: ${toggle.getAttribute("aria-controls")}`);
    toggle.addEventListener("click", () => {
      setBranchExpanded(toggle, toggle.getAttribute("aria-expanded") !== "true");
    });
  }

  for (const button of topicButtons) {
    button.addEventListener("click", () => selectTopic(button.dataset.helpTopic));
  }

  backButton.addEventListener("click", () => {
    content.dataset.view = "topics";
    updateBackButton();
    selectedButton?.focus();
  });

  openButton.addEventListener("click", () => {
    content.dataset.view = "topics";
    updateBackButton();
    dialog.showModal();
  });
  dialog.addEventListener("close", returnFocus);
  mobileLayout.addEventListener("change", updateBackButton);

  selectTopic("job", false);
  updateBackButton();
}
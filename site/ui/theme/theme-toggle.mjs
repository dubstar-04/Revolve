export const THEME_STORAGE_KEY = "revolve-theme";

// Switches between the light and dark themes and remembers the choice.
export class ThemeToggle {
  #button;
  #root;
  #storage;

  constructor(button, root = document.documentElement, storage = localStorage) {
    this.#button = button;
    this.#root = root;
    this.#storage = storage;
    button.addEventListener("click", () => this.toggle());
    this.#renderTitle();
  }

  toggle() {
    const theme = this.#root.dataset.theme === "light" ? "dark" : "light";
    this.#root.dataset.theme = theme;
    try {
      this.#storage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.warn("Unable to save the theme preference.", error);
    }
    this.#renderTitle();
  }

  #renderTitle() {
    this.#button.title = `Switch to ${this.#root.dataset.theme === "light" ? "dark" : "light"} theme`;
  }
}

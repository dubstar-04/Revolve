// Holds one immutable state value, updated by a reducer, and notifies subscribers of each change.
export class Store {
  #state;
  #reducer;
  #listeners = new Set();

  constructor(initialState, reducer) {
    this.#state = initialState;
    this.#reducer = reducer;
  }

  getState() {
    return this.#state;
  }

  dispatch(action) {
    const nextState = this.#reducer(this.#state, action);
    if (nextState === this.#state) return;
    this.#state = nextState;
    for (const listener of this.#listeners) listener(nextState);
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

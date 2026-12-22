function formatClock(seconds) {
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

// Plays a simulated move sequence against estimated cutting time and reports the tool position.
export class SimulationTimeline {
  #playButton;
  #range;
  #output;
  #segments;
  #previousButton;
  #nextButton;
  #speed;
  #onPositionChange;
  #requestFrame;
  #cancelFrame;
  #moves = [];
  #times = [0];
  #operationSegments = [];
  #activeSegment;
  #position = 0;
  #elapsed = 0;
  #busy = false;
  #frame;
  #previousFrameTime;

  constructor({
    playButton,
    range,
    output,
    segments,
    previousButton,
    nextButton,
    speed,
    onRequestSimulation,
    onPositionChange,
    requestFrame = (callback) => requestAnimationFrame(callback),
    cancelFrame = (id) => cancelAnimationFrame(id),
  }) {
    this.#playButton = playButton;
    this.#range = range;
    this.#output = output;
    this.#segments = segments;
    this.#previousButton = previousButton;
    this.#nextButton = nextButton;
    this.#speed = speed;
    this.#onPositionChange = onPositionChange;
    this.#requestFrame = requestFrame;
    this.#cancelFrame = cancelFrame;

    playButton.addEventListener("click", () => {
      if (!this.#moves.length) onRequestSimulation();
      else if (this.#frame !== undefined) this.#pause();
      else this.play();
    });
    range.addEventListener("pointerdown", (event) => {
      if (event.button === 0) this.#pause();
    });
    range.addEventListener("input", () => {
      this.#pause();
      this.#setPosition(this.#positionAtTime(range.valueAsNumber), range.valueAsNumber);
    });
    range.addEventListener("click", () => {
      if (!range.disabled && this.#frame === undefined && this.#elapsed < this.#times.at(-1)) this.play();
    });
    speed.addEventListener("change", () => { this.#previousFrameTime = undefined; });
    previousButton.addEventListener("click", () => this.#skipOperation(-1));
    nextButton.addEventListener("click", () => this.#skipOperation(1));
  }

  get position() {
    return this.#position;
  }

  setSequence(sequenceMoves, labels) {
    this.#moves = sequenceMoves;
    const durations = labels.map(() => 0);
    this.#times = [0];
    for (const { operationIndex, cuttingSeconds } of this.#moves) {
      this.#times.push(this.#times.at(-1) + cuttingSeconds);
      durations[operationIndex] += cuttingSeconds;
    }
    this.#operationSegments = labels.map((label) => {
      const element = this.#segments.ownerDocument.createElement("div");
      element.className = "simulation-segment";
      return { element, label };
    });
    this.#segments.style.gridTemplateColumns = durations.map((seconds) => `minmax(0, ${seconds}fr)`).join(" ");
    this.#segments.replaceChildren(...this.#operationSegments.map(({ element }) => element));
    this.#range.max = String(this.#times.at(-1));
    const clockDigits = (formatClock(this.#times.at(-1)).length - 1) * 2;
    // Account for both colons and the " / " separator separately from the digits.
    this.#output.style.minInlineSize = `calc(${clockDigits}ch + 1.5em)`;
    this.#range.disabled = this.#busy || !this.#moves.length;
    this.resetPosition();
  }

  setBusy(value) {
    this.#busy = value;
    this.#range.disabled = this.#busy || !this.#moves.length;
    this.#renderPosition();
  }

  play() {
    if (!this.#moves.length) return;
    const ended = this.#position >= this.#moves.length;
    this.#setPosition(ended ? 0 : this.#position, ended ? 0 : this.#elapsed);
    this.#frame = this.#requestFrame(this.#advance);
    this.#updatePlayButton();
  }

  resetPosition() {
    this.#pause();
    this.#position = 0;
    this.#elapsed = 0;
    this.#renderPosition();
  }

  clear() {
    this.setSequence([], []);
  }

  #elapsedAtPosition() {
    const index = Math.floor(this.#position);
    const start = this.#times[index];
    return start + ((this.#times[index + 1] ?? start) - start) * (this.#position - index);
  }

  #renderPosition() {
    const moves = this.#moves;
    const index = Math.floor(this.#position);
    this.#range.value = String(this.#elapsed);

    const operationIndex = moves[Math.min(index, moves.length - 1)]?.operationIndex;
    const segment = this.#operationSegments[operationIndex];
    if (segment !== this.#activeSegment) {
      this.#activeSegment?.element.removeAttribute("aria-current");
      segment?.element.setAttribute("aria-current", "true");
      this.#activeSegment = segment;
    }
    this.#previousButton.disabled = this.#busy || operationIndex === undefined
      || (operationIndex === 0 && this.#position < moves.length);
    this.#nextButton.disabled = this.#busy || operationIndex === undefined
      || !moves.some((move) => move.operationIndex > operationIndex);

    const currentTime = formatClock(this.#elapsed);
    const totalTime = formatClock(this.#times.at(-1));
    const clock = `${currentTime} / ${totalTime}`;
    if (this.#output.textContent !== clock) this.#output.textContent = clock;
    const valueText = `${currentTime} of ${totalTime} estimated cutting time${segment ? `, ${segment.label}` : ""}`;
    if (this.#range.getAttribute("aria-valuetext") !== valueText) this.#range.setAttribute("aria-valuetext", valueText);
  }

  #setPosition(value, time) {
    this.#position = Math.max(0, Math.min(this.#moves.length, value));
    this.#elapsed = time ?? this.#elapsedAtPosition();
    this.#renderPosition();
    this.#onPositionChange(this.#position);
  }

  #positionAtTime(time) {
    const times = this.#times;
    if (time <= 0) return 0;
    if (time >= times.at(-1)) return this.#moves.length;
    // At a shared timestamp, skip zero-duration rapid moves when seeking.
    let low = 1;
    let high = this.#moves.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (times[middle] <= time) low = middle + 1;
      else high = middle;
    }
    const start = times[low - 1];
    return low - 1 + (time - start) / (times[low] - start);
  }

  #updatePlayButton() {
    const playing = this.#frame !== undefined;
    const label = !this.#moves.length ? "Simulate operations" : playing ? "Pause simulation" : "Play simulation";
    this.#playButton.setAttribute("aria-label", label);
    this.#playButton.title = label;
    this.#playButton.classList.toggle("is-playing", playing);
  }

  #pause() {
    if (this.#frame !== undefined) this.#cancelFrame(this.#frame);
    this.#frame = undefined;
    this.#previousFrameTime = undefined;
    this.#updatePlayButton();
  }

  #advance = (timestamp) => {
    if (this.#previousFrameTime !== undefined) {
      const time = Math.min(
        this.#times.at(-1),
        this.#elapsed + (timestamp - this.#previousFrameTime) / 1000 * Number(this.#speed.value),
      );
      this.#setPosition(this.#positionAtTime(time), time);
    }
    if (this.#position >= this.#moves.length) {
      this.#pause();
      return;
    }
    this.#previousFrameTime = timestamp;
    this.#frame = this.#requestFrame(this.#advance);
  };

  #skipOperation(direction) {
    const moves = this.#moves;
    const current = moves[Math.min(Math.floor(this.#position), moves.length - 1)]?.operationIndex;
    if (current === undefined) return;
    const target = direction < 0 && this.#position >= moves.length ? current : current + direction;
    const index = moves.findIndex((move) => move.operationIndex === target);
    if (index >= 0) this.#setPosition(index);
  }
}

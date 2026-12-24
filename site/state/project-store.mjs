import { STOCK_MATERIALS } from "../domain/material.mjs";
import { DEFAULT_JOB_DETAILS } from "../domain/project.mjs";
import { Store } from "./store.mjs";

function initialProjectState() {
  const stock = { diameter: "25", length: "50", material: STOCK_MATERIALS[0] ?? "" };
  const part = { sections: [{ length: "40", start: "20", end: "" }], frontZ: -10 };
  return {
    selection: undefined,
    jobDetails: { ...DEFAULT_JOB_DETAILS },
    stock,
    origin: { reference: "stock", offset: "0" },
    part,
    operations: [],
  };
}

function reduceProject(state, action) {
  switch (action.type) {
    case "projectReset": return initialProjectState();
    case "selectionChanged": return { ...state, selection: action.selection };
    case "jobDetailsChanged": return { ...state, jobDetails: action.jobDetails };
    case "partChanged": return { ...state, part: action.part };
    case "stockChanged": return { ...state, stock: action.stock };
    case "originChanged": return { ...state, origin: action.origin };
    case "jobChanged": return { ...state, ...action.job };
    default: return state;
  }
}

// The open project: job details, stock, origin, part sections, operations and the selected tree node.
export class ProjectStore extends Store {
  constructor() {
    super(initialProjectState(), reduceProject);
  }

  reset() { this.dispatch({ type: "projectReset" }); }
  setSelection(selection) { this.dispatch({ type: "selectionChanged", selection }); }
  setJobDetails(jobDetails) { this.dispatch({ type: "jobDetailsChanged", jobDetails }); }
  setPart(part) { this.dispatch({ type: "partChanged", part }); }
  setStock(stock) { this.dispatch({ type: "stockChanged", stock }); }
  setOrigin(origin) { this.dispatch({ type: "originChanged", origin }); }
  setJob(job) { this.dispatch({ type: "jobChanged", job }); }

  updateOperation(index, changes) {
    const { operations } = this.getState();
    const operation = { ...operations[index], ...changes };
    this.setJob({ operations: operations.with(index, operation) });
    return operation;
  }
}

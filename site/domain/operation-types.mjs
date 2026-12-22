import { THREAD_STANDARDS, threadFitChoices, threadPitchChoices, threadSizeChoices } from "./thread.mjs";

export const standardThread = ({ kind, threadStandard }) => kind === "threading" && threadStandard !== "custom";

export function propertyVisible({ visibleWhen }, operation) {
  if (!visibleWhen) return true;
  const value = operation[visibleWhen.field];
  return "not" in visibleWhen ? value !== visibleWhen.not : value === visibleWhen.value;
}

const TURNING_DIRECTIONS = [
  ["-Z", "Toward chuck (-Z)"],
  ["+Z", "Toward front (+Z)"],
  ["Radial", "Radial"],
];

const MACHINING_MODES = [
  ["external", "External"],
  ["internal", "Internal"],
];

export const DIMENSION_STEP_MM = 0.5;

export const OPERATION_TYPES = {
  roughing: {
    label: "Roughing", toolKinds: ["insert", "groove"],
    defaults: { machiningMode: "external", direction: "-Z", passOffset: 1.5, stockToLeave: 0.2, allowGrooving: false },
    properties: [
      { key: "machiningMode", label: "Machining mode", type: "select", choices: MACHINING_MODES },
      { key: "direction", label: "Direction", type: "select", choices: TURNING_DIRECTIONS },
      { key: "passOffset", label: "Pass offset (mm)", min: 0.1, step: DIMENSION_STEP_MM },
      { key: "stockToLeave", label: "Stock to leave (mm)", min: 0, step: DIMENSION_STEP_MM },
      { key: "allowGrooving", label: "Allow grooving", type: "boolean-choice" },
    ],
  },
  profiling: {
    label: "Profiling", toolKinds: ["insert", "groove"],
    defaults: { machiningMode: "external", direction: "-Z", passOffset: 1.5, finishPasses: 1, stockToLeave: 0, allowGrooving: false },
    properties: [
      { key: "machiningMode", label: "Machining mode", type: "select", choices: MACHINING_MODES },
      { key: "direction", label: "Direction", type: "select", choices: TURNING_DIRECTIONS },
      { key: "passOffset", label: "Pass offset (mm)", min: 0.1, step: DIMENSION_STEP_MM },
      { key: "finishPasses", label: "Finish passes", min: 1, step: 1 },
      { key: "stockToLeave", label: "Stock to leave (mm)", min: 0, step: DIMENSION_STEP_MM },
      { key: "allowGrooving", label: "Allow grooving", type: "boolean-choice" },
    ],
  },
  drilling: {
    label: "Drilling", toolKinds: ["drill"],
    defaults: {
      peckDepth: 0, retractMode: "full", reentryGapDiameters: 1,
      chipBreakRetractDiameters: 1, tipCompensation: false,
    },
    properties: [
      { key: "peckDepth", label: "Peck depth (mm)", min: 0, step: DIMENSION_STEP_MM },
      {
        key: "retractMode", label: "Retract mode", type: "select",
        choices: [["full", "Full retract"], ["partial", "Partial retract"]],
      },
      {
        key: "reentryGapDiameters", label: "Full-retract re-entry gap (drill diameters)",
        min: 0.1, visibleWhen: { field: "retractMode", value: "full" },
      },
      {
        key: "chipBreakRetractDiameters", label: "Partial-retract chip-break amount (drill diameters)",
        min: 0.1, visibleWhen: { field: "retractMode", value: "partial" },
      },
      { key: "tipCompensation", label: "Compensate for drill point (full diameter at Back Z)", type: "checkbox" },
    ],
  },
  chamfer: {
    label: "Chamfer", toolKinds: ["insert", "groove"],
    defaults: {
      chamferSize: 1, chamferSide: "Front", passOffset: 0.25,
    },
    properties: [
      { key: "chamferSide", label: "Chamfer side", type: "select", choices: [["Front", "Front (+Z)"], ["Back", "Back (-Z)"]] },
      { key: "chamferSize", label: "Chamfer size (mm)", min: 0.1, step: DIMENSION_STEP_MM },
      { key: "passOffset", label: "Pass offset (mm)", min: 0.1, step: DIMENSION_STEP_MM },
    ],
  },
  threading: {
    label: "Thread", toolKinds: ["thread"],
    defaults: { threadStandard: "custom", threadSize: "", thread: "", threadFit: "", pitch: 1, passOffset: 0.1, springPasses: 0 },
    properties: [
      {
        key: "threadStandard", label: "Thread standard", type: "select",
        choices: [["custom", "Custom"], ...Object.keys(THREAD_STANDARDS).map((standard) => [standard, standard])],
      },
      { key: "threadSize", label: "Thread size", type: "select", choices: threadSizeChoices, visibleWhen: { field: "threadStandard", not: "custom" } },
      { key: "thread", label: "Thread pitch", type: "select", choices: threadPitchChoices, visibleWhen: { field: "threadStandard", not: "custom" } },
      { key: "threadFit", label: "Fit", type: "select", choices: threadFitChoices, visibleWhen: { field: "threadStandard", not: "custom" } },
      { key: "pitch", label: "Thread pitch (mm)", min: 0.1, step: DIMENSION_STEP_MM, visibleWhen: { field: "threadStandard", value: "custom" } },
      { key: "passOffset", label: "Pass offset (mm)", min: 0.1, step: DIMENSION_STEP_MM },
      { key: "springPasses", label: "Spring passes", min: 0, step: 1 },
    ],
  },
  parting: {
    label: "Part-off", toolKinds: ["groove"],
    defaults: {
      peckDepth: 0, retractMode: "full", reentryGapWidths: 1, chipBreakRetractWidths: 1,
    },
    properties: [
      { key: "peckDepth", label: "Peck depth (mm)", min: 0, step: DIMENSION_STEP_MM },
      {
        key: "retractMode", label: "Retract mode", type: "select",
        choices: [["full", "Full retract"], ["partial", "Partial retract"]],
      },
      {
        key: "reentryGapWidths", label: "Full-retract re-entry gap (tool widths)",
        min: 0.1, visibleWhen: { field: "retractMode", value: "full" },
      },
      {
        key: "chipBreakRetractWidths", label: "Partial-retract chip-break amount (tool widths)",
        min: 0.1, visibleWhen: { field: "retractMode", value: "partial" },
      },
    ],
  },
};

export const COOLANT_MODES = [
  ["off", "Off"],
  ["mist", "Mist"],
  ["flood", "Flood"],
];

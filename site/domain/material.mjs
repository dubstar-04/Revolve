import MATERIAL_DATA from "../data/materials.json" with { type: "json" };

export const DEFAULT_MATERIALS = MATERIAL_DATA.materials;
// Live lists, replaced in place when the user's material library loads or changes.
export const MATERIALS = [...DEFAULT_MATERIALS];
export const STOCK_MATERIALS = MATERIALS.map(({ name }) => name);

export function setMaterials(materials) {
  MATERIALS.splice(0, MATERIALS.length, ...materials);
  STOCK_MATERIALS.splice(0, STOCK_MATERIALS.length, ...materials.map(({ name }) => name));
}

export const MATERIAL_LIBRARY_KEY = "revolve-material-library";
export const MATERIAL_KINDS = { insert: "Turning", groove: "Grooving", drill: "Drilling" };
const MAX_NAME = 40;

const nameKey = (name) => name.trim().toLocaleLowerCase();

function readRange(value, label, minimum) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) {
    throw new Error(`${label} needs light and heavy values.`);
  }
  const [light, heavy] = value;
  if (light < minimum) throw new Error(`${label} must be at least ${minimum}.`);
  if (heavy < light) throw new Error(`${label} heavy value must be at least the light value.`);
  return [light, heavy];
}

export function readMaterial(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Material must be an object.");
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name || name.length > MAX_NAME) throw new Error(`Material needs a name of 1 to ${MAX_NAME} characters.`);
  return {
    name,
    ...Object.fromEntries(Object.entries(MATERIAL_KINDS).map(([kind, title]) => {
      const data = value[kind];
      if (!data || typeof data !== "object") throw new Error(`${title} settings are missing.`);
      return [kind, {
        surfaceSpeed: readRange(data.surfaceSpeed, `${title} surface speed`, 0.1),
        feed: readRange(data.feed, `${title} feed`, 0.001),
      }];
    })),
  };
}

function readMaterialTable(list, tableLabel, rowLabel) {
  if (!Array.isArray(list)) throw new Error(`${tableLabel} is not a list.`);
  const materials = list.map((value, index) => {
    try {
      return readMaterial(value);
    } catch (error) {
      throw new Error(`${rowLabel} ${index + 1}: ${error.message}`);
    }
  });
  if (new Set(materials.map(({ name }) => nameKey(name))).size !== materials.length) {
    throw new Error("Material names must be unique.");
  }
  return materials;
}

export function loadMaterialLibrary(storage) {
  const raw = storage.getItem(MATERIAL_LIBRARY_KEY);
  return raw === null ? DEFAULT_MATERIALS.map(readMaterial)
    : readMaterialTable(JSON.parse(raw), "Saved material library", "Saved material");
}

export function persistMaterialLibrary(storage, materials) {
  storage.setItem(MATERIAL_LIBRARY_KEY, JSON.stringify(materials));
}

export function uniqueMaterialName(materials, base) {
  const used = new Set(materials.map(({ name }) => nameKey(name)));
  if (!used.has(nameKey(base))) return base;
  let number = 2;
  const stem = (suffix) => `${base.slice(0, MAX_NAME - suffix.length)}${suffix}`;
  while (used.has(nameKey(stem(` (${number})`)))) number++;
  return stem(` (${number})`);
}

// Replaces the material called `previousName`, or adds it when there is none.
export function saveMaterial(materials, previousName, value) {
  const material = readMaterial(value);
  const others = materials.filter(({ name }) => name !== previousName);
  if (others.some(({ name }) => nameKey(name) === nameKey(material.name))) {
    throw new Error(`A material called ${material.name} already exists.`);
  }
  const index = materials.findIndex(({ name }) => name === previousName);
  return index < 0 ? [...materials, material] : materials.with(index, material);
}

// Skips identical materials and adds renamed copies when a name is already used.
export function mergeMaterials(materials, list) {
  const merged = [...materials];
  for (const material of readMaterialTable(list, "Material library file", "Imported material")) {
    const existing = merged.find(({ name }) => nameKey(name) === nameKey(material.name));
    if (existing && JSON.stringify(existing) === JSON.stringify({ ...material, name: existing.name })) continue;
    merged.push(existing ? { ...material, name: uniqueMaterialName(merged, material.name) } : material);
  }
  return merged;
}

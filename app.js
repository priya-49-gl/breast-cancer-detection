import { templateExplain, askAI } from "./explain.js";
import { mountChat } from "./chat.js";
import { scaleInput, predictProba, treeShap, limeExplain, limeRule, sigmoid } from "./engine.js";

// Friendly names for the 8 GA-selected features
const META = {
  "radius_worst":        ["Radius (worst)",         "Largest mean distance from centre to perimeter among the 3 biggest nuclei"],
  "concave points_mean": ["Concave points (mean)",  "Number of concave portions of the nucleus contour"],
  "area_se":             ["Area (SE)",              "Standard error of nucleus area"],
  "concavity_worst":     ["Concavity (worst)",      "Severity of concave portions of the contour (worst)"],
  "compactness_mean":    ["Compactness (mean)",     "perimeter² / area − 1.0"],
  "texture_worst":       ["Texture (worst)",        "Standard deviation of gray-scale values (worst)"],
  "concave points_se":   ["Concave points (SE)",    "Standard error of the number of concave points"],
  "smoothness_worst":    ["Smoothness (worst)",     "Local variation in radius lengths (worst)"],
};
const label = (f) => (META[f] ? META[f][0] : f);
const norm = (s) => String(s).trim().toLowerCase().replace(/^"|"$/g, "").replace(/[\s_]+/g, "_");
const fmt = (v) => (v === 0 ? "0" : Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 10 ? v.toFixed(2) : Math.abs(v) >= 1 ? v.toFixed(3) : v.toFixed(4));
const sgn = (v, d = 3) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d);
const $ = (s) => document.querySelector(s);

let model;
let last = null;

// ---------------- boot ----------------
init().catch((e) => {
  document.querySelector("main").innerHTML =
    `<div class="notice error" style="margin-top:24px">Could not load <code>model_web.json</code>: ${e.message}. ` +
    `If you opened the file directly, run a local server instead (see README).</div>`;
});

async function init() {
  const res = await fetch("model_web.json");
  if (!res.ok) throw new Error(res.status + " " + res.statusText);
  model = await res.json();
  $("#model-name").textContent = model.model_name || "XGBoost";
  buildFields();
  buildExamples();
  buildMetrics();
  bindEvents();
  route();
}

function buildFields() {
  $("#fields").innerHTML = model.features
    .map((f, i) => {
      const r = model.ranges[f];
      const [name, desc] = META[f] || [f, ""];
      return `
      <div class="field">
        <div class="field-top">
          <label for="f${i}">${name}</label>

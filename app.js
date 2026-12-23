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
const GROUPS = [
  { title: "Size", note: "How large the cell nuclei are", icon: "size", keys: ["radius_worst", "area_se"] },
  { title: "Shape", note: "How irregular and indented the contour is", icon: "shape", keys: ["concave points_mean", "concavity_worst", "compactness_mean", "concave points_se"] },
  { title: "Texture & smoothness", note: "Surface variation of the nuclei", icon: "texture", keys: ["texture_worst", "smoothness_worst"] },
];
const ICONS = {
  size: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shape: '<path d="M12 3 20 7.5v9L12 21 4 16.5v-9L12 3Z"/>',
  texture: '<path d="M4 4h16v16H4zM4 12h16M12 4v16"/>',
  up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  warn: '<path d="M12 4 3 20h18L12 4Zm0 6v5m0 3h.01"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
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

function fieldHTML(f) {
  const i = model.features.indexOf(f);
  const r = model.ranges[f];
  const [name, desc] = META[f] || [f, ""];
  return `
    <div class="field">
      <div class="field-top">
        <label for="f${i}">${name}</label>
        <button type="button" class="info" data-tip="${desc}" aria-label="About ${name}: ${desc}">i</button>
        <span class="key">${f}</span>
      </div>
      <input id="f${i}" name="${f}" type="number" step="any" inputmode="decimal" placeholder="e.g. ${fmt(r.median)}" required />
      <input id="s${i}" class="slider idle" type="range" min="${r.min}" max="${r.max}" step="any" value="${r.median}" aria-label="${name} slider" />
      <div class="range"><span>${fmt(r.min)}</span><span class="out" id="w${i}"></span><span>${fmt(r.max)}</span></div>
    </div>`;
}

function buildFields() {
  const groups = GROUPS.map((g) => ({ ...g, keys: g.keys.filter((k) => model.features.includes(k)) })).filter((g) => g.keys.length);
  const used = new Set(groups.flatMap((g) => g.keys));
  const rest = model.features.filter((f) => !used.has(f));
  if (rest.length) groups.push({ title: "Other features", note: "", icon: "shape", keys: rest });

  $("#fields").innerHTML = groups
    .map((g) => `
      <section class="group">
        <div class="group-head">
          <span class="group-ico">${svg(g.icon)}</span>
          <div><h3>${g.title}</h3>${g.note ? `<p>${g.note}</p>` : ""}</div>
        </div>
        <div class="fields">${g.keys.map(fieldHTML).join("")}</div>
      </section>`)
    .join("");

  model.features.forEach((f, i) => {
    $(`#f${i}`).addEventListener("input", () => checkRange(i));
    $(`#s${i}`).addEventListener("input", (e) => {
      $(`#f${i}`).value = String(Number(parseFloat(e.target.value).toPrecision(4)));
      checkRange(i);
    });
  });
  updateProgress();
}

function checkRange(i) {
  const f = model.features[i], r = model.ranges[f];
  const el = $(`#f${i}`), sl = $(`#s${i}`), v = parseFloat(el.value);
  const ok = !Number.isNaN(v);
  el.classList.remove("invalid");
  $(`#w${i}`).textContent = ok && (v < r.min || v > r.max) ? "outside training range" : "";
  sl.classList.toggle("idle", !ok);
  if (ok) {
    const c = Math.min(Math.max(v, r.min), r.max);
    sl.value = c;
    sl.style.setProperty("--pct", ((c - r.min) / (r.max - r.min || 1)) * 100 + "%");
  }
  updateProgress();
}

function updateProgress() {
  const n = model.features.filter((_, i) => !Number.isNaN(parseFloat($(`#f${i}`).value))).length;
  const total = model.features.length;
  $("#progress-bar").style.width = (n / total) * 100 + "%";
  $("#progress-text").textContent = n === total ? "All features filled" : `${n} of ${total} filled`;
  document.querySelector(".progress").classList.toggle("done", n === total);
}

function buildExamples() {
  $("#example-buttons").innerHTML = Object.keys(model.examples)
    .map((k) => `<button type="button" class="chip" data-ex="${k}">${k}</button>`)
    .join("");
  $("#example-buttons").addEventListener("click", (e) => {
    const k = e.target.dataset.ex;
    if (k) { fillForm(model.examples[k]); showMsg(`Loaded “${k}”.`); }
  });
}

function buildMetrics() {
  const m = model.metrics || {};
  const items = [["Accuracy", m.accuracy], ["Precision", m.precision], ["Recall", m.recall], ["F1 score", m.f1], ["ROC-AUC", m.roc_auc]];
  $("#metrics").innerHTML = items
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `<div class="metric"><b>${(v * 100).toFixed(1)}%</b>${k}</div>`)
    .join("");
}

function fillForm(values) {
  values.forEach((v, i) => { $(`#f${i}`).value = v; checkRange(i); });
}

function showMsg(text, error = false) {
  const el = $("#csv-msg");
  el.textContent = text;
  el.className = "notice" + (error ? " error" : "");
  el.hidden = false;
}

// ---------------- events ----------------
function bindEvents() {
  $("#feature-form").addEventListener("submit", (e) => { e.preventDefault(); runPrediction(); });
  $("#btn-clear").addEventListener("click", () => {
    model.features.forEach((_, i) => { $(`#f${i}`).value = ""; checkRange(i); });
    $("#csv-msg").hidden = true;
  });
  $("#btn-print").addEventListener("click", () => window.print());
  $("#btn-template").addEventListener("click", downloadTemplate);
  $("#csv-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (file) loadCsv(await file.text(), file.name);
    e.target.value = "";
  });
  document.querySelectorAll(".seg-btn").forEach((b) =>
    b.addEventListener("click", () => { lang = b.dataset.lang; renderExplain(); }));
  $("#btn-ai").addEventListener("click", runAI);
  window.addEventListener("hashchange", route);
}

const VIEWS = ["home", "detect", "explain", "ask", "about"];
let view = "home";
function route() {
  const h = location.hash.replace("#", "");
  view = VIEWS.includes(h) ? h : "home";
  VIEWS.forEach((v) => { $("#page-" + v).hidden = v !== view; });
  document.body.dataset.view = view;
  document.querySelectorAll("[data-gate]").forEach((g) => { g.hidden = !!last; });
  document.querySelectorAll(".gated").forEach((g) => { g.hidden = !last; });
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === view));
  if (h !== "how") window.scrollTo({ top: 0 });
}

function parseCsv(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, "")));
}

function loadCsv(text, name) {
  const rows = parseCsv(text);
  if (!rows.length) return showMsg("The CSV file is empty.", true);
  const hasHeader = rows[0].some((c) => c !== "" && Number.isNaN(Number(c)));
  let values, note = "";

  if (hasHeader) {
    const header = rows[0].map(norm);
    const data = rows[1];
    if (!data) return showMsg("The CSV has a header but no data row.", true);
    const missing = [];
    values = model.features.map((f) => {
      const j = header.indexOf(norm(f));
      if (j === -1) { missing.push(f); return NaN; }
      return parseFloat(data[j]);
    });
    if (missing.length) return showMsg(`Missing column(s): ${missing.join(", ")}`, true);
    const dj = header.indexOf("diagnosis");
    if (dj !== -1 && data[dj]) note = ` Diagnosis in file: ${data[dj]}.`;
    if (rows.length > 2) note += ` File has ${rows.length - 1} rows — only the first patient was loaded.`;
  } else {
    const nums = rows[0].map(Number);
    if (nums.length === model.features.length) values = nums;
    else return showMsg(`Without a header the row must have exactly ${model.features.length} numbers in this order: ${model.features.join(", ")}.`, true);
  }

  if (values.some((v) => Number.isNaN(v))) return showMsg("Some values are not numbers.", true);
  fillForm(values);
  showMsg(`Loaded patient from ${name}.${note}`);
}

function downloadTemplate() {
  const ex = model.examples[Object.keys(model.examples)[0]];
  const csv = model.features.join(",") + "\n" + ex.join(",") + "\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "patient_template.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------------- prediction ----------------
function runPrediction() {
  const raw = [];
  let bad = false;
  model.features.forEach((_, i) => {
    const el = $(`#f${i}`), v = parseFloat(el.value);
    el.classList.toggle("invalid", Number.isNaN(v));
    if (Number.isNaN(v)) bad = true;
    raw.push(v);
  });
  if (bad) return showMsg("Please fill in all 8 features.", true);

  const x = scaleInput(model, raw);
  const prob = predictProba(model, x);
  const shap = treeShap(model, x);
  const lime = limeExplain(model, x);
  const outOfRange = model.features.filter((f, i) => raw[i] < model.ranges[f].min || raw[i] > model.ranges[f].max);
  last = { raw, x, prob, shap, lime, outOfRange };

  renderVerdict(last);
  renderShapBars(last);
  renderLime(last);
  renderTable(last);
  renderDrivers(last);
  renderExplain();
  location.hash = "#explain";
  route();
  animateGauge();
}

const RING_R = 54, RING_C = 2 * Math.PI * RING_R;

function gaugeSVG(prob) {
  return `
  <svg viewBox="0 0 140 140" role="img" aria-label="Malignancy probability ${(prob * 100).toFixed(1)} percent">
    <circle cx="70" cy="70" r="${RING_R}" fill="none" stroke="var(--ring-track)" stroke-width="13"/>
    <circle class="ring" cx="70" cy="70" r="${RING_R}" fill="none" stroke="var(--vc)" stroke-width="13" stroke-linecap="round"
      stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="${RING_C.toFixed(2)}" data-off="${(RING_C * (1 - prob)).toFixed(2)}"
      transform="rotate(-90 70 70)"/>
  </svg>`;
}

function animateGauge() {
  const r = document.querySelector(".ring");
  if (!r) return;
  requestAnimationFrame(() => requestAnimationFrame(() => { r.style.strokeDashoffset = r.dataset.off; }));
}

function renderVerdict({ prob, outOfRange }) {
  const malignant = prob >= 0.5;
  const conf = (malignant ? prob : 1 - prob) * 100;
  const borderline = prob >= 0.4 && prob <= 0.6;
  $("#verdict").className = "verdict " + (malignant ? "m" : "b");
  $("#verdict").innerHTML = `
    <div class="gauge">
      ${gaugeSVG(prob)}
      <div class="g-center"><div class="g-num">${(prob * 100).toFixed(1)}%</div><div class="g-cap">Malignancy<br>${malignant ? "(Positive)" : "(Negative)"}</div></div>
    </div>
    <div class="v-main">
      <div class="v-eyebrow">Model prediction</div>
      <div class="v-class">${svg(malignant ? "warn" : "ok")}${malignant ? "High Risk Detected!" : "Low Risk Detected"}</div>
      <p class="v-sub">The model predicts <b>${malignant ? "Malignant" : "Benign"}</b> and is <b>${conf.toFixed(1)}%</b> confident. P(malignant) = ${prob.toFixed(4)}, decision threshold 0.5.</p>
      <div class="v-flags">
        ${borderline ? `<span class="pill x">Borderline</span>` : ""}
        ${outOfRange.length ? `<span class="pill x">Outside training range</span>` : ""}
      </div>
      ${borderline ? `<p class="v-note">The probability is between 40% and 60%, close to the decision boundary. Treat this result with extra caution and read the explanation below.</p>` : ""}
      ${outOfRange.length ? `<p class="v-note">${outOfRange.map(label).join(", ")} ${outOfRange.length > 1 ? "are" : "is"} outside the range the model was trained on, so this prediction is less reliable.</p>` : ""}
      <button type="button" class="btn primary" id="btn-view-exp">View Explanation <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14m-6-6 6 6 6-6"/></svg></button>
    </div>`;
  $("#btn-view-exp").addEventListener("click", () => document.querySelector(".section-bar").scrollIntoView({ behavior: "smooth" }));
}

function renderDrivers({ raw, shap }) {
  const max = Math.max(...shap.values.map(Math.abs)) || 1;
  const order = model.features.map((_, i) => i).sort((a, b) => Math.abs(shap.values[b]) - Math.abs(shap.values[a]));
  $("#drivers").innerHTML = order.slice(0, 3).map((i, k) => {
    const s = shap.values[i], m = s > 0, r = Math.abs(s) / max;
    const st = r >= 0.5 ? "strongly" : r >= 0.2 ? "moderately" : "slightly";
    return `
    <article class="driver ${m ? "m" : "b"}">
      <span class="d-ico">${svg(m ? "up" : "down")}</span>
      <div class="d-body">
        <div class="d-rank">#${k + 1} factor</div>
        <div class="d-name">${label(model.features[i])}</div>
        <div class="d-val">Value ${fmt(raw[i])} · SHAP ${sgn(s, 2)}</div>
        <div class="d-dir">Pushes ${st} toward ${m ? "Malignant" : "Benign"}</div>
        <div class="d-meter"><span style="width:${(r * 100).toFixed(0)}%"></span></div>
      </div>
    </article>`;
  }).join("");
}

function barChart(rows, max, digits) {
  const CAP = 33; // % of track half-width used by the largest bar (room for value text)
  return rows
    .map(({ name, sub, v }) => {
      const w = max ? (Math.abs(v) / max) * CAP : 0;
      const pos = v >= 0;
      const bar = pos
        ? `<div class="bar pos" style="left:50%;width:${w}%"></div><span class="bar-val" style="left:calc(${50 + w}% + 5px)">${sgn(v, digits)}</span>`
        : `<div class="bar neg" style="left:${50 - w}%;width:${w}%"></div><span class="bar-val" style="right:calc(${50 + w}% + 5px)">${sgn(v, digits)}</span>`;
      return `<div class="bar-row"><div class="bar-label" title="${name}">${name}${sub ? ` <small>${sub}</small>` : ""}</div><div class="bar-track">${bar}</div></div>`;
    })
    .join("") +
    `<div class="bar-row"><div></div><div class="legend"><span class="l">← Benign</span><span class="r">Malignant →</span></div></div>`;
}

function renderShapBars({ shap }) {
  const rows = model.features.map((f, i) => ({ name: label(f), v: shap.values[i] })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  $("#shap-bars").innerHTML = barChart(rows, Math.abs(rows[0].v), 2);
}

function renderLime({ lime }) {
  const rows = lime.items.map((it) => {
    const rule = limeRule(model, it.index, it.bin).replace(model.features[it.index], label(model.features[it.index]));
    return { name: rule, v: it.weight };
  });
  const max = Math.max(...rows.map((r) => Math.abs(r.v)));
  $("#lime-chart").innerHTML = barChart(rows, max, 3);
  $("#lime-foot").innerHTML = `
    <span>Intercept <b>${lime.intercept.toFixed(3)}</b></span>
    <span>Local prediction <b>${lime.localPred.toFixed(3)}</b></span>
    <span>Model P(malignant) <b>${lime.modelProb.toFixed(3)}</b></span>
    <span>Local R² <b>${lime.r2.toFixed(3)}</b></span>`;
}

function renderTable({ raw, shap, lime }) {
  const limeW = {};
  lime.items.forEach((it) => (limeW[it.index] = it.weight));
  const order = model.features.map((_, i) => i).sort((a, b) => Math.abs(shap.values[b]) - Math.abs(shap.values[a]));
  $("#summary-table tbody").innerHTML = order
    .map((i) => {
      const s = shap.values[i], l = limeW[i];
      const dir = Math.sign(s) === Math.sign(l)
        ? s > 0 ? `<span class="pill m">↑ Malignant</span>` : `<span class="pill b">↓ Benign</span>`
        : `<span class="pill x">Methods disagree</span>`;
      return `<tr><td>${label(model.features[i])}</td><td class="num">${fmt(raw[i])}</td><td class="num">${sgn(s)}</td><td class="num">${sgn(l)}</td><td>${dir}</td></tr>`;
    })
    .join("");
}

// ---------------- explanation in words ----------------
let lang = "bn";

function explainItems() {
  const { raw, shap, lime, outOfRange } = last;
  const limeW = {};
  lime.items.forEach((it) => (limeW[it.index] = it.weight));
  return model.features.map((f, i) => ({
    key: f, name: label(f), value: fmt(raw[i]), rawValue: raw[i], shap: shap.values[i], lime: limeW[i],
  }));
}

function renderExplain() {
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
  const lines = templateExplain(
    { prob: last.prob, items: explainItems(), outOfRange: last.outOfRange.map(label) }, lang);
  $("#explain-basic").replaceChildren(...lines.map((t) => {
    const p = document.createElement("p");
    if (t.startsWith("• ")) p.className = "bullet";
    p.textContent = t;
    return p;
  }));
  $("#ai-out").replaceChildren();   // old AI text belongs to the old patient/language
  mountChat(() => ({ prob: last.prob, lang, features: explainItems().map((i) => ({ key: i.key, value: i.rawValue, shap: i.shap, lime: i.lime })) }));
}

async function runAI() {
  const btn = $("#btn-ai"), box = $("#ai-out");
  const payload = {
    prob: last.prob, lang,
    features: explainItems().map((i) => ({ key: i.key, value: i.rawValue, shap: i.shap, lime: i.lime })),
  };
  btn.disabled = true; btn.textContent = lang === "bn" ? "লিখছে…" : "Writing…";
  box.replaceChildren();
  try {
    const text = await askAI(payload);
    const wrap = document.createElement("div");
    wrap.className = "ai-out-ok";
    text.split(/\n+/).forEach((t) => { const p = document.createElement("p"); p.textContent = t; wrap.appendChild(p); });
    box.replaceChildren(wrap);
  } catch (e) {
    const d = document.createElement("div");
    d.className = "ai-err";
    d.textContent = (lang === "bn" ? "AI এখন পাওয়া যাচ্ছে না (" : "AI is unavailable (") + e.message +
      (lang === "bn" ? "), উপরের built-in ব্যাখ্যাটি দেখুন।" : "). The built-in explanation above still applies.");
    box.replaceChildren(d);
  } finally {
    btn.disabled = false; btn.textContent = "Ask AI to explain";
  }
}

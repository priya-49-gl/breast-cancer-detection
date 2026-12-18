// Plain-language explanation of SHAP + LIME
//  1) templateExplain : built-in, always works, no API, no cost
//  2) askAI           : optional, calls /api/explain (Groq) for a richer text

const W = {
  bn: {
    head: (cls, p) => `Model-এর হিসাবে এই patient-এর ${cls} হওয়ার সম্ভাবনা ${p}%।`,
    strength: ["অনেক বেশি", "মাঝারি", "সামান্য"],
    mal: "Malignant-এর দিকে", ben: "Benign-এর দিকে",
    line: (n, v, st, dir, s) => `${n} = ${v}: ${st} ${dir} ঠেলেছে (SHAP ${s})।`,
    topIntro: "সবচেয়ে প্রভাবশালী তিনটি feature:",
    opposite: (n, dir) => `উল্টো দিকে সবচেয়ে বেশি টেনেছে ${n}, যা ${dir} ইঙ্গিত করে।`,
    none: "কোনো feature উল্টো দিকে উল্লেখযোগ্যভাবে টানেনি।",
    agree: (a, t) => `LIME ${t}টির মধ্যে ${a}টি feature-এ SHAP-এর সাথে একমত।`,
    agreeAll: "SHAP আর LIME দুটোই সব feature-এ একই দিক দেখাচ্ছে, তাই ব্যাখ্যাটা বেশ নির্ভরযোগ্য।",
    disagree: (n) => `দুই পদ্ধতি ভিন্নমত দিয়েছে: ${n}। LIME একটি আনুমানিক পদ্ধতি, তাই সাধারণত SHAP-কে বেশি ভরসা করা হয়।`,
    out: (n) => `সতর্কতা: ${n} training range-এর বাইরে, তাই prediction কম নির্ভরযোগ্য।`,
    foot: "মনে রাখবেন: এটা model কেন এই সিদ্ধান্ত নিল তার ব্যাখ্যা, রোগীর আসল অবস্থার diagnosis নয়।",
    Malignant: "Malignant", Benign: "Benign",
  },
  en: {
    head: (cls, p) => `The model estimates a ${p}% probability that this patient is ${cls}.`,
    strength: ["strongly", "moderately", "slightly"],
    mal: "toward Malignant", ben: "toward Benign",
    line: (n, v, st, dir, s) => `${n} = ${v} pushes ${st} ${dir} (SHAP ${s}).`,
    topIntro: "The three most influential features:",
    opposite: (n, dir) => `The strongest pull in the opposite direction comes from ${n}, pointing ${dir}.`,
    none: "No feature pulled noticeably in the opposite direction.",
    agree: (a, t) => `LIME agrees with SHAP on the direction of ${a} of ${t} features.`,
    agreeAll: "SHAP and LIME point the same way on every feature, so the explanation is fairly consistent.",
    disagree: (n) => `The two methods disagree on: ${n}. LIME is an approximation, so SHAP is usually trusted more.`,
    out: (n) => `Caution: ${n} outside the training range, so the prediction is less reliable.`,
    foot: "Remember: this explains why the model decided this way. It is not a diagnosis of the patient's real condition.",
    Malignant: "Malignant", Benign: "Benign",
  },
};

const sg = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2);

/** items: [{ name, value, shap, lime }] (value already formatted as text) */
export function templateExplain({ prob, items, outOfRange = [] }, lang = "bn") {
  const t = W[lang];
  const malignant = prob >= 0.5;
  const cls = malignant ? t.Malignant : t.Benign;
  const pct = ((malignant ? prob : 1 - prob) * 100).toFixed(1);
  const max = Math.max(...items.map((i) => Math.abs(i.shap))) || 1;
  const strength = (s) => { const r = Math.abs(s) / max; return r >= 0.5 ? t.strength[0] : r >= 0.2 ? t.strength[1] : t.strength[2]; };
  const dir = (s) => (s > 0 ? t.mal : t.ben);

  const sorted = items.slice().sort((a, b) => Math.abs(b.shap) - Math.abs(a.shap));
  const out = [t.head(cls, pct), t.topIntro];
  sorted.slice(0, 3).forEach((i) => out.push("• " + t.line(i.name, i.value, strength(i.shap), dir(i.shap), sg(i.shap))));

  const opp = sorted.find((i) => (i.shap > 0) !== malignant);
  out.push(opp ? t.opposite(opp.name, dir(opp.shap)) : t.none);

  const dis = items.filter((i) => Math.sign(i.shap) !== Math.sign(i.lime));
  if (!dis.length) out.push(t.agreeAll);
  else {
    out.push(t.agree(items.length - dis.length, items.length));
    out.push(t.disagree(dis.map((i) => i.name).join(", ")));
  }
  if (outOfRange.length) out.push(t.out(outOfRange.join(", ")));
  out.push(t.foot);
  return out;
}

export async function askAI(payload) {
  const r = await fetch("/api/explain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data.text;
}

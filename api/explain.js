// Vercel serverless function: POST /api/explain
// Sends ONLY the 8 feature values + SHAP/LIME numbers to Groq (free tier)
// and returns a plain-language explanation. The API key stays on the server.

const LABELS = {
  "radius_worst": "Radius (worst)",
  "concave points_mean": "Concave points (mean)",
  "area_se": "Area (SE)",
  "concavity_worst": "Concavity (worst)",
  "compactness_mean": "Compactness (mean)",
  "texture_worst": "Texture (worst)",
  "concave points_se": "Concave points (SE)",
  "smoothness_worst": "Smoothness (worst)",
};

const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const num = (v) => typeof v === "number" && Number.isFinite(v);

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: "GROQ_API_KEY is not set on the server" });

  // ---- validate input (never trust the browser) ----
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || !num(b.prob) || b.prob < 0 || b.prob > 1 || !Array.isArray(b.features)) {
    return res.status(400).json({ error: "Bad request" });
  }
  const feats = b.features
    .filter((f) => LABELS[f?.key] && num(f.value) && num(f.shap) && num(f.lime))
    .slice(0, 8);
  if (feats.length !== 8) return res.status(400).json({ error: "Expected 8 valid features" });
  const lang = b.lang === "en" ? "en" : "bn";

  const cls = b.prob >= 0.5 ? "Malignant" : "Benign";
  const lines = feats
    .slice()
    .sort((a, c) => Math.abs(c.shap) - Math.abs(a.shap))
    .map((f) => {
      const d = f.shap > 0 ? "pushes toward MALIGNANT" : "pushes toward BENIGN";
      return `- ${LABELS[f.key]} = ${f.value}: SHAP ${f.shap.toFixed(3)} (${d}), LIME ${f.lime.toFixed(3)}`;
    })
    .join("\n");

  const system =
    "You explain the output of a breast-cancer classifier (Wisconsin Diagnostic dataset, XGBoost) to a student. " +
    "RULES: use ONLY the numbers given; never invent values, thresholds or medical facts; " +
    "positive SHAP/LIME = pushes toward Malignant, negative = toward Benign; larger |value| = stronger push; " +
    "if SHAP and LIME disagree on a feature, say so briefly; do NOT give a diagnosis or medical advice; " +
    "write 4-6 short sentences of plain text (no markdown, no bullet symbols); end by saying this explains the model, not the patient's real condition. " +
    (lang === "bn"
      ? "Write in simple Bangla (Bengali). Keep feature names and numbers in English."
      : "Write in simple English.");

  const user = `Model prediction: ${cls}, P(malignant) = ${b.prob.toFixed(4)}.\nFeatures, sorted by |SHAP|:\n${lines}`;

  // ---- optional chat mode: the user asked their own question ----
  let messages = [{ role: "system", content: system }, { role: "user", content: user }];
  if (typeof b.question === "string" && b.question.trim()) {
    const question = b.question.trim().slice(0, 300);
    const history = (Array.isArray(b.history) ? b.history : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
    const chatSystem =
      "You are a helpful tutor inside a web app that shows a breast-cancer classifier result (WDBC dataset, XGBoost, SHAP and LIME). " +
      "You are given this patient's numbers below. Answer the user's question using ONLY those numbers plus general explanations of what SHAP, LIME, the features and the model mean. " +
      "Never invent numbers. You cannot re-run the model: for what-if questions, explain only the direction suggested by the SHAP sign and say the exact new result needs a new prediction. " +
      "Do NOT diagnose and do NOT give medical or treatment advice; for health concerns say to consult a doctor. " +
      "If the question is unrelated to this result, say you can only discuss this result. " +
      "Keep it to 3-6 short sentences of plain text (no markdown). " +
      "Reply in the same language as the question (Bangla or English); keep feature names and numbers in English.";
    messages = [
      { role: "system", content: chatSystem },
      { role: "user", content: "Patient data:\n" + user },
      { role: "assistant", content: "Understood. I will answer questions about this result." },
      ...history,
      { role: "user", content: question },
    ];
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000); // Vercel Hobby functions stop at ~10s
  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        max_tokens: 1500,
        ...(MODEL.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
        messages,
      }),
    });
    if (!r.ok) {
      const msg = r.status === 429 ? "Free limit reached, try again in a minute" : `Groq error ${r.status}`;
      return res.status(502).json({ error: msg });
    }
    const data = await r.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) return res.status(502).json({ error: "Empty answer" });
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(504).json({ error: e.name === "AbortError" ? "Timed out" : "Request failed" });
  } finally {
    clearTimeout(timer);
  }
};

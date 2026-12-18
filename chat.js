// "Ask your own question" box. Uses the same /api/explain endpoint.
import { askAI } from "./explain.js";

const CSS = `
.chat { margin-top: 16px; padding-top: 14px; border-top: 1px dashed var(--line); }
.chat-log { display: grid; gap: 8px; margin: 10px 0; }
.msg { max-width: 92%; padding: 9px 12px; border-radius: 10px; font-size: 14.5px; line-height: 1.6; white-space: pre-wrap; }
.msg.me { justify-self: end; background: var(--accent); color: var(--accent-ink); }
.msg.ai { justify-self: start; background: var(--surface-2); }
.msg.err { justify-self: start; background: var(--warn-soft); color: var(--warn); }
.chat-form { display: flex; gap: 8px; }
.chat-form input { flex: 1; min-width: 0; font: 15px inherit; font-family: inherit; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; }
.chat-form .btn { padding: 10px 16px; }
.chat .chips { margin-bottom: 10px; }
`;

const SUGGEST = {
  bn: ["কোন feature সবচেয়ে বেশি প্রভাব ফেলেছে?", "SHAP আর LIME-এর পার্থক্য কী?", "এই feature-গুলোর মানে কী?"],
  en: ["Which feature had the biggest effect?", "What is the difference between SHAP and LIME?", "What do these features mean?"],
};

let history = [];
let getPayload = null;

export function mountChat(payloadFn) {
  getPayload = payloadFn;
  history = [];
  const host = document.querySelector(".ai-box");
  if (!host) return;

  if (!document.getElementById("chat-style")) {
    const st = document.createElement("style");
    st.id = "chat-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  let chat = document.getElementById("chat");
  if (!chat) {
    chat = document.createElement("div");
    chat.id = "chat";
    chat.className = "chat";
    chat.innerHTML = `
      <b>Ask your own question</b>
      <p class="muted small" id="chat-hint"></p>
      <div id="chat-suggest" class="chips"></div>
      <div id="chat-log" class="chat-log" aria-live="polite"></div>
      <form id="chat-form" class="chat-form">
        <input id="chat-q" maxlength="300" autocomplete="off" />
        <button class="btn primary" id="chat-send" type="submit">Send</button>
      </form>`;
    host.appendChild(chat);
    chat.querySelector("#chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      send(chat.querySelector("#chat-q").value);
    });
    chat.querySelector("#chat-suggest").addEventListener("click", (e) => {
      if (e.target.dataset.q) send(e.target.dataset.q);
    });
  }

  const lang = getPayload().lang === "en" ? "en" : "bn";
  chat.querySelector("#chat-hint").textContent =
    lang === "bn" ? "এই patient-এর result নিয়ে যেকোনো প্রশ্ন লিখুন (বাংলা বা English)।" : "Ask anything about this patient's result (Bangla or English).";
  chat.querySelector("#chat-q").placeholder =
    lang === "bn" ? "যেমন: কেন Radius (worst) এত বেশি প্রভাব ফেলল?" : "e.g. Why did Radius (worst) matter so much?";
  chat.querySelector("#chat-suggest").innerHTML = SUGGEST[lang]
    .map((q) => `<button type="button" class="chip" data-q="${q}">${q}</button>`)
    .join("");
  chat.querySelector("#chat-log").replaceChildren();
  chat.querySelector("#chat-q").value = "";
}

function bubble(kind, text) {
  const d = document.createElement("div");
  d.className = "msg " + kind;
  d.textContent = text;
  document.getElementById("chat-log").appendChild(d);
  return d;
}

async function send(raw) {
  const question = String(raw || "").trim();
  if (!question || !getPayload) return;
  const input = document.getElementById("chat-q"), btn = document.getElementById("chat-send");
  bubble("me", question);
  input.value = "";
  input.disabled = btn.disabled = true;
  const wait = bubble("ai", "…");
  try {
    const text = await askAI({ ...getPayload(), question, history });
    wait.textContent = text;
    history.push({ role: "user", content: question }, { role: "assistant", content: text });
    history = history.slice(-6);
  } catch (e) {
    wait.className = "msg err";
    wait.textContent = "AI error: " + e.message;
  } finally {
    input.disabled = btn.disabled = false;
    input.focus();
  }
}

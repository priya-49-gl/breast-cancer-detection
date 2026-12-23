// "Ask your own question" box. Uses the same /api/explain endpoint.
import { askAI } from "./explain.js";

const CSS = `
.bc-chat { display: grid; gap: 0; }
.bc-head { display: flex; align-items: center; gap: 12px; padding: 14px 18px; margin: -22px -22px 14px; border-radius: 26px 26px 0 0; background: linear-gradient(120deg, #fdf2f8, #f3e8ff); border-bottom: 1px solid var(--line); }
.bc-head img { width: 44px; height: 44px; border-radius: 50%; box-shadow: 0 6px 14px -6px rgba(124,58,237,.5); }
.bc-head b { display: block; font-size: 15.5px; color: var(--ink); line-height: 1.2; }
.bc-head small { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2); }
.bc-head small::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 3px rgba(34,197,94,.18); }
.chat-log { display: grid; gap: 14px; align-content: start; min-height: 240px; max-height: 460px; overflow-y: auto; padding: 6px 4px 10px; scroll-behavior: smooth; }
.row { display: flex; align-items: flex-end; gap: 10px; animation: rise .25s ease both; }
.row.me { flex-direction: row-reverse; }
.av { width: 34px; height: 34px; border-radius: 50%; flex: none; }
.av.user { display: grid; place-items: center; background: linear-gradient(135deg, #d81b78, #a21caf); color: #fff; }
.av.user svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.msg { max-width: min(82%, 640px); padding: 11px 15px; border-radius: 18px; font-size: 15px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.msg.me { background: linear-gradient(135deg, #d81b78, #a21caf); color: #fff; border-bottom-right-radius: 5px; box-shadow: 0 10px 20px -12px rgba(162,28,175,.7); }
.msg.ai { background: #f6effa; color: var(--ink); border-bottom-left-radius: 5px; }
.msg.err { background: var(--warn-soft); color: var(--warn); border-bottom-left-radius: 5px; }
.typing { display: inline-flex; gap: 5px; align-items: center; padding: 4px 2px; }
.typing i { width: 8px; height: 8px; border-radius: 50%; background: #a78bfa; animation: dot 1.1s ease-in-out infinite; }
.typing i:nth-child(2) { animation-delay: .15s; } .typing i:nth-child(3) { animation-delay: .3s; }
@keyframes dot { 0%,80%,100% { transform: translateY(0); opacity: .4; } 40% { transform: translateY(-5px); opacity: 1; } }
@keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.chat-suggest-wrap { margin: 6px 0 12px; }
.chat-suggest-wrap .hint { font-size: 12.5px; font-weight: 700; color: var(--ink-2); margin: 0 0 8px; }
#chat-suggest { display: flex; flex-wrap: wrap; gap: 8px; }
#chat-suggest .chip { border: 1px solid #e9d5ff; background: #faf5ff; color: #6d28d9; font-weight: 600; font-size: 13.5px; padding: 8px 14px; border-radius: 999px; cursor: pointer; font-family: inherit; transition: all .15s; }
#chat-suggest .chip:hover { background: #f3e8ff; transform: translateY(-1px); border-color: #c4b5fd; }
.chat-form { display: flex; gap: 10px; align-items: center; margin-top: 6px; padding: 8px 8px 8px 18px; border: 1px solid var(--line-2); border-radius: 999px; background: #fff; transition: box-shadow .15s, border-color .15s; }
.chat-form:focus-within { border-color: #c084fc; box-shadow: 0 0 0 4px rgba(168,85,247,.14); }
.chat-form input { flex: 1; min-width: 0; font: 15px inherit; font-family: inherit; color: var(--ink); background: transparent; border: 0; outline: 0; padding: 8px 0; }
.chat-form .send { width: 46px; height: 46px; border-radius: 50%; border: 0; cursor: pointer; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, #d81b78, #a21caf); box-shadow: 0 10px 18px -10px rgba(162,28,175,.8); transition: transform .15s; }
.chat-form .send:hover { transform: scale(1.06) rotate(-6deg); }
.chat-form .send:disabled { opacity: .5; cursor: wait; transform: none; }
.chat-form .send svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
@media (max-width: 640px) { .msg { max-width: 88%; font-size: 14.5px; } .bc-head { margin: -22px -22px 12px; } }
`;

const SUGGEST = {
  bn: ["Breast cancer কী?", "আমার prediction-এর মানে কী?", "SHAP কী?", "LIME কী?", "Model কেন এই result দিল?"],
  en: ["What is breast cancer?", "What does my prediction mean?", "What is SHAP?", "What is LIME?", "Why did my model predict this result?"],
};

let history = [];
let getPayload = null;

export function mountChat(payloadFn) {
  getPayload = payloadFn;
  history = [];
  const host = document.getElementById("ask-host");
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
    chat.className = "chat bc-chat";
    chat.innerHTML = `
      <div class="bc-head"><img src="robot-avatar.svg" alt="" width="44" height="44" /><div><b>BreastCare Assistant</b><small>Online · powered by Groq AI</small></div></div>
      <div id="chat-log" class="chat-log" aria-live="polite"></div>
      <div class="chat-suggest-wrap"><p class="hint" id="chat-hint"></p><div id="chat-suggest"></div></div>
      <form id="chat-form" class="chat-form">
        <input id="chat-q" maxlength="300" autocomplete="off" aria-label="Your question" />
        <button class="send" id="chat-send" type="submit" aria-label="Send"><svg viewBox="0 0 24 24"><path d="m4 12 16-8-5 16-3-7-8-1Z"/></svg></button>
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
    lang === "bn" ? "Suggested questions (বাংলা বা English-এ লিখতে পারেন)" : "Suggested questions (Bangla or English)";
  chat.querySelector("#chat-q").placeholder =
    lang === "bn" ? "আপনার প্রশ্ন লিখুন…" : "Type your question…";
  chat.querySelector("#chat-suggest").innerHTML = SUGGEST[lang]
    .map((q) => `<button type="button" class="chip" data-q="${q}">${q}</button>`)
    .join("");
  chat.querySelector("#chat-log").replaceChildren();
  bubble("ai", lang === "bn" ? "হ্যালো! আমি BreastCare Assistant। আপনার result, SHAP, LIME বা features নিয়ে যেকোনো প্রশ্ন করুন। আমি শুধু ব্যাখ্যা করতে পারি, diagnosis দিতে পারি না।" : "Hi! I'm the BreastCare Assistant. Ask me anything about your result, SHAP, LIME or the features. I can explain, but I can't give a diagnosis.");
  chat.querySelector("#chat-q").value = "";
}

const USER_AV = '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>';

function bubble(kind, text) {
  const row = document.createElement("div");
  row.className = "row " + (kind === "me" ? "me" : "ai");
  row.innerHTML = kind === "me" ? `<span class="av user">${USER_AV}</span>` : `<img class="av" src="robot-avatar.svg" alt="" />`;
  const d = document.createElement("div");
  d.className = "msg " + kind;
  d.textContent = text;
  row.appendChild(d);
  const log = document.getElementById("chat-log");
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
  return d;
}

async function send(raw) {
  const question = String(raw || "").trim();
  if (!question || !getPayload) return;
  const input = document.getElementById("chat-q"), btn = document.getElementById("chat-send");
  bubble("me", question);
  input.value = "";
  input.disabled = btn.disabled = true;
  const wait = bubble("ai", "");
  wait.innerHTML = '<span class="typing" aria-label="Typing"><i></i><i></i><i></i></span>';
  try {
    const text = await askAI({ ...getPayload(), question, history });
    wait.textContent = text;
    document.getElementById("chat-log").scrollTop = 1e6;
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

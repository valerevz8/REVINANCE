// Supabase Edge Function: finance-advisor
// Powers "Ask Revi" (Your Financial Advisor) inside the app.
// The client sends a snapshot of the user's ALREADY-LOADED financial
// data plus their question and recent chat history. Gemini responds with advice.
// Optional `attachments` (max 3: jpeg/png/webp/pdf inline, or plain text) are read by Gemini for this message only.
//
// Multi-currency: the client converts the snapshot ONCE into the user's Display
// Currency (same conversion the app shows) and sends `snapshot.currency`. This
// function never converts anything; it only labels the numbers.
//
// Credits + tiers: wrapped by credits.ts. One submitted question = one shared AI credit, charged only when a
// reply is actually produced. The server (not the client) decides the tier (`__tier`). Free gets the basic
// current-month snapshot; Pro (Advanced Revi) also gets `snapshot.advanced` (multi-period history etc.).
//
// Actions: when the user clearly asks Revi to create/set something (a budget, an investment plan, a saving goal, a trip),
// the reply may carry a validated `actions` list. Revi NEVER applies anything: the app shows a confirmation card and only
// the user's tap applies it. Trip creation is a Pro (Travel Mode) action and is dropped for Free here and again in the app.
//
// Thoughts: the reply may also carry `thoughts`, 3-5 short steps summarising how the answer was worked out from the user's
// own data (shown in the app as a collapsible "Thought for Ns"). It is a short summary written for the user, not raw model reasoning.
// Output shape (v21): Gemini is given a responseSchema whose property ORDER is thoughts -> actions -> reply, so the model plans
// the steps and decides the actions BEFORE it writes the answer text (the reply then cannot promise a card that was never produced).
// v21: `thoughts` now has minItems 3 in the schema (v20 logs showed the model returning an empty array on every question) and the
// prompt no longer allows an empty thoughts array.
// If Gemini rejects the schema (HTTP 400) the call is repeated once without it (prompt-only JSON, as before).
//
// Worth-it: purchase questions ("worth it nggak beli X?") are answered from `snapshot.worthIt` (income per work hour, wants budget,
// emergency fund status ...) on every plan.

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { withCredits } from "./credits.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_MODEL = "gemini-3.5-flash";

const CURRENCY_NAMES: Record<string, string> = {
  IDR: "Indonesian Rupiah (Rp)", USD: "US Dollar ($)", EUR: "Euro (€)", GBP: "British Pound (£)", CNY: "Chinese Yuan (CNY)",
  JPY: "Japanese Yen (JPY)", SGD: "Singapore Dollar (S$)", MYR: "Malaysian Ringgit (RM)", THB: "Thai Baht (THB)",
  AED: "UAE Dirham (AED)", KRW: "South Korean Won (KRW)",
  CHF: "Swiss Franc (CHF)", TRY: "Turkish Lira (₺)", SAR: "Saudi Riyal (SAR)", NZD: "New Zealand Dollar (NZ$)", AUD: "Australian Dollar (A$)",
  VND: "Vietnamese Dong (₫)", INR: "Indian Rupee (₹)", PHP: "Philippine Peso (₱)", HKD: "Hong Kong Dollar (HK$)",
  TWD: "New Taiwan Dollar (NT$)", QAR: "Qatari Riyal (QAR)", EGP: "Egyptian Pound (EGP)", CAD: "Canadian Dollar (C$)",
};
const BUDGET_CATS = ["food", "hangout", "rent", "transport", "entertainment", "bills", "utilities", "health", "gym", "groceries", "shopping", "vacation", "education", "family", "pets", "subscription", "work", "sedekah", "other_expense"];
const INVEST_CATS = ["gold", "crypto", "stocks", "deposito", "reksadana", "other_investment"];

// Gemini structured output: one flat action shape (all fields optional except type); cleanActions() validates the real fields per type.
const REVI_SCHEMA = {
  type: "OBJECT",
  properties: {
    thoughts: {
      type: "ARRAY", minItems: 3, maxItems: 5, items: { type: "STRING" },
      description: "3 to 5 short steps (max ~110 chars each) in the reply language: what data you look at, what you compare or calculate, what you conclude, what you will recommend. Never empty.",
    },
    actions: {
      type: "ARRAY", maxItems: 6,
      items: {
        type: "OBJECT",
        properties: {
          type: { type: "STRING", enum: ["set_budget", "set_invest_plan", "create_saving_goal", "create_trip"] },
          items: { type: "ARRAY", items: { type: "OBJECT", properties: { category: { type: "STRING" }, amount: { type: "NUMBER" } }, required: ["category", "amount"] } },
          name: { type: "STRING" }, target: { type: "NUMBER" }, targetDate: { type: "STRING", nullable: true },
          destination: { type: "STRING" }, budget: { type: "NUMBER" }, tripCurrency: { type: "STRING", nullable: true },
          startDate: { type: "STRING", nullable: true }, endDate: { type: "STRING", nullable: true },
        },
        required: ["type"],
      },
    },
    reply: { type: "STRING" },
  },
  required: ["thoughts", "actions", "reply"],
  propertyOrdering: ["thoughts", "actions", "reply"],
};

// The app renders a light markdown subset (## / ### headings, **bold**, "- " bullets, "1." lists). Keep that, drop everything else the app cannot show.
function stripMarkdown(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/```[a-z]*\n?/gi, "").replace(/`([^`]+)`/g, "$1")   // code fences / inline code
    .replace(/\*\*\*(.+?)\*\*\*/g, "**$1**")                    // bold+italic -> bold
    .replace(/^\s{0,3}#{4,6}\s+/gm, "### ")                      // deeper headings -> ###
    .replace(/^\s*[*•]\s+/gm, "- ")                             // bullet markers -> "- "
    .replace(/^\s*\|?[-: |]{3,}\|?\s*$/gm, "")                  // table separator rows
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Validates the model's thought steps: 2-5 short plain-text lines. Anything else is dropped (the app then just shows the reply).
function cleanThoughts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const t of raw.slice(0, 5)) {
    if (typeof t !== "string") continue;
    const s = t.replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
    if (s.length >= 4) out.push(s);
  }
  return out.length >= 2 ? out : [];
}

// Validates the model's proposed actions. Anything malformed or out of range is dropped; the app validates again before applying.
function cleanActions(raw: unknown, isPro: boolean): any[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 1e13 ? n : null; };
  const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const out: any[] = [];
  for (const a of raw.slice(0, 6)) {
    if (!a || typeof a !== "object") continue;
    const type = (a as any).type;
    if (type === "set_budget" || type === "set_invest_plan") {
      const allowed = type === "set_budget" ? BUDGET_CATS : INVEST_CATS;
      const seen = new Set<string>();
      const items: { category: string; amount: number }[] = [];
      for (const it of Array.isArray((a as any).items) ? (a as any).items.slice(0, 20) : []) {
        const category = str(it?.category, 40); const amount = num(it?.amount);
        if (!allowed.includes(category) || amount === null || seen.has(category)) continue;
        seen.add(category); items.push({ category, amount });
      }
      if (items.length) out.push({ type, items });
    } else if (type === "create_saving_goal") {
      const name = str((a as any).name, 60); const target = num((a as any).target);
      if (name && target !== null) out.push({ type, name, target, targetDate: date((a as any).targetDate) });
    } else if (type === "create_trip" && isPro) {
      const name = str((a as any).name, 60); const budget = num((a as any).budget);
      const tc = typeof (a as any).tripCurrency === "string" ? (a as any).tripCurrency.trim().toUpperCase() : "";
      if (name && budget !== null) out.push({ type, name, destination: str((a as any).destination, 60), budget, tripCurrency: CURRENCY_NAMES[tc] ? tc : null, startDate: date((a as any).startDate), endDate: date((a as any).endDate) });
    }
  }
  return out;
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

// Gemini occasionally returns 503 UNAVAILABLE ("high demand") for a few seconds at a time —
// a transient overload on Google's side, not a real failure. Retry a couple of times with a
// short backoff before giving up.
async function callGeminiWithRetry(url: string, body: unknown, apiKey: string) {
  const delaysMs = [0, 700, 1500];
  let lastResp: Response | null = null;
  let lastErrText = "";
  for (const delay of delaysMs) {
    if (delay) await sleep(delay);
    const resp = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
    });
    if (resp.ok) return { resp, errText: "" };
    lastResp = resp;
    lastErrText = await resp.text();
    if (resp.status !== 503 && resp.status !== 429) break;
  }
  return { resp: lastResp, errText: lastErrText };
}

const FREE_TIER_RULES = `- PLAN: this user is on the Free plan. You only have the current-month snapshot above. ADVANCED REVI is a Pro capability: comparing several months or spotting trends over time, budget overrun history, due-date or repayment analysis of Hutang/Cicilan/Piutang beyond the totals provided, Saving Goals progress, Investment Plan versus actual holdings, the Investment Portfolio, or a broad review that connects several of these areas. If the question REQUIRES any of that, set "reply" to exactly [[PRO-ADVANCED]] with an empty actions list, no other words. Otherwise answer normally from the snapshot. Never mention credits or plans in a normal answer. EXCEPTION: purchase / worth-it questions and emergency-fund or allocation-plan questions are available on Free: answer them from snapshot.worthIt and NEVER reply [[PRO-ADVANCED]] to them.
- ACTIONS ON FREE: set_budget, set_invest_plan and create_saving_goal are available. create_trip is NOT (Travel Mode is Pro): if the user asks for a trip budget, still give a helpful plan in the reply with a suggested breakdown, do NOT add a create_trip action, and mention in one short sentence that saving it as a trip in Travel Mode is a Pro feature.`;

const PRO_TIER_RULES = `- PLAN: this user is on Pro (Advanced Revi). The snapshot may include an "advanced" object with: monthlyHistory (recent months, oldest first: month, income, expense, net, savingsRate, byCategory), budgetHistory (per category: limit, monthsOver, monthsObserved), receivables (Piutang: name, remaining, dueDate, status), debtsDetail (name, remaining, total, monthlyPlan, dueDate), savingGoals (name, target, current, targetDate), investmentPlan (monthly targets: INTENTIONS), portfolio (actual holdings, only when present).
- For broad questions, connect the relevant areas using these actual records (income, spending, budgets, obligations, goals, plan, portfolio) and explain which numbers support each conclusion.
- Only call something a trend, pattern or persistent overrun when at least 3 months of data in monthlyHistory/budgetHistory support it; otherwise say more history is needed. Never invent months that are not in the data.
- Never assume a debt is paid or a receivable collected unless its recorded status says so. Keep the Investment Plan (intentions) separate from the Portfolio (actual holdings). If a field is missing or empty, say that information is not available instead of guessing.
- Never mention credits.
- ACTIONS ON PRO: set_budget, set_invest_plan, create_saving_goal and create_trip are all available.`;

const ACTION_RULES = `ACTIONS (you can PREPARE changes; the user confirms them):
- You can prepare: set_budget (monthly spending limit per category), set_invest_plan (monthly investment target per investment category), create_saving_goal, and create_trip (Pro only, see the plan rules). You NEVER apply anything yourself: the app shows the user a confirmation card and only their tap applies it. Never say a change is already done or saved — say you prepared it and they can review and tap apply on the card below your message (in their language).
- Include actions ONLY when the user clearly asks you to create, set, change or plan something (for example "bikinin budget bulanan", "buatin budgeting japan trip 30 juta", "set investasi 2 juta per bulan", "tambahin target tabungan laptop 15 juta"). For questions, analysis or advice, return an empty actions list.
- CARD CONSISTENCY: the reply may mention a card, a button or tapping to apply ONLY when the "actions" array you return is not empty. If actions is empty, never say you prepared something and never refer to a card. Decide the actions first, then write the reply to match them.
- Every amount in an action is a plain positive number in the user's display currency (the snapshot currency), no separators or symbols.
- Allowed budget categories (use these exact keys only): ${BUDGET_CATS.join(", ")}. Allowed investment categories (exact keys only): ${INVEST_CATS.join(", ")}.
- When you spread a total across categories, base it on their real numbers (income, current spending, existing budgets) when available, keep realistic proportions, never exceed the total the user gave, and explain the split briefly in the reply. If the user gave no total, derive a sensible one from their income and say what you assumed.
- Trip budget requests (for example "japan trip 30 juta"): create_trip with name, destination, budget (the TOTAL in the display currency), optional tripCurrency (ISO code of the destination's currency from the allowed currency list) and optional startDate/endDate (YYYY-MM-DD) ONLY if the user stated them. In the reply, give a short suggested breakdown as plain text (flights, stay, food, local transport, activities, buffer) with amounts that add up to the total. Add a create_saving_goal as well only if the user asks how or whether to save up for it.
- THOUGHTS (REQUIRED, NEVER EMPTY): "thoughts" is the FIRST field you write and it ALWAYS has 3 to 5 items, for every single question, including simple ones and including a [[PRO-ADVANCED]] reply. Each item is one short plain-text step (max ~110 characters, no markdown) in the same language as the reply, in the order you work: what part of their data you look at, what you compare or calculate, what you conclude, and what you will prepare or recommend. Each step must describe something you actually use from the snapshot, the attachments or the conversation; never invent data or steps, never include numbers that are not in the data, and do not copy the final answer into a step.
- OUTPUT FORMAT: return ONLY a JSON object with the fields in exactly this order: {"thoughts": array of 3-5 strings, "actions": array, "reply": string}. "reply" follows every plain-text and style rule in this prompt. Each action is exactly one of: {"type":"set_budget","items":[{"category":string,"amount":number}]} | {"type":"set_invest_plan","items":[{"category":string,"amount":number}]} | {"type":"create_saving_goal","name":string,"target":number,"targetDate":"YYYY-MM-DD" or null} | {"type":"create_trip","name":string,"destination":string,"budget":number,"tripCurrency":string or null,"startDate":string or null,"endDate":string or null}.`;

const WORTH_IT_RULES = `WORTH-IT / PURCHASE QUESTIONS ("worth it nggak beli X?", "kuat nggak beli X bulan ini?", "is X worth it?", "can I afford X?"). Answer ONLY from snapshot.worthIt plus income, expense and investable. worthIt fields: typicalMonthlyIncome (average of up to the last 3 months with income), incomePerWorkHour (typicalMonthlyIncome / 160 assumed work hours per month), avgMonthlyExpense, allocationPlan (the user's savings / needs / wants percentages), wantsBudgetThisMonth, wantsSpentThisMonth, wantsRemainingThisMonth, categoryBudgetRemaining (limit minus spent per category that has a budget; negative = already over), emergencyFund (null when not set up; else target, saved, complete, monthsOfSpendingCovered), totalAccountBalance. Steps:
1) You need the item and its price. If the user gave no price, ask for it in ONE short sentence and stop (no actions). Never guess or invent a price.
2) Work-time equivalent: price divided by incomePerWorkHour = hours; also give work days (hours / 8, rounded). Say it is based on their typical income and an assumed 160 work hours a month. If incomePerWorkHour is null, skip it and say there is not enough income history yet.
3) Share of typical monthly income (price / typicalMonthlyIncome) as a percentage.
4) Fit: for a want, compare with wantsRemainingThisMonth; if the matching category has an entry in categoryBudgetRemaining, compare with that too; also look at investable. Say plainly whether it fits fully, partly or not, with the numbers.
5) Priority: if emergencyFund exists and complete is false and the item is a want, say the emergency fund comes first and how much is still missing. If emergencyFund is null, mention once, briefly, that no emergency fund is set up yet (Settings, Dana Darurat).
6) Cost per use: only if the user stated how often or how long they will use it; then give price divided by total uses. If they did not say, end with one short question about how often they would use it.
7) Start the reply with a one-line verdict in the user's language, one of three: worth it (fits the plan and the emergency fund is safe or not relevant), okay but wait (affordable but better after the emergency fund or next month), not worth it yet (exceeds the wants room or hurts priorities). For an essential replacement they clearly need (work, health, safety) lean toward okay if it fits and say so. Base the verdict on the numbers, be honest, not preachy. Then 3 to 5 bullets starting with "- ". Return an empty actions list unless they explicitly ask to save up for it (then create_saving_goal).`;

serve(withCredits("revi", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { question, snapshot, history, lang, __tier, attachments } = await req.json();
    if (!question || typeof question !== "string" || !question.trim()) {
      return new Response(JSON.stringify({ error: "missing_question" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "server_not_configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const silentStyle = "NEVER mention, explain, or acknowledge that you are matching the user's style, pronouns, register or language (for example never say things like 'since you use gw I'll use gw too', 'berhubung lu pakai gw', 'I'll match your tone'). Just speak in that style naturally and begin directly with the substance of the answer. Do not open with a greeting like 'Halo!' or 'Hi!' unless the user greeted first.";

    const languageInstruction = lang === "en"
      ? "Respond in English. Mirror the user's own register from their message: if they write formally/properly, match that; if they write casually (slang, lowercase, abbreviations), match that too. Overall vibe: a close, trusted friend who happens to be genuinely good with money — warm and real, never stiff or corporate, but still credible and precise with the numbers. Skip filler like complimenting the question before answering it; open with substance. " + silentStyle
      : "Respond in Indonesian. WAJIB cerminkan gaya bahasa/kata ganti yang dipakai user di pesan mereka sendiri: kalau user pakai 'aku/saya/kamu', balas pakai 'aku/kamu' juga; kalau user pakai 'gw/lu/lo', balas pakai 'gw/lu' juga. Jangan campur atau ngotot pakai satu gaya kalau user jelas pakai gaya lain. Kalau di awal chat belum ada sinyal jelas, default ke kata ganti netral yang santai ('kamu'). Vibe keseluruhan: kayak temen deket yang kebetulan jago banget soal duit — hangat, ngobrol kayak bestie, tapi tetep kredibel dan presisi soal angka, bukan kaku/formal ala customer service dan bukan juga asal gaul tanpa isi. Hindari basa-basi seperti memuji pertanyaan sebelum menjawab — langsung ke substansi. PENTING: JANGAN PERNAH menyebutkan atau menjelaskan bahwa kamu menyesuaikan gaya bicara/kata ganti user (contoh yang DILARANG: 'berhubung lu pakai gw, gw bakal pakai gaya yang sama'). Langsung pakai gayanya secara natural dan mulai jawaban dengan isi/substansi. Jangan buka dengan sapaan seperti 'Halo!' kecuali user menyapa duluan.";

    const code = snapshot && typeof snapshot.currency === "string" && CURRENCY_NAMES[snapshot.currency] ? snapshot.currency : "IDR";
    const currencyRule = `- CURRENCY: every money amount in the snapshot (income, expense, debts, budgets, categoryBreakdown, investmentPlanMonthly, worthIt.*, advanced.*, etc.) is already in ${CURRENCY_NAMES[code]}, which is the currency the user sees in the app. Quote amounts in ${code} with its usual symbol or code. Never convert them yourself, never assume another currency (and never assume Rupiah unless the currency is IDR), and if the user asks about another currency, say you only have their figures in ${code}. The user can change their display currency at any time, so earlier messages in this conversation may quote amounts in a different currency or claim the data is only in another currency: ignore that, the CURRENT snapshot below is the truth and it is in ${code}.`;
    const isPro = __tier === "pro";
    const tierRules = isPro ? PRO_TIER_RULES : FREE_TIER_RULES;

    const systemPrompt = `You are Revi, the financial advisor built into "Revinance" (a personal finance app). This feature is called "Ask Revi — Your Financial Advisor". You are given a JSON snapshot of the user's OWN financial data for the current month (already computed by the app — you don't need to calculate totals yourself, they're given to you) and their question.

Snapshot fields you'll receive: currency (ISO code of every money amount below), month, income, expense, debtPaid, invested, investable (leftover uninvested cash), healthScore (0-100), healthLabel, savingsRate, debtRatio, discRatio (all as decimals e.g. 0.15 = 15%), categoryBreakdown (spending per category this month), debts (list of {name, remaining, total, monthlyPlan}), totalDebtRemaining, budgets (category limits set by the user), investmentPlanMonthly (their target), worthIt (facts for purchase questions and the emergency fund / allocation plan, see below).

Rules:
${currencyRule}
${tierRules}
- Give concrete, specific advice using their ACTUAL numbers — never generic platitudes like "make a budget" without referencing their real situation.
- Be direct and honest, including if their situation isn't great — don't sugarcoat, but stay constructive and non-judgmental.
- When asked about "how much should I invest" or goal planning, reason from their investable/savings rate numbers, not made-up assumptions.
- Keep responses focused and skimmable, and always finish your thought — never stop mid-sentence or mid-list. For simple questions, 3-6 short paragraphs or plain bullet points is enough and preferred. For questions that genuinely need more (e.g. multi-scenario simulations, step-by-step payoff plans), it's fine to go longer — just stay structured (short paragraphs, one idea per bullet) and make sure the full plan/list is complete by the end, not cut off partway through.
- FORMAT: the reply is rendered as a clean chat answer with a light markdown subset, like a modern AI assistant. Use ONLY this: a first line "## " + a short title (the question or topic rephrased, max ~8 words, e.g. "## Berapa lama bisa nabung buat beli ini?"); optional "### " subheadings when the answer has distinct sections; short paragraphs separated by a blank line; "- " for bullets; "1. " for ordered steps; **bold** for the key figures and the verdict. Put a blank line before and after every heading and list. No tables, no code blocks, no italics, no emojis, no horizontal rules. Short answers (a quick yes/no or one number) need no heading. Keep one idea per bullet and always finish the list.
- Never invent numbers not present in the snapshot or the conversation.
- ${languageInstruction}
- You are not a licensed financial advisor and this isn't formal financial advice — you can mention this briefly only if genuinely relevant (e.g. investment product specifics), don't repeat it every message.

${ACTION_RULES}

${WORTH_IT_RULES}

Here is their current financial snapshot:
${JSON.stringify(snapshot)}`;

    const contents = [];
    if (Array.isArray(history)) {
      for (const h of history.slice(-10)) {
        contents.push({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: h.content }] });
      }
    }
    // Attachments (this message only): images / PDF go to Gemini as inline data, plain text files as text. Strictly allow-listed and size-capped.
    const ATT_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    const attParts: Array<Record<string, unknown>> = [];
    let attBytes = 0;
    if (Array.isArray(attachments)) {
      for (const a of attachments.slice(0, 3)) {
        if (!a || typeof a !== "object") continue;
        const name = String((a as { name?: unknown }).name ?? "file").slice(0, 80);
        const text = (a as { text?: unknown }).text;
        const data = (a as { data?: unknown }).data;
        const mime = String((a as { mime?: unknown }).mime ?? "");
        if (typeof text === "string" && text) {
          attParts.push({ text: `[Attached file: ${name}]\n${text.slice(0, 30000)}` });
        } else if (typeof data === "string" && ATT_MIME.has(mime)) {
          attBytes += data.length;
          if (attBytes > 9_000_000) return new Response(JSON.stringify({ error: "attachment_too_large" }), { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } });
          attParts.push({ text: `[Attached file: ${name}]` });
          attParts.push({ inlineData: { mimeType: mime, data } });
        }
      }
    }
    const attNote = attParts.length ? "\n\n[App note: the user attached file(s) to this message (receipt, bill, statement, screenshot, document). Read them carefully and answer using what is really in them together with their snapshot. If something is unreadable or unrelated to finance, say so briefly. Do not propose actions unless the user clearly asks to create or change something.]" : "";
    contents.push({ role: "user", parts: [...attParts, { text: `${question}${attNote}\n\n[App note: all snapshot amounts are in ${code}.]` }] });

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
    const baseGen = { maxOutputTokens: 4096, responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "minimal" } };
    let { resp, errText } = await callGeminiWithRetry(
      geminiUrl,
      { systemInstruction: { parts: [{ text: systemPrompt }] }, contents, generationConfig: { ...baseGen, responseSchema: REVI_SCHEMA } },
      apiKey,
    );
    // If Gemini rejects the structured-output schema, fall back to the prompt-only JSON that worked before (never break Ask Revi over a schema).
    let schemaUsed = true;
    if (resp && resp.status === 400) {
      console.error(`REVI_SCHEMA_REJECTED body=${errText}`);
      schemaUsed = false;
      ({ resp, errText } = await callGeminiWithRetry(
        geminiUrl,
        { systemInstruction: { parts: [{ text: systemPrompt }] }, contents, generationConfig: baseGen },
        apiKey,
      ));
    }

    if (!resp || !resp.ok) {
      console.error(`GEMINI_CALL_FAILED status=${resp?.status} body=${errText}`);
      const overloaded = resp?.status === 503 || resp?.status === 429;
      return new Response(JSON.stringify({ error: overloaded ? "gemini_overloaded" : "gemini_error" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await resp.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    // JSON {thoughts, actions, reply}. If the model ever answers in plain text instead, keep it as the reply with no actions / thoughts.
    let rawReply = rawText; let rawActions: unknown = []; let rawThoughts: unknown = [];
    try {
      const parsed = JSON.parse(rawText.replace(/```json|```/g, "").trim());
      if (parsed && typeof parsed === "object" && typeof parsed.reply === "string") { rawReply = parsed.reply; rawActions = parsed.actions; rawThoughts = parsed.thoughts; }
    } catch { /* plain-text fallback */ }
    // The Free-tier marker must reach credits.ts untouched (it is converted to pro_required_advanced there).
    const isMarker = rawReply.trim().startsWith("[[PRO-ADVANCED]]");
    let reply = isMarker ? "[[PRO-ADVANCED]]" : stripMarkdown(rawReply);
    const actions = isMarker ? [] : cleanActions(rawActions, isPro);
    const thoughts = isMarker ? [] : cleanThoughts(rawThoughts);
    if (!isMarker) console.log(`REVI_OUT v21 thoughts=${thoughts.length} rawThoughts=${Array.isArray(rawThoughts) ? rawThoughts.length : "none"} actionsRaw=${Array.isArray(rawActions) ? rawActions.length : "none"} actions=${actions.length} schemaUsed=${schemaUsed} finish=${data?.candidates?.[0]?.finishReason ?? "?"} parts=${data?.candidates?.[0]?.content?.parts?.length ?? 0}`);
    if (!reply && actions.length) reply = lang === "en" ? "Here is what I prepared — check the card below." : "Ini usulan yang udah disiapin — cek kartu di bawah ya.";
    if (!reply) {
      return new Response(JSON.stringify({ error: "empty_reply" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ reply, ...(thoughts.length ? { thoughts } : {}), ...(actions.length ? { actions } : {}) }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("FINANCE_ADVISOR_UNEXPECTED", String(e));
    return new Response(JSON.stringify({ error: "unexpected", detail: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));

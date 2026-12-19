// Supabase Edge Function: parse-transaction (multi-currency, multi-receipt)
// Reads pasted bank/e-wallet notification text and/or ONE OR MORE receipt photos (up to MAX_IMAGES, each may show several
// receipts) with Google Gemini and returns one item per receipt: { items:[{type, amount|null, currency, date, category,
// incomeCategory, note, image, kind, source, sourceKey}], unreadable, count } plus the first item's fields at top level (older app builds).
// Credits (see credits.ts): 1 credit per receipt that was READ (amount found); unreadable receipts are free.
// v34: body.holderName ("Nama di bank" from Settings) lets a transfer receipt addressed TO the user become income in the receiving account.
// v33 (2026-11-21): transfer / top-up receipts also return destination, destKey, topUp, fee, senderName, recipientName so the app can
//  detect transfers between the user's OWN accounts (e.g. Permata -> DANA top-up) and create the missing wallet account.
// v32 (2026-11-20):
//  - Reads WHICH bank / wallet a notification or transfer receipt belongs to (`source`, `sourceKey`) so the app can pick the account.
//  - A banking-app name ("BCA mobile", "Financial Diary") is never a merchant/title; notifications with only a category get no title.
//  - Speed: the second "header" Gemini call now only runs for printed receipts (never for notifications / transfers); the hedge
//    starts earlier and per-attempt timeouts are shorter, because the observed slow calls were Gemini tail latency (8-30 s).
//  - `ms` in the response = server timings (gemini first pass / header pass) for diagnosing slow calls.
// Dates: the default date is the CLIENT's local calendar day (body.today, validated), never the UTC server day.
// Travel mode (v26): body.hintCurrency / hintCountry = the currency of the country the user is in; it becomes the default currency and
// resolves ambiguous symbols ($ family, yen/yuan) to that currency.
// v39: body.snap (Revi Snap screenshots): a photo of a paper receipt is refused with error snap_paper (not charged).
// Requires secret: GEMINI_API_KEY
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { withCredits } from "./credits.ts";
import { geminiPost, geminiConfigured } from "./gemini.ts";
import { MAX_IMAGES, cleanHolder, buildSystemPrompt, buildScanResponse, buildHeaderPrompt, mergeHeaderPass, needsHeaderPass, normCcy, normalizeScanItems, resolveToday } from "./scan_logic.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const GEMINI_MODEL = "gemini-3.5-flash-lite";
// Second model: used by the hedge and by retries. Separate quota bucket and (observed 2026-10-29 00:40 WIB, when lite took 11-14 s) not slow at the same time.
const GEMINI_FALLBACK = "gemini-3.5-flash";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Up to 3 attempts plus one hedge after hedgeMs; each attempt aborted after timeoutMs. First success wins, others are aborted.
function callGeminiHedged(url: string, body: unknown, hedgeMs: number, timeoutMs: number): Promise<{ resp: Response | null; errText: string }> {
  const payload = JSON.stringify(body);
  const ctrls: AbortController[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  return new Promise((resolve) => {
    let started = 0, pending = 0, done = false;
    let last: { resp: Response | null; errText: string } = { resp: null, errText: "" };
    const finish = (r: { resp: Response | null; errText: string }) => {
      if (done) return;
      done = true;
      ctrls.forEach((c) => { try { c.abort(); } catch { /* ignore */ } });
      resolve(r);
    };
    const launch = () => {
      if (done || started >= 3) return;
      started++; pending++;
      const c = new AbortController();
      ctrls.push(c);
      const tm = setTimeout(() => { try { c.abort(); } catch { /* ignore */ } }, timeoutMs);
      timers.push(tm);
      const attemptUrl = started % 2 === 0 ? url.replace(GEMINI_MODEL, GEMINI_FALLBACK) : url; // attempts 1,3 = lite; attempt 2 (hedge / first retry) = fallback model
      geminiPost(attemptUrl, payload, c.signal)
        .then(async (resp) => {
          pending--;
          if (done) return;
          if (resp.ok) {
            const i = ctrls.indexOf(c); if (i >= 0) ctrls.splice(i, 1); // keep the winner's stream alive
            timers.forEach((t) => { if (t !== tm) clearTimeout(t); });
            finish({ resp, errText: "" });
            return;
          }
          clearTimeout(tm);
          const errText = await resp.text();
          last = { resp, errText };
          if ((resp.status === 503 || resp.status === 429) && started < 3) setTimeout(launch, 120);
          else if (pending === 0) finish(last);
        })
        .catch((e) => {
          pending--;
          clearTimeout(tm);
          if (done) return;
          last = { resp: null, errText: String(e) };
          if (started < 3) setTimeout(launch, 150);
          else if (pending === 0) finish(last);
        });
    };
    launch();
    setTimeout(() => { if (!done) launch(); }, hedgeMs);
  });
}

const SNAP_PAPER_LINE = `\nAlso give every item a boolean "paper": true when the image is a PHOTO of a printed PAPER receipt or bill (thermal paper, a physical bill photographed with a camera, possibly shown inside a photo viewer); false for a phone notification, a banking / e-wallet / shopping / ride-hailing app screen, an e-commerce order page or any digital receipt rendered on screen.`;
const DOLLAR_FAMILY = new Set(["USD", "HKD", "SGD", "AUD", "NZD", "TWD", "CAD"]);
const YEN_FAMILY = new Set(["JPY", "CNY"]);

serve(withCredits("scan", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const t0 = Date.now();
    const { text, image, mediaType, images, defaultCurrency, hintCurrency, hintCountry, holderName, today: clientToday, snap } = await req.json();
    const hasText = text && typeof text === "string" && text.trim().length >= 5;
    // Photos: new `images: [{data, mediaType}]` (max MAX_IMAGES) or the legacy single `image` + `mediaType`.
    const photos: { data: string; mediaType: string }[] = [];
    if (Array.isArray(images)) {
      for (const im of images) if (im && typeof im.data === "string" && im.data.length > 100) photos.push({ data: im.data, mediaType: typeof im.mediaType === "string" ? im.mediaType : "image/jpeg" });
    } else if (image && typeof image === "string" && image.length > 100) photos.push({ data: image, mediaType: mediaType || "image/png" });
    if (photos.length > MAX_IMAGES) return json({ error: "too_many_images", max: MAX_IMAGES }, 400);
    if (!hasText && photos.length === 0) return json({ error: "missing_input" }, 400);

    if (!geminiConfigured()) return json({ error: "server_not_configured" }, 500);

    const hint = normCcy(hintCurrency);
    const defCcy = hint || normCcy(defaultCurrency) || "IDR";
    const country = typeof hintCountry === "string" ? hintCountry.replace(/[^\p{L}\s.'-]/gu, "").trim().slice(0, 40) : "";
    const hintLine = hint
      ? `\nTRAVEL MODE: the user is travelling${country ? ` in ${country}` : ""} right now, so receipts are almost certainly in ${hint}. Use ${hint} unless a receipt clearly prints a DIFFERENT ISO code or an unambiguous symbol of another currency. Ambiguous symbols ($, ¥, P, Rs) and receipts with no symbol at all are ${hint}. A foreign-language menu (Korean, Japanese, Chinese dishes...) does NOT change the currency: the currency belongs to the country where the receipt was printed.`
      : "";
    const holder = cleanHolder(holderName);
    const today = resolveToday(clientToday);
    const nImages = photos.length;
    // Revi Snap (a screenshot sent from the iPhone Shortcut): a photo of a PAPER receipt shown on screen is too small/blurry to read
    // reliably (656.100 read as USD 666.1), so it is refused (not charged) and the user is pointed to Scan Struk.
    const snapPaper = snap === true && nImages > 0;
    const parts: any[] = [];
    photos.forEach((p, i) => {
      if (nImages > 1) parts.push({ text: `Photo ${i + 1} of ${nImages}:` });
      parts.push({ inline_data: { mime_type: p.mediaType, data: p.data } });
    });
    parts.push({ text: hasText ? text : nImages > 1 ? "Extract every receipt/transaction shown in these photos." : "Extract the transaction details from this screenshot." });

    const requestBody = {
      systemInstruction: { parts: [{ text: buildSystemPrompt(today, defCcy, nImages, holder) + hintLine + (snapPaper ? SNAP_PAPER_LINE : "") }] },
      contents: [{ parts }],
      generationConfig: {
        maxOutputTokens: nImages > 0 ? 3500 : 1200,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "minimal" },
      },
    };
    // Observed 2026-11-20: scans took 8-30 s, almost all of it Gemini tail latency on the first model. Hedge earlier on the second
    // model and cut per-attempt timeouts so one stuck call is replaced quickly. Several photos legitimately need more time.
    // Hedge = a second call on the pricier fallback model when the first is slow. Measured 2026-12-19: text 0.6-1.5 s, one image
    // 1.5-2.6 s, so the old 1.0 s / 1.8 s thresholds fired on most normal scans (paying twice, the 2nd on a ~5x pricier model).
    // Now it only fires when the first call is genuinely stuck (the 8-30 s stalls it was made for); normal scans are not slower.
    const hedgeMs = nImages > 1 ? Math.min(9000, 3000 + nImages * 600) : nImages === 1 ? 4000 : 2500;
    const timeoutMs = nImages > 1 ? Math.min(40000, 12000 + nImages * 3000) : nImages === 1 ? 9000 : 6000;
    const { resp, errText } = await callGeminiHedged(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      requestBody, hedgeMs, timeoutMs,
    );
    const t1 = Date.now();
    if (!resp || !resp.ok) {
      console.error(`GEMINI_CALL_FAILED status=${resp?.status} ms=${t1 - t0} body=${errText}`);
      return json({ error: "gemini_error", detail: errText }, 502);
    }
    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleaned = raw.replace(/```json|```/g, "").trim();
    let parsed: any;
    try { parsed = JSON.parse(cleaned); } catch {
      console.error(`GEMINI_PARSE_FAILED raw=${raw}`);
      return json({ error: "parse_failed" });
    }
    if (parsed && parsed.error) return json(parsed);
    if (snapPaper) {
      const raw = Array.isArray(parsed?.items) ? parsed.items : parsed ? [parsed] : [];
      if (raw.length > 0 && raw.every((it: any) => it && it.paper === true)) return json({ error: "snap_paper" });
    }
    let items = normalizeScanItems(parsed, { today, defCcy, text: hasText ? text : "", hasImage: nImages > 0, nImages, holder });
    if (items.length === 0) return json({ error: "not_a_transaction" });
    // Travel mode: ambiguous symbols resolve to the travel currency (amounts are never converted).
    if (hint && nImages > 0) {
      items = items.map((it) => (it.currency !== hint && ((DOLLAR_FAMILY.has(hint) && DOLLAR_FAMILY.has(it.currency)) || (YEN_FAMILY.has(hint) && YEN_FAMILY.has(it.currency))) ? { ...it, currency: hint } : it));
    }
    // PRINTED receipts only: when the first read missed the place or the printed date, ask again focused on header/footer.
    // Best effort — a failure here never fails the scan (the app then flags the date as not read).
    let headerMs = 0;
    if (needsHeaderPass(items, nImages > 0)) {
      const h0 = Date.now();
      try {
        const hp: any[] = [];
        photos.forEach((p, i) => { if (nImages > 1) hp.push({ text: `Photo ${i + 1} of ${nImages}:` }); hp.push({ inline_data: { mime_type: p.mediaType, data: p.data } }); });
        hp.push({ text: "Report place and printed date of every receipt." });
        const r2 = await callGeminiHedged(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
          { systemInstruction: { parts: [{ text: buildHeaderPrompt(today, nImages) }] }, contents: [{ parts: hp }],
            generationConfig: { maxOutputTokens: 600, responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "minimal" } } },
          2000, nImages > 1 ? Math.min(20000, 6000 + nImages * 1500) : 6000,
        );
        if (r2.resp && r2.resp.ok) {
          const d2 = await r2.resp.json();
          const t2 = (d2?.candidates?.[0]?.content?.parts?.[0]?.text || "").replace(/```json|```/g, "").trim();
          items = mergeHeaderPass(items, JSON.parse(t2), today);
        }
      } catch (e) { console.error(`HEADER_PASS_FAILED ${String(e)}`); }
      headerMs = Date.now() - h0;
    }
    console.log(`SCAN_TIMING imgs=${nImages} gemini_ms=${t1 - t0} header_ms=${headerMs} total_ms=${Date.now() - t0}`);
    return json({ ...buildScanResponse(items), ms: { gemini: t1 - t0, header: headerMs, total: Date.now() - t0 } });
  } catch (e) {
    console.error(`UNEXPECTED_ERROR ${String(e)}`);
    return json({ error: "unexpected", detail: String(e) }, 500);
  }
}));

// Colors tab AI helper: turns a manager's request ("mark HANG 001 to 048 have gel and dip",
// "DND 607 dip is out") into a plan. The app shows the plan and only changes stock after the
// manager taps Confirm. Uses Google Gemini (free tier); key in the GEMINI_API_KEY secret.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"];
const STATE = { type: "string", enum: ["keep", "have", "out", "none"] };
const schema = {
  type: "object",
  properties: {
    heard: { type: "string", description: "Only for a voice request: what the manager said, written out as spoken (Vietnamese, English or mixed)." },
    reply: { type: "string", description: "Short answer to the manager, in the language they wrote in." },
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["set_stock", "set_qty", "search"] },
          brand: { type: "string", description: "Brand exactly as in the brand list, or empty for any brand." },
          all: { type: "boolean", description: "True only when the request covers every color of the brand." },
          codes: { type: "array", items: { type: "string" }, description: "Single color numbers / codes." },
          ranges: {
            type: "array",
            items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
          },
          names: { type: "array", items: { type: "string" }, description: "Color names when the request names colors instead of numbers." },
          gel: STATE,
          reg: STATE,
          dip: STATE,
          gel_n: { type: "integer", description: "For set_qty: number of gel bottles. Leave out if gel isn't mentioned." },
          reg_n: { type: "integer", description: "For set_qty: number of regular polish bottles. Leave out if not mentioned." },
          dip_n: { type: "integer", description: "For set_qty: number of dip powder jars. Leave out if not mentioned." },
          add: { type: "boolean", description: "For set_qty: true when the numbers were just bought / added (mua thêm, nhập thêm, mới về); false when they are what's on the shelf now (còn, đếm được, có)." },
          query: { type: "string", description: "For search: what to look for." },
        },
        required: ["type"],
      },
    },
  },
  required: ["reply", "actions"],
};

function instructions(brands: { name: string; count: number; examples: string[] }[]) {
  return `You help the manager of a nail salon keep track of which polish colors the salon has.
Every color has a brand, a number/code and a name, and comes in three product types:
- gel = gel polish ("gel", "sơn gel")
- reg = regular polish ("regular", "lacquer", "nail polish", "sơn thường", "sơn nước")
- dip = dip powder ("dip", "powder", "bột", "bột nhúng")
Stock state of each type: "have" (có, còn, có hàng, mới nhập), "out" (hết, hết hàng, sold out),
"none" (không bán, không có loại đó, bỏ, xoá khỏi tiệm), "keep" (not mentioned: leave as it is).
If the manager says the salon has a color but names no type, use have for gel, reg and dip.
If they say a color is out but name no type, use out for gel, reg and dip.

Brands in the app (name: number of colors, example codes):
${brands.map((b) => `- ${b.name}: ${b.count} colors, e.g. ${b.examples.join(", ")}`).join("\n")}
Brand names may be typed loosely ("hang", "honey", "honeys nail", "dnd", "opi") — map them to the list.
"từ 1 tới 48" / "001-048" / "1 to 48" is a range; "601, 607 và 610" are codes.
Spoken numbers count too: "sáu trăm lẻ bảy" / "six oh seven" = 607, "bốn trăm lẻ một tới năm trăm" = 401 to 500.
Counts: when the manager gives a NUMBER of bottles / jars ("còn 3 chai", "gel 2", "mua thêm 4 hũ dip"),
use type "set_qty" with gel_n / reg_n / dip_n (only the types mentioned) and add=true if they just bought
them, false if it's how many are on the shelf. "hết" with no number = set_stock out, not set_qty.
Only plan what was asked. If the request is unclear or not about colors, ask a short question in
"reply" and return no actions. Write "reply" in the manager's language (usually Vietnamese), one or
two short sentences saying what will change; the app shows the exact colors for confirmation.
Use "search" when they only want to find or see colors (e.g. "tìm màu đỏ có nhũ của DND").`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { token, message, brands, audio } = await req.json();
    const voice = audio && typeof audio.data === "string" && typeof audio.mime === "string";
    if (voice && (audio.data.length > 3_000_000 || !/^audio\//.test(audio.mime))) return json({ error: "Voice message too long. Keep it under 30 seconds." }, 400);
    if (!voice && (!message || typeof message !== "string" || message.length > 1000)) return json({ error: "Type a request (up to 1000 characters)." }, 400);

    // managers only (same PIN session as the rest of the app)
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
    const { data: ok } = await sb.rpc("manager_check", { p_token: token });
    if (!ok) return json({ error: "not_manager" }, 403);

    const key = Deno.env.get("GEMINI_API_KEY");
    if (!key) return json({ error: "AI is not set up yet (GEMINI_API_KEY missing)." }, 503);

    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: instructions(Array.isArray(brands) ? brands.slice(0, 30) : []) }] },
      contents: [{
        role: "user",
        parts: voice
          ? [
              { inlineData: { mimeType: audio.mime, data: audio.data } },
              { text: "The manager's request is in this voice recording. They may speak Vietnamese, English, or both mixed in one sentence (brand names, numbers and words like gel, dip, regular are often said in English). Write exactly what they said in \"heard\", then plan as usual. If you can't make out the request, say so in \"reply\" and return no actions." },
            ]
          : [{ text: message }],
      }],
      generationConfig: { responseMimeType: "application/json", responseSchema: schema },
    });
    // newest small model first; fall back if Google retires a model or it isn't on this key's free tier
    let r: Response | null = null;
    for (const model of MODELS) {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body,
      });
      if (r.ok) break;
      const t = await r.text();
      console.error(model, r.status, t.slice(0, 500));
      if (![400, 403, 404, 429].includes(r.status)) break;
    }
    if (!r || !r.ok) {
      return json({ error: r?.status === 429 ? "AI is busy (free limit reached). Try again in a minute." : "AI could not answer. Try again." }, 502);
    }
    const out = await r.json();
    const text = out?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "{}";
    return json(JSON.parse(text));
  } catch (e) {
    console.error(e);
    return json({ error: "AI could not answer. Try again." }, 500);
  }
});

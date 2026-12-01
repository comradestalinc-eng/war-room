import { getStore } from "@netlify/blobs";

export const config = { path: "/api/state" };

const J = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export default async (req) => {
  const store = getStore({ name: "warroom", consistency: "strong" });

  if (req.method === "POST") {
    const password = Netlify.env.get("ADMIN_PASSWORD");
    if (!password) return J({ error: "ADMIN_PASSWORD is not set in Netlify" }, 500);
    let body;
    try { body = await req.json(); } catch { return J({ error: "bad data" }, 400); }
    if (!body || body.password !== password) return J({ error: "bad password" }, 403);
    if (body.check) return J({ ok: true });
    const j = body.json;
    if (typeof j !== "string" || j.length > 5000000) return J({ error: "bad data" }, 400);
    try { JSON.parse(j); } catch { return J({ error: "bad data" }, 400); }
    const v = Date.now();
    await store.setJSON("state", { v, json: j });
    return J({ ok: true, v });
  }

  const d = (await store.get("state", { type: "json" })) || { v: 0, json: null };
  const want = new URL(req.url).searchParams.get("v");
  if (want !== null && want === String(d.v)) return J({ same: true });
  return J(d);
};

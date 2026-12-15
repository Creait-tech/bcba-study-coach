// BCBA study coach: sends pop-quiz push notifications. Called every 15 minutes by pg_cron.
import webpush from "npm:web-push@3.6.7";
import postgres from "npm:postgres@3.4.4";
const SITE = "https://bcba-study-coach.vercel.app";
let QS: [string, string][] = [];
async function loadQuestions() {
  if (QS.length) return;
  const w: { CONCEPTS?: { id: string; qs: { q: string }[] }[] } = {};
  for (const f of ["content1.js", "content2.js", "content3.js"]) {
    const code = await (await fetch(`${SITE}/${f}`)).text();
    new Function("window", code)(w);
  }
  QS = (w.CONCEPTS || []).flatMap((c) => c.qs.map((q, i) => [c.id + "#" + i, q.q] as [string, string]));
}

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
const WIN: Record<string, [number, number]> = { morning: [480, 660], lunch: [690, 840], evening: [1020, 1260], night: [1260, 1380] };

function localMinutes(d: Date, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const h = +p.find((x) => x.type === "hour")!.value, m = +p.find((x) => x.type === "minute")!.value;
  return h * 60 + m;
}
const inWindow = (d: Date, tz: string, wins: string[]) => { const m = localMinutes(d, tz); return wins.some((w) => WIN[w] && m >= WIN[w][0] && m < WIN[w][1]); };
function nextTime(from: Date, tz: string, wins: string[], perDay: number): Date {
  const total = wins.reduce((a, w) => a + (WIN[w] ? WIN[w][1] - WIN[w][0] : 0), 0) || 600;
  const gap = (total / Math.max(1, perDay)) * (0.6 + Math.random() * 0.8);
  let t = new Date(from.getTime() + gap * 60000);
  for (let i = 0; i < 300 && !inWindow(t, tz, wins); i++) t = new Date(t.getTime() + 10 * 60000);
  return new Date(t.getTime() + Math.random() * 20 * 60000);
}
function pickQuestion(q: Record<string, { box: number; due: number; seen: number }> | null): [string, string] {
  const seen = QS.filter(([id]) => q && q[id] && q[id].seen);
  if (!seen.length) return QS[Math.floor(Math.random() * QS.length)];
  const now = Date.now();
  const due = seen.filter(([id]) => q![id].due <= now);
  const pool = (due.length ? due : seen).sort((a, b) => q![a[0]].box - q![b[0]].box).slice(0, 12);
  return pool[Math.floor(Math.random() * pool.length)];
}

Deno.serve(async (req) => {
  const [cfg] = await sql`select vapid_public, vapid_private, cron_secret from bcba.config limit 1`;
  if (!cfg || req.headers.get("x-cron-secret") !== cfg.cron_secret) return new Response("no", { status: 401 });
  await loadQuestions();
  webpush.setVapidDetails("mailto:study-coach@example.com", cfg.vapid_public, cfg.vapid_private);
  const rows = await sql`select p.key, p.sub, p.windows, p.tz, p.per_day, g.state->'q' as q
    from bcba.push p join bcba.progress g using (key)
    where p.enabled and p.next_at <= now() and p.fails < 5 limit 200`;
  let sent = 0;
  for (const r of rows) {
    const now = new Date();
    const wins: string[] = Array.isArray(r.windows) ? r.windows : ["morning", "lunch", "evening"];
    if (!inWindow(now, r.tz, wins)) { await sql`update bcba.push set next_at = ${nextTime(now, r.tz, wins, 24)} where key = ${r.key}`; continue; }
    const [id, text] = pickQuestion(r.q);
    const body = text.length > 170 ? text.slice(0, 167) + "…" : text;
    try {
      await webpush.sendNotification(r.sub, JSON.stringify({ title: "Pop quiz", body, url: "/?q=" + encodeURIComponent(id) }), { TTL: 3600 });
      await sql`update bcba.push set last_sent = now(), fails = 0, next_at = ${nextTime(now, r.tz, wins, r.per_day)} where key = ${r.key}`;
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sql`update bcba.push set enabled = false where key = ${r.key}`;
      else await sql`update bcba.push set fails = fails + 1, next_at = now() + interval '30 minutes' where key = ${r.key}`;
    }
  }
  return new Response(JSON.stringify({ due: rows.length, sent }), { headers: { "Content-Type": "application/json" } });
});

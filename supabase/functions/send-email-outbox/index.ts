// Edge Function (Deno): envía los correos encolados en public.email_outbox (códigos del QR de gerente).
//
// Despliegue:   supabase functions deploy send-email-outbox
// Secretos:     supabase secrets set RESEND_API_KEY=re_... MAIL_FROM="TurnoFácil <avisos@turnofacil.es>"
//               (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya los pone Supabase en el entorno de la función).
// Disparo:      Database → Webhooks → INSERT en public.email_outbox → esta función (cabecera Authorization
//               con la service_role). Así el código llega en segundos. Se puede llamar también a mano o con cron:
//               recoge todo lo pendiente.
//
// Cada correo se «reserva» (sent_at = now()) antes de enviarlo para que dos ejecuciones a la vez no lo
// manden dos veces; si el envío falla se libera para el siguiente intento. Los códigos caducan a los
// 10 minutos: lo pendiente con más de 15 minutos se marca como enviado sin mandarlo (ya no serviría).
import { createClient } from "jsr:@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const MAIL_FROM = Deno.env.get("MAIL_FROM") ?? "TurnoFácil <avisos@turnofacil.es>";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

interface OutboxRow {
  id: number;
  to_email: string;
  subject: string;
  body: string;
  created_at: string;
}

async function send(row: OutboxRow): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: MAIL_FROM, to: [row.to_email], subject: row.subject, text: row.body }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

Deno.serve(async () => {
  if (!RESEND_API_KEY) return Response.json({ error: "Falta el secreto RESEND_API_KEY" }, { status: 500 });

  const stale = new Date(Date.now() - 15 * 60_000).toISOString();
  await db.from("email_outbox").update({ sent_at: new Date().toISOString() }).is("sent_at", null).lt("created_at", stale);

  const { data: pending, error } = await db
    .from("email_outbox")
    .select("id")
    .is("sent_at", null)
    .order("created_at")
    .limit(20);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let sent = 0;
  const failed: { id: number; error: string }[] = [];
  for (const { id } of pending ?? []) {
    // Reserva: solo una ejecución consigue la fila.
    const { data: claimed } = await db
      .from("email_outbox")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", id)
      .is("sent_at", null)
      .select("id, to_email, subject, body, created_at")
      .maybeSingle<OutboxRow>();
    if (!claimed) continue;
    try {
      await send(claimed);
      sent++;
    } catch (err) {
      await db.from("email_outbox").update({ sent_at: null }).eq("id", id);
      failed.push({ id, error: String(err) });
    }
  }
  return Response.json({ sent, failed });
});

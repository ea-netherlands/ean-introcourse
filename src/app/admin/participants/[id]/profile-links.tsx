"use client";
/** Admin participant page: their LinkedIn link and their own WhatsApp link for the start page. */
import { useState } from "react";
import { useRouter } from "next/navigation";

export function ProfileLinks({
  participantId,
  linkedinUrl,
  whatsappUrl,
  effectiveWhatsapp,
}: {
  participantId: string;
  linkedinUrl: string | null;
  whatsappUrl: string | null;
  /** What their start page shows now, and where it comes from. */
  effectiveWhatsapp: { url: string; source: "person" | "group" | "community" } | null;
}) {
  const router = useRouter();
  const [linkedin, setLinkedin] = useState(linkedinUrl ?? "");
  const [whatsapp, setWhatsapp] = useState(whatsappUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/admin/participants/${participantId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ linkedinUrl: linkedin, whatsappUrl: whatsapp }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setMsg({ ok: false, text: res?.status === 401 ? "Not saved: your admin session expired. Reload and sign in again." : data.error ?? "Could not save." });
      return;
    }
    setMsg({ ok: true, text: "Saved" });
    router.refresh();
  }

  const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600";
  const from = { person: "their own link", group: "their group's link", community: "the general community link" };
  return (
    <div className="mt-4 pt-4 border-t border-slate-100 grid gap-3 sm:grid-cols-2">
      <div>
        <span className="mb-1 block text-xs font-medium text-slate-600">LinkedIn</span>
        <input className={input} value={linkedin} onChange={(e) => { setLinkedin(e.target.value); setMsg(null); }} placeholder="https://www.linkedin.com/in/…" />
        {linkedinUrl && (
          <a href={linkedinUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs text-teal-700 hover:underline">Open profile ↗</a>
        )}
      </div>
      <div>
        <span className="mb-1 block text-xs font-medium text-slate-600">
          Own WhatsApp link <span className="font-normal text-slate-400">· optional, for the start page</span>
        </span>
        <input className={input} value={whatsapp} onChange={(e) => { setWhatsapp(e.target.value); setMsg(null); }} placeholder="Leave empty to use the group or community link" />
        <p className="mt-1 text-xs text-slate-500">
          {effectiveWhatsapp ? <>Start page now links to {from[effectiveWhatsapp.source]}.</> : "No WhatsApp link set anywhere yet."}
        </p>
      </div>
      <div className="sm:col-span-2 flex items-center gap-3">
        <button onClick={save} disabled={busy} className="text-sm font-medium px-4 py-1.5 rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60">
          {busy ? "Saving…" : "Save links"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-teal-700" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

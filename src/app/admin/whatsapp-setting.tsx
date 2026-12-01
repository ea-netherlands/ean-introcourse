"use client";
/** Admin homepage: the WhatsApp community link that every start page shows (unless a group or person has its own). */
import { useState } from "react";

export function WhatsappSetting({ current }: { current: string | null }) {
  const [value, setValue] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ whatsappCommunityUrl: value }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setMsg({ ok: false, text: res?.status === 401 ? "Not saved: your admin session expired. Reload and sign in again." : data.error ?? "Could not save." });
      return;
    }
    setValue(data.whatsappCommunityUrl ?? "");
    setMsg({ ok: true, text: data.whatsappCommunityUrl ? "Saved" : "Removed: the start page now points to the group chat on the site." });
  }

  return (
    <div className="border border-slate-200 rounded-xl p-5 bg-white mb-8">
      <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-1">WhatsApp community</h2>
      <p className="text-sm text-slate-500 mb-3">
        The &ldquo;Start here&rdquo; page invites everyone to introduce themselves here. A group (Groups → Set up) or a single
        person (their participant page) can get their own link instead.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={value}
          onChange={(e) => { setValue(e.target.value); setMsg(null); }}
          placeholder="https://chat.whatsapp.com/…"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
        />
        <button
          onClick={save}
          disabled={busy}
          className="text-sm font-medium px-4 py-2 rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-teal-700" : "text-red-600"}`}>{msg.text}</p>}
    </div>
  );
}

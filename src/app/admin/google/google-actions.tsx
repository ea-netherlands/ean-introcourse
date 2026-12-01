"use client";
/** "Sync now" and "Disconnect" on /admin/google. */
import { useState } from "react";
import { useRouter } from "next/navigation";

export function GoogleActions({ connected }: { connected: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"sync" | "disconnect" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function sync() {
    setBusy("sync");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/google", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: data.error ?? `Sync failed (${res.status}).` });
      else setMsg({
        ok: data.errors === 0,
        text: `Synced ${data.synced} group${data.synced === 1 ? "" : "s"}` +
          (data.skipped ? `, ${data.skipped} without sessions yet` : "") +
          (data.errors ? `, ${data.errors} with a problem (see above after reloading)` : "") + ".",
      });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect the Google account? Invites already sent stay in people's calendars, but changes won't reach Google anymore.")) return;
    setBusy("disconnect");
    try {
      const res = await fetch("/api/admin/google", { method: "DELETE" });
      if (!res.ok) setMsg({ ok: false, text: `Disconnect failed (${res.status}).` });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  if (!connected) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button
        onClick={sync}
        disabled={busy !== null}
        className="text-sm font-medium px-4 py-2 rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60"
      >
        {busy === "sync" ? "Syncing…" : "Sync now"}
      </button>
      <a href="/api/admin/google/connect" className="text-sm px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
        Reconnect
      </a>
      <button
        onClick={disconnect}
        disabled={busy !== null}
        className="text-sm px-3 py-2 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-60"
      >
        {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
      </button>
      {msg && <span className={`text-sm ${msg.ok ? "text-teal-700" : "text-red-600"}`}>{msg.text}</span>}
    </div>
  );
}

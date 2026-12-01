"use client";

import { useState } from "react";
import Link from "next/link";
import { PublicShell } from "@/components/public-shell";

function FacilitatorSignupPageContent() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
    setStatus("sending");
    setError("");
    const res = await fetch("/api/facilitator/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase(), password, linkedinUrl: linkedinUrl.trim() }),
    });
    if (res.ok) {
      setStatus("done");
    } else {
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? "Something went wrong.");
      setStatus("error");
    }
  }

  if (status === "done") {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4 py-14 md:py-20">
        <div className="max-w-sm text-center space-y-4">
          <div className="text-5xl">✅</div>
          <h1 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>Account created</h1>
          <p style={{ color: "var(--text-secondary)" }}>
            Your facilitator account is pending approval by the admin.
          </p>
          <Link href="/auth/login" className="inline-block text-ea-teal text-sm underline">
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4 py-14 md:py-20">
      <div className="max-w-sm w-full">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold mt-2" style={{ color: "var(--text-primary)", fontFamily: "var(--font-serif)" }}>
            Facilitator sign-up
          </h1>
        </div>

        <form onSubmit={submit} className="card-ean space-y-4 p-6 sm:p-8">
          {[
            { label: "Full name", value: name, onChange: setName, type: "text", placeholder: "Your name" },
            { label: "Email", value: email, onChange: setEmail, type: "email", placeholder: "you@example.com" },
            { label: "Password", value: password, onChange: setPassword, type: "password", placeholder: "Min. 8 characters" },
            { label: "LinkedIn profile (optional)", value: linkedinUrl, onChange: setLinkedinUrl, type: "url", placeholder: "https://www.linkedin.com/in/your-name", optional: true },
          ].map(({ label, value, onChange, type, placeholder, optional }) => (
            <div key={label}>
              <label className="block text-sm font-medium mb-1" style={{ color: "var(--text-primary)" }}>{label}</label>
              <input
                type={type}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                required={!optional}
                placeholder={placeholder}
                className="w-full rounded-xl px-3 py-2.5 text-sm outline-none"
                style={{ background: "var(--bg-hover)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
              />
            </div>
          ))}

          {error && <p className="text-sm text-red-500">{error}</p>}

          <button
            type="submit"
            disabled={status === "sending"}
            className="btn-pill btn-pill-primary w-full rounded-xl py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            style={{ background: "var(--color-ea-teal)" }}
          >
            {status === "sending" ? "Creating account…" : "Create account"}
          </button>

          <p className="text-center text-xs" style={{ color: "var(--text-muted)" }}>
            Already have an account?{" "}
            <Link href="/auth/login" className="text-ea-teal">Sign in</Link>
          </p>
        </form>
      </div>
    </div>
  );
}

export default function FacilitatorSignupPage() {
  return (
    <PublicShell>
      <FacilitatorSignupPageContent />
    </PublicShell>
  );
}

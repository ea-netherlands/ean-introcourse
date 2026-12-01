/**
 * PUT /api/admin/settings  { whatsappCommunityUrl }
 * The general WhatsApp community link on the start page (admin only, via middleware).
 */
import { NextRequest, NextResponse } from "next/server";
import { cleanWhatsappUrl, setSetting, WHATSAPP_SETTING } from "@/lib/whatsapp";

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!("whatsappCommunityUrl" in body)) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  let url: string | null;
  try {
    url = cleanWhatsappUrl(body.whatsappCommunityUrl);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
  await setSetting(WHATSAPP_SETTING, url);
  return NextResponse.json({ ok: true, whatsappCommunityUrl: url });
}

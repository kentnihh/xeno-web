"use server";

import { randomBytes } from "node:crypto";
import { requireAuth } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

// Akhir hari berikutnya (23:59:59.999 WIB) setelah tanggal acara.
function computeExpiry(dateIso: string): Date {
    const shifted = new Date(new Date(dateIso).getTime() + WIB_OFFSET_MS);
    const y = shifted.getUTCFullYear();
    const m = shifted.getUTCMonth();
    const d = shifted.getUTCDate();
    return new Date(Date.UTC(y, m, d + 1, 23, 59, 59, 999) - WIB_OFFSET_MS);
}

export async function createEventPdfLink(input: {
    eventId: string;
    sheetNames: string[];
    includeFamilyData: boolean;
    orientation: "portrait" | "landscape";
}): Promise<
    | { success: true; token: string; expiresAt: string }
    | { success: false; error: string }
> {
    try {
        const user = await requireAuth();
        const { eventId, sheetNames, includeFamilyData, orientation } = input;

        if (!eventId || (sheetNames.length === 0 && !includeFamilyData)) {
            return { success: false, error: "Pilih minimal satu lembar kerja atau data keluarga." };
        }

        const admin = createAdminClient();

        const { data: event, error: evErr } = await admin
            .from("events")
            .select("id, start_date, end_date")
            .eq("id", eventId)
            .maybeSingle();
        if (evErr || !event) return { success: false, error: "Acara tidak ditemukan." };

        const expires = computeExpiry(event.end_date || event.start_date);
        if (expires.getTime() <= Date.now()) {
            return { success: false, error: "Acara ini sudah lewat H+1, link publik tidak bisa dibuat." };
        }

        // Bersihkan link yang sudah kedaluwarsa agar tabel tetap kecil.
        await admin.from("event_pdf_links").delete().lt("expires_at", new Date().toISOString());

        const token = randomBytes(24).toString("base64url");
        const { error: insErr } = await admin.from("event_pdf_links").insert({
            event_id: eventId,
            token,
            sheet_names: sheetNames,
            include_family_data: includeFamilyData,
            orientation: orientation === "landscape" ? "landscape" : "portrait",
            expires_at: expires.toISOString(),
            created_by: user.id,
        });
        if (insErr) {
            console.error("[createEventPdfLink] insert failed:", insErr);
            return { success: false, error: "Gagal membuat link publik." };
        }

        return { success: true, token, expiresAt: expires.toISOString() };
    } catch (err) {
        console.error("[createEventPdfLink] error:", err);
        return { success: false, error: "Gagal membuat link publik." };
    }
}
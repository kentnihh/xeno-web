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

export interface EventPdfLinkInfo {
    token: string;
    sheetNames: string[];
    includeFamilyData: boolean;
    orientation: "portrait" | "landscape";
    expiresAt: string;
    isExpired: boolean;
}

export async function getEventPdfLink(eventId: string): Promise<EventPdfLinkInfo | null> {
    try {
        await requireAuth();
        const admin = createAdminClient();
        const { data } = await admin
            .from("event_pdf_links")
            .select("token, sheet_names, include_family_data, orientation, expires_at")
            .eq("event_id", eventId)
            .maybeSingle();
        if (!data) return null;
        return {
            token: data.token,
            sheetNames: data.sheet_names || [],
            includeFamilyData: Boolean(data.include_family_data),
            orientation: data.orientation === "landscape" ? "landscape" : "portrait",
            expiresAt: data.expires_at,
            isExpired: new Date(data.expires_at).getTime() < Date.now(),
        };
    } catch (err) {
        console.error("[getEventPdfLink] error:", err);
        return null;
    }
}

export async function createEventPdfLink(input: {
    eventId: string;
    sheetNames: string[];
    includeFamilyData: boolean;
    orientation: "portrait" | "landscape";
}): Promise<
    | { success: true; token: string; expiresAt: string; sheetNames: string[]; includeFamilyData: boolean }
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

        const payload = {
            sheet_names: sheetNames,
            include_family_data: includeFamilyData,
            orientation: orientation === "landscape" ? "landscape" : "portrait",
            expires_at: expires.toISOString(),
        };

        const { data: existing } = await admin
            .from("event_pdf_links")
            .select("id, token")
            .eq("event_id", eventId)
            .maybeSingle();

        let token: string;
        if (existing) {
            // Token dipertahankan supaya link yang sudah dibagikan tetap sama.
            token = existing.token;
            const { error } = await admin.from("event_pdf_links").update(payload).eq("id", existing.id);
            if (error) {
                console.error("[createEventPdfLink] update failed:", error);
                return { success: false, error: "Gagal memperbarui link publik." };
            }
        } else {
            token = randomBytes(24).toString("base64url");
            const { error } = await admin.from("event_pdf_links").insert({
                event_id: eventId,
                token,
                created_by: user.id,
                ...payload,
            });
            if (error) {
                console.error("[createEventPdfLink] insert failed:", error);
                return { success: false, error: "Gagal membuat link publik." };
            }
        }

        return {
            success: true,
            token,
            expiresAt: expires.toISOString(),
            sheetNames,
            includeFamilyData,
        };
    } catch (err) {
        console.error("[createEventPdfLink] error:", err);
        return { success: false, error: "Gagal membuat link publik." };
    }
}
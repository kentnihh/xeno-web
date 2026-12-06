import { readFile } from "node:fs/promises";
import path from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";
import {
    loadJsPdfModules,
    buildSpreadsheetPdf,
    registerMontserratFontWithData,
} from "@/lib/pdf/spreadsheet-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function page(status: number, title: string, text: string) {
    const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#f5f5f7;margin:0"><div style="max-width:380px;background:#fff;border-radius:16px;padding:32px;text-align:center"><h1 style="font-size:18px;margin:0 0 8px">${title}</h1><p style="font-size:13px;color:#666;margin:0">${text}</p></div></body>`;
    return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(
    request: Request,
    { params }: { params: Promise<{ token: string }> }
) {
    const { token } = await params;
    const admin = createAdminClient();

    const { data: link } = await admin
        .from("event_pdf_links")
        .select("*")
        .eq("token", token)
        .maybeSingle();

    if (!link) {
        return page(404, "Tautan tidak ditemukan", "Tautan tidak valid. Silakan hubungi tim Xeno Entertainment.");
    }
    if (new Date(link.expires_at).getTime() < Date.now()) {
        return page(410, "Tautan sudah kedaluwarsa", "Tautan ini sudah tidak berlaku. Silakan hubungi tim Xeno Entertainment untuk tautan baru.");
    }

    const { data: event } = await admin
        .from("events")
        .select("id, title, venue, start_date, end_date, pax")
        .eq("id", link.event_id)
        .maybeSingle();
    if (!event) return page(404, "Acara tidak ditemukan", "Data acara tidak tersedia.");

    const { data: allSheets } = await admin
        .from("event_sheets")
        .select("*")
        .eq("event_id", link.event_id)
        .order("sort_order", { ascending: true });

    const wanted: string[] = link.sheet_names || [];
    const sheets = (allSheets || []).filter((s: any) => wanted.includes(s.sheet_name));

    let familyData: any = null;
    if (link.include_family_data) {
        const { data: form } = await admin
            .from("event_public_forms")
            .select("*")
            .eq("event_id", link.event_id)
            .maybeSingle();
        familyData = form || null;
    }

    try {
        const { jsPDF } = await loadJsPdfModules();

        const fontsDir = path.join(process.cwd(), "public", "fonts");
        const [reg, bold] = await Promise.all([
            readFile(path.join(fontsDir, "Montserrat-Regular.ttf")),
            readFile(path.join(fontsDir, "Montserrat-Bold.ttf")),
        ]);

        let logoDataUrl: string | null = null;
        try {
            const logo = await readFile(path.join(process.cwd(), "public", "logo-xeno.png"));
            logoDataUrl = `data:image/png;base64,${logo.toString("base64")}`;
        } catch {
            logoDataUrl = null;
        }

        const orientation = link.orientation === "landscape" ? "landscape" : "portrait";
        const doc = new jsPDF({ orientation, unit: "mm", format: "a4" });
        registerMontserratFontWithData(doc, {
            regular: reg.toString("base64"),
            bold: bold.toString("base64"),
        });

        buildSpreadsheetPdf({
            eventTitle: event.title,
            event: {
                title: event.title,
                venue: event.venue,
                start_date: event.start_date,
                pax: event.pax,
            },
            sheets: sheets as any,
            orientation,
            includeFamilyData: Boolean(link.include_family_data),
            familyData,
            doc,
            logoDataUrl,
        } as any);

        const cleanTitle =
            (event.title || "Event").replace(/[^a-zA-Z0-9_\-\s]/g, "").trim().replace(/\s+/g, "_") || "Event";
        const fileName = `${cleanTitle}_Lembar_Kerja.pdf`;
        doc.setProperties({ title: fileName.replace(/\.pdf$/i, "") });

        const url = new URL(request.url);
        const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
        const body = Buffer.from(doc.output("arraybuffer") as ArrayBuffer);

        return new Response(body, {
            status: 200,
            headers: {
                "Content-Type": "application/pdf",
                "Content-Disposition": `${disposition}; filename="${fileName}"`,
                "Cache-Control": "private, no-store",
                "X-Robots-Tag": "noindex, nofollow",
            },
        });
    } catch (err) {
        console.error("[public pdf] generation failed:", err);
        return page(500, "Gagal membuat PDF", "Terjadi kesalahan saat memproses dokumen. Silakan coba lagi nanti.");
    }
}
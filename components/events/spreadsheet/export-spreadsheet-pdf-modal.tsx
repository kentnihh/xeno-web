"use client";

import { useState, useEffect, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  FileText,
  Loader2,
  X,
  Check,
  CheckSquare,
  Square,
  FileSpreadsheet,
  Columns,
  Rows,
  Users,
  Link2,
  Copy,
} from "lucide-react";
import type { EventSheet, EventPublicForm } from "@/types/database";

export interface ExportSpreadsheetPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventTitle: string;
  event?: {
    id?: string;
    title?: string;
    venue?: string | null;
    start_date?: string | null;
    pax?: number | null;
  } | null;
  sheets: EventSheet[];
  eventId?: string;
  publicForm?: EventPublicForm | null;
  onSuccess?: (message: string) => void;
}

export function ExportSpreadsheetPdfModal({
  isOpen,
  onClose,
  eventTitle,
  event,
  sheets,
  eventId,
  publicForm,
  onSuccess,
}: ExportSpreadsheetPdfModalProps) {
  const [selectedSheetNames, setSelectedSheetNames] = useState<string[]>([]);
  const [includeFamilyData, setIncludeFamilyData] = useState(false);
  const [orientation, setOrientation] = useState<"landscape" | "portrait">("portrait");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isCreatingLink, setIsCreatingLink] = useState(false);
  const [publicLink, setPublicLink] = useState<{
    url: string;
    expiresAt: string;
    sheetNames: string[];
    includeFamilyData: boolean;
    isExpired: boolean;
  } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // When modal opens, start with completely empty selection (no checkboxes selected by default)
  useEffect(() => {
    if (isOpen) {
      setSelectedSheetNames([]);
      setIncludeFamilyData(false);
      setError(null);
      setPublicLink(null);
      setLinkCopied(false);
    }
  }, [isOpen]);

  // Load the existing public link (one per event) whenever the modal opens
  useEffect(() => {
    if (!isOpen || !eventId) return;
    let cancelled = false;
    (async () => {
      try {
        const { getEventPdfLink } = await import(
          "@/app/(dashboard)/events/pdf-link-actions"
        );
        const info = await getEventPdfLink(eventId);
        if (cancelled || !info) return;
        setPublicLink({
          url: `${window.location.origin}/p/pdf/${info.token}`,
          expiresAt: info.expiresAt,
          sheetNames: info.sheetNames,
          includeFamilyData: info.includeFamilyData,
          isExpired: info.isExpired,
        });
      } catch (err) {
        console.warn("[ExportPdf] load existing public link failed:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, eventId]);

  // Handle ESC key and backdrop body scroll lock
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isGenerating) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen, isGenerating, onClose]);

  if (!isOpen) return null;

  const allSelected =
    sheets.length > 0 && selectedSheetNames.length === sheets.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedSheetNames([]);
    } else {
      setSelectedSheetNames(sheets.map((s) => s.sheet_name));
    }
  };

  const toggleSheet = (sheetName: string) => {
    setSelectedSheetNames((prev) =>
      prev.includes(sheetName)
        ? prev.filter((name) => name !== sheetName)
        : [...prev, sheetName]
    );
  };

  const totalSelectedCount = selectedSheetNames.length + (includeFamilyData ? 1 : 0);

  const handleCreatePublicLink = async () => {
    if (!eventId || totalSelectedCount === 0 || isCreatingLink) return;
    setIsCreatingLink(true);
    setError(null);
    setPublicLink(null);
    setLinkCopied(false);
    try {
      const { createEventPdfLink } = await import(
        "@/app/(dashboard)/events/pdf-link-actions"
      );
      const res = await createEventPdfLink({
        eventId,
        sheetNames: selectedSheetNames,
        includeFamilyData,
        orientation,
      });
      if (!res.success) {
        setError(res.error);
      } else {
        setPublicLink({
          url: `${window.location.origin}/p/pdf/${res.token}`,
          expiresAt: res.expiresAt,
          sheetNames: res.sheetNames,
          includeFamilyData: res.includeFamilyData,
          isExpired: false,
        });
      }
    } catch (err) {
      console.error("[ExportPdf] create public link failed:", err);
      setError("Gagal membuat link publik. Silakan coba kembali.");
    } finally {
      setIsCreatingLink(false);
    }
  };

  const handleCopyLink = async () => {
    if (!publicLink) return;
    try {
      await navigator.clipboard.writeText(publicLink.url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setError("Gagal menyalin link. Salin manual dari kolom di atas.");
    }
  };

  const handleDownload = async () => {
    if (totalSelectedCount === 0 || isGenerating) return;

    setIsGenerating(true);
    setError(null);

    // Harus dibuka sinkron saat klik supaya tidak diblokir popup blocker
    const previewWindow = window.open("", "_blank");
    if (previewWindow) {
      previewWindow.document.title = "Menyiapkan PDF...";
      previewWindow.document.body.innerHTML =
        '<p style="font-family:system-ui,sans-serif;padding:24px;color:#555">Menyiapkan PDF...</p>';
    }

    try {
      const selectedSheets = sheets.filter((s) =>
        selectedSheetNames.includes(s.sheet_name)
      );

      // If user selected Family Data, ensure we have the latest data from event_public_forms
      let familyFormData: EventPublicForm | null = publicForm || null;
      if (includeFamilyData && eventId) {
        try {
          const { getOrCreateEventPublicForm } = await import(
            "@/app/(dashboard)/events/public-form-actions"
          );
          const fetched = await getOrCreateEventPublicForm(eventId);
          if (fetched) {
            familyFormData = fetched;
          }
        } catch (fetchErr) {
          console.warn("[ExportPdf] Could not refresh public form data, falling back to cached:", fetchErr);
        }
      }

      // Dynamically import PDF libraries strictly inside user click handler
      const { jsPDF } = await import("jspdf");
      await import("jspdf-autotable");
      const { downloadSpreadsheetPdf } = await import("@/lib/pdf/spreadsheet-pdf");

      const { fileName } = await downloadSpreadsheetPdf({
        eventTitle,
        event: event || {
          title: eventTitle,
          venue: null,
          start_date: null,
          pax: null,
        },
        sheets: selectedSheets,
        orientation,
        includeFamilyData,
        familyData: familyFormData,
        previewWindow,
      });

      onSuccess?.(`Dokumen "${fileName}" dibuka di tab baru.`);
      onClose();
    } catch (err: unknown) {
      console.error("[ExportPdf] Failed to build spreadsheet PDF:", err);
      if (previewWindow && !previewWindow.closed) previewWindow.close();
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memproses pembuatan PDF. Silakan coba kembali."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const modalContent = (
    <div className="export-pdf-modal-root">
      {/* 1. Backdrop Overlay */}
      <div
        className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
        onClick={isGenerating ? undefined : onClose}
        aria-hidden="true"
      />

      {/* 2. Centered Modal Container */}
      <div
        className="fixed left-[50%] top-[50%] translate-x-[-50%] translate-y-[-50%] z-50 w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] max-w-lg max-h-[85vh] flex flex-col rounded-2xl bg-card border border-border shadow-2xl p-4 sm:p-6 text-foreground transform animate-in zoom-in-95 duration-150 focus:outline-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-pdf-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="export-pdf-modal-title"
                className="text-base font-bold text-foreground tracking-tight"
              >
                Ekspor Lembar Kerja ke PDF
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pilih lembar kerja yang ingin dimasukkan ke dalam dokumen PDF.
              </p>
            </div>
          </div>
          <button
            type="button"
            id="close-export-pdf-modal-btn"
            onClick={onClose}
            disabled={isGenerating}
            className="w-7 h-7 rounded-full bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Tutup modal"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="py-4 space-y-4 max-h-[60vh] overflow-y-auto scrollbar-thin">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold">
              {error}
            </div>
          )}

          {eventId && (
            <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
              <p className="text-[11px] font-semibold text-foreground">Link Publik Customer</p>

              {publicLink && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={publicLink.url}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 min-w-0 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-mono text-foreground"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border bg-card hover:bg-muted transition-colors cursor-pointer"
                    >
                      {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {linkCopied ? "Tersalin" : "Salin"}
                    </button>
                  </div>
                  <p
                    className={`text-[10px] ${publicLink.isExpired ? "text-rose-600 dark:text-rose-400 font-semibold" : "text-muted-foreground"
                      }`}
                  >
                    {publicLink.isExpired ? "Sudah kedaluwarsa: " : "Kedaluwarsa: "}
                    {new Date(publicLink.expiresAt).toLocaleString("id-ID", {
                      timeZone: "Asia/Jakarta",
                      dateStyle: "long",
                      timeStyle: "short",
                    })}{" "}
                    WIB
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Isi saat ini:{" "}
                    {[
                      ...publicLink.sheetNames,
                      ...(publicLink.includeFamilyData ? ["Data Keluarga"] : []),
                    ].join(", ") || "-"}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {publicLink
                    ? "Pilih sheet di bawah lalu klik Perbarui. Alamat link tidak berubah."
                    : "Pilih sheet di bawah lalu buat link. Berlaku sampai akhir H+1 setelah acara."}
                </p>
                <button
                  type="button"
                  id="create-public-pdf-link-btn"
                  onClick={handleCreatePublicLink}
                  disabled={totalSelectedCount === 0 || isCreatingLink || isGenerating}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#007aff] text-white hover:bg-[#0066d6] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {isCreatingLink ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  {publicLink ? "Perbarui Isi Link" : "Buat Link Publik"}
                </button>
              </div>
            </div>
          )}

          {/* Select All ("Pilih Semua") Checkbox Bar */}
          <div className="flex items-center justify-between px-1 py-1 border-b border-border/70 pb-2.5">
            <button
              type="button"
              id="select-all-sheets-btn"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-2.5 text-xs font-bold text-foreground hover:text-[#007aff] transition-colors cursor-pointer select-none group"
              role="checkbox"
              aria-checked={allSelected}
              aria-label="Pilih Semua (Select All)"
            >
              <input
                type="checkbox"
                id="select-all-sheets-checkbox"
                checked={allSelected}
                readOnly
                tabIndex={-1}
                className="sr-only"
                aria-hidden="true"
              />
              <div
                className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors border ${allSelected
                  ? "bg-[#007aff] border-[#007aff] text-white"
                  : selectedSheetNames.length > 0
                    ? "bg-[#007aff]/15 border-[#007aff] text-[#007aff]"
                    : "border-muted-foreground/40 bg-card text-transparent group-hover:border-[#007aff]/60"
                  }`}
              >
                {allSelected ? (
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                ) : selectedSheetNames.length > 0 ? (
                  <span className="w-2 h-0.5 bg-[#007aff] rounded-full inline-block" />
                ) : null}
              </div>
              <span className="font-semibold text-foreground group-hover:text-[#007aff]">
                Pilih Semua
              </span>
            </button>
            <span className="text-[11px] text-muted-foreground font-medium">
              {selectedSheetNames.length} dari {sheets.length} dipilih
            </span>
          </div>

          {/* Sheet Checklist Items */}
          <div className="space-y-2">
            {sheets.map((sheet) => {
              const isChecked = selectedSheetNames.includes(sheet.sheet_name);
              const dataRows = Array.isArray(sheet.data?.rows)
                ? sheet.data.rows.length
                : Array.isArray(sheet.data?.celldata)
                  ? sheet.data.celldata.length
                  : 0;

              const safeId = sheet.sheet_name.replace(/[^a-zA-Z0-9]/g, "-").toLowerCase();

              return (
                <div
                  key={sheet.sheet_name}
                  id={`sheet-item-${safeId}`}
                  onClick={() => toggleSheet(sheet.sheet_name)}
                  className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer select-none ${isChecked
                    ? "bg-[#007aff]/5 dark:bg-[#007aff]/10 border-[#007aff]/40 text-foreground shadow-2xs"
                    : "bg-muted/30 border-border/80 hover:bg-muted/60 text-muted-foreground"
                    }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors border ${isChecked
                        ? "bg-[#007aff] border-[#007aff] text-white"
                        : "border-muted-foreground/40 bg-card"
                        }`}
                    >
                      {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>

                    <div className="flex items-center gap-2">
                      <FileSpreadsheet
                        className={`w-4 h-4 ${isChecked ? "text-[#007aff]" : "text-muted-foreground"
                          }`}
                      />
                      <span className="text-xs font-bold text-foreground">
                        {sheet.sheet_name}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-card border border-border text-muted-foreground font-medium">
                      {dataRows > 0 ? `${dataRows} data` : "Format Master"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Distinct, separate checkbox at the bottom of the sheet list for Data Keluarga (Formulir Publik) */}
          <div className="pt-2">
            <div className="flex items-center gap-2 mb-2">
              <div className="h-px bg-border flex-1" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                Formulir Publik Tambahan
              </span>
              <div className="h-px bg-border flex-1" />
            </div>

            <div
              id="checkbox-family-data"
              role="checkbox"
              aria-checked={includeFamilyData}
              tabIndex={0}
              onClick={() => setIncludeFamilyData((prev) => !prev)}
              onKeyDown={(e) => {
                if (e.key === " " || e.key === "Enter") {
                  e.preventDefault();
                  setIncludeFamilyData((prev) => !prev);
                }
              }}
              className={`flex items-center justify-between p-3.5 rounded-xl border transition-all cursor-pointer select-none group ${includeFamilyData
                ? "bg-rose-500/10 dark:bg-rose-500/15 border-rose-500/40 text-foreground shadow-2xs"
                : "bg-muted/30 border-border/80 hover:bg-muted/60 text-muted-foreground"
                }`}
            >
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="family-data-checkbox-input"
                  checked={includeFamilyData}
                  readOnly
                  tabIndex={-1}
                  className="sr-only"
                  aria-hidden="true"
                />
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors border ${includeFamilyData
                    ? "bg-rose-600 border-rose-600 text-white"
                    : "border-muted-foreground/40 bg-card group-hover:border-rose-500/60"
                    }`}
                >
                  {includeFamilyData && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>

                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${includeFamilyData
                      ? "bg-rose-500/20 text-rose-600 dark:text-rose-400"
                      : "bg-muted text-muted-foreground"
                      }`}
                  >
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-foreground block group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                      Data Keluarga (Formulir Publik)
                    </span>
                    <span className="text-[11px] text-muted-foreground block">
                      Daftar keluarga & perwakilan foto dari formulir online klien
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-full border font-medium ${includeFamilyData
                    ? "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                    : "bg-card border-border text-muted-foreground"
                    }`}
                >
                  Formulir Publik
                </span>
              </div>
            </div>
          </div>

          {/* Page Orientation Selector */}
          <div className="pt-2 border-t border-border">
            <label className="text-xs font-bold text-foreground block mb-2">
              Orientasi Halaman PDF:
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                id="orientation-landscape-btn"
                onClick={() => setOrientation("landscape")}
                className={`flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer ${orientation === "landscape"
                  ? "bg-[#007aff]/10 border-[#007aff] text-foreground ring-1 ring-[#007aff]"
                  : "bg-muted/30 border-border hover:bg-muted/60 text-muted-foreground"
                  }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-xs">
                  <Columns className="w-3.5 h-3.5 text-[#007aff]" />
                  <span>Landscape (Mendatar)</span>
                </div>
                <span className="text-[11px] text-muted-foreground mt-1">
                  Direkomendasikan untuk tabel lebar banyak kolom.
                </span>
              </button>

              <button
                type="button"
                id="orientation-portrait-btn"
                onClick={() => setOrientation("portrait")}
                className={`flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer ${orientation === "portrait"
                  ? "bg-[#007aff]/10 border-[#007aff] text-foreground ring-1 ring-[#007aff]"
                  : "bg-muted/30 border-border hover:bg-muted/60 text-muted-foreground"
                  }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-xs">
                  <Rows className="w-3.5 h-3.5 text-[#007aff]" />
                  <span>Portrait (Tegak)</span>
                </div>
                <span className="text-[11px] text-muted-foreground mt-1">
                  Format dokumen standar A4 vertikal.
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer Buttons */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-4 border-t border-border">
          <button
            type="button"
            id="cancel-export-pdf-btn"
            onClick={onClose}
            disabled={isGenerating}
            className="w-full sm:w-auto px-5 py-2 rounded-xl bg-muted/80 hover:bg-muted text-foreground text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 text-center"
          >
            Batal
          </button>
          <button
            type="button"
            id="download-spreadsheet-pdf-btn"
            onClick={handleDownload}
            disabled={totalSelectedCount === 0 || isGenerating}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-xs font-semibold shadow-xs transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            <span>
              {isGenerating
                ? "Menyiapkan PDF..."
                : `Lihat PDF (${totalSelectedCount})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  // In SSR environments, render content directly
  if (typeof document === "undefined" || !mounted) {
    return modalContent;
  }

  // Client-side portal to document.body
  return createPortal(modalContent, document.body);
}

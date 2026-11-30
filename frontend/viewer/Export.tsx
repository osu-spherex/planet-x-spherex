"use client";

// "Download CSV" in the viewer header (task P-11): the measurements behind the Measure tab as a
// file a teacher, student or amateur astronomer can open in a spreadsheet. The file is built in
// the browser from measure.json (exportData.ts; not "export.ts", which on Windows' case-blind disks
// would be the same file as this one for an import of "./Export"); nothing is recomputed. Hidden on ?embed=1 pages.

import { useState, useSyncExternalStore } from "react";
import { csvFileName, csvUnavailableReason, isEmbedded, measureCsv, readKeepingNumbers } from "./exportData";
import styles from "./Export.module.css";

export interface ExportProps {
  /** measure.json URL; null / undefined when there is no measurement (yet). */
  measureUrl: string | null | undefined;
  /** Why there is no measureUrl yet, for a cube the backend is still building. */
  measureState?: "pending" | "measuring" | "failed";
  /** Detector shown, for the file name when measure.json has none. */
  band?: string;
}

type Status = { url: string; kind: "busy" | "missing" | "error"; text: string } | null;

const noSubscribe = () => () => {};

export function Export(props: ExportProps) {
  // Server render and hydration: treated as embedded (nothing drawn), so an <iframe> never shows the
  // button for a moment; the browser then reads its own address.
  const embedded = useSyncExternalStore(
    noSubscribe,
    () => isEmbedded(window.location.search),
    () => true,
  );
  const [status, setStatus] = useState<Status>(null);
  if (embedded) return null;

  const url = props.measureUrl ?? null;
  const current = status && status.url === url ? status : null;

  const download = async () => {
    if (!url) return;
    setStatus({ url, kind: "busy", text: "Preparing the CSV…" });
    try {
      const res = await fetch(url);
      if (res.status === 404) {
        setStatus({ url, kind: "missing", text: "CSV: no measurements for this position." });
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = readKeepingNumbers(await res.text());
      if (data === null || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.epochs)) {
        throw new Error("not a measurement file");
      }
      const csv = measureCsv(data, { band: props.band, pageUrl: window.location.href });
      // The byte-order mark makes Excel read the file as UTF-8 (the "·" and "±" in the comment lines).
      const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = csvFileName(data, props.band);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      setStatus(null);
    } catch (err) {
      setStatus({ url, kind: "error", text: `Could not make the CSV: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  return <ExportView {...props} status={current} onCsv={download} />;
}

/** The buttons alone (no fetching), so tests can render every state. */
export function ExportView({
  measureUrl,
  measureState,
  status,
  onCsv,
}: ExportProps & { status: Status; onCsv?: () => void }) {
  const reason = status?.kind === "missing" ? status.text : csvUnavailableReason(measureUrl, measureState);
  const disabled = reason !== "" || status?.kind === "busy";
  const note = reason || (status && status.kind !== "missing" ? status.text : "");
  return (
    <span className={styles.export}>
      <button
        type="button"
        className={styles.button}
        disabled={disabled}
        onClick={onCsv}
        aria-describedby={note ? "export-note" : undefined}
        title="Brightness of every image, position per visit and spectrum, as in the Measure tab"
      >
        Download CSV
      </button>
      {note && (
        <span id="export-note" className={styles.note} role={status?.kind === "error" ? "alert" : undefined}>
          {note}
        </span>
      )}
    </span>
  );
}

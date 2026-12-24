"use client";

import { ModalSurface } from "@/components/ModalSurface";
import { useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";

export function ExportModal({
  filename,
  typescriptCode,
  configJson,
  onClose,
}: {
  filename: string;
  typescriptCode: string;
  configJson: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"ts" | "json">("ts");
  const [copied, setCopied] = useState(false);

  const activeContent = tab === "ts" ? typescriptCode : configJson;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([activeContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = tab === "ts" ? filename : "harness.config.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalSurface onClose={onClose} label="Export harness">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>Export Runnable Harness</h3>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-secondary)" }}>
              Runnable ESM harness bundle and configuration for the selected experiment.
            </p>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            <X size={14} /> Close
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 10,
          }}
        >
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className={`tab-btn ${tab === "ts" ? "active" : ""}`}
              onClick={() => setTab("ts")}
            >
              {filename}
            </button>
            <button
              type="button"
              className={`tab-btn ${tab === "json" ? "active" : ""}`}
              onClick={() => setTab("json")}
            >
              harness.config.json
            </button>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" onClick={handleCopy}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button type="button" className="btn btn-primary" onClick={handleDownload}>
              <Download size={13} /> Download
            </button>
          </div>
        </div>

        <pre className="code-block mono">{activeContent}</pre>
    </ModalSurface>
  );
}

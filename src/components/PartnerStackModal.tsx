"use client";

import { ExternalLink, X } from "lucide-react";
import type { ModelProvider, PartnerReadiness } from "@/lib/types/harness";

export function PartnerStackModal({
  partners,
  providers,
  onClose,
}: {
  partners: PartnerReadiness[];
  providers: Record<ModelProvider, { configured: boolean; envVar: string }>;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Partner & Model Credential Readiness
            </h3>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-secondary)" }}>
              Live server-side status. Missing credentials are reported honestly — never simulated.
            </p>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            <X size={14} /> Close
          </button>
        </div>

        <h4 style={{ margin: "12px 0 8px", fontSize: 12, color: "var(--text-muted)", textTransform: "uppercase" }}>
          Model Providers (Pi Core)
        </h4>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
          {Object.entries(providers).map(([name, info]) => (
            <span
              key={name}
              className={info.configured ? "badge badge-emerald mono" : "badge badge-amber mono"}
            >
              {name}: {info.configured ? "ready" : `set ${info.envVar}`}
            </span>
          ))}
        </div>

        <h4 style={{ margin: "12px 0 8px", fontSize: 12, color: "var(--text-muted)", textTransform: "uppercase" }}>
          Build Break Partner Adapters
        </h4>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {partners.map((p) => (
            <div
              key={p.id}
              className="event-row"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong>{p.name}</strong>
                  <a
                    href={p.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "var(--accent-cyan)", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 3 }}
                  >
                    Docs <ExternalLink size={10} />
                  </a>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                  {p.role}
                </div>
              </div>
              <span
                className={
                  p.mode === "live"
                    ? "badge badge-emerald mono"
                    : p.mode === "fallback"
                      ? "badge badge-cyan mono"
                      : "badge badge-amber mono"
                }
              >
                {p.mode === "live"
                  ? "LIVE"
                  : p.mode === "fallback"
                    ? "FALLBACK (local-isolated)"
                    : `MISSING ${p.missingEnvVars.join(", ")}`}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

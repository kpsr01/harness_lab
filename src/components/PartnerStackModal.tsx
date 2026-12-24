"use client";

import { useEffect, useState } from "react";
import { ModalSurface } from "@/components/ModalSurface";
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
  const [audited, setAudited] = useState<PartnerReadiness[] | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/readiness/evidence", { signal: controller.signal })
      .then(async result => {
        if (!result.ok) throw new Error("Audit unavailable");
        const data = await result.json();
        if (!Array.isArray(data.partners)) throw new Error("Audit unavailable");
        setAudited(data.partners);
      })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  return (
    <ModalSurface onClose={onClose} label="Partner integration evidence">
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
              Credential presence ≠ live success. Evidence scans up to eight published comparisons, 250 latest events per lane; private runs and mock tests never count as live proof.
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
              {name}: {info.configured ? "configured" : `set ${info.envVar}`}
            </span>
          ))}
        </div>

        <h4 style={{ margin: "12px 0 8px", fontSize: 12, color: "var(--text-muted)", textTransform: "uppercase" }}>
          Build Break Partner Adapters
        </h4>
        {loading ? <p role="status" style={{fontSize:12,color:"var(--text-secondary)"}}>Reading public trace evidence…</p> :
          !audited && <p role="status" style={{fontSize:12,color:"var(--text-secondary)"}}>Public audit unavailable. Showing credential configuration only.</p>}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {(audited ?? partners).map((p) => (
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
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5, maxWidth: "48%" }}>
                <span className={p.configured ? "badge badge-emerald mono" : "badge badge-amber mono"}>
                  {p.configured ? "CONFIGURED" : p.missingEnvVars.length ? `MISSING ${p.missingEnvVars.join(", ")}` : "CHECK CONFIGURATION"}
                </span>
                {p.evidence && <span className={`badge ${p.evidence.status === "observed" ? "badge-emerald" : p.evidence.status === "failed" ? "badge-rose" : ""}`}>{p.evidence.status === "observed" ? "OBSERVED" : p.evidence.status === "failed" ? "LATEST FAILED" : p.evidence.source === "mock-contract" ? "MOCK CONTRACT ONLY" : "NOT OBSERVED"}</span>}
                {p.evidence && <span style={{fontSize: 10, color: "var(--text-secondary)", textAlign: "right"}}>{p.evidence.detail}</span>}
                {p.evidence?.observedAt != null && <span style={{fontSize: 10, color: "var(--text-secondary)", textAlign: "right"}}>{new Date(p.evidence.observedAt).toLocaleString()} · {p.evidence.successes ?? 0} observed / {p.evidence.failures ?? 0} failed</span>}
                {p.evidence?.experimentId && <a style={{fontSize: 11, color: "var(--accent-cyan)"}} href={`/?experiment=${encodeURIComponent(p.evidence.experimentId)}`} target="_blank" rel="noreferrer">Inspect public trace <ExternalLink size={10}/></a>}
              </div>
            </div>
          ))}
        </div>
    </ModalSurface>
  );
}

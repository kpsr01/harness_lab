"use client";
import { useState } from "react";
import { GitPullRequest, Import } from "lucide-react";

type Issue = { sourceUrl: string; repository: string; title: string; body: string; truncated: boolean };
export function ComposioIssueImport({ configured, authenticated, onImport }: {
  configured: boolean;
  authenticated: boolean;
  onImport: (issue: Issue) => void;
}) {
  const [url, setUrl] = useState("");
  const [issue, setIssue] = useState<Issue | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function retrieve() {
    setBusy(true); setError(""); setIssue(null);
    try {
      const response = await fetch("/api/partners/composio/issue", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }),
      });
      const data = await response.json();
      if (!response.ok || !data.issue) throw new Error(data.error ?? "Issue import failed.");
      setIssue(data.issue);
    } catch (err) { setError(err instanceof Error ? err.message : "Issue import failed."); }
    finally { setBusy(false); }
  }
  return <div className="field-group">
    <label className="field-label"><GitPullRequest size={14}/> Import an issue · Composio</label>
    <div style={{display:"flex", gap:8}}>
      <input className="text-input mono" aria-label="GitHub issue URL" placeholder="https://github.com/owner/repo/issues/42"
        value={url} onChange={e => {setUrl(e.target.value);setIssue(null);}} disabled={!configured || !authenticated || busy}/>
      <button className="btn" type="button" disabled={!configured || !authenticated || !url.trim() || busy} onClick={retrieve}>{busy ? "Retrieving…" : "Preview issue"}</button>
    </div>
    <small style={{color:"var(--text-secondary)"}}>{!configured ? "Requires a configured, allowlisted read-only GitHub connection." : !authenticated ? "Unlock operator access to preview an issue." : "Read-only, allowlisted repositories. Issue content stays in this private draft until you explicitly use it."}</small>
    {error && <small role="alert" style={{color:"var(--text-secondary)"}}>{error}</small>}
    {issue && <div className="panel-card" style={{padding:12}}>
      <strong>{issue.title}</strong>
      <div style={{fontSize:12,whiteSpace:"pre-wrap",maxHeight:180,overflow:"auto",margin:"8px 0"}}>{issue.body || "(No description)"}</div>
      {issue.truncated && <small>Content truncated for safe size; review the source.</small>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <a href={issue.sourceUrl} target="_blank" rel="noreferrer">View source</a>
        <button type="button" className="btn" onClick={() => {onImport(issue);setIssue(null);}}><Import size={14}/> Replace draft title and instructions</button>
      </div>
    </div>}
  </div>;
}

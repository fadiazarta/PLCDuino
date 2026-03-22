import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "--";
  if (value < 1024) return `${value} B`;
  return `${(value / 1024).toFixed(1)} KB`;
}

function toPercent(value) {
  const pct = Number(value);
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, pct));
}

function MemoryUsageCard({ title, usage, tone = "flash" }) {
  if (!usage) return null;
  const used = Number(usage.used || 0);
  const total = Number(usage.total || 0);
  const percent = toPercent(usage.percent);
  return (
    <div className="hw-modal-memory-card">
      <div className="hw-modal-memory-header">
        <span>{title}</span>
        <span>{percent.toFixed(1)}%</span>
      </div>
      <div className="hw-modal-memory-track">
        <div
          className={`hw-modal-memory-fill ${tone}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="hw-modal-memory-values">
        <span>{formatBytes(used)}</span>
        <span>/</span>
        <span>{formatBytes(total)}</span>
      </div>
    </div>
  );
}

export function HardwareOperationModal({
  modal,
  onClose,
  onStartMonitoring,
  monitorActionBusy = false,
}) {
  if (!modal) return null;

  if (modal.phase === "loading") {
    return (
      <div className="hw-modal-backdrop" data-testid="hardware-modal-loading">
        <div className="hw-modal loading">
          <Loader2 size={26} className="hw-modal-spinner" />
          <h3>{modal.title || "Processing..."}</h3>
          <p>{modal.message || "Please wait."}</p>
        </div>
      </div>
    );
  }

  const result = modal.result || {};
  const success = !!result.ok;
  const memoryUsage = result.memory_usage || null;
  const hasMemory = !!(memoryUsage?.flash || memoryUsage?.sram);
  const askMonitor = !!result.ask_start_monitor;

  return (
    <div className="hw-modal-backdrop" data-testid="hardware-modal-result">
      <div className="hw-modal result">
        <div className={`hw-modal-status ${success ? "ok" : "error"}`}>
          {success ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
          <div>
            <h3>{result.title || (success ? "Operation Succeeded" : "Operation Failed")}</h3>
            <p>{result.message || ""}</p>
          </div>
        </div>

        <div className="hw-modal-meta">
          <div>
            <span className="label">Duration</span>
            <span className="value">{Number(result.elapsed_ms || 0)} ms</span>
          </div>
          {result.command ? (
            <div>
              <span className="label">Command</span>
              <span className="value">{result.command}</span>
            </div>
          ) : null}
        </div>

        {hasMemory ? (
          <div className="hw-modal-memory-grid">
            <MemoryUsageCard title="Flash Program" usage={memoryUsage.flash} tone="flash" />
            <MemoryUsageCard title="SRAM Global" usage={memoryUsage.sram} tone="sram" />
          </div>
        ) : (
          <div className="hw-modal-memory-empty">Memory info unavailable.</div>
        )}

        {result.error_summary ? (
          <pre className="hw-modal-error">{result.error_summary}</pre>
        ) : null}

        <div className="hw-modal-actions">
          {askMonitor ? (
            <>
              <button className="plc-btn-secondary" onClick={onClose} disabled={monitorActionBusy}>
                No, Not Now
              </button>
              <button
                className="plc-btn-primary"
                onClick={onStartMonitoring}
                disabled={monitorActionBusy}
              >
                {monitorActionBusy ? "Starting..." : "Yes, Start Monitoring"}
              </button>
            </>
          ) : (
            <button className="plc-btn-primary" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

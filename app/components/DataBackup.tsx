"use client";

import { useState } from "react";
import { useUi } from "@/components/UiProvider";
import { format } from "@/i18n/text";
import { exportBackup, importBackup, parseBackup, toSyncCode, type ImportMode } from "@/lib/backup";

export default function DataBackup() {
  const { t } = useUi();
  const [code, setCode] = useState("");
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<ImportMode>("merge");
  const [msg, setMsg] = useState("");

  function download() {
    const backup = exportBackup();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nutrivibe-backup-${backup.exportedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg(format(t.backup.exported, { count: Object.keys(backup.data).length }));
  }

  async function copyCode() {
    const next = toSyncCode(exportBackup());
    setCode(next);
    try {
      await navigator.clipboard.writeText(next);
      setMsg(t.backup.copied);
    } catch {
      setMsg(t.backup.copyManual);
    }
  }

  function restore(text: string) {
    try {
      const backup = parseBackup(text);
      const ok = window.confirm(mode === "replace" ? t.backup.confirmReplace : t.backup.confirmMerge);
      if (!ok) return;
      const count = importBackup(backup, mode);
      setMsg(
        format(t.backup.restored, {
          count,
          mode: mode === "replace" ? t.backup.modeReplace : t.backup.modeMerge,
        })
      );
      window.setTimeout(() => window.location.reload(), 800);
    } catch {
      setMsg(t.backup.invalid);
    }
  }

  const btn = "nv-btn-secondary rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50";

  return (
    <div id="backup" className="nv-card mt-6 scroll-mt-24 p-6" data-testid="data-backup">
      <h2 className="text-lg font-bold text-gray-900">{t.backup.title}</h2>
      <p className="mt-1 text-xs leading-relaxed text-gray-500">{t.backup.intro}</p>
      <ol className="mt-3 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-gray-600">
        <li>{t.backup.step1}</li>
        <li>{t.backup.step2}</li>
        <li>{t.backup.step3}</li>
      </ol>
      <h3 className="mt-4 text-sm font-bold text-gray-800">{t.backup.syncTitle}</h3>
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-600">
        <label className="flex items-center gap-1">
          <input type="radio" name="backup-mode" checked={mode === "merge"} onChange={() => setMode("merge")} />
          {t.backup.merge}
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name="backup-mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
          {t.backup.replace}
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="sync-make"
          className="nv-btn rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white hover:bg-brand-700"
          onClick={() => void copyCode()}
        >
          {t.backup.makeCode}
        </button>
      </div>
      {code && (
        <textarea
          readOnly
          value={code}
          rows={3}
          aria-label={t.backup.codeLabel}
          data-testid="sync-code"
          className="nv-inset mt-3 w-full rounded-lg p-2 font-mono text-[11px] text-gray-600"
        />
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t.backup.placeholder}
          data-testid="sync-input"
          className="nv-field flex-1"
        />
        <button type="button" className={btn} data-testid="sync-import" disabled={!input.trim()} onClick={() => restore(input)}>
          {t.backup.importCode}
        </button>
      </div>
      <details className="mt-4 rounded-lg border border-gray-200 px-3 py-2" data-testid="backup-advanced">
        <summary className="cursor-pointer text-xs font-semibold text-gray-600">{t.backup.advanced}</summary>
        <p className="mt-2 text-xs leading-relaxed text-gray-500">{t.backup.advancedHint}</p>
        <div className="mt-2 flex flex-wrap gap-2 pb-1">
          <button type="button" className={btn} data-testid="backup-download" onClick={download}>
            {t.backup.download}
          </button>
          <label className={`${btn} cursor-pointer`}>
            {t.backup.upload}
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              data-testid="backup-upload"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void file.text().then(restore);
              }}
            />
          </label>
        </div>
      </details>
      {msg && <p className="mt-2 text-xs text-brand-700">{msg}</p>}
    </div>
  );
}

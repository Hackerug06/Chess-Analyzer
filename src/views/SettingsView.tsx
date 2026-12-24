import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { AppSettings, BOARD_THEMES, BoardThemeId } from '../types/chess';
import {
  ANDROID_PROJECT_FILES,
  DEFAULT_WORKFLOW_CONFIG,
  WorkflowConfig,
  downloadWorkflowFile,
  generateBuildApkWorkflowYaml,
} from '../utils/androidProjectGenerator';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onDownloadAndroid: (workflowConfig?: WorkflowConfig) => void;
  onResetAllData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onDownloadAndroid,
  onResetAllData,
}) => {
  const [activeFilePath, setActiveFilePath] = useState('.github/workflows/build-apk.yml');
  const [copiedCode, setCopiedCode] = useState(false);
  const [workflowConfig, setWorkflowConfig] = useState<WorkflowConfig>(
    DEFAULT_WORKFLOW_CONFIG
  );

  const generatedWorkflowYaml = useMemo(
    () => generateBuildApkWorkflowYaml(workflowConfig),
    [workflowConfig]
  );

  const activeFile =
    ANDROID_PROJECT_FILES.find((f) => f.path === activeFilePath) ??
    ANDROID_PROJECT_FILES[0];

  const displayedContent =
    activeFile.path === '.github/workflows/build-apk.yml'
      ? generatedWorkflowYaml
      : activeFile.content;

  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(displayedContent);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chess Engine Settings */}
        <div className="glass-surface rounded-2xl p-6 flex flex-col gap-5">
          <div className="border-b border-slate-800/80 pb-3">
            <h2 className="text-base font-semibold text-white">Engine Configuration</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Tune depth, thinking time, and candidate lines for local analysis.
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label className="text-slate-200 font-medium">Search depth</label>
                <span className="font-mono tabular-nums text-blue-300">
                  {settings.engineDepth} plies
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={settings.engineDepth}
                onChange={(e) =>
                  onUpdateSettings({ engineDepth: Number(e.target.value) })
                }
                className="w-full accent-blue-500"
              />
              <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                <span>1 (Instant)</span>
                <span>5 (Deep browser search)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label className="text-slate-200 font-medium">Thinking time budget</label>
                <span className="font-mono tabular-nums text-blue-300">
                  {settings.thinkingTimeMs} ms
                </span>
              </div>
              <input
                type="range"
                min={300}
                max={3500}
                step={100}
                value={settings.thinkingTimeMs}
                onChange={(e) =>
                  onUpdateSettings({ thinkingTimeMs: Number(e.target.value) })
                }
                className="w-full accent-blue-500"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label className="text-slate-200 font-medium">Candidate moves (Multi-PV)</label>
                <span className="font-mono tabular-nums text-blue-300">
                  Top {settings.multiPv}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={settings.multiPv}
                onChange={(e) =>
                  onUpdateSettings({ multiPv: Number(e.target.value) })
                }
                className="w-full accent-violet-500"
              />
            </div>

            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
              <span className="text-slate-300">Auto-analyze on board changes</span>
              <input
                type="checkbox"
                checked={settings.autoAnalyze}
                onChange={(e) =>
                  onUpdateSettings({ autoAnalyze: e.target.checked })
                }
                className="w-4 h-4 accent-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Display & Floating Window Settings */}
        <div className="glass-surface rounded-2xl p-6 flex flex-col gap-5">
          <div className="border-b border-slate-800/80 pb-3">
            <h2 className="text-base font-semibold text-white">Display &amp; Vision Settings</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize chessboard themes, arrows, and floating mirror opacity.
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-xs text-slate-200 font-medium mb-2">
                Chessboard theme
              </label>
              <div className="grid grid-cols-2 gap-2">
                {Object.values(BOARD_THEMES).map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ boardTheme: theme.id as BoardThemeId })
                    }
                    className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center gap-2 transition-colors ${
                      settings.boardTheme === theme.id
                        ? 'bg-slate-800 border-blue-500 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-slate-600 shrink-0"
                      style={{ backgroundColor: theme.dark }}
                    />
                    <span>{theme.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label className="text-slate-200 font-medium">Floating window opacity</label>
                <span className="font-mono tabular-nums text-blue-300">
                  {Math.round(settings.floatingOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.65}
                max={1}
                step={0.01}
                value={settings.floatingOpacity}
                onChange={(e) =>
                  onUpdateSettings({ floatingOpacity: Number(e.target.value) })
                }
                className="w-full accent-blue-500"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Show candidate directional arrows</span>
              <input
                type="checkbox"
                checked={settings.showArrows}
                onChange={(e) =>
                  onUpdateSettings({ showArrows: e.target.checked })
                }
                className="w-4 h-4 accent-blue-500"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Show board coordinates (a–h, 1–8)</span>
              <input
                type="checkbox"
                checked={settings.showCoordinates}
                onChange={(e) =>
                  onUpdateSettings({ showCoordinates: e.target.checked })
                }
                className="w-4 h-4 accent-blue-500"
              />
            </div>

            <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Practice &amp; analysis use only (no evasion features)</span>
              </div>
              <button
                type="button"
                onClick={onResetAllData}
                className="text-xs text-rose-400 hover:text-rose-300 font-medium flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Data
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* GitHub Actions Automatic APK Build Settings */}
      <div className="glass-surface rounded-2xl p-6 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div className="flex items-start gap-3">
            <GitBranch className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-white">
                GitHub Actions Auto-Build Configuration
              </h2>
              <p className="text-xs text-slate-400 mt-1 max-w-[70ch] leading-relaxed">
                Configure the triggers for <span className="font-mono">.github/workflows/build-apk.yml</span>. This web app cannot flip your GitHub repository settings remotely or push code for you—download the updated file or ZIP below and push it to your Android GitHub repo so every push starts the APK build automatically.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-200">
              Auto-build branch
            </label>
            <input
              type="text"
              value={workflowConfig.branch}
              onChange={(e) =>
                setWorkflowConfig((prev) => ({ ...prev, branch: e.target.value }))
              }
              placeholder="main"
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
            <span className="text-[11px] text-slate-500">
              Must match your GitHub default branch (e.g. main or master).
            </span>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={workflowConfig.autoOnPush}
              onChange={(e) =>
                setWorkflowConfig((prev) => ({ ...prev, autoOnPush: e.target.checked }))
              }
              className="w-4 h-4 mt-0.5 accent-blue-500 shrink-0"
            />
            <span className="text-xs text-slate-200 leading-snug">
              <strong className="block font-medium">Auto-start on push</strong>
              <span className="text-slate-400">Triggers on every push to the selected branch</span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={workflowConfig.allowManualDispatch}
              onChange={(e) =>
                setWorkflowConfig((prev) => ({
                  ...prev,
                  allowManualDispatch: e.target.checked,
                }))
              }
              className="w-4 h-4 mt-0.5 accent-blue-500 shrink-0"
            />
            <span className="text-xs text-slate-200 leading-snug">
              <strong className="block font-medium">Allow manual trigger</strong>
              <span className="text-slate-400">Enables Run workflow button in Actions</span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={workflowConfig.autoPublishRelease}
              onChange={(e) =>
                setWorkflowConfig((prev) => ({
                  ...prev,
                  autoPublishRelease: e.target.checked,
                }))
              }
              className="w-4 h-4 mt-0.5 accent-violet-500 shrink-0"
            />
            <span className="text-xs text-slate-200 leading-snug">
              <strong className="block font-medium">Publish GitHub Release</strong>
              <span className="text-slate-400">Attaches debug APK to latest release</span>
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80 text-xs text-slate-400">
          <span>
            On GitHub: open <strong className="text-slate-200">Settings → Actions → General</strong> and enable <strong className="text-slate-200">Read and write permissions</strong> for Releases.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadWorkflowFile(workflowConfig)}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download build-apk.yml
            </button>
            <button
              type="button"
              onClick={() => onDownloadAndroid(workflowConfig)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Android ZIP
            </button>
          </div>
        </div>
      </div>

      {/* Android Studio Kotlin Source Project Viewer */}
      <div className="glass-surface rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Android Studio Kotlin Source Package
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Includes <span className="font-mono">gradle/libs.versions.toml</span> (<span className="font-mono">agp = &quot;9.1.1&quot;</span>) and your configured <span className="font-mono">.github/workflows/build-apk.yml</span>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-800/80 p-3 flex flex-col gap-1 max-h-[460px] overflow-y-auto subtle-scrollbar">
            {ANDROID_PROJECT_FILES.map((file) => (
              <button
                key={file.path}
                type="button"
                onClick={() => setActiveFilePath(file.path)}
                className={`text-left px-3 py-2.5 rounded-lg transition-colors flex items-start gap-2.5 ${
                  file.path === activeFile.path
                    ? 'bg-blue-600/20 text-white border border-blue-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <FileCode2 className="w-4 h-4 shrink-0 mt-0.5 text-blue-400" />
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{file.label}</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {file.description}
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 flex flex-col bg-slate-950/70">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/80">
              <span className="font-mono text-xs text-slate-300 truncate">
                {activeFile.path}
              </span>
              <button
                type="button"
                onClick={copySource}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs font-mono text-slate-300 overflow-auto max-h-[410px] subtle-scrollbar leading-relaxed">
              <code>{displayedContent}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};

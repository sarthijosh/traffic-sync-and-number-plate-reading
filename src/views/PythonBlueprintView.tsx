import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  DATASET_GUIDE,
  DEBUGGING_TIPS,
  MODEL_SELECTION_MATRIX,
  PYTHON_BLUEPRINT_FILES,
  ROADMAP_PHASES,
} from '@/src/data/pythonBlueprint';
import { downloadTextFile } from '@/src/lib/exportUtils';

type TabKey = 'modules' | 'models' | 'datasets' | 'roadmap' | 'debugging';

export function PythonBlueprintView() {
  const [tab, setTab] = useState<TabKey>('modules');
  const [selectedFileId, setSelectedFileId] = useState(PYTHON_BLUEPRINT_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile =
    PYTHON_BLUEPRINT_FILES.find((f) => f.id === selectedFileId) || PYTHON_BLUEPRINT_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopiedId(activeFile.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-semibold text-[#E6EDF3]">
            Python Production Blueprint (YOLOv8 · ByteTrack · EasyOCR · FastAPI · SQLite/PostgreSQL)
          </h2>
          <p className="text-xs text-[#8B98A8] leading-relaxed">
            Use this reference stack when deploying direct RTSP/CCTV streams on an on-premise CPU or NVIDIA GPU server. Every module is executable starter code—copy or download individual files directly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0F14] border border-[#242E3A] rounded-lg">
          {([
            ['modules', 'Code Modules'],
            ['models', 'Models'],
            ['datasets', 'Datasets'],
            ['roadmap', '10-Phase Plan'],
            ['debugging', 'Debugging'],
          ] as Array<[TabKey, string]>).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === key ? 'bg-[#1C2430] text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'modules' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-4 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#242E3A] text-xs font-semibold text-[#E6EDF3]">
              traffic-anpr-system/ Modules ({PYTHON_BLUEPRINT_FILES.length})
            </div>
            <div className="divide-y divide-[#242E3A] max-h-[560px] overflow-y-auto">
              {PYTHON_BLUEPRINT_FILES.map((file) => (
                <button
                  key={file.id}
                  onClick={() => setSelectedFileId(file.id)}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer space-y-0.5 ${
                    activeFile.id === file.id ? 'bg-[#161C24]' : 'hover:bg-[#161C24]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-xs truncate ${activeFile.id === file.id ? 'text-[#F59E0B]' : 'text-[#E6EDF3]'}`}>
                      {file.title}
                    </span>
                    <span className="text-[10px] text-[#647182] shrink-0">{file.category}</span>
                  </div>
                  <p className="text-[11px] text-[#647182] line-clamp-2">{file.description}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="xl:col-span-8 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#242E3A] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs font-medium text-[#E6EDF3] truncate">{activeFile.path}</p>
                <p className="text-[11px] text-[#647182] truncate">{activeFile.description}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] cursor-pointer"
                >
                  {copiedId === activeFile.id ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === activeFile.id ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={() => downloadTextFile(activeFile.title.split('/').pop() || activeFile.title, activeFile.code)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>
            </div>
            <pre className="p-4 bg-[#070A0E] text-[#E6EDF3] font-mono text-xs leading-relaxed overflow-x-auto max-h-[540px] overflow-y-auto">
              <code>{activeFile.code}</code>
            </pre>
          </div>
        </div>
      )}

      {tab === 'models' && (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                  <th className="py-3 px-5">Pipeline Stage</th>
                  <th className="py-3 px-4">Recommended Model</th>
                  <th className="py-3 px-4">Training Status</th>
                  <th className="py-3 px-4">Weights Path</th>
                  <th className="py-3 px-5">Hardware Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242E3A]">
                {MODEL_SELECTION_MATRIX.map((row) => (
                  <tr key={row.stage}>
                    <td className="py-3 px-5 font-medium text-[#E6EDF3] whitespace-nowrap">{row.stage}</td>
                    <td className="py-3 px-4 text-xs text-[#E6EDF3]">{row.model}</td>
                    <td className="py-3 px-4 text-xs text-[#F59E0B]">{row.trainingStatus}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#38BDF8]">{row.weightsPath}</td>
                    <td className="py-3 px-5 text-xs text-[#8B98A8]">{row.hardwareNotes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'datasets' && (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                  <th className="py-3 px-5">Dataset</th>
                  <th className="py-3 px-4">Task</th>
                  <th className="py-3 px-4">Scale</th>
                  <th className="py-3 px-4">Train / Val / Test Split</th>
                  <th className="py-3 px-5">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242E3A]">
                {DATASET_GUIDE.map((ds) => (
                  <tr key={ds.name}>
                    <td className="py-3 px-5 font-medium text-[#E6EDF3]">{ds.name}</td>
                    <td className="py-3 px-4 text-xs text-[#8B98A8]">{ds.task}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#E6EDF3]">{ds.scale}</td>
                    <td className="py-3 px-4 text-xs text-[#8B98A8]">{ds.splitPolicy}</td>
                    <td className="py-3 px-5 font-mono text-xs text-[#38BDF8]">{ds.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'roadmap' && (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl divide-y divide-[#242E3A]">
          {ROADMAP_PHASES.map((p) => (
            <div key={p.phase} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[#E6EDF3]">
                  <span className="font-mono text-[#F59E0B] mr-2">{String(p.phase).padStart(2, '0')}.</span>
                  {p.title}
                </p>
                <p className="text-xs text-[#8B98A8]">{p.deliverables}</p>
              </div>
              <span className="font-mono text-xs text-[#647182] whitespace-nowrap shrink-0">{p.duration}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'debugging' && (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl divide-y divide-[#242E3A]">
          {DEBUGGING_TIPS.map((tip) => (
            <div key={tip.symptom} className="p-5 space-y-1.5">
              <p className="text-sm font-semibold text-[#E6EDF3]">{tip.symptom}</p>
              <p className="text-xs text-[#8B98A8] leading-relaxed">{tip.fix}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

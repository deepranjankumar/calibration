import React from 'react';
import type { AssessmentDecisionData } from '../../types/examination';
import { GitBranch, CheckCircle2, AlertTriangle, HelpCircle, ShieldAlert } from 'lucide-react';

interface AssessmentDecisionPanelProps {
  decision?: AssessmentDecisionData | null;
  onEvaluate: (forceDecision?: 'RELIABLE' | 'CONFLICTING' | 'UNSAFE') => Promise<void>;
  onOpenReport: () => void;
  isSubmitting?: boolean;
}

export const AssessmentDecisionPanel: React.FC<AssessmentDecisionPanelProps> = ({
  decision,
  onEvaluate,
  onOpenReport,
  isSubmitting = false,
}) => {
  const stateColor =
    decision?.decision === 'RELIABLE'
      ? 'border-emerald-500/70 bg-emerald-950/30'
      : decision?.decision === 'CONFLICTING'
      ? 'border-amber-500/70 bg-amber-950/30'
      : decision?.decision === 'UNSAFE'
      ? 'border-red-500/80 bg-red-950/40'
      : 'border-slate-700/80 bg-slate-950/80';

  return (
    <div className={`border-2 rounded-xl p-3.5 space-y-2.5 ${stateColor}`}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
          <GitBranch className="w-3.5 h-3.5 text-cyan-400" />
          Assessment Decision Engine (निर्णय इंजन)
        </span>
        {decision && (
          <span
            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
              decision.decision === 'RELIABLE'
                ? 'bg-emerald-950 text-emerald-300 border-emerald-600'
                : decision.decision === 'CONFLICTING'
                ? 'bg-amber-950 text-amber-300 border-amber-600'
                : 'bg-red-950 text-red-300 border-red-600'
            }`}
          >
            {decision.decision} ({Math.round((decision.confidence || 0) * 100)}%)
          </span>
        )}
      </div>

      {decision ? (
        <div className="space-y-2 text-xs">
          <div className="text-slate-200 leading-snug">{decision.reason}</div>
          {decision.conflicts && decision.conflicts.length > 0 && (
            <div className="bg-amber-950/60 border border-amber-600/40 rounded-lg p-2 text-[11px] text-amber-200 space-y-0.5">
              <div className="font-bold text-amber-300">Detected Conflicts:</div>
              {decision.conflicts.map((c, idx) => (
                <div key={idx}>• {c}</div>
              ))}
            </div>
          )}
          {decision.unsafe_flags && decision.unsafe_flags.length > 0 && (
            <div className="bg-red-950/80 border border-red-600/60 rounded-lg p-2 text-[11px] text-red-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
              <div>
                <strong>ESCALATE IMMEDIATELY:</strong> {decision.unsafe_flags.join('; ')}
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-slate-400">
          Run AI evidence synthesis to verify whether measurements & answers are Reliable, Conflicting, or Unsafe.
        </p>
      )}

      <div className="grid grid-cols-3 gap-1.5 pt-1">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onEvaluate('RELIABLE')}
          className="py-1.5 px-2 bg-emerald-950 hover:bg-emerald-900 border border-emerald-600/60 text-emerald-200 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          Reliable → Report
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onEvaluate('CONFLICTING')}
          className="py-1.5 px-2 bg-amber-950 hover:bg-amber-900 border border-amber-600/60 text-amber-200 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <HelpCircle className="w-3 h-3 text-amber-400" />
          Conflicting → Loop
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onEvaluate('UNSAFE')}
          className="py-1.5 px-2 bg-red-950 hover:bg-red-900 border border-red-600/60 text-red-200 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <AlertTriangle className="w-3 h-3 text-red-400" />
          Unsafe → Escalate
        </button>
      </div>

      {decision?.decision === 'RELIABLE' && (
        <button
          type="button"
          onClick={onOpenReport}
          className="w-full py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
        >
          Proceed to Structured Report →
        </button>
      )}
    </div>
  );
};


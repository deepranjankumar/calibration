import React, { useState } from 'react';
import type { BiomechanicalMeasurement, OperatorValidationData } from '../../types/examination';
import { CheckCircle2, RotateCcw, HelpCircle, UserCheck } from 'lucide-react';

interface OperatorValidationPanelProps {
  measurement: BiomechanicalMeasurement;
  existingValidation?: OperatorValidationData | null;
  onValidate: (decision: 'ACCEPT' | 'REJECT' | 'UNCERTAIN', reason: string) => Promise<void>;
  isSubmitting?: boolean;
}

export const OperatorValidationPanel: React.FC<OperatorValidationPanelProps> = ({
  measurement,
  existingValidation,
  onValidate,
  isSubmitting = false,
}) => {
  const [reason, setReason] = useState('');

  return (
    <div className="bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-cyan-500/60 rounded-xl p-3.5 space-y-3 shadow-lg">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
          Operator Validation (ऑपरेटर सत्यापन)
        </span>
        {existingValidation && (
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/60">
            Last: {existingValidation.decision}
          </span>
        )}
      </div>

      <div className="text-[11px] text-slate-300 bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 flex items-center justify-between">
        <span>
          <strong>{measurement.joint_name.replace(/_/g, ' ')}</strong> • ROM:{' '}
          <span className="text-cyan-300 font-bold">{measurement.range_of_motion_deg ?? 0}°</span>
        </span>
        <span className="text-[10px] text-slate-400 font-mono">
          {measurement.frames_tracked}/{measurement.frames_total} frames
        </span>
      </div>

      <input
        type="text"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Optional validation note (e.g., patient properly aligned, or blurred leg)..."
        className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500"
      />

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onValidate('ACCEPT', reason || 'Valid 3D kinematic evidence')}
          className="py-2 px-2 bg-emerald-950 hover:bg-emerald-900 border border-emerald-500/70 text-emerald-200 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>Accept</span>
          <span className="text-[9px] font-normal text-emerald-300/80">Valid Evidence</span>
        </button>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onValidate('REJECT', reason || 'Tracking error / re-record required')}
          className="py-2 px-2 bg-red-950 hover:bg-red-900 border border-red-500/70 text-red-200 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-4 h-4 text-red-400" />
          <span>Reject</span>
          <span className="text-[9px] font-normal text-red-300/80">Re-record</span>
        </button>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onValidate('UNCERTAIN', reason || 'Need additional movement protocol')}
          className="py-2 px-2 bg-amber-950 hover:bg-amber-900 border border-amber-500/70 text-amber-200 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
        >
          <HelpCircle className="w-4 h-4 text-amber-400" />
          <span>Uncertain</span>
          <span className="text-[9px] font-normal text-amber-300/80">New Measure</span>
        </button>
      </div>
    </div>
  );
};


import React, { useState } from 'react';
import type { BiomechanicalMeasurement, OperatorValidationData } from '../../types/examination';
import { CheckCircle2, RotateCcw, UserCheck, Sliders } from 'lucide-react';

interface OperatorValidationPanelProps {
  measurement: BiomechanicalMeasurement;
  existingValidation?: OperatorValidationData | null;
  onValidate: (
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT' | 'UNCERTAIN',
    reason: string,
    corrections?: Record<string, any>
  ) => Promise<void>;
  isSubmitting?: boolean;
}

export const OperatorValidationPanel: React.FC<OperatorValidationPanelProps> = ({
  measurement,
  existingValidation,
  onValidate,
  isSubmitting = false,
}) => {
  const [reason, setReason] = useState('');
  const [showCorrectOptions, setShowCorrectOptions] = useState(false);
  const [targetJoint, setTargetJoint] = useState('');
  const [smoothingWindow, setSmoothingWindow] = useState(5);
  const [scaleCorrection, setScaleCorrection] = useState(1.0);
  const [tiltCorrectionDeg, setTiltCorrectionDeg] = useState(0.0);
  const [sideOverride, setSideOverride] = useState<'RIGHT' | 'LEFT'>(
    measurement.joint_name.startsWith('LEFT') ? 'LEFT' : 'RIGHT'
  );

  const assessmentSummary = measurement.kinematic_profile?.pipeline_stages?.movement_assessment?.summary;

  return (
    <div className="bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-cyan-500/60 rounded-xl p-3.5 space-y-3 shadow-lg">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
          Practitioner Verification
        </span>
        {existingValidation && (
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/60">
            Last: {existingValidation.decision}
          </span>
        )}
      </div>

      <div className="text-[11px] text-slate-300 bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 space-y-1">
        <div className="flex items-center justify-between">
          <span>
            <strong>{measurement.joint_name.replace(/_/g, ' ')}</strong> • ROM:{' '}
            <span className="text-cyan-300 font-bold">{measurement.range_of_motion_deg ?? 0}°</span>
          </span>
          <span className="text-[10px] text-slate-400 font-mono">
            {measurement.frames_tracked}/{measurement.frames_total} frames
          </span>
        </div>
        {assessmentSummary && (
          <div className="text-[10px] text-emerald-300/90 font-mono">
            {assessmentSummary}
          </div>
        )}
      </div>

      {showCorrectOptions && (
        <div className="bg-slate-950/90 border border-amber-500/40 rounded-lg p-2.5 space-y-2 text-[11px]">
          <div className="font-bold text-amber-300 flex items-center gap-1 text-[10px] uppercase font-mono">
            <Sliders className="w-3 h-3" />
            Reprocess Corrections
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <select
              value={sideOverride}
              onChange={(e) => setSideOverride(e.target.value as 'RIGHT' | 'LEFT')}
              className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="RIGHT">Right Side</option>
              <option value="LEFT">Left Side</option>
            </select>
            <select
              value={targetJoint}
              onChange={(e) => setTargetJoint(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="">Auto Joint</option>
              <option value="KNEE">Knee</option>
              <option value="HIP">Hip</option>
              <option value="LUMBAR">Lumbar Spine</option>
              <option value="CERVICAL">Cervical Neck</option>
              <option value="SHOULDER">Shoulder</option>
              <option value="ELBOW">Elbow</option>
              <option value="ANKLE">Ankle</option>
            </select>
            <select
              value={smoothingWindow}
              onChange={(e) => setSmoothingWindow(Number(e.target.value))}
              className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
            >
              <option value={3}>Filter: Light (3)</option>
              <option value={5}>Filter: Normal (5)</option>
              <option value={9}>Filter: Strong (9)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
            <label className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300 flex items-center justify-between gap-1">
              <span>Scale ({scaleCorrection.toFixed(2)}x)</span>
              <input
                type="number"
                step="0.05"
                min="0.80"
                max="1.20"
                value={scaleCorrection}
                onChange={(e) => setScaleCorrection(Number(e.target.value) || 1.0)}
                className="w-14 bg-slate-950 border border-slate-700 rounded px-1 text-slate-100 font-mono"
              />
            </label>
            <label className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300 flex items-center justify-between gap-1">
              <span>Tilt Fix ({tiltCorrectionDeg}°)</span>
              <input
                type="number"
                step="1"
                min="-20"
                max="20"
                value={tiltCorrectionDeg}
                onChange={(e) => setTiltCorrectionDeg(Number(e.target.value) || 0)}
                className="w-14 bg-slate-950 border border-slate-700 rounded px-1 text-slate-100 font-mono"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() =>
              onValidate('CORRECT', reason || 'Fix calibration & regenerate fresh movement', {
                side: sideOverride,
                target_joint: targetJoint || undefined,
                smoothing_window: smoothingWindow,
                scale_correction: scaleCorrection,
                tilt_correction_deg: tiltCorrectionDeg,
              })
            }
            className="w-full py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded text-xs cursor-pointer disabled:opacity-50"
          >
            Fix Calibration & Regenerate Fresh Movement
          </button>
        </div>
      )}

      <input
        type="text"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Verification note / correction detail..."
        className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500"
      />

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onValidate('ACCEPT', reason || 'Verified kinematic evidence -> next clinical step')}
          className="py-2 px-2 bg-emerald-950 hover:bg-emerald-900 border border-emerald-500/70 text-emerald-200 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>Accept</span>
          <span className="text-[9px] font-normal text-emerald-300/80">Next Question</span>
        </button>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => setShowCorrectOptions(!showCorrectOptions)}
          className="py-2 px-2 bg-amber-950 hover:bg-amber-900 border border-amber-500/70 text-amber-200 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
        >
          <Sliders className="w-4 h-4 text-amber-400" />
          <span>Correct</span>
          <span className="text-[9px] font-normal text-amber-300/80">Reprocess</span>
        </button>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onValidate('REJECT', reason || 'Re-record required')}
          className="py-2 px-2 bg-red-950 hover:bg-red-900 border border-red-500/70 text-red-200 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-4 h-4 text-red-400" />
          <span>Re-Record</span>
          <span className="text-[9px] font-normal text-red-300/80">New Video</span>
        </button>
      </div>
    </div>
  );
};


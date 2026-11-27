import React from 'react';
import type { BiomechanicalMeasurement, WorkflowQualityScore } from '../../types/examination';
import { ShieldCheck, AlertTriangle, XCircle } from 'lucide-react';

interface QualityControlPanelProps {
  measurement: BiomechanicalMeasurement;
  qualityScore?: WorkflowQualityScore | null;
}

export const QualityControlPanel: React.FC<QualityControlPanelProps> = ({
  measurement,
  qualityScore,
}) => {
  const rating = qualityScore?.quality_label || measurement.quality_rating;
  const confPct = Math.round((qualityScore?.tracking_confidence ?? measurement.tracking_confidence_mean) * 100);
  const coveragePct = Math.round(
    (qualityScore?.frame_coverage ??
      measurement.frames_tracked / Math.max(1, measurement.frames_total)) * 100
  );
  const compositePct = qualityScore ? Math.round(qualityScore.quality_score * 100) : confPct;

  const isHigh = rating === 'HIGH';
  const isAcceptable = rating === 'ACCEPTABLE';

  const badgeStyle = isHigh
    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/60'
    : isAcceptable
    ? 'bg-cyan-950/80 text-cyan-300 border-cyan-500/60'
    : 'bg-amber-950/80 text-amber-300 border-amber-500/60';

  return (
    <div className="bg-slate-950/90 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
          {isHigh || isAcceptable ? (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          )}
          Quality Control (गुणवत्ता जांच)
        </span>
        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${badgeStyle}`}>
          {rating} • {compositePct}%
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center font-mono">
        <div className="bg-slate-900/90 rounded-lg p-1.5 border border-slate-800">
          <div className="text-[9px] text-slate-400 uppercase">Confidence</div>
          <div className="text-xs font-bold text-cyan-300">{confPct}%</div>
        </div>
        <div className="bg-slate-900/90 rounded-lg p-1.5 border border-slate-800">
          <div className="text-[9px] text-slate-400 uppercase">Coverage</div>
          <div className="text-xs font-bold text-cyan-300">{coveragePct}%</div>
        </div>
        <div className="bg-slate-900/90 rounded-lg p-1.5 border border-slate-800">
          <div className="text-[9px] text-slate-400 uppercase">Occlusion</div>
          <div className={`text-xs font-bold flex items-center justify-center gap-1 ${measurement.occlusion_detected ? 'text-amber-400' : 'text-emerald-400'}`}>
            {measurement.occlusion_detected ? (
              <>
                <XCircle className="w-3 h-3" /> Yes
              </>
            ) : (
              'None'
            )}
          </div>
        </div>
      </div>

      {measurement.quality_warnings && measurement.quality_warnings.length > 0 && (
        <div className="text-[10px] text-amber-200/90 bg-amber-950/40 border border-amber-600/30 rounded-lg p-2 space-y-0.5">
          {measurement.quality_warnings.map((w, idx) => (
            <div key={idx}>• {w}</div>
          ))}
        </div>
      )}
    </div>
  );
};


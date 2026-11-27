import React, { useState } from 'react';
import type { FollowUpPlanData } from '../../types/examination';
import { Calendar, CheckCircle2 } from 'lucide-react';

interface FollowUpPanelProps {
  followUpPlan?: FollowUpPlanData | null;
  onSchedule: (days: number, notes: string) => Promise<void>;
  isSubmitting?: boolean;
}

export const FollowUpPanel: React.FC<FollowUpPanelProps> = ({
  followUpPlan,
  onSchedule,
  isSubmitting = false,
}) => {
  const [days, setDays] = useState<number>(followUpPlan?.follow_up_days || 7);
  const [notes, setNotes] = useState<string>(followUpPlan?.clinician_notes || '');

  return (
    <div className="bg-slate-950/90 border border-teal-500/50 rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-teal-300 flex items-center gap-1.5">
          <Calendar className="w-4 h-4 text-teal-400" />
          Follow-Up Assessment (अनुवर्ती जांच)
        </span>
        {followUpPlan && (
          <span className="text-[10px] font-mono bg-teal-950 text-teal-300 border border-teal-700 px-2 py-0.5 rounded">
            In {followUpPlan.follow_up_days} Days
          </span>
        )}
      </div>

      {followUpPlan && (
        <div className="bg-teal-950/40 border border-teal-700/40 rounded-lg p-2.5 space-y-1 text-xs">
          <div className="text-white font-semibold">
            Next Assessment: {new Date(followUpPlan.follow_up_date).toLocaleDateString()} ({followUpPlan.follow_up_type})
          </div>
          <div className="text-[11px] text-slate-300">{followUpPlan.instructions}</div>
          {followUpPlan.instructions_hi && (
            <div className="text-[11px] text-amber-200 font-hindi">{followUpPlan.instructions_hi}</div>
          )}
          <div className="text-[10px] text-teal-300 pt-1">
            <strong>Re-assess:</strong> {followUpPlan.reassessment_items.join(' • ')}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
        >
          <option value={3}>3 Days (Urgent)</option>
          <option value={7}>7 Days (1 Week)</option>
          <option value={14}>14 Days (2 Weeks)</option>
          <option value={30}>30 Days (1 Month)</option>
        </select>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Follow-up note..."
          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
        />
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => onSchedule(days, notes)}
          className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          Set
        </button>
      </div>
    </div>
  );
};


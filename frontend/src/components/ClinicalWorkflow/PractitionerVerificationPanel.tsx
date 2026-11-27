import React, { useState } from 'react';
import type { PractitionerVerificationData } from '../../types/examination';
import { Award, CheckCircle2, ShieldCheck } from 'lucide-react';

interface PractitionerVerificationPanelProps {
  defaultImpression: string;
  defaultPlan: string;
  existingVerification?: PractitionerVerificationData | null;
  onVerify: (payload: {
    clinician_name: string;
    clinician_license: string;
    diagnostic_impression: string;
    recommended_plan: string;
    approved: boolean;
  }) => Promise<void>;
  isSubmitting?: boolean;
}

export const PractitionerVerificationPanel: React.FC<PractitionerVerificationPanelProps> = ({
  defaultImpression,
  defaultPlan,
  existingVerification,
  onVerify,
  isSubmitting = false,
}) => {
  const [clinicianName, setClinicianName] = useState(
    existingVerification?.clinician_name || 'Dr. Rajesh Sharma, MS (Ortho)'
  );
  const [clinicianLicense, setClinicianLicense] = useState(
    existingVerification?.clinician_license || 'MCI-BIHAR-88421'
  );
  const [impression, setImpression] = useState(
    existingVerification?.diagnostic_impression || defaultImpression
  );
  const [plan, setPlan] = useState(existingVerification?.recommended_plan || defaultPlan);

  if (existingVerification?.verification_status === 'VERIFIED') {
    return (
      <div className="bg-emerald-950/60 border-2 border-emerald-500/80 rounded-xl p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Approved Clinical Decision (डॉक्टर द्वारा सत्यापित)
          </span>
          <span className="text-[10px] bg-emerald-900 text-emerald-200 px-2 py-0.5 rounded font-mono font-bold">
            VERIFIED ✓
          </span>
        </div>
        <div className="text-xs text-white font-bold">
          {existingVerification.clinician_name} ({existingVerification.clinician_license})
        </div>
        <div className="text-[11px] text-emerald-200">
          <strong>Impression:</strong> {existingVerification.diagnostic_impression}
        </div>
        <div className="text-[11px] text-slate-300">
          <strong>Approved Plan:</strong> {existingVerification.recommended_plan}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-950/90 border-2 border-indigo-500/60 rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
          <Award className="w-4 h-4 text-indigo-400" />
          Practitioner Verification (चिकित्सक अनुमोदन)
        </span>
        <span className="text-[10px] text-amber-300 font-mono">Pending Sign-Off</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={clinicianName}
          onChange={(e) => setClinicianName(e.target.value)}
          placeholder="Practitioner Name"
          className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
        />
        <input
          type="text"
          value={clinicianLicense}
          onChange={(e) => setClinicianLicense(e.target.value)}
          placeholder="Medical License #"
          className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
        />
      </div>

      <textarea
        rows={2}
        value={impression}
        onChange={(e) => setImpression(e.target.value)}
        placeholder="Verified diagnostic impression..."
        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white resize-none"
      />

      <textarea
        rows={2}
        value={plan}
        onChange={(e) => setPlan(e.target.value)}
        placeholder="Approved treatment & medication plan..."
        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white resize-none"
      />

      <button
        type="button"
        disabled={isSubmitting || !clinicianName.trim() || !clinicianLicense.trim()}
        onClick={() =>
          onVerify({
            clinician_name: clinicianName,
            clinician_license: clinicianLicense,
            diagnostic_impression: impression,
            recommended_plan: plan,
            approved: true,
          })
        }
        className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
      >
        <CheckCircle2 className="w-4 h-4" />
        Verify & Approve Clinical Decision →
      </button>
    </div>
  );
};


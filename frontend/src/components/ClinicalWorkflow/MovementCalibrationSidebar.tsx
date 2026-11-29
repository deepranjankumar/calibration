import React from 'react';
import type {
  Examination,
  PatientCalibration,
  TimeSeriesSample,
} from '../../types/examination';
import { Activity, Ruler, Video, Repeat, CheckCircle2 } from 'lucide-react';

interface MovementCalibrationSidebarProps {
  patientCalibration?: PatientCalibration | null;
  examination?: Examination | null;
  liveFrame?: TimeSeriesSample | null;
  liveFrameIdx?: number;
  languageMode?: 'hi' | 'en';
}

export const MovementCalibrationSidebar: React.FC<MovementCalibrationSidebarProps> = ({
  patientCalibration,
  examination,
  liveFrame,
  liveFrameIdx = 0,
  languageMode = 'hi',
}) => {
  const isHi = languageMode === 'hi';
  const measurements = examination?.measurements || [];
  const latest = measurements.length > 0 ? measurements[measurements.length - 1] : null;
  const kp = latest?.kinematic_profile;
  const bodyMovements = kp?.body_movements || [];
  const videoCalib = kp?.calibration_parameters;

  const fallbackFrame = React.useMemo(() => {
    const ts = latest?.timeseries_data;
    if (!ts || ts.length === 0) return null;
    return ts.find((f) => f.joint_coordinates || f.frame_landmarks_3d?.length) || ts[0];
  }, [latest]);
  const activeFrame = liveFrame || fallbackFrame;

  const props = patientCalibration?.body_proportions;
  const detPart = patientCalibration?.detected_body_part;

  const calibRows: Array<{ label: string; value: string; highlight?: boolean }> = [
    {
      label: isHi ? 'अनुमानित ऊंचाई (Height)' : 'Estimated Height',
      value: `${(videoCalib?.estimated_height_cm ?? props?.estimated_height_cm)?.toFixed(1) ?? '--'} cm`,
      highlight: true,
    },
    {
      label: isHi ? 'धड़ की लंबाई (Torso)' : 'Torso Height',
      value: `${(videoCalib?.torso_height_m ?? props?.torso_height_m)?.toFixed(3) ?? '--'} m`,
    },
    {
      label: isHi ? 'कंधे की चौड़ाई (Shoulder)' : 'Shoulder Width',
      value: `${(videoCalib?.shoulder_width_m ?? props?.shoulder_width_m)?.toFixed(3) ?? '--'} m`,
    },
    {
      label: isHi ? 'कूल्हे की चौड़ाई (Hip)' : 'Hip Width',
      value: `${(videoCalib?.hip_width_m ?? props?.hip_width_m)?.toFixed(3) ?? '--'} m`,
    },
    {
      label: isHi ? 'जांघ की लंबाई (Thigh)' : 'Thigh Length',
      value: `${(videoCalib?.right_thigh_length_m ?? props?.right_thigh_length_m)?.toFixed(3) ?? '--'} m`,
    },
    {
      label: isHi ? 'पिंडली की लंबाई (Shin)' : 'Shin Length',
      value: `${(videoCalib?.right_shin_length_m ?? props?.right_shin_length_m)?.toFixed(3) ?? '--'} m`,
    },
    {
      label: isHi ? 'मुद्रा (Posture)' : 'Detected Posture',
      value: videoCalib?.posture || detPart?.posture || '--',
    },
    {
      label: isHi ? '3D लैंडमार्क' : 'Mesh Landmarks',
      value: `${patientCalibration?.landmarks_3d?.length || (activeFrame?.frame_landmarks_3d?.length ?? 0)} pts`,
    },
  ];

  if (latest || videoCalib) {
    calibRows.push(
      {
        label: isHi ? 'वीडियो FPS / रेज़ॉल्यूशन' : 'Video FPS / Res',
        value: `${videoCalib?.video_fps ?? 30} fps • ${videoCalib?.video_resolution ?? '640x480'}`,
      },
      {
        label: isHi ? 'ट्रैक्ड फ्रेम' : 'Frames Tracked',
        value: `${videoCalib?.frames_tracked ?? latest?.frames_tracked ?? 0} / ${videoCalib?.frames_total ?? latest?.frames_total ?? 0}`,
      },
      {
        label: isHi ? 'ट्रैकिंग सटीकता' : 'Mean Confidence',
        value: `${Math.round((videoCalib?.mean_confidence ?? latest?.tracking_confidence_mean ?? 0) * 100)}%`,
        highlight: true,
      },
      {
        label: isHi ? 'अवरोध जांच (Occlusion)' : 'Occlusion',
        value: (videoCalib?.occlusion_detected ?? latest?.occlusion_detected)
          ? (isHi ? 'हाँ' : 'Detected')
          : (isHi ? 'नहीं (स्पष्ट)' : 'Clear'),
      }
    );
  }

  const dynLoopCount = (examination?.steps || []).filter((s) =>
    s.step_id.startsWith('DYNAMIC_FOLLOWUP_') || s.step_id.startsWith('VIDEO_FOLLOWUP_')
  ).length;

  return (
    <aside
      data-testid="movement-calibration-sidebar"
      className="exam-calib-sidebar bg-slate-950/95 border-r border-slate-800 flex flex-col overflow-y-auto p-3 space-y-3"
    >
      {/* 1. RECORDED VIDEO BODY MOVEMENTS */}
      <div className="bg-slate-900/90 border border-cyan-500/40 rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-cyan-400" />
            {isHi ? 'वीडियो बॉडी मूवमेंट्स' : 'Recorded Movements'}
          </span>
          {latest && (
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/60">
              {latest.quality_rating}
            </span>
          )}
        </div>

        {latest ? (
          <>
            <div className="grid grid-cols-2 gap-1.5 text-center font-mono">
              <div className="bg-slate-950 rounded-lg p-1.5 border border-slate-800">
                <div className="text-[9px] text-slate-400">
                  {isHi ? 'कुल ROM' : 'Active ROM'}
                </div>
                <div className="text-xs font-bold text-amber-300">
                  {(latest.range_of_motion_deg ?? 0).toFixed(1)}°
                </div>
              </div>
              <div className="bg-slate-950 rounded-lg p-1.5 border border-slate-800">
                <div className="text-[9px] text-slate-400">
                  {isHi ? 'लाइव फ्रेम' : 'Mesh Frame'}
                </div>
                <div className="text-xs font-bold text-cyan-300">
                  #{liveFrameIdx + 1} ({(activeFrame?.time_sec ?? 0).toFixed(1)}s)
                </div>
              </div>
            </div>

            {bodyMovements.length > 0 ? (
              <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
                {bodyMovements.map((mv) => {
                  const liveAngle = activeFrame?.joint_angles?.[mv.joint_id];
                  return (
                    <div
                      key={mv.joint_id}
                      className={`rounded-lg px-2 py-1.5 border text-[11px] flex flex-col gap-0.5 ${
                        mv.is_active_movement
                          ? 'bg-cyan-950/40 border-cyan-500/50 text-slate-100'
                          : 'bg-slate-950/70 border-slate-800/80 text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold truncate flex items-center gap-1">
                          {mv.is_active_movement && (
                            <Activity className="w-3 h-3 text-emerald-400 flex-shrink-0" />
                          )}
                          {isHi ? mv.label_hi : mv.label}
                        </span>
                        <span className="font-mono font-bold text-[10px] text-amber-300 flex-shrink-0">
                          ROM {mv.rom_deg.toFixed(1)}°
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
                        <span>
                          {mv.min_deg.toFixed(0)}°–{mv.max_deg.toFixed(0)}° • {mv.peak_velocity_dps.toFixed(0)}°/s
                        </span>
                        {liveAngle !== undefined && (
                          <span className="text-cyan-300 font-bold">
                            Now: {liveAngle.toFixed(1)}°
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[10px] text-slate-400">
                {isHi ? 'मुख्य जोड़ का माप रिकॉर्ड किया गया।' : 'Primary joint kinematics recorded.'}
              </div>
            )}
          </>
        ) : (
          <div className="text-[11px] text-slate-400 leading-snug bg-slate-950/70 border border-slate-800 rounded-lg p-2">
            {isHi
              ? 'रिकॉर्ड किए गए वीडियो के सभी शरीर के जोड़ों की गति यहाँ 3D मेश के साथ दिखेगी।'
              : 'All body joint movements detected in the recorded video will appear here synced with the 3D mesh.'}
          </div>
        )}

        {examination && (
          <div className="flex items-center justify-between text-[10px] text-indigo-300 bg-indigo-950/40 border border-indigo-700/40 rounded-lg px-2 py-1 font-mono">
            <span className="flex items-center gap-1">
              <Repeat className="w-3 h-3" />
              {isHi ? 'AI लूप' : 'AI Loop'}
            </span>
            <span>
              {dynLoopCount > 0
                ? `${dynLoopCount} ${isHi ? 'फॉलो-अप' : 'follow-up(s)'}`
                : isHi ? 'सक्रिय' : 'Active'}
            </span>
          </div>
        )}
      </div>

      {/* 2. ALL CALIBRATION PARAMETERS */}
      <div className="bg-slate-900/90 border border-emerald-500/40 rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5 text-emerald-400" />
            {isHi ? 'कैलिब्रेशन पैरामीटर' : 'Calibration Parameters'}
          </span>
          {(patientCalibration?.is_calibrated || videoCalib) && (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          )}
        </div>

        <div className="space-y-1">
          {calibRows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-2 bg-slate-950/80 border border-slate-800/80 rounded-lg px-2 py-1 text-[10px]"
            >
              <span className="text-slate-400 truncate">{row.label}</span>
              <span
                className={`font-mono font-bold flex-shrink-0 ${
                  row.highlight ? 'text-cyan-300' : 'text-slate-200'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      </div>
      {/* 3. VIDEO PIPELINE STAGES & PER-FRAME BINARY SILHOUETTE + JOINT COORDS */}
      {kp?.pipeline_stages && (
        <div className="bg-slate-900/90 border border-cyan-500/40 rounded-xl p-2.5 space-y-1.5 text-[10px]">
          <div className="font-bold uppercase tracking-wider text-cyan-300 border-b border-slate-800 pb-1 flex items-center justify-between">
            <span>{isHi ? 'वीडियो विश्लेषण पाइपलाइन' : 'Video Pipeline & Frame'}</span>
            {activeFrame && <span className="font-mono text-[9px] text-amber-300">F#{liveFrameIdx + 1}</span>}
          </div>
          {activeFrame?.joint_coordinates && (
            <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-1.5 font-mono text-[9px] text-slate-300 space-y-0.5">
              <div className="text-cyan-400 font-bold uppercase">
                {isHi ? 'फ्रेम संयुक्त निर्देशांक (m):' : 'Frame Joint Coordinates (m):'}
              </div>
              {Object.entries(activeFrame.joint_coordinates).slice(0, 6).map(([jn, xyz]) => (
                <div key={jn} className="flex justify-between">
                  <span className="text-slate-400">{jn}</span>
                  <span>[{xyz[0].toFixed(2)}, {xyz[1].toFixed(2)}, {xyz[2].toFixed(2)}]</span>
                </div>
              ))}
            </div>
          )}
          {kp.pipeline_stages.movement_assessment?.summary && (
            <div className="bg-slate-950 border border-emerald-500/40 rounded-lg px-2 py-1 font-mono text-emerald-300">
              {kp.pipeline_stages.movement_assessment.summary}
            </div>
          )}
          <div className="grid grid-cols-2 gap-1 font-mono">
            <div className="bg-slate-950/80 border border-slate-800 rounded px-1.5 py-1">
              <div className="text-[9px] text-slate-400">Silhouette Shape</div>
              <div className="text-slate-200 font-bold">
                A:{kp.pipeline_stages.person_segmentation?.mean_area_ratio ?? 0} • S:{kp.pipeline_stages.person_segmentation?.mean_solidity ?? 0}
              </div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded px-1.5 py-1">
              <div className="text-[9px] text-slate-400">Cam Calib / Scale</div>
              <div className="text-slate-200 font-bold">
                {kp.pipeline_stages.camera_calibration?.view_angle || 'SAGITTAL'} • {kp.pipeline_stages.camera_calibration?.tilt_deg ?? 0}°
              </div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded px-1.5 py-1">
              <div className="text-[9px] text-slate-400">Filter / Corrected</div>
              <div className="text-slate-200 font-bold">
                W={kp.pipeline_stages.temporal_processing?.smoothing_window ?? 5} • Fix:{kp.pipeline_stages.landmark_validation?.corrected_frames ?? 0}
              </div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded px-1.5 py-1">
              <div className="text-[9px] text-slate-400">Symmetry / Stabilize</div>
              <div className="text-amber-300 font-bold">
                {kp.pipeline_stages.movement_calculations?.bilateral_symmetry_pct ?? 100}% • {kp.pipeline_stages.video_preprocessing?.stabilization_shift_px ?? 0}px
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};

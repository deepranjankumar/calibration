export type ExaminationStatus = 
  | 'ACTIVE' 
  | 'COMPLETED' 
  | 'ABORTED_RED_FLAG' 
  | 'URGENT_REFERRAL';

export type StepActionType = 
  | 'QUESTION_BOOLEAN' 
  | 'QUESTION_CHOICE' 
  | 'VIDEO_MOVEMENT' 
  | 'PALPATION_SCORE';

export interface StepInputConfig {
  guidance?: string;
  choices?: Array<{
    value: string;
    label: string;
    label_hi?: string;
    zone?: string;
    mesh_pin?: { x: number; y: number; z: number };
  }>;
  min_value?: number;
  max_value?: number;
  unit?: string;
  camera_guidance?: string;
  target_joint?: string;
  plane?: string;
  target_duration_sec?: number;
  sample_clip_available?: boolean;
  normal_ranges?: Record<string, number>;
  severity_brackets?: Array<{ range: [number, number]; label: string }>;
}

export interface StepSubmissionSummary {
  id: string;
  response_boolean?: boolean | null;
  response_choice?: string | null;
  response_text?: string | null;
  response_numeric?: number | null;
  submitted_at?: string | null;
}

export interface ExaminationStep {
  id: string;
  step_id: string;
  step_index: number;
  phase: 'RED_FLAGS' | 'LOCALIZATION' | 'ACTIVE_ROM' | 'FUNCTIONAL_TEST' | 'PALPATION' | 'SYNTHESIS';
  title: string;
  operator_instruction: string;
  patient_question?: string | null;
  patient_question_hi?: string | null;
  action_type: StepActionType;
  status: 'PENDING' | 'CURRENT' | 'COMPLETED' | 'SKIPPED';
  input_config?: StepInputConfig | null;
  completed_at?: string | null;
  submission?: StepSubmissionSummary | null;
}

export interface Landmark3D {
  id: number;
  name?: string;
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface BodyProportions {
  shoulder_width_m: number;
  hip_width_m: number;
  torso_height_m: number;
  right_thigh_length_m: number;
  right_shin_length_m: number;
  estimated_height_cm: number;
}

export interface DetectedBodyPart {
  region_id: string;
  display_name: string;
  side: 'RIGHT' | 'LEFT' | 'BILATERAL';
  confidence: number;
  posture: 'SEATED' | 'STANDING';
}

export interface PatientCalibration {
  status: string;
  is_calibrated: boolean;
  landmarks_3d: Landmark3D[];
  key_joint_positions: Record<string, [number, number, number]>;
  body_proportions: BodyProportions;
  annotated_image_url?: string | null;
  photo_url?: string | null;
  calibrated_mesh_url?: string | null;
  detected_body_part?: DetectedBodyPart | null;
}

export interface BodyMovementMetric {
  joint_id: string;
  label: string;
  label_hi: string;
  min_deg: number;
  max_deg: number;
  rom_deg: number;
  peak_velocity_dps: number;
  is_active_movement: boolean;
}

export interface VideoCalibrationParameters {
  video_fps?: number;
  video_resolution?: string;
  frames_total?: number;
  frames_tracked?: number;
  mean_confidence?: number;
  occlusion_detected?: boolean;
  estimated_height_cm?: number;
  shoulder_width_m?: number;
  hip_width_m?: number;
  torso_height_m?: number;
  right_thigh_length_m?: number;
  right_shin_length_m?: number;
  posture?: string;
  detected_region?: string;
  calibration_confidence?: number;
}

export interface FrameShapeFeatures {
  area_ratio: number;
  aspect_ratio: number;
  solidity: number;
  centroid?: [number, number];
  bbox?: [number, number, number, number];
  contour?: Array<[number, number]>;
}

export interface TimeSeriesSample {
  frame_index?: number;
  time_sec: number;
  flexion_angle_deg: number;
  confidence: number;
  hip?: [number, number] | null;
  knee?: [number, number] | null;
  ankle?: [number, number] | null;
  joint_angles?: Record<string, number> | null;
  joint_coordinates?: Record<string, [number, number, number]> | null;
  shape_features?: FrameShapeFeatures | null;
  frame_landmarks_3d?: Landmark3D[] | null;
}

export interface BiomechanicalMeasurement {
  id: string;
  joint_name: string;
  movement_type: string;
  terminal_extension_deg?: number | null;
  maximum_flexion_deg?: number | null;
  range_of_motion_deg?: number | null;
  peak_angular_velocity_dps?: number | null;
  valgus_varus_deviation_deg?: number | null;
  tracking_confidence_mean: number;
  frames_total: number;
  frames_tracked: number;
  occlusion_detected: boolean;
  quality_rating: 'HIGH' | 'ACCEPTABLE' | 'POOR_OCCLUDED' | 'UNRELIABLE';
  timeseries_data?: TimeSeriesSample[] | null;
  quality_warnings?: string[] | null;
  kinematic_profile?: {
    body_movements?: BodyMovementMetric[];
    calibration_parameters?: VideoCalibrationParameters;
    pipeline_stages?: {
      video_preprocessing?: { fps?: number; resolution?: string; stabilization_shift_px?: number; clahe_enhanced_frames?: number };
      frame_extraction?: { frames_extracted?: number; duration_sec?: number };
      person_segmentation?: { silhouette_frames?: number; mean_area_ratio?: number; mean_aspect_ratio?: number; mean_solidity?: number };
      pose_estimation?: { landmarks_per_frame?: number; joints_tracked?: number };
      camera_calibration?: { scale_m_per_px?: number; view_angle?: string; tilt_deg?: number; perspective_depth_ratio?: number };
      landmark_validation?: { mean_confidence?: number; quality_rating?: string; corrected_frames?: number; occlusion_detected?: boolean };
      temporal_processing?: { smoothing_window?: number; jitter_reduction_pct?: number };
      movement_calculations?: { primary_rom_deg?: number; peak_velocity_dps?: number; bilateral_symmetry_pct?: number; symmetry_by_pair?: Record<string, number> };
      movement_assessment?: { status?: string; active_joints?: string[]; summary?: string };
    };
  } | null;
  calculated_at: string;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
  normal?: { x: number; y: number; z: number };
}

export interface PointAnalysis {
  point: Point3D;
  normal?: { x: number; y: number; z: number };
  side: 'RIGHT' | 'LEFT' | 'BILATERAL';
  aspect: string;
  region_id: string;
  display_name: string;
  anatomical_structures: {
    primary_muscle: string;
    innervation: string;
    tissue_type: string;
    functional_role: string;
  };
  cloud_ai_insights?: {
    model_used?: string;
    differential_diagnosis?: string[];
    clinical_pearl?: string;
    targeted_treatment_insight?: string;
    status?: string;
  };
  clinical_decisions: {
    red_flags: {
      condition: string;
      question_en: string;
      question_hi: string;
      alert_reason: string;
      urgency: string;
    };
    diagnostic_questions: Array<{
      id: string;
      prompt_en: string;
      prompt_hi?: string;
    }>;
    recommended_tests: Array<{
      test_id: string;
      title: string;
      instruction_en: string;
      instruction_hi?: string;
      action_type: StepActionType;
      target_joint?: string;
    }>;
    treatment_plan: {
      phase1_acute: string;
      phase2_rehab: string[] | string;
      phase3_medical: string;
      recovery_timeline?: string;
    };
    differential_diagnosis?: string[];
    clinical_pearl?: string;
  };
}

export interface PainPathAnalysis {
  pattern_id: string;
  pattern_title_en: string;
  pattern_title_hi: string;
  is_radiation_line: boolean;
  total_points: number;
  primary_region: string;
  affected_side: string;
  path_summary_en: string;
  path_summary_hi: string;
  doctor_consultation_greeting_en: string;
  doctor_consultation_greeting_hi: string;
  doctor_questions: Array<{
    id: string;
    prompt_en: string;
    prompt_hi?: string;
    choices?: Array<{ value: string; label: string }>;
  }>;
  recommended_physical_movements: Array<{
    test_id: string;
    title: string;
    instruction_en: string;
    instruction_hi?: string;
    action_type: string;
    target_joint?: string;
  }>;
  provocative_tests: Array<{
    test_id: string;
    title: string;
    instruction_en: string;
    instruction_hi?: string;
    action_type: string;
    input_config?: any;
  }>;
  differential_diagnosis: string[];
  clinical_pearl: string;
  points_detail: PointAnalysis[];
}

export interface ClinicalFinding {
  id: string;
  source_category: 'PATIENT_REPORTED' | 'CV_OBSERVATION' | 'CALCULATED_MEASUREMENT' | 'RED_FLAG_ALERT' | 'CLINICIAN_CONFIRMED';
  code: string;
  title: string;
  description: string;
  severity: 'NORMAL' | 'MILD' | 'MODERATE' | 'SEVERE' | 'CRITICAL';
  anatomical_site?: string | null;
  mesh_anchor?: { x: number; y: number; z: number } | null;
  is_provisional: boolean;
  created_at: string;
}

export interface WorkflowQualityScore {
  quality_score: number;
  quality_label: 'HIGH' | 'ACCEPTABLE' | 'POOR_OCCLUDED' | 'UNRELIABLE';
  recommendation: string;
  tracking_confidence: number;
  frame_coverage: number;
  occlusion_detected: boolean;
  quality_warnings: string[];
  passes_threshold: boolean;
}

export interface WorkflowStateData {
  current_state: string;
  state_display?: {
    state: string;
    title: string;
    description: string;
    icon: string;
    phase_number: number;
    loop_count: number;
    evidence_count: number;
  };
  loop_count: number;
  max_loops: number;
  evidence_count: number;
  validation_results?: Array<{
    decision: string;
    reason?: string;
    timestamp: string;
  }>;
  quality_scores?: WorkflowQualityScore[];
  state_history?: Array<{
    from_state: string;
    to_state: string;
    reason?: string;
    timestamp: string;
  }>;
}

export interface OperatorValidationData {
  decision: 'ACCEPT' | 'REJECT' | 'UNCERTAIN';
  reason?: string;
  action?: string;
  measurement_id?: string;
  timestamp: string;
}

export interface AssessmentDecisionData {
  decision: 'RELIABLE' | 'CONFLICTING' | 'UNSAFE';
  confidence: number;
  reason: string;
  action: 'CONTINUE' | 'MORE_QUESTIONS' | 'ESCALATE';
  next_state: string;
  conflicts?: string[];
  unsafe_flags?: string[];
  recommendation?: string;
  detailed_conflicts?: Array<{
    type: string;
    severity: string;
    description: string;
    resolution: string;
  }>;
  safety_assessment?: {
    is_safe: boolean;
    unsafe_conditions: Array<{ condition: string; description: string; urgency: string }>;
    urgency_level?: string | null;
    recommendation: string;
  };
}

export interface PractitionerVerificationData {
  verification_status: string;
  clinician_name: string;
  clinician_license: string;
  diagnostic_impression: string;
  recommended_plan: string;
  verified_findings?: string[];
  modifications?: string;
  approved?: boolean;
  verified_at: string;
  signed_at?: string;
  legal_attestation?: string;
}

export interface FollowUpPlanData {
  follow_up_type: string;
  follow_up_date: string;
  follow_up_days: number;
  instructions: string;
  instructions_hi?: string;
  reassessment_items: string[];
  diagnosis_to_track: string;
  region_to_monitor: string;
  clinician_notes?: string;
  created_at: string;
}

export interface Examination {
  id: string;
  patient_id: string;
  patient_name: string;
  patient_age?: number | null;
  patient_gender?: string | null;
  selected_region: string;
  specific_zone?: string | null;
  affected_side: 'RIGHT' | 'LEFT' | 'BILATERAL';
  patient_orientation: string;
  status: ExaminationStatus;
  protocol_name: string;
  current_step_id: string;
  current_step_index: number;
  total_steps: number;
  urgent_referral: boolean;
  urgent_referral_reason?: string | null;
  referral_urgency?: string | null;
  clinical_summary?: string | null;
  disclaimer: string;
  workflow_state?: WorkflowStateData | null;
  operator_validation?: OperatorValidationData | null;
  assessment_decision?: AssessmentDecisionData | null;
  practitioner_verification?: PractitionerVerificationData | null;
  follow_up_plan?: FollowUpPlanData | null;
  created_at: string;
  updated_at: string;
  current_step?: ExaminationStep | null;
  steps: ExaminationStep[];
  findings: ClinicalFinding[];
  measurements: BiomechanicalMeasurement[];
  patient_calibration?: PatientCalibration | null;
  selected_point?: Point3D | null;
  selected_points?: Point3D[] | null;
  point_analysis?: PointAnalysis | null;
  pain_path_analysis?: any | null;
}

export interface MedicationPrescription {
  name: string;
  form: string;
  dosage: string;
  frequency: string;
  duration: string;
  how_to_use: string;
  precautions?: string | null;
}

export interface ExercisePrescription {
  name: string;
  target_area: string;
  sets_reps: string;
  frequency: string;
  how_to_perform: string;
  hold_duration_sec?: number;
  precautions?: string | null;
}

export interface FinalPrescription {
  clinical_diagnosis: string;
  affected_body_part: string;
  severity_grade: string;
  medications: MedicationPrescription[];
  exercises: ExercisePrescription[];
  home_care_measures: string[];
  activity_modifications: string[];
  follow_up_advice: string;
  emergency_warning: string;
  prescribed_date: string;
}

export interface StructuredClinicalReport {
  examination_id: string;
  generated_at: string;
  patient_demographics: {
    patient_id: string;
    patient_name: string;
    patient_age?: number;
    patient_gender?: string;
    affected_side: string;
    selected_region: string;
    specific_zone?: string;
  };
  protocol_administered: string;
  examination_status: string;
  red_flag_evaluation: {
    red_flags_cleared: boolean;
    screened_conditions: string[];
    flagged_alerts: string[];
  };
  urgent_referral_alert?: {
    triggered: boolean;
    urgency: string;
    reason: string;
    directive: string;
  } | null;
  patient_reported_symptoms: ClinicalFinding[];
  computer_vision_observations: ClinicalFinding[];
  objective_measurements: BiomechanicalMeasurement[];
  provisional_clinical_findings: ClinicalFinding[];
  prescription?: FinalPrescription | null;
  computer_vision_quality_summary: {
    overall_status: string;
    mean_tracking_confidence: string;
    frames_analyzed: number;
    valid_tracking_frames: number;
    occlusion_detected: boolean;
    quality_warnings: string[];
  };
  regulatory_disclaimer: string;
  clinician_attestation?: {
    clinician_name: string;
    clinician_license: string;
    diagnostic_impression: string;
    recommended_plan: string;
    signed_at: string;
  } | null;
}

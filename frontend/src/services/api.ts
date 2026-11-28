import type { Examination, StructuredClinicalReport, PatientCalibration, Point3D, PointAnalysis, FinalPrescription } from '../types/examination';

const API_BASE = 'http://localhost:8000/api/v1';

function parseApiError(err: any, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  if (typeof err.detail === 'string') return err.detail;
  if (Array.isArray(err.detail)) {
    return err.detail.map((e: any) => e.msg || e.message || JSON.stringify(e)).join('; ');
  }
  if (typeof err.detail === 'object' && err.detail !== null) {
    return JSON.stringify(err.detail);
  }
  if (err.message) return err.message;
  return fallback;
}

export async function analyzeBodyPoint(
  point: { x: number; y: number; z: number },
  normal?: { x: number; y: number; z: number },
  sideHint?: string
): Promise<PointAnalysis> {
  const response = await fetch(`${API_BASE}/examinations/analyze-point`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      point,
      normal,
      side_hint: sideHint,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Failed to analyze 3D point' }));
    throw new Error(parseApiError(err, 'Failed to analyze point'));
  }
  return response.json();
}

export async function analyzePainPath(
  points: Array<{ point: { x: number; y: number; z: number }; normal?: { x: number; y: number; z: number } }>,
  pathType: 'POINT' | 'LINE' = 'POINT',
  affectedSide: string = 'RIGHT',
  patientCalibration?: PatientCalibration | null,
  signal?: AbortSignal
): Promise<any> {
  const response = await fetch(`${API_BASE}/examinations/analyze-pain-path`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      points,
      path_type: pathType,
      affected_side: affectedSide,
      patient_calibration: patientCalibration,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Failed to analyze pain path' }));
    throw new Error(parseApiError(err, 'Failed to analyze pain path'));
  }
  return response.json();
}

export async function calibratePatientMesh(
  photoFile?: File | null,
  isDemo?: boolean
): Promise<PatientCalibration> {
  const formData = new FormData();
  if (photoFile) {
    formData.append('photo', photoFile);
  }
  if (isDemo) {
    formData.append('is_demo', 'true');
  }

  const response = await fetch(`${API_BASE}/examinations/calibrate-patient-mesh`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Patient photo calibration failed' }));
    throw new Error(parseApiError(err, 'Photo calibration failed'));
  }
  return response.json();
}

export async function createExamination(data: {
  patient_id?: string;
  patient_name?: string;
  patient_age?: number;
  patient_gender?: string;
  selected_region: string;
  affected_side: string;
  patient_orientation?: string;
  patient_calibration?: PatientCalibration | null;
  selected_point?: Point3D | null;
  selected_points?: Point3D[] | null;
  point_analysis?: PointAnalysis | null;
  pain_path_analysis?: any | null;
}): Promise<Examination> {
  const response = await fetch(`${API_BASE}/examinations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Failed to create examination' }));
    throw new Error(parseApiError(err, 'Network error creating examination'));
  }
  return response.json();
}

export async function getExamination(examId: string): Promise<Examination> {
  const response = await fetch(`${API_BASE}/examinations/${examId}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch examination: ${response.statusText}`);
  }
  return response.json();
}

export async function submitStepJson(
  examId: string,
  stepId: string,
  data: {
    response_boolean?: boolean;
    response_choice?: string;
    response_text?: string;
    response_numeric?: number;
    use_synthetic_kinematic_demo?: boolean;
  }
): Promise<Examination> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/examinations/${examId}/steps/${stepId}/submit-json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  } catch (err: any) {
    throw new Error(`Cannot reach Backend Server at http://localhost:8000 (${err.message || 'Connection refused'}). Please verify backend is running.`);
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Submission failed' }));
    throw new Error(err.detail || 'Submission failed');
  }
  return response.json();
}

export async function submitStepFormData(
  examId: string,
  stepId: string,
  formData: FormData
): Promise<Examination> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/examinations/${examId}/steps/${stepId}/submit`, {
      method: 'POST',
      body: formData,
    });
  } catch (err: any) {
    throw new Error(`Cannot reach Backend Server at http://localhost:8000 (${err.message || 'Connection refused'}). Please verify backend is running.`);
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Submission failed' }));
    throw new Error(err.detail || 'Submission failed');
  }
  return response.json();
}

export async function getStructuredReport(examId: string): Promise<StructuredClinicalReport> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/report`);
  if (!response.ok) {
    throw new Error(`Failed to fetch report: ${response.statusText}`);
  }
  return response.json();
}

export async function signOffReport(
  examId: string,
  data: {
    clinician_name: string;
    clinician_license: string;
    diagnostic_impression: string;
    recommended_plan: string;
  }
): Promise<any> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/sign-off`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    throw new Error(`Failed to sign off report: ${response.statusText}`);
  }
  return response.json();
}

export async function updatePrescription(
  examId: string,
  prescription: FinalPrescription
): Promise<FinalPrescription> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/prescription`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prescription),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Failed to update prescription' }));
    throw new Error(parseApiError(err, 'Failed to update prescription'));
  }
  return response.json();
}

export async function getWorkflowState(examId: string): Promise<any> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/workflow-state`);
  if (!response.ok) {
    throw new Error(`Failed to fetch workflow state: ${response.statusText}`);
  }
  return response.json();
}

export async function validateMeasurement(
  examId: string,
  payload: {
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT' | 'UNCERTAIN';
    reason?: string;
    measurement_id?: string;
    corrections?: Record<string, any>;
  }
): Promise<{ validation: any; action_result: any; examination: Examination }> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/validate-measurement`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Validation failed' }));
    throw new Error(parseApiError(err, 'Operator validation failed'));
  }
  return response.json();
}

export async function evaluateAssessmentDecision(
  examId: string,
  payload?: { force_decision?: 'RELIABLE' | 'CONFLICTING' | 'UNSAFE'; notes?: string }
): Promise<{ assessment_decision: any; examination: Examination }> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/assessment-decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Assessment decision failed' }));
    throw new Error(parseApiError(err, 'Assessment decision failed'));
  }
  return response.json();
}

export async function verifyByPractitioner(
  examId: string,
  payload: {
    clinician_name: string;
    clinician_license: string;
    diagnostic_impression: string;
    recommended_plan: string;
    verified_findings?: string[];
    modifications?: string;
    approved?: boolean;
  }
): Promise<{ practitioner_verification: any; follow_up_plan: any; examination: Examination }> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/practitioner-verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Practitioner verification failed' }));
    throw new Error(parseApiError(err, 'Practitioner verification failed'));
  }
  return response.json();
}

export async function scheduleFollowUp(
  examId: string,
  payload: { follow_up_days?: number; notes?: string; reassessment_items?: string[] }
): Promise<{ follow_up_plan: any; examination: Examination }> {
  const response = await fetch(`${API_BASE}/examinations/${examId}/follow-up`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: 'Failed to schedule follow-up' }));
    throw new Error(parseApiError(err, 'Failed to schedule follow-up'));
  }
  return response.json();
}

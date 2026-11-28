import os
import uuid
import shutil
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Body
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session
from pathlib import Path

from app.database import get_db
from app.schemas.examination import (
    ExaminationCreate,
    ExaminationDetailResponse,
    ExaminationStepSchema,
    StepSubmissionRequest,
    StructuredClinicalReport,
    ClinicianSignOffRequest,
    PatientCalibrationResponse,
    AnalyzePointRequest,
    AnalyzePainPathRequest,
    FinalPrescription,
    OperatorValidationRequest,
    AssessmentDecisionRequest,
    PractitionerVerificationRequest,
    FollowUpRequest,
)
from app.services.engine import ExaminationWorkflowEngine
from app.services.report_generator import build_structured_report
from app.services.point_intelligence import point_analyzer
from app.protocols.knee_protocol import KNEE_EXAMINATION_PROTOCOL
from app.vision.pose_tracker import pose_analyzer
from app.config import settings

router = APIRouter(prefix="/examinations", tags=["examinations"])

def _format_exam_response(exam) -> dict:
    current_step_obj = next((s for s in exam.steps if s.step_id == exam.current_step_id), None)
    return {
        "id": exam.id,
        "patient_id": exam.patient_id,
        "patient_name": exam.patient_name,
        "patient_age": exam.patient_age,
        "patient_gender": exam.patient_gender,
        "selected_region": exam.selected_region,
        "specific_zone": exam.specific_zone,
        "affected_side": exam.affected_side,
        "patient_orientation": exam.patient_orientation,
        "patient_calibration": getattr(exam, "patient_calibration", None),
        "selected_point": getattr(exam, "selected_point", None),
        "selected_points": getattr(exam, "selected_points", None) or (exam.point_analysis.get("trajectory_points") if isinstance(getattr(exam, "point_analysis", None), dict) else None),
        "point_analysis": getattr(exam, "point_analysis", None),
        "pain_path_analysis": getattr(exam, "point_analysis", None) if isinstance(getattr(exam, "point_analysis", None), dict) and "pattern_title_en" in getattr(exam, "point_analysis", None) else None,
        "status": exam.status,
        "protocol_name": exam.protocol_name,
        "current_step_id": exam.current_step_id,
        "current_step_index": exam.current_step_index,
        "total_steps": exam.total_steps,
        "urgent_referral": exam.urgent_referral,
        "urgent_referral_reason": exam.urgent_referral_reason,
        "referral_urgency": exam.referral_urgency,
        "clinical_summary": exam.clinical_summary,
        "disclaimer": exam.disclaimer,
        "workflow_state": getattr(exam, "workflow_state", None),
        "operator_validation": getattr(exam, "operator_validation", None),
        "assessment_decision": getattr(exam, "assessment_decision", None),
        "practitioner_verification": getattr(exam, "practitioner_verification", None),
        "follow_up_plan": getattr(exam, "follow_up_plan", None),
        "created_at": exam.created_at,
        "updated_at": exam.updated_at,
        "current_step": ExaminationStepSchema.from_orm(current_step_obj) if current_step_obj else None,
        "steps": [ExaminationStepSchema.from_orm(s) for s in exam.steps],
        "findings": exam.findings,
        "measurements": exam.measurements
    }

@router.post("/calibrate-patient-mesh", response_model=PatientCalibrationResponse)
async def calibrate_patient_mesh(
    photo: Optional[UploadFile] = File(None),
    is_demo: Optional[bool] = Form(False)
):
    """
    Step 0 of Workflow: Analyzes patient photo via MediaPipe Pose 3D,
    extracts exact body dimensions, skeletal proportions, and 3D landmarks,
    and returns the calibration model to render the patient-specific 3D body mesh.
    """
    image_path = None
    annotated_filename = None
    annotated_path = None

    if photo and photo.filename:
        ext = Path(photo.filename).suffix or ".jpg"
        saved_filename = f"patient_photo_{uuid.uuid4().hex[:8]}{ext}"
        saved_path = settings.UPLOAD_DIR / saved_filename
        with open(saved_path, "wb") as buffer:
            shutil.copyfileobj(photo.file, buffer)
        image_path = str(saved_path)

        annotated_filename = f"calib_{uuid.uuid4().hex[:8]}.jpg"
        annotated_path = str(settings.STATIC_DIR / annotated_filename)

    calibration_result = pose_analyzer.calibrate_patient_from_image(
        image_path=image_path,
        output_annotated_path=annotated_path,
        is_demo=bool(is_demo)
    )

    calibrated_glb_url = None
    if calibration_result.get("is_calibrated") and calibration_result.get("landmarks_3d"):
        try:
            from app.vision.smpl_fitter import smpl_mesh_fitter
            mesh_filename = f"calib_mesh_{uuid.uuid4().hex[:8]}.glb"
            glb_out_path = str(settings.STATIC_DIR / mesh_filename)
            fit_res = smpl_mesh_fitter.fit_and_export_glb(
                landmarks=calibration_result["landmarks_3d"],
                output_glb_path=glb_out_path,
                body_proportions=calibration_result.get("body_proportions")
            )
            if fit_res and "key_joint_positions" in fit_res:
                calibrated_glb_url = f"/static/{mesh_filename}"
                calibration_result["key_joint_positions"] = fit_res["key_joint_positions"]
        except Exception as e:
            print(f"[calibrate_patient_mesh] Error fitting SMPL mesh: {e}")

    photo_url = f"/uploads/{Path(image_path).name}" if image_path else None
    annotated_url = f"/static/{annotated_filename}" if annotated_filename else None

    return {
        "status": calibration_result["status"],
        "is_calibrated": calibration_result["is_calibrated"],
        "landmarks_3d": calibration_result["landmarks_3d"],
        "key_joint_positions": calibration_result["key_joint_positions"],
        "body_proportions": calibration_result["body_proportions"],
        "annotated_image_url": annotated_url,
        "photo_url": photo_url,
        "calibrated_mesh_url": calibrated_glb_url,
        "detected_body_part": calibration_result.get("detected_body_part")
    }

@router.post("/analyze-point")
def analyze_body_point(payload: AnalyzePointRequest):
    """
    Analyzes any clicked 3D point on the patient body mesh.
    Identifies exact anatomical structures, tissues, nerves,
    and formulates targeted questions, recommended tests, and treatment plans.
    """
    return point_analyzer.analyze_point(
        point=payload.point,
        normal=payload.normal,
        side_hint=payload.side_hint
    )

@router.post("/analyze-pain-path")
def analyze_pain_path(payload: AnalyzePainPathRequest):
    """
    Analyzes multiple painful points or a continuous pain radiation line (e.g. Sciatica,
    Full Spine axial strain, Cervical radiculopathy) marked on the 3D body.
    Synthesizes conversational AI Doctor questions, real physical movement tests, and treatments.
    """
    return point_analyzer.analyze_pain_path(
        points=[p.model_dump() for p in payload.points],
        path_type=payload.path_type,
        affected_side=payload.affected_side or "RIGHT",
        patient_calibration=payload.patient_calibration
    )

@router.post("", response_model=ExaminationDetailResponse)
def create_examination(payload: ExaminationCreate, db: Session = Depends(get_db)):
    """
    Step 1 of Workflow: Initiates an AI-controlled physical examination session
    with the selected painful anatomical region, multi-point array, or pain radiation path.
    """
    engine = ExaminationWorkflowEngine(db)
    exam = engine.initialize_examination(
        patient_id=payload.patient_id or "PT-8821",
        patient_name=payload.patient_name or "Anonymous Patient",
        patient_age=payload.patient_age or 45,
        patient_gender=payload.patient_gender or "Unspecified",
        selected_region=payload.selected_region,
        affected_side=payload.affected_side,
        patient_orientation=payload.patient_orientation,
        patient_calibration=payload.patient_calibration,
        selected_point=payload.selected_point,
        selected_points=payload.selected_points,
        point_analysis=payload.point_analysis,
        pain_path_analysis=payload.pain_path_analysis
    )
    return _format_exam_response(exam)

@router.get("/purnea-formulary")
def get_regional_purnea_formulary(
    category: Optional[str] = None,
    search: Optional[str] = None
):
    """
    Returns the comprehensive regional medical formulary for Bihar / Purnea district,
    covering 55 evidence-based medications across 8 regional disease groups.
    """
    from app.services.regional_formulary import get_purnea_formulary
    return get_purnea_formulary(category=category, search=search)

@router.get("/{exam_id}", response_model=ExaminationDetailResponse)
def get_examination(exam_id: str, db: Session = Depends(get_db)):
    engine = ExaminationWorkflowEngine(db)
    exam = engine.get_examination(exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examination not found")
    return _format_exam_response(exam)

@router.post("/{exam_id}/steps/{step_id}", response_model=ExaminationDetailResponse)
@router.post("/{exam_id}/steps/{step_id}/submit", response_model=ExaminationDetailResponse)
async def submit_step(
    exam_id: str,
    step_id: str,
    response_boolean: Optional[bool] = Form(None),
    response_choice: Optional[str] = Form(None),
    response_text: Optional[str] = Form(None),
    response_numeric: Optional[float] = Form(None),
    use_synthetic_kinematic_demo: Optional[bool] = Form(False),
    video: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db)
):
    """
    Operator submits response/video for the active AI step.
    The AI analyzes the submission (running CV for movements), updates examination state,
    and returns the updated 3D mesh metrics and next step directive.
    """
    engine = ExaminationWorkflowEngine(db)
    uploaded_video_path = None

    if video and video.filename:
        # Save video to upload directory
        ext = Path(video.filename).suffix or ".mp4"
        saved_filename = f"upload_{uuid.uuid4().hex[:8]}{ext}"
        saved_path = settings.UPLOAD_DIR / saved_filename
        with open(saved_path, "wb") as buffer:
            shutil.copyfileobj(video.file, buffer)
        uploaded_video_path = str(saved_path)

    try:
        updated_exam = engine.submit_step_response(
            exam_id=exam_id,
            step_id=step_id,
            response_boolean=response_boolean,
            response_choice=response_choice,
            response_text=response_text,
            response_numeric=response_numeric,
            uploaded_video_path=uploaded_video_path,
            use_synthetic_kinematic_demo=bool(use_synthetic_kinematic_demo)
        )
        return _format_exam_response(updated_exam)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Server error processing step: {str(e)}")

@router.post("/{exam_id}/steps/{step_id}/submit-json", response_model=ExaminationDetailResponse)
def submit_step_json(
    exam_id: str,
    step_id: str,
    payload: StepSubmissionRequest,
    db: Session = Depends(get_db)
):
    """JSON variant for submitting questions without file upload."""
    engine = ExaminationWorkflowEngine(db)
    try:
        updated_exam = engine.submit_step_response(
            exam_id=exam_id,
            step_id=step_id,
            response_boolean=payload.response_boolean,
            response_choice=payload.response_choice,
            response_text=payload.response_text,
            response_numeric=payload.response_numeric,
            uploaded_video_path=None,
            use_synthetic_kinematic_demo=payload.use_synthetic_kinematic_demo or False
        )
        return _format_exam_response(updated_exam)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Server error processing step: {str(e)}")

@router.get("/{exam_id}/report", response_model=StructuredClinicalReport)
def get_structured_report(exam_id: str, db: Session = Depends(get_db)):
    """Generates the structured clinical report for clinician review."""
    engine = ExaminationWorkflowEngine(db)
    exam = engine.get_examination(exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examination not found")
    return build_structured_report(exam)

@router.post("/{exam_id}/sign-off")
def clinician_sign_off(
    exam_id: str,
    payload: ClinicianSignOffRequest,
    db: Session = Depends(get_db)
):
    """Records clinician review, diagnostic confirmation, and sign-off."""
    engine = ExaminationWorkflowEngine(db)
    exam = engine.get_examination(exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examination not found")
    
    # Add clinician-confirmed finding
    db.add(exam)
    exam.clinical_summary = (
        f"{exam.clinical_summary or ''}\n\n"
        f"[CLINICIAN SIGN-OFF] Reviewed by {payload.clinician_name} (Lic: {payload.clinician_license}). "
        f"Impression: {payload.diagnostic_impression}. Plan: {payload.recommended_plan}."
    )
    db.commit()
    return {
        "status": "SIGNED_OFF",
        "clinician": payload.clinician_name,
        "license": payload.clinician_license,
        "timestamp": exam.updated_at
    }

@router.put("/{exam_id}/prescription", response_model=FinalPrescription)
def update_examination_prescription(
    exam_id: str,
    payload: FinalPrescription,
    db: Session = Depends(get_db)
):
    """
    Saves and updates the clinician-customized prescription
    (medications with dosage/frequencies/instructions, and exercises with reps/sets).
    """
    engine = ExaminationWorkflowEngine(db)
    exam = engine.get_examination(exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examination not found")

    exam.custom_prescription = payload.model_dump(mode="json") if hasattr(payload, "model_dump") else json.loads(payload.json())
    db.commit()
    db.refresh(exam)
    return payload


# --- Clinical Workflow Pipeline Endpoints ---

@router.get("/{exam_id}/workflow-state")
def get_workflow_state(exam_id: str, db: Session = Depends(get_db)):
    """Returns current workflow state machine status, quality scores, and decision history."""
    from app.services.clinical_workflow_engine import ClinicalWorkflowManager
    engine = ExaminationWorkflowEngine(db)
    exam = engine.get_examination(exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examination not found")
    wf = ClinicalWorkflowManager.from_dict(getattr(exam, "workflow_state", None) or {})
    return {
        "examination_id": exam.id,
        "status": exam.status,
        "workflow_state": wf.to_dict(),
        "operator_validation": getattr(exam, "operator_validation", None),
        "assessment_decision": getattr(exam, "assessment_decision", None),
        "practitioner_verification": getattr(exam, "practitioner_verification", None),
        "follow_up_plan": getattr(exam, "follow_up_plan", None),
    }


@router.post("/{exam_id}/validate-measurement")
def validate_measurement_endpoint(
    exam_id: str,
    payload: OperatorValidationRequest,
    db: Session = Depends(get_db)
):
    """
    Operator Validation Endpoint (ACCEPT / REJECT / UNCERTAIN):
    - ACCEPT -> Valid Evidence -> Assessment Decision
    - REJECT -> Re-record Movement Video
    - UNCERTAIN -> Select New Movement Protocol for re-measurement
    """
    engine = ExaminationWorkflowEngine(db)
    try:
        res = engine.validate_measurement(
            exam_id=exam_id,
            decision=payload.decision,
            reason=payload.reason or "",
            corrections=payload.corrections,
            measurement_id=payload.measurement_id,
        )
        return {
            "validation": res["validation"],
            "action_result": res["action_result"],
            "examination": _format_exam_response(res["examination"]),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/{exam_id}/assessment-decision")
def assessment_decision_endpoint(
    exam_id: str,
    payload: AssessmentDecisionRequest = Body(default=AssessmentDecisionRequest()),
    db: Session = Depends(get_db)
):
    """
    Runs AI Assessment Decision evaluation:
    - RELIABLE -> Continue to Structured Report
    - CONFLICTING -> Generate Adaptive Follow-Up Questions -> New Assessment
    - UNSAFE -> Immediate Escalation
    """
    engine = ExaminationWorkflowEngine(db)
    try:
        res = engine.run_assessment_decision(
            exam_id=exam_id,
            force_decision=payload.force_decision,
            notes=payload.notes,
        )
        return {
            "assessment_decision": res["assessment_decision"],
            "examination": _format_exam_response(res["examination"]),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/{exam_id}/practitioner-verify")
def practitioner_verify_endpoint(
    exam_id: str,
    payload: PractitionerVerificationRequest,
    db: Session = Depends(get_db)
):
    """
    Practitioner Verification Endpoint:
    Records clinician review, updates attestation, transitions to Approved Clinical Decision,
    and generates the Follow-Up Assessment plan.
    """
    engine = ExaminationWorkflowEngine(db)
    try:
        res = engine.verify_by_practitioner(
            exam_id=exam_id,
            clinician_name=payload.clinician_name,
            clinician_license=payload.clinician_license,
            diagnostic_impression=payload.diagnostic_impression,
            recommended_plan=payload.recommended_plan,
            verified_findings=payload.verified_findings,
            modifications=payload.modifications,
            approved=payload.approved,
        )
        return {
            "practitioner_verification": res["practitioner_verification"],
            "follow_up_plan": res["follow_up_plan"],
            "examination": _format_exam_response(res["examination"]),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/{exam_id}/follow-up")
def follow_up_endpoint(
    exam_id: str,
    payload: FollowUpRequest = Body(default=FollowUpRequest()),
    db: Session = Depends(get_db)
):
    """Schedules or updates the Follow-Up Assessment plan for an examination."""
    engine = ExaminationWorkflowEngine(db)
    try:
        res = engine.schedule_follow_up(
            exam_id=exam_id,
            follow_up_days=payload.follow_up_days,
            notes=payload.notes,
            reassessment_items=payload.reassessment_items,
        )
        return {
            "follow_up_plan": res["follow_up_plan"],
            "examination": _format_exam_response(res["examination"]),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


class TTSSpeakRequest(BaseModel):
    text: Optional[str] = None
    text_hi: Optional[str] = None
    lang: str = "bilingual"
    voice: str = "ahana"


@router.get("/tts/info")
def get_tts_info():
    """Returns Mithi v2 Flash Indian female voice capabilities and status."""
    from app.services.tts_service import mithi_tts_service, MITHI_FEMALE_VOICES, DEFAULT_FEMALE_VOICE
    return {
        "engine": "Mithi v2 Flash (Oomni/mithi-v2-flash)",
        "available": mithi_tts_service.is_available(),
        "default_voice": DEFAULT_FEMALE_VOICE,
        "female_voices": list(MITHI_FEMALE_VOICES),
        "languages": ["hi", "en", "bilingual"],
    }


@router.post("/tts/speak")
def synthesize_tts_audio(payload: TTSSpeakRequest):
    """Synthesizes Hindi, Indian English, or Bilingual WAV audio using Mithi v2 Flash Indian female voice."""
    from app.services.tts_service import mithi_tts_service
    try:
        wav_bytes = mithi_tts_service.synthesize_wav(
            text=payload.text,
            text_hi=payload.text_hi,
            lang=payload.lang,
            voice=payload.voice,
        )
        return Response(content=wav_bytes, media_type="audio/wav")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Mithi TTS unavailable: {str(e)}")

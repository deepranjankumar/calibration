import os
import uuid
import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.models.examination import (
    Examination,
    ExaminationStepRecord,
    StepSubmission,
    BiomechanicalMeasurement,
    ClinicalFinding,
)
from app.protocols.base import ProtocolStepDef
from app.protocols.multi_region_protocols import get_protocol_for_region
from app.services.point_intelligence import point_analyzer
from app.services.clinical_workflow_engine import (
    ClinicalWorkflowManager,
    WorkflowState,
    OperatorValidationResult,
    AssessmentDecisionResult,
)
from app.services.assessment_engine import assessment_engine
from app.vision.pose_tracker import pose_analyzer
from app.config import settings

class ExaminationWorkflowEngine:
    def __init__(self, db: Session):
        self.db = db

    def initialize_examination(
        self,
        patient_id: str = "PT-8821",
        patient_name: str = "Anonymous Patient",
        patient_age: int = 45,
        patient_gender: str = "Unspecified",
        selected_region: str = "RIGHT_KNEE",
        affected_side: str = "RIGHT",
        patient_orientation: str = "SAGITTAL_RIGHT",
        patient_calibration: Optional[Dict[str, Any]] = None,
        selected_point: Optional[Dict[str, float]] = None,
        selected_points: Optional[List[Dict[str, Any]]] = None,
        point_analysis: Optional[Dict[str, Any]] = None,
        pain_path_analysis: Optional[Dict[str, Any]] = None
    ) -> Examination:
        """
        Creates new examination record and seeds protocol steps in strict sequence.
        If a radiation line or multi-point path is specified, seeds an empathetic AI Doctor protocol.
        If a single 3D point is specified, synthesizes a tailored dynamic protocol.
        """
        if pain_path_analysis:
            protocol_steps = point_analyzer.generate_protocol_steps_for_path(pain_path_analysis)
            protocol_title = f"{pain_path_analysis.get('pattern_title_en', selected_region)} AI Doctor Protocol"
            actual_region = pain_path_analysis.get("primary_region", selected_region)
            actual_side = pain_path_analysis.get("affected_side", affected_side)
            point_analysis = pain_path_analysis
            if selected_points and len(selected_points) > 0 and not selected_point:
                first_pt = selected_points[0]
                selected_point = first_pt.get("point") if "point" in first_pt else first_pt
        elif selected_points and len(selected_points) > 1:
            pain_path_analysis = point_analyzer.analyze_pain_path(selected_points, affected_side=affected_side, patient_calibration=patient_calibration)
            protocol_steps = point_analyzer.generate_protocol_steps_for_path(pain_path_analysis)
            protocol_title = f"{pain_path_analysis.get('pattern_title_en', selected_region)} AI Doctor Protocol"
            actual_region = pain_path_analysis.get("primary_region", selected_region)
            actual_side = pain_path_analysis.get("affected_side", affected_side)
            point_analysis = pain_path_analysis
            first_pt = selected_points[0]
            selected_point = first_pt.get("point") if "point" in first_pt else first_pt
        elif selected_point and not point_analysis:
            point_analysis = point_analyzer.analyze_point(selected_point, side_hint=affected_side)
            protocol_steps = point_analyzer.generate_protocol_steps_for_point(point_analysis)
            protocol_title = f"{point_analysis.get('display_name', selected_region)} AI Clinical Protocol"
            actual_region = point_analysis.get("region_id", selected_region)
            actual_side = point_analysis.get("side", affected_side)
            if actual_side == "BILATERAL":
                actual_side = affected_side
        elif point_analysis:
            protocol_steps = point_analyzer.generate_protocol_steps_for_point(point_analysis)
            protocol_title = f"{point_analysis.get('display_name', selected_region)} AI Clinical Protocol"
            actual_region = point_analysis.get("region_id", selected_region)
            actual_side = point_analysis.get("side", affected_side)
            if actual_side == "BILATERAL":
                actual_side = affected_side
        else:
            protocol_steps = get_protocol_for_region(selected_region)
            protocol_title = f"{selected_region.replace('_', ' ').title()} Clinical Examination Protocol"
            actual_region = selected_region
            actual_side = affected_side

        # Initialize clinical workflow state machine
        wf = ClinicalWorkflowManager()
        wf.transition_to(WorkflowState.INITIAL_INFO, "3D pain mapping & demographics initialized")
        wf.transition_to(WorkflowState.ADAPTIVE_QUESTIONS, f"Protocol seeded for {actual_region}")

        exam = Examination(
            patient_id=patient_id,
            patient_name=patient_name,
            patient_age=patient_age,
            patient_gender=patient_gender,
            selected_region=actual_region,
            affected_side=actual_side,
            patient_orientation=patient_orientation,
            patient_calibration=patient_calibration,
            selected_point=selected_point,
            point_analysis=point_analysis,
            status="ACTIVE",
            protocol_name=protocol_title,
            current_step_id=protocol_steps[0].step_id,
            current_step_index=1,
            total_steps=len(protocol_steps),
            urgent_referral=False,
            workflow_state=wf.to_dict()
        )
        self.db.add(exam)
        self.db.flush()

        # Seed steps for the specific joint protocol
        for idx, step_def in enumerate(protocol_steps, start=1):
            step_record = ExaminationStepRecord(
                examination_id=exam.id,
                step_id=step_def.step_id,
                step_index=idx,
                phase=step_def.phase,
                title=step_def.title,
                operator_instruction=step_def.operator_instruction,
                patient_question=step_def.patient_question,
                patient_question_hi=getattr(step_def, "patient_question_hi", None),
                action_type=step_def.action_type,
                input_config=step_def.input_config,
                status="CURRENT" if idx == 1 else "PENDING"
            )
            self.db.add(step_record)

        self.db.commit()
        self.db.refresh(exam)
        return exam

    def get_examination(self, exam_id: str) -> Optional[Examination]:
        return self.db.query(Examination).filter(Examination.id == exam_id).first()

    def submit_step_response(
        self,
        exam_id: str,
        step_id: str,
        response_boolean: Optional[bool] = None,
        response_choice: Optional[str] = None,
        response_text: Optional[str] = None,
        response_numeric: Optional[float] = None,
        uploaded_video_path: Optional[str] = None,
        use_synthetic_kinematic_demo: bool = False
    ) -> Examination:
        """
        Processes operator submission, triggers computer vision analysis when appropriate,
        updates examination findings, and advances state machine.
        """
        exam = self.get_examination(exam_id)
        if not exam:
            raise ValueError("Examination not found")

        current_step_record = (
            self.db.query(ExaminationStepRecord)
            .filter(
                ExaminationStepRecord.examination_id == exam.id,
                ExaminationStepRecord.step_id == step_id
            )
            .first()
        )
        if not current_step_record:
            raise ValueError(f"Step {step_id} not found in examination")

        # Find protocol definition
        if exam.point_analysis:
            if "pattern_title_en" in exam.point_analysis or "path_summary_en" in exam.point_analysis or "trajectory_points" in exam.point_analysis:
                active_protocol = point_analyzer.generate_protocol_steps_for_path(exam.point_analysis)
            elif "clinical_decisions" in exam.point_analysis:
                active_protocol = point_analyzer.generate_protocol_steps_for_point(exam.point_analysis)
            else:
                active_protocol = get_protocol_for_region(exam.selected_region)
        else:
            active_protocol = get_protocol_for_region(exam.selected_region)

        step_def = next((s for s in active_protocol if s.step_id == step_id), None)
        if not step_def and current_step_record:
            step_def = ProtocolStepDef(
                step_id=current_step_record.step_id,
                phase=current_step_record.phase,
                title=current_step_record.title,
                operator_instruction=current_step_record.operator_instruction or "",
                patient_question=current_step_record.patient_question or "",
                patient_question_hi=current_step_record.patient_question_hi,
                action_type=current_step_record.action_type,
                input_config=current_step_record.input_config or {},
                is_red_flag=current_step_record.phase == "RED_FLAGS" or "RED_FLAG" in current_step_record.step_id,
                abort_on_true=current_step_record.phase == "RED_FLAGS" or "RED_FLAG" in current_step_record.step_id,
                red_flag_alert_reason="Red flag symptom confirmed",
                urgency_level="EMERGENCY_IMMEDIATE"
            )

        # Create submission record
        sub = StepSubmission(
            step_id=current_step_record.id,
            examination_id=exam.id,
            response_boolean=response_boolean,
            response_choice=response_choice,
            response_text=response_text,
            response_numeric=response_numeric
        )
        self.db.add(sub)
        self.db.flush()

        # 1. SAFETY & RED FLAG CHECKS
        if step_def.is_red_flag and response_boolean is True:
            # Urgent abort condition triggered
            exam.status = "ABORTED_RED_FLAG"
            exam.urgent_referral = True
            exam.urgent_referral_reason = step_def.red_flag_alert_reason
            exam.referral_urgency = step_def.urgency_level or "EMERGENCY_IMMEDIATE"
            
            # Record critical red flag finding
            alert_finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="RED_FLAG_ALERT",
                code=f"ALERT_{step_def.step_id}",
                title=f"SAFETY STOP: {step_def.title}",
                description=step_def.red_flag_alert_reason,
                severity="CRITICAL",
                is_provisional=False
            )
            self.db.add(alert_finding)
            
            current_step_record.status = "COMPLETED"
            current_step_record.completed_at = datetime.utcnow()
            self.db.commit()
            self.db.refresh(exam)
            return exam

        # 2. LOCALIZATION STEP PROCESSING
        if (step_def.phase == "LOCALIZATION" or "LOCALIZATION" in step_def.step_id or "SYMPTOM" in step_def.step_id) and response_choice:
            choice_data = next((c for c in step_def.input_config.get("choices", []) if c.get("value") == response_choice), None)
            zone_label = choice_data["label"] if choice_data else response_choice
            mesh_pin = choice_data.get("mesh_pin") if (choice_data and "mesh_pin" in choice_data) else exam.selected_point

            exam.specific_zone = response_choice
            finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="PATIENT_REPORTED",
                code=f"DIAG_{step_def.step_id}",
                title=step_def.title,
                description=f"Patient report for {step_def.title}: {zone_label}." + (f" Note: {response_text}" if response_text else ""),
                severity="MODERATE",
                anatomical_site=response_choice,
                mesh_anchor=mesh_pin,
                is_provisional=True
            )
            self.db.add(finding)

        # 3. FUNCTIONAL / MECHANICAL SYMPTOMS PROCESSING
        if (step_def.phase == "FUNCTIONAL_TEST" or "MECHANICAL" in step_def.step_id or "TEST" in step_def.step_id) and response_choice:
            is_critical = "SEVERE" in response_choice or "TRUE_LOCKING" in response_choice
            is_moderate = "POSITIVE" in response_choice or "MILD" in response_choice or "BUCKLING" in response_choice
            severity = "CRITICAL" if is_critical else ("MODERATE" if is_moderate else "NORMAL")
            choice_data = next((c for c in step_def.input_config.get("choices", []) if c.get("value") == response_choice), None)
            label = choice_data["label"] if choice_data else response_choice.replace('_', ' ').title()
            finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="PATIENT_REPORTED",
                code=f"TEST_{step_def.step_id}",
                title=step_def.title,
                description=f"Clinical Assessment Outcome: {label}.",
                severity=severity,
                anatomical_site=exam.selected_region,
                mesh_anchor=exam.selected_point,
                is_provisional=True
            )
            self.db.add(finding)

        # 4. COMPUTER VISION VIDEO ANALYSIS
        if step_def.action_type == "VIDEO_MOVEMENT":
            video_to_analyze = uploaded_video_path
            annotated_filename = f"annotated_{uuid.uuid4().hex[:8]}.mp4"
            annotated_full_path = str(settings.STATIC_DIR / annotated_filename)

            # Generate synthetic test video if requested or if no video was uploaded
            if use_synthetic_kinematic_demo or not video_to_analyze or not os.path.exists(video_to_analyze):
                demo_video_path = str(settings.STATIC_DIR / f"demo_kinematic_{uuid.uuid4().hex[:8]}.mp4")
                pose_analyzer.generate_synthetic_kinematic_video(
                    demo_video_path,
                    side=exam.affected_side,
                    duration_sec=7,
                    movement_type=step_def.step_id
                )
                video_to_analyze = demo_video_path
                sub.video_filename = Path(demo_video_path).name

            # Run pose analyzer
            cv_results = pose_analyzer.analyze_video(
                video_path=video_to_analyze,
                side=exam.affected_side,
                movement_plane=step_def.input_config.get("plane", "SAGITTAL"),
                output_annotated_path=annotated_full_path,
                is_synthetic_demo=use_synthetic_kinematic_demo,
                movement_type=step_def.step_id
            )

            sub.annotated_video_filename = annotated_filename

            # Save Biomechanical Measurement
            region_label = exam.selected_region.replace('_', ' ').title()
            measurement = BiomechanicalMeasurement(
                examination_id=exam.id,
                submission_id=sub.id,
                joint_name=f"{exam.affected_side}_{exam.selected_region}",
                movement_type=step_def.step_id,
                terminal_extension_deg=cv_results["terminal_extension_deg"],
                maximum_flexion_deg=cv_results["maximum_flexion_deg"],
                range_of_motion_deg=cv_results["range_of_motion_deg"],
                peak_angular_velocity_dps=cv_results["peak_angular_velocity_dps"],
                tracking_confidence_mean=cv_results["tracking_confidence_mean"],
                frames_total=cv_results["frames_total"],
                frames_tracked=cv_results["frames_tracked"],
                occlusion_detected=cv_results["occlusion_detected"],
                quality_rating=cv_results["quality_rating"],
                timeseries_data=cv_results["timeseries_data"],
                quality_warnings=cv_results["quality_warnings"]
            )
            self.db.add(measurement)
            self.db.flush()

            # Formulate CV Clinical Findings
            # Calculated Measurement finding
            rom_finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="CALCULATED_MEASUREMENT",
                code="ACTIVE_ROM_METRICS",
                title=f"Active Kinematics ({exam.affected_side} {region_label})",
                description=(
                    f"Measured Terminal Position: {cv_results['terminal_extension_deg']}°. "
                    f"Maximum Flexion / Excursion: {cv_results['maximum_flexion_deg']}°. "
                    f"Total Active ROM: {cv_results['range_of_motion_deg']}° with peak velocity {cv_results['peak_angular_velocity_dps']}°/s."
                ),
                severity="MODERATE" if cv_results['terminal_extension_deg'] > 8.0 or cv_results['maximum_flexion_deg'] < 120.0 else "NORMAL",
                is_provisional=True
            )
            self.db.add(rom_finding)

            # CV Observation finding regarding tracking quality
            obs_finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="CV_OBSERVATION",
                code="CV_TRACKING_QUALITY",
                title="Computer Vision Tracking Reliability",
                description=(
                    f"Tracking Quality Rating: {cv_results['quality_rating']} "
                    f"(Mean Confidence: {cv_results['tracking_confidence_mean']*100:.0f}%, "
                    f"{cv_results['frames_tracked']}/{cv_results['frames_total']} valid frames). "
                    + (" ".join(cv_results["quality_warnings"]) if cv_results["quality_warnings"] else "No kinematic artifacts or occlusion detected.")
                ),
                severity="MILD" if cv_results["quality_rating"] != "HIGH" else "NORMAL",
                is_provisional=True
            )
            self.db.add(obs_finding)

            # Automatically insert a video-driven Follow-Up Question when real video was captured
            # or when the examination was initiated from a 3D pain point / radiation line
            followup_step_id = f"VIDEO_FOLLOWUP_{step_def.step_id}"
            already_has_followup = any(s.step_id == followup_step_id for s in exam.steps)
            should_insert_followup = (
                (uploaded_video_path is not None or exam.selected_point is not None or exam.point_analysis is not None)
                and not already_has_followup
                and "REMEASURE" not in step_def.step_id
            )
            if should_insert_followup:
                rom_val = cv_results.get("range_of_motion_deg", 0.0)
                max_val = cv_results.get("maximum_flexion_deg", 0.0)
                min_val = cv_results.get("terminal_extension_deg", 0.0)
                frames_cnt = cv_results.get("frames_tracked", 0)
                insert_idx = current_step_record.step_index + 1

                # Try live LLM dynamic post-video follow-up first, fall back to ROM-contextual question
                from app.services.dynamic_question_engine import dynamic_question_engine
                qa_hist = self._build_qa_history(exam)
                _, meas_dicts = self._serialize_evidence(exam)
                p_structs = (exam.point_analysis or {}).get("anatomical_structures") if isinstance(exam.point_analysis, dict) else None
                dyn_video_q = dynamic_question_engine.generate_next_followup_step(
                    region_name=exam.selected_region,
                    side=exam.affected_side,
                    patient_age=exam.patient_age,
                    patient_gender=exam.patient_gender,
                    qa_history=qa_hist,
                    measurements=meas_dicts,
                    anatomical_structures=p_structs,
                )

                if dyn_video_q and dyn_video_q.get("needs_more_question") and dyn_video_q.get("question_en"):
                    q_title = f"Dynamic Follow-Up (ROM: {rom_val:.1f}°): {dyn_video_q['title']}"
                    q_instr = dyn_video_q["operator_instruction"]
                    q_en = dyn_video_q["question_en"]
                    q_hi = dyn_video_q.get("question_hi") or (
                        f"पूरे वीडियो की जांच में आपका घुमाव {rom_val:.1f}° मापा गया। इस गति के दौरान क्या आपको दर्द या जकड़न महसूस हुई?"
                    )
                    q_choices = dyn_video_q.get("choices") or [
                        {"value": "PAIN_AT_PEAK_ANGLE", "label": f"Sharp pain near peak angle ({max_val:.0f}°)"},
                        {"value": "STIFFNESS_RESTRICTED_RANGE", "label": "Stiffness / tightness limiting movement"},
                        {"value": "PAIN_FREE_COMPLETED", "label": "Completed comfortably without sharp pain"},
                    ]
                else:
                    q_title = f"Follow-Up After Video Analysis (ROM: {rom_val:.1f}°)"
                    q_instr = (
                        f"Whole video analyzed ({frames_cnt} frames): Measured ROM {rom_val:.1f}° "
                        f"(Max {max_val:.1f}°, Min {min_val:.1f}°). Ask patient about sensations felt during this recorded movement."
                    )
                    q_en = (
                        f"We analyzed your recorded movement (measured Range of Motion: {rom_val:.1f}°, Max angle: {max_val:.1f}°). "
                        f"During that movement, did you feel sharp pain, catching, stiffness, or radiating tingling/numbness?"
                    )
                    q_hi = (
                        f"पूरे वीडियो की जांच में आपका घुमाव {rom_val:.1f}° (अधिकतम {max_val:.1f}°) मापा गया। "
                        f"इस गति के दौरान क्या आपको किसी खास मोड़ पर तेज दर्द, अटकन, जकड़न या झुनझुनी महसूस हुई?"
                    )
                    q_choices = [
                        {"value": "PAIN_AT_PEAK_ANGLE", "label": f"Yes: Sharp pain near peak angle ({max_val:.0f}°) (हाँ, अधिकतम मोड़ पर तेज दर्द हुआ)"},
                        {"value": "RADIATING_TINGLING_MOTION", "label": "Yes: Radiating tingling / electric shock down limb (हाँ, झुनझुनी या करंट जैसा दर्द दौड़ा)"},
                        {"value": "STIFFNESS_RESTRICTED_RANGE", "label": "Stiffness / tightness limiting movement (जकड़न के कारण पूरा नहीं मुड़ पाया)"},
                        {"value": "PAIN_FREE_COMPLETED", "label": "Completed comfortably without sharp pain (बिना तेज दर्द के आसानी से पूरा किया)"},
                    ]

                self._insert_dynamic_step(
                    exam=exam,
                    insert_idx=insert_idx,
                    step_id=followup_step_id,
                    phase="LOCALIZATION",
                    title=q_title,
                    operator_instruction=q_instr,
                    patient_question=q_en,
                    patient_question_hi=q_hi,
                    action_type="QUESTION_CHOICE",
                    input_config={"choices": q_choices},
                )

        # 5. PALPATION TENDERNESS SCORE
        if step_def.step_id == "PALPATION_TENDERNESS" and response_numeric is not None:
            score = float(response_numeric)
            severity = "CRITICAL" if score >= 8 else ("MODERATE" if score >= 4 else "MILD")
            finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="PATIENT_REPORTED",
                code="PALPATION_TENDERNESS_SCORE",
                title="Focal Joint Palpation Tenderness",
                description=f"Patient reported Numeric Rating Scale tenderness of {score:.1f}/10 at symptomatic site upon direct operator palpation.",
                severity=severity,
                is_provisional=True
            )
            self.db.add(finding)

        # Mark current step completed
        current_step_record.status = "COMPLETED"
        current_step_record.completed_at = datetime.utcnow()

        # Dynamic turn-by-turn adaptive follow-up question after patient answers a question
        # (for 3D point/path examinations, bounded to max 1 extra LLM follow-up per localization phase)
        dyn_count = sum(1 for s in exam.steps if s.step_id.startswith("DYNAMIC_FOLLOWUP_"))
        is_point_exam = exam.selected_point is not None or exam.point_analysis is not None
        if (
            is_point_exam
            and step_def.action_type in ("QUESTION_CHOICE", "QUESTION_BOOLEAN")
            and step_def.phase == "LOCALIZATION"
            and not step_def.step_id.startswith(("DYNAMIC_FOLLOWUP_", "VIDEO_FOLLOWUP_"))
            and dyn_count < 1
        ):
            from app.services.dynamic_question_engine import dynamic_question_engine
            qa_hist = self._build_qa_history(exam)
            _, meas_dicts = self._serialize_evidence(exam)
            p_structs = (exam.point_analysis or {}).get("anatomical_structures") if isinstance(exam.point_analysis, dict) else None
            dyn_next = dynamic_question_engine.generate_next_followup_step(
                region_name=exam.selected_region,
                side=exam.affected_side,
                patient_age=exam.patient_age,
                patient_gender=exam.patient_gender,
                qa_history=qa_hist,
                measurements=meas_dicts,
                anatomical_structures=p_structs,
            )
            if dyn_next and dyn_next.get("needs_more_question") and dyn_next.get("question_en"):
                act = dyn_next.get("action_type", "QUESTION_CHOICE")
                cfg = (
                    {
                        "target_joint": dyn_next.get("target_joint", "SPINE"),
                        "plane": "SAGITTAL_CORONAL",
                        "target_duration_sec": 7,
                        "sample_clip_available": True,
                    }
                    if act == "VIDEO_MOVEMENT"
                    else {"choices": dyn_next.get("choices", [])}
                )
                self._insert_dynamic_step(
                    exam=exam,
                    insert_idx=current_step_record.step_index + 1,
                    step_id=f"DYNAMIC_FOLLOWUP_{dyn_count + 1}",
                    phase="ACTIVE_ROM" if act == "VIDEO_MOVEMENT" else "LOCALIZATION",
                    title=dyn_next.get("title") or "Dynamic AI Follow-Up",
                    operator_instruction=dyn_next.get("operator_instruction") or "Ask patient and record response.",
                    patient_question=dyn_next["question_en"],
                    patient_question_hi=dyn_next.get("question_hi"),
                    action_type=act,
                    input_config=cfg,
                )

        # Update ClinicalWorkflowManager state machine
        wf = ClinicalWorkflowManager.from_dict(getattr(exam, "workflow_state", None) or {})
        if step_def.action_type == "VIDEO_MOVEMENT":
            for target_state, reason in [
                (WorkflowState.MOVEMENT_PROTOCOL_SELECTION, "Movement protocol active"),
                (WorkflowState.VIDEO_CAPTURE, "Video received"),
                (WorkflowState.CV_ANALYSIS, "MediaPipe analysis started"),
                (WorkflowState.POSE_TRACKING, "3D landmarks extracted"),
                (WorkflowState.MOVEMENT_ANALYSIS, "Biomechanical metrics calculated"),
                (WorkflowState.QUALITY_CONTROL, "Quality control evaluated"),
                (WorkflowState.OPERATOR_VALIDATION, "Ready for operator validation"),
            ]:
                if wf.current_state != target_state:
                    prev_state = wf.current_state.value
                    wf.current_state = target_state
                    wf.state_history.append({
                        "from_state": prev_state,
                        "to_state": target_state.value,
                        "reason": reason,
                        "timestamp": datetime.utcnow().isoformat(),
                        "loop_count": wf.loop_count,
                    })
            if exam.measurements:
                latest_m = exam.measurements[-1]
                wf.evaluate_quality({
                    "tracking_confidence_mean": latest_m.tracking_confidence_mean,
                    "frames_total": latest_m.frames_total,
                    "frames_tracked": latest_m.frames_tracked,
                    "occlusion_detected": latest_m.occlusion_detected,
                    "quality_rating": latest_m.quality_rating,
                    "quality_warnings": latest_m.quality_warnings,
                })
        else:
            wf.add_evidence({
                "step_id": step_def.step_id,
                "phase": step_def.phase,
                "response_choice": response_choice,
                "response_boolean": response_boolean,
                "response_numeric": response_numeric,
            })
            if wf.current_state in [WorkflowState.PAIN_MAPPING, WorkflowState.INITIAL_INFO, WorkflowState.ADAPTIVE_QUESTIONS]:
                wf.transition_to(WorkflowState.OPERATOR_RECORDING, f"Recorded {step_def.step_id}")
                wf.transition_to(WorkflowState.INFO_VALIDATION, "Validated step submission")

        # Advance state machine to next step (supports dynamically appended steps)
        next_step_index = current_step_record.step_index + 1
        next_step_record = (
            self.db.query(ExaminationStepRecord)
            .filter(
                ExaminationStepRecord.examination_id == exam.id,
                ExaminationStepRecord.step_index == next_step_index
            )
            .first()
        )
        if next_step_record:
            exam.current_step_id = next_step_record.step_id
            exam.current_step_index = next_step_index
            next_step_record.status = "CURRENT"
            if next_step_record.action_type == "VIDEO_MOVEMENT" and wf.current_state == WorkflowState.INFO_VALIDATION:
                wf.transition_to(WorkflowState.MOVEMENT_PROTOCOL_SELECTION, f"Next movement: {next_step_record.step_id}")
                wf.transition_to(WorkflowState.VIDEO_CAPTURE, "Awaiting video capture")
            elif next_step_record.action_type != "VIDEO_MOVEMENT" and wf.current_state == WorkflowState.INFO_VALIDATION:
                wf.transition_to(WorkflowState.ADAPTIVE_QUESTIONS, f"Next question: {next_step_record.step_id}")
        else:
            # Examination steps completed -> evaluate assessment decision
            exam.status = "COMPLETED"
            self._compile_synthesis(exam)
            findings_dicts, meas_dicts = self._serialize_evidence(exam)
            decision_res = wf.evaluate_assessment_decision(findings_dicts, meas_dicts)
            exam.assessment_decision = decision_res
            wf.current_state = (
                WorkflowState.STRUCTURED_REPORT
                if decision_res["decision"] == AssessmentDecisionResult.RELIABLE.value
                else WorkflowState(decision_res.get("next_state", WorkflowState.STRUCTURED_REPORT.value))
            )

        exam.workflow_state = wf.to_dict()
        self.db.commit()
        self.db.refresh(exam)
        return exam

    def _build_qa_history(self, exam: Examination) -> List[Dict[str, Any]]:
        """Builds structured Q&A history from completed steps and submissions."""
        history: List[Dict[str, Any]] = []
        for s in exam.steps:
            if s.submission or s.status == "COMPLETED":
                sub = s.submission
                ans = None
                txt = None
                if sub:
                    txt = sub.response_text
                    if sub.response_choice:
                        ans = sub.response_choice
                    elif sub.response_boolean is not None:
                        ans = "YES" if sub.response_boolean else "NO"
                    elif sub.response_numeric is not None:
                        ans = f"{sub.response_numeric}/10"
                history.append({
                    "step_id": s.step_id,
                    "title": s.title,
                    "question_en": s.patient_question or s.operator_instruction,
                    "answer_summary": ans or "Completed",
                    "response_text": txt,
                })
        return history

    def _insert_dynamic_step(
        self,
        exam: Examination,
        insert_idx: int,
        step_id: str,
        phase: str,
        title: str,
        operator_instruction: str,
        patient_question: str,
        patient_question_hi: Optional[str],
        action_type: str,
        input_config: Dict[str, Any],
    ):
        """Inserts a dynamic step at insert_idx and shifts subsequent steps cleanly."""
        later_steps = (
            self.db.query(ExaminationStepRecord)
            .filter(
                ExaminationStepRecord.examination_id == exam.id,
                ExaminationStepRecord.step_index >= insert_idx,
            )
            .order_by(ExaminationStepRecord.step_index.desc())
            .all()
        )
        for ls in later_steps:
            ls.step_index = ls.step_index + 1

        new_rec = ExaminationStepRecord(
            examination_id=exam.id,
            step_id=step_id,
            step_index=insert_idx,
            phase=phase,
            title=title,
            operator_instruction=operator_instruction,
            patient_question=patient_question,
            patient_question_hi=patient_question_hi,
            action_type=action_type,
            input_config=input_config,
            status="PENDING",
        )
        self.db.add(new_rec)
        exam.total_steps = (exam.total_steps or len(exam.steps)) + 1
        self.db.flush()

    def _serialize_evidence(self, exam: Examination):
        """Helper to serialize findings and measurements for assessment evaluation."""
        findings_dicts = [
            {
                "id": f.id,
                "source_category": f.source_category,
                "title": f.title,
                "description": f.description,
                "severity": f.severity,
            }
            for f in (exam.findings or [])
        ]
        meas_dicts = [
            {
                "id": m.id,
                "joint_name": m.joint_name,
                "movement_type": m.movement_type,
                "range_of_motion_deg": m.range_of_motion_deg,
                "tracking_confidence_mean": m.tracking_confidence_mean,
                "quality_rating": m.quality_rating,
            }
            for m in (exam.measurements or [])
        ]
        return findings_dicts, meas_dicts

    def validate_measurement(
        self,
        exam_id: str,
        decision: str,
        reason: str = "",
        corrections: Optional[Dict[str, Any]] = None,
        measurement_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Operator Validation branching:
        - ACCEPT -> Valid Evidence -> proceed toward Assessment Decision
        - REJECT -> Correct / Re-record -> re-activate latest VIDEO_MOVEMENT step
        - UNCERTAIN -> New Measurement -> select & append alternative protocol movement
        """
        exam = self.get_examination(exam_id)
        if not exam:
            raise ValueError("Examination not found")

        decision_upper = decision.upper()
        if decision_upper not in ("ACCEPT", "REJECT", "UNCERTAIN"):
            raise ValueError(f"Invalid operator validation decision: {decision}")

        wf = ClinicalWorkflowManager.from_dict(getattr(exam, "workflow_state", None) or {})
        wf.current_state = WorkflowState.OPERATOR_VALIDATION
        action_res = wf.process_operator_validation(decision_upper, reason or "", corrections)

        validation_record = {
            "decision": decision_upper,
            "reason": reason,
            "corrections": corrections,
            "measurement_id": measurement_id,
            "action": action_res["action"],
            "timestamp": datetime.utcnow().isoformat(),
        }
        exam.operator_validation = validation_record

        if decision_upper == "ACCEPT":
            # Mark measurement evidence as operator-validated and run assessment check
            finding = ClinicalFinding(
                examination_id=exam.id,
                source_category="CV_OBSERVATION",
                code="OPERATOR_VALIDATED_EVIDENCE",
                title="Operator Validated Kinematic Evidence",
                description=f"Operator accepted objective movement measurement as valid evidence. {reason}".strip(),
                severity="NORMAL",
                is_provisional=False,
            )
            self.db.add(finding)
            self.db.flush()

            findings_dicts, meas_dicts = self._serialize_evidence(exam)
            decision_res = wf.evaluate_assessment_decision(findings_dicts, meas_dicts)
            exam.assessment_decision = decision_res

        elif decision_upper == "REJECT":
            # Re-open the most recent VIDEO_MOVEMENT step so operator can re-record
            video_step = (
                self.db.query(ExaminationStepRecord)
                .filter(
                    ExaminationStepRecord.examination_id == exam.id,
                    ExaminationStepRecord.action_type == "VIDEO_MOVEMENT",
                )
                .order_by(ExaminationStepRecord.step_index.desc())
                .first()
            )
            if video_step:
                # Clear previous submission on that step so re-recording works cleanly
                old_sub = (
                    self.db.query(StepSubmission)
                    .filter(StepSubmission.step_id == video_step.id)
                    .first()
                )
                if old_sub:
                    self.db.delete(old_sub)
                for s in exam.steps:
                    if s.status == "CURRENT":
                        s.status = "PENDING"
                video_step.status = "CURRENT"
                video_step.completed_at = None
                exam.status = "ACTIVE"
                exam.current_step_id = video_step.step_id
                exam.current_step_index = video_step.step_index

        elif decision_upper == "UNCERTAIN" and action_res["action"] == "NEW_MEASUREMENT":
            # Append a new movement protocol step for re-measurement
            protocols = wf.select_movement_protocol(exam.selected_region, exam.point_analysis)
            existing_ids = {s.step_id for s in exam.steps}
            chosen = next((p for p in protocols if p["protocol_id"] not in existing_ids), protocols[0])
            new_idx = len(exam.steps) + 1
            new_step_id = f"{chosen['protocol_id']}_REMEASURE_{wf.loop_count}"
            for s in exam.steps:
                if s.status == "CURRENT":
                    s.status = "COMPLETED"
            new_step = ExaminationStepRecord(
                examination_id=exam.id,
                step_id=new_step_id,
                step_index=new_idx,
                phase="ACTIVE_ROM",
                title=f"Re-Measurement: {chosen['title']}",
                operator_instruction=f"Previous measurement marked uncertain ({reason or 'low certainty'}). Perform {chosen['title']} with clear side/frontal camera view.",
                patient_question=f"Please perform {chosen['title']} clearly in front of the camera for verification.",
                patient_question_hi="कृपया सही जांच के लिए कैमरे के सामने यह शारीरिक गतिविधि दोबारा धीरे-धीरे करें।",
                action_type="VIDEO_MOVEMENT",
                input_config={
                    "target_joint": chosen.get("target_joint", "KNEE"),
                    "plane": chosen.get("plane", "SAGITTAL"),
                    "target_duration_sec": 7,
                    "sample_clip_available": True,
                },
                status="CURRENT",
            )
            self.db.add(new_step)
            exam.status = "ACTIVE"
            exam.total_steps = new_idx
            exam.current_step_id = new_step_id
            exam.current_step_index = new_idx

        exam.workflow_state = wf.to_dict()
        self.db.commit()
        self.db.refresh(exam)
        return {
            "validation": validation_record,
            "action_result": action_res,
            "examination": exam,
        }

    def run_assessment_decision(
        self,
        exam_id: str,
        force_decision: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Evaluates all collected evidence and executes Assessment Decision branching:
        - RELIABLE -> Continue to Structured Report
        - CONFLICTING -> Generate Adaptive Follow-up Questions -> New Assessment loop
        - UNSAFE -> Escalate immediately
        """
        exam = self.get_examination(exam_id)
        if not exam:
            raise ValueError("Examination not found")

        wf = ClinicalWorkflowManager.from_dict(getattr(exam, "workflow_state", None) or {})
        findings_dicts, meas_dicts = self._serialize_evidence(exam)

        agg = assessment_engine.aggregate_evidence(
            findings_dicts, meas_dicts, exam.point_analysis
        )
        conflicts = assessment_engine.detect_conflicts(findings_dicts, meas_dicts)
        safety = assessment_engine.assess_safety(findings_dicts, exam.patient_age)

        if force_decision and force_decision.upper() in ("RELIABLE", "CONFLICTING", "UNSAFE"):
            decision_val = force_decision.upper()
            decision_res = {
                "decision": decision_val,
                "confidence": 0.9 if decision_val == "RELIABLE" else 0.5,
                "reason": notes or f"Clinician/Operator directed assessment: {decision_val}",
                "action": {"RELIABLE": "CONTINUE", "CONFLICTING": "MORE_QUESTIONS", "UNSAFE": "ESCALATE"}[decision_val],
                "next_state": {
                    "RELIABLE": WorkflowState.STRUCTURED_REPORT.value,
                    "CONFLICTING": WorkflowState.ADAPTIVE_QUESTIONS.value,
                    "UNSAFE": WorkflowState.ESCALATED.value,
                }[decision_val],
                "conflicts": [c["description"] for c in conflicts],
            }
        else:
            decision_res = wf.evaluate_assessment_decision(findings_dicts, meas_dicts)

        decision_res["evidence_summary"] = agg
        decision_res["detailed_conflicts"] = conflicts
        decision_res["safety_assessment"] = safety
        if notes:
            decision_res["notes"] = notes

        exam.assessment_decision = decision_res

        if decision_res["decision"] == AssessmentDecisionResult.UNSAFE.value:
            exam.status = "URGENT_REFERRAL"
            exam.urgent_referral = True
            exam.urgent_referral_reason = decision_res["reason"]
            exam.referral_urgency = safety.get("urgency_level") or "EMERGENCY_IMMEDIATE"
            wf.current_state = WorkflowState.ESCALATED
        elif decision_res["decision"] == AssessmentDecisionResult.CONFLICTING.value:
            # Generate adaptive questions to resolve conflicts
            existing_responses = [
                {
                    "step_id": s.step_id,
                    "response_choice": s.submission.response_choice if s.submission else None,
                    "response_text": s.submission.response_text if s.submission else None,
                }
                for s in exam.steps
            ]
            adaptive_qs = wf.generate_adaptive_questions(
                exam.point_analysis or {}, existing_responses, exam.selected_region
            )
            existing_step_ids = {s.step_id for s in exam.steps}
            unanswered = [q for q in adaptive_qs if q["step_id"] not in existing_step_ids]
            if not unanswered:
                unanswered = [{
                    "step_id": f"ADAPTIVE_CLARIFICATION_{wf.loop_count}",
                    "phase": "LOCALIZATION",
                    "title": "Clarification: Resolving Conflicting Findings",
                    "action_type": "QUESTION_CHOICE",
                    "patient_question": "To clarify conflicting test results, which best describes your current pain intensity during movement?",
                    "patient_question_hi": "जांच के नतीजों को पक्का करने के लिए बताएं: हिलने-डुलने पर अभी दर्द कैसा महसूस हो रहा है?",
                    "operator_instruction": "Resolve clinical discrepancy between patient report and objective movement metrics.",
                    "input_config": {
                        "choices": [
                            {"value": "PAIN_MILD_MOVEMENT", "label": "Mild discomfort, movement is mostly possible"},
                            {"value": "PAIN_MODERATE_GUARDING", "label": "Moderate pain with protective guarding"},
                            {"value": "PAIN_SEVERE_UNABLE", "label": "Severe pain, unable to complete movement"},
                        ]
                    },
                }]
            q_def = unanswered[0]
            new_idx = len(exam.steps) + 1
            for s in exam.steps:
                if s.status == "CURRENT":
                    s.status = "COMPLETED"
            new_step = ExaminationStepRecord(
                examination_id=exam.id,
                step_id=q_def["step_id"],
                step_index=new_idx,
                phase=q_def.get("phase", "LOCALIZATION"),
                title=q_def["title"],
                operator_instruction=q_def["operator_instruction"],
                patient_question=q_def.get("patient_question"),
                patient_question_hi=q_def.get("patient_question_hi"),
                action_type=q_def["action_type"],
                input_config=q_def.get("input_config") or {},
                status="CURRENT",
            )
            self.db.add(new_step)
            exam.status = "ACTIVE"
            exam.total_steps = new_idx
            exam.current_step_id = q_def["step_id"]
            exam.current_step_index = new_idx
            wf.current_state = WorkflowState.ADAPTIVE_QUESTIONS
        else:
            # RELIABLE -> advance to STRUCTURED_REPORT
            wf.current_state = WorkflowState.STRUCTURED_REPORT
            if exam.status == "ACTIVE":
                exam.status = "COMPLETED"
            self._compile_synthesis(exam)

        exam.workflow_state = wf.to_dict()
        self.db.commit()
        self.db.refresh(exam)
        return {
            "assessment_decision": decision_res,
            "examination": exam,
        }

    def verify_by_practitioner(
        self,
        exam_id: str,
        clinician_name: str,
        clinician_license: str,
        diagnostic_impression: str,
        recommended_plan: str,
        verified_findings: Optional[List[str]] = None,
        modifications: Optional[str] = None,
        approved: bool = True,
    ) -> Dict[str, Any]:
        """
        Practitioner Verification -> Approved Clinical Decision -> Auto-generate Follow-Up Plan.
        """
        exam = self.get_examination(exam_id)
        if not exam:
            raise ValueError("Examination not found")

        verification = assessment_engine.create_practitioner_verification_record(
            clinician_name=clinician_name,
            clinician_license=clinician_license,
            diagnostic_impression=diagnostic_impression,
            recommended_plan=recommended_plan,
            verified_findings=verified_findings,
            modifications=modifications,
        )
        verification["approved"] = approved
        verification["signed_at"] = verification["verified_at"]
        exam.practitioner_verification = verification

        # Persist clinician-confirmed finding
        confirmed_finding = ClinicalFinding(
            examination_id=exam.id,
            source_category="CLINICIAN_CONFIRMED",
            code="PRACTITIONER_VERIFIED_IMPRESSION",
            title=f"Practitioner Verified: {clinician_name}",
            description=f"Impression: {diagnostic_impression}. Plan: {recommended_plan}.",
            severity="MODERATE",
            anatomical_site=exam.selected_region,
            is_provisional=False,
        )
        self.db.add(confirmed_finding)

        # Update summary
        exam.clinical_summary = (
            f"{exam.clinical_summary or ''}\n\n"
            f"[PRACTITIONER VERIFIED] {clinician_name} (Lic: {clinician_license}). "
            f"Impression: {diagnostic_impression}. Plan: {recommended_plan}."
        ).strip()

        # Auto-generate Follow-Up Assessment Plan
        _, meas_dicts = self._serialize_evidence(exam)
        severity = "SEVERE" if exam.urgent_referral else "MODERATE"
        if not exam.follow_up_plan:
            exam.follow_up_plan = assessment_engine.generate_follow_up_plan(
                diagnosis=diagnostic_impression,
                severity=severity,
                region=exam.selected_region,
                measurements=meas_dicts,
            )

        wf = ClinicalWorkflowManager.from_dict(getattr(exam, "workflow_state", None) or {})
        wf.current_state = WorkflowState.APPROVED_DECISION if approved else WorkflowState.PRACTITIONER_VERIFICATION
        wf.state_history.append({
            "from_state": WorkflowState.PRACTITIONER_VERIFICATION.value,
            "to_state": wf.current_state.value,
            "reason": f"Verified by {clinician_name} ({clinician_license})",
            "timestamp": datetime.utcnow().isoformat(),
            "loop_count": wf.loop_count,
        })
        exam.workflow_state = wf.to_dict()
        if exam.status == "ACTIVE":
            exam.status = "COMPLETED"

        self.db.commit()
        self.db.refresh(exam)
        return {
            "practitioner_verification": verification,
            "follow_up_plan": exam.follow_up_plan,
            "examination": exam,
        }

    def schedule_follow_up(
        self,
        exam_id: str,
        follow_up_days: Optional[int] = None,
        notes: Optional[str] = None,
        reassessment_items: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Configures or updates the Follow-Up Assessment schedule and transitions workflow."""
        exam = self.get_examination(exam_id)
        if not exam:
            raise ValueError("Examination not found")

        _, meas_dicts = self._serialize_evidence(exam)
        verif = exam.practitioner_verification or {}
        diagnosis = verif.get("diagnostic_impression") or exam.selected_region.replace("_", " ").title()
        severity = "SEVERE" if exam.urgent_referral else "MODERATE"

        plan = assessment_engine.generate_follow_up_plan(
            diagnosis=diagnosis,
            severity=severity,
            region=exam.selected_region,
            measurements=meas_dicts,
        )
        if follow_up_days is not None and follow_up_days > 0:
            from datetime import timedelta
            plan["follow_up_days"] = follow_up_days
            plan["follow_up_date"] = (datetime.utcnow() + timedelta(days=follow_up_days)).isoformat()
            plan["instructions_hi"] = assessment_engine._translate_follow_up_instructions(follow_up_days, severity)
        if notes:
            plan["clinician_notes"] = notes
        if reassessment_items:
            plan["reassessment_items"] = reassessment_items

        exam.follow_up_plan = plan
        wf = ClinicalWorkflowManager.from_dict(getattr(exam, "workflow_state", None) or {})
        wf.current_state = WorkflowState.FOLLOW_UP
        wf.state_history.append({
            "from_state": WorkflowState.APPROVED_DECISION.value,
            "to_state": WorkflowState.FOLLOW_UP.value,
            "reason": f"Follow-up scheduled in {plan['follow_up_days']} days",
            "timestamp": datetime.utcnow().isoformat(),
            "loop_count": wf.loop_count,
        })
        exam.workflow_state = wf.to_dict()

        self.db.commit()
        self.db.refresh(exam)
        return {
            "follow_up_plan": plan,
            "examination": exam,
        }

    def _compile_synthesis(self, exam: Examination):
        """Synthesizes all collected clinical findings into an integrated clinical summary."""
        findings = self.db.query(ClinicalFinding).filter(ClinicalFinding.examination_id == exam.id).all()
        measurements = self.db.query(BiomechanicalMeasurement).filter(BiomechanicalMeasurement.examination_id == exam.id).all()
        
        if exam.point_analysis:
            p_data = exam.point_analysis
            disp = p_data.get('pattern_title_en') or p_data.get('display_name', exam.selected_region.replace('_', ' '))
            structs = p_data.get('anatomical_structures', {})
            rx = p_data.get('clinical_decisions', {}).get('treatment_plan', {})

            lines = [
                f"Comprehensive Physical Examination for {exam.patient_name} targeted to {disp} completed under {exam.protocol_name}.",
            ]
            if p_data.get('path_summary_en'):
                lines.append(f"Pain Pattern: {p_data.get('path_summary_en')}")
            elif structs:
                lines.append(f"Identified anatomical structure: {structs.get('primary_muscle', 'Target tissue')} (Innervation: {structs.get('innervation', 'N/A')}; Tissue: {structs.get('tissue_type', 'Musculoskeletal')}).")

            lines.append("All red-flag emergency screening questions were answered.")

            if exam.selected_point:
                lines.append(f"Pinpointed Coordinates on 3D Body Mesh: [X: {exam.selected_point.get('x', 0):.2f}, Y: {exam.selected_point.get('y', 0):.2f}, Z: {exam.selected_point.get('z', 0):.2f}].")
            
            if measurements:
                m = measurements[0]
                lines.append(
                    f"Objective Kinematic Motion Tracking: Terminal Position {m.terminal_extension_deg}°, "
                    f"Maximum Flexion/Excursion {m.maximum_flexion_deg}°, Total ROM {m.range_of_motion_deg}° "
                    f"(Tracking Quality: {m.quality_rating}, Mean Confidence: {m.tracking_confidence_mean*100:.0f}%)."
                )

            if rx:
                if rx.get("phase1_acute"):
                    lines.append(f"Recommended Immediate Care (Phase 1): {rx.get('phase1_acute')}")
                if rx.get("phase2_rehab"):
                    rehab_text = " • ".join(rx["phase2_rehab"]) if isinstance(rx["phase2_rehab"], list) else rx["phase2_rehab"]
                    lines.append(f"Prescribed Rehabilitation Exercises (Phase 2): {rehab_text}")
                if rx.get("phase3_medical"):
                    lines.append(f"Diagnostic & Medical Escalation: {rx.get('phase3_medical')}")
                if rx.get("recovery_timeline"):
                    lines.append(f"Estimated Recovery Window: {rx.get('recovery_timeline')}")

            exam.clinical_summary = " ".join(lines)
        else:
            region_label = exam.selected_region.replace('_', ' ').title()
            lines = [
                f"Physical Examination for {exam.patient_name} ({exam.affected_side} {region_label}) completed under {exam.protocol_name}.",
                "All red-flag trauma and systemic infectious screening tests were negative.",
            ]
            
            if exam.specific_zone:
                lines.append(f"Primary focal pain localization: {exam.specific_zone.replace('_', ' ')}.")
                
            if measurements:
                m = measurements[0]
                lines.append(
                    f"Active Range of Motion: Terminal Extension {m.terminal_extension_deg}°, "
                    f"Maximum Flexion {m.maximum_flexion_deg}°, Total ROM {m.range_of_motion_deg}° "
                    f"(Tracking Quality: {m.quality_rating}, Mean Conf: {m.tracking_confidence_mean*100:.0f}%)."
                )

            exam.clinical_summary = " ".join(lines)

        # Automatically formulate & persist the AI-generated prescription
        try:
            from app.services.report_generator import build_prescription_for_exam
            ai_rx = build_prescription_for_exam(exam)
            exam.custom_prescription = ai_rx.model_dump(mode="json") if hasattr(ai_rx, "model_dump") else json.loads(ai_rx.json())
        except Exception as rx_err:
            logger.warning(f"Could not auto-persist synthesis prescription: {rx_err}")

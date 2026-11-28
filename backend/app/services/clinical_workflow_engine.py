"""
Clinical Workflow State Machine Engine
Implements the full hospital-grade clinical examination pipeline:

PATIENT → 3D PAIN MAPPING → INITIAL INFORMATION → ADAPTIVE QUESTION ENGINE →
OPERATOR RECORDS ANSWERS → INFORMATION VALIDATION → MOVEMENT PROTOCOL SELECTION →
VIDEO CAPTURE → COMPUTER VISION → 3D BODY/POSE TRACKING → MOVEMENT ANALYSIS →
QUALITY CONTROL → OPERATOR VALIDATION (Accept/Reject/Uncertain) →
ASSESSMENT DECISION (Reliable/Conflicting/Unsafe) → STRUCTURED REPORT →
PRACTITIONER VERIFICATION → APPROVED CLINICAL DECISION → FOLLOW-UP ASSESSMENT
"""

import logging
from enum import Enum
from typing import Optional, Dict, Any, List
from datetime import datetime

logger = logging.getLogger(__name__)


class WorkflowState(str, Enum):
    """All states in the clinical workflow pipeline."""
    PAIN_MAPPING = "PAIN_MAPPING"
    INITIAL_INFO = "INITIAL_INFO"
    ADAPTIVE_QUESTIONS = "ADAPTIVE_QUESTIONS"
    OPERATOR_RECORDING = "OPERATOR_RECORDING"
    INFO_VALIDATION = "INFO_VALIDATION"
    MOVEMENT_PROTOCOL_SELECTION = "MOVEMENT_PROTOCOL_SELECTION"
    VIDEO_CAPTURE = "VIDEO_CAPTURE"
    CV_ANALYSIS = "CV_ANALYSIS"
    POSE_TRACKING = "POSE_TRACKING"
    MOVEMENT_ANALYSIS = "MOVEMENT_ANALYSIS"
    QUALITY_CONTROL = "QUALITY_CONTROL"
    OPERATOR_VALIDATION = "OPERATOR_VALIDATION"
    ASSESSMENT_DECISION = "ASSESSMENT_DECISION"
    STRUCTURED_REPORT = "STRUCTURED_REPORT"
    PRACTITIONER_VERIFICATION = "PRACTITIONER_VERIFICATION"
    APPROVED_DECISION = "APPROVED_DECISION"
    FOLLOW_UP = "FOLLOW_UP"
    COMPLETED = "COMPLETED"
    ESCALATED = "ESCALATED"


class OperatorValidationResult(str, Enum):
    ACCEPT = "ACCEPT"
    CORRECT = "CORRECT"
    REJECT = "REJECT"
    UNCERTAIN = "UNCERTAIN"


class AssessmentDecisionResult(str, Enum):
    RELIABLE = "RELIABLE"
    CONFLICTING = "CONFLICTING"
    UNSAFE = "UNSAFE"


class QualityRating(str, Enum):
    HIGH = "HIGH"
    ACCEPTABLE = "ACCEPTABLE"
    POOR_OCCLUDED = "POOR_OCCLUDED"
    UNRELIABLE = "UNRELIABLE"


class ClinicalWorkflowManager:
    """
    Manages the clinical workflow state machine for an examination.
    Tracks the current state, validates transitions, and provides
    decision support at each branching point.
    """

    # Valid state transitions
    TRANSITIONS = {
        WorkflowState.PAIN_MAPPING: [WorkflowState.INITIAL_INFO],
        WorkflowState.INITIAL_INFO: [WorkflowState.ADAPTIVE_QUESTIONS],
        WorkflowState.ADAPTIVE_QUESTIONS: [WorkflowState.OPERATOR_RECORDING],
        WorkflowState.OPERATOR_RECORDING: [WorkflowState.INFO_VALIDATION],
        WorkflowState.INFO_VALIDATION: [
            WorkflowState.MOVEMENT_PROTOCOL_SELECTION,
            WorkflowState.ADAPTIVE_QUESTIONS,  # Loop back if info incomplete
        ],
        WorkflowState.MOVEMENT_PROTOCOL_SELECTION: [WorkflowState.VIDEO_CAPTURE],
        WorkflowState.VIDEO_CAPTURE: [WorkflowState.CV_ANALYSIS],
        WorkflowState.CV_ANALYSIS: [WorkflowState.POSE_TRACKING],
        WorkflowState.POSE_TRACKING: [WorkflowState.MOVEMENT_ANALYSIS],
        WorkflowState.MOVEMENT_ANALYSIS: [WorkflowState.QUALITY_CONTROL],
        WorkflowState.QUALITY_CONTROL: [
            WorkflowState.OPERATOR_VALIDATION,
            WorkflowState.VIDEO_CAPTURE,  # Re-capture if quality too low
        ],
        WorkflowState.OPERATOR_VALIDATION: [
            WorkflowState.ASSESSMENT_DECISION,     # ACCEPT
            WorkflowState.ADAPTIVE_QUESTIONS,      # ACCEPT -> next follow-up question
            WorkflowState.CV_ANALYSIS,             # CORRECT -> reprocess video
            WorkflowState.VIDEO_CAPTURE,           # REJECT -> re-record
            WorkflowState.MOVEMENT_PROTOCOL_SELECTION,  # UNCERTAIN -> new measurement
        ],
        WorkflowState.ASSESSMENT_DECISION: [
            WorkflowState.STRUCTURED_REPORT,        # RELIABLE → continue
            WorkflowState.ADAPTIVE_QUESTIONS,       # CONFLICTING → more questions
            WorkflowState.ESCALATED,                # UNSAFE → escalate
        ],
        WorkflowState.STRUCTURED_REPORT: [WorkflowState.PRACTITIONER_VERIFICATION],
        WorkflowState.PRACTITIONER_VERIFICATION: [WorkflowState.APPROVED_DECISION],
        WorkflowState.APPROVED_DECISION: [WorkflowState.FOLLOW_UP, WorkflowState.COMPLETED],
        WorkflowState.FOLLOW_UP: [WorkflowState.PAIN_MAPPING, WorkflowState.COMPLETED],
    }

    def __init__(self):
        self.current_state = WorkflowState.PAIN_MAPPING
        self.state_history: List[Dict[str, Any]] = []
        self.loop_count = 0
        self.max_loops = 5  # Safety limit for re-assessment loops
        self.evidence_stack: List[Dict[str, Any]] = []
        self.validation_results: List[Dict[str, Any]] = []
        self.quality_scores: List[Dict[str, Any]] = []

    def get_state(self) -> str:
        return self.current_state.value

    def get_state_display(self) -> Dict[str, Any]:
        """Returns human-readable state information for UI display."""
        state_info = {
            WorkflowState.PAIN_MAPPING: {
                "title": "3D Pain Mapping",
                "description": "Operator selects pain points/lines on 3D mesh body",
                "icon": "target",
                "phase_number": 1,
            },
            WorkflowState.INITIAL_INFO: {
                "title": "Initial Information Collection",
                "description": "Collecting patient demographics, history, and chief complaint",
                "icon": "clipboard",
                "phase_number": 2,
            },
            WorkflowState.ADAPTIVE_QUESTIONS: {
                "title": "Adaptive Question Engine",
                "description": "AI generates targeted diagnostic questions based on pain mapping and responses",
                "icon": "brain",
                "phase_number": 3,
            },
            WorkflowState.OPERATOR_RECORDING: {
                "title": "Operator Records Answers",
                "description": "Operator records patient responses via voice or manual input",
                "icon": "mic",
                "phase_number": 4,
            },
            WorkflowState.INFO_VALIDATION: {
                "title": "Information Validation",
                "description": "AI validates completeness and consistency of collected information",
                "icon": "check-circle",
                "phase_number": 5,
            },
            WorkflowState.MOVEMENT_PROTOCOL_SELECTION: {
                "title": "Movement Protocol Selection",
                "description": "AI selects appropriate physical examination movements based on findings",
                "icon": "activity",
                "phase_number": 6,
            },
            WorkflowState.VIDEO_CAPTURE: {
                "title": "Video Capture",
                "description": "Operator records patient performing selected movement protocol",
                "icon": "video",
                "phase_number": 7,
            },
            WorkflowState.CV_ANALYSIS: {
                "title": "Computer Vision Analysis",
                "description": "MediaPipe processing video for pose landmarks",
                "icon": "eye",
                "phase_number": 8,
            },
            WorkflowState.POSE_TRACKING: {
                "title": "3D Body / Pose Tracking",
                "description": "Extracting 3D skeletal pose and generating mesh replication",
                "icon": "scan",
                "phase_number": 9,
            },
            WorkflowState.MOVEMENT_ANALYSIS: {
                "title": "Movement Analysis",
                "description": "Computing ROM, angular velocity, joint excursions, and biomechanical parameters",
                "icon": "trending-up",
                "phase_number": 10,
            },
            WorkflowState.QUALITY_CONTROL: {
                "title": "Quality Control",
                "description": "Evaluating tracking confidence, occlusion, and measurement reliability",
                "icon": "shield",
                "phase_number": 11,
            },
            WorkflowState.OPERATOR_VALIDATION: {
                "title": "Operator Validation",
                "description": "Operator reviews measurements — Accept, Reject, or Mark Uncertain",
                "icon": "user-check",
                "phase_number": 12,
            },
            WorkflowState.ASSESSMENT_DECISION: {
                "title": "Assessment Decision",
                "description": "AI evaluates evidence reliability — Reliable, Conflicting, or Unsafe",
                "icon": "git-branch",
                "phase_number": 13,
            },
            WorkflowState.STRUCTURED_REPORT: {
                "title": "Structured Clinical Report",
                "description": "Generating comprehensive clinical report with all findings",
                "icon": "file-text",
                "phase_number": 14,
            },
            WorkflowState.PRACTITIONER_VERIFICATION: {
                "title": "Practitioner Verification",
                "description": "Licensed practitioner reviews and verifies clinical findings",
                "icon": "award",
                "phase_number": 15,
            },
            WorkflowState.APPROVED_DECISION: {
                "title": "Approved Clinical Decision",
                "description": "Final approved diagnosis, prescription, and treatment plan",
                "icon": "check-square",
                "phase_number": 16,
            },
            WorkflowState.FOLLOW_UP: {
                "title": "Follow-Up Assessment",
                "description": "Schedule and configure follow-up examination",
                "icon": "calendar",
                "phase_number": 17,
            },
            WorkflowState.COMPLETED: {
                "title": "Examination Complete",
                "description": "Full clinical workflow completed successfully",
                "icon": "flag",
                "phase_number": 18,
            },
            WorkflowState.ESCALATED: {
                "title": "Escalated — Unsafe Condition",
                "description": "Patient condition flagged as unsafe; immediate specialist referral required",
                "icon": "alert-triangle",
                "phase_number": -1,
            },
        }
        info = state_info.get(self.current_state, {
            "title": self.current_state.value,
            "description": "",
            "icon": "circle",
            "phase_number": 0,
        })
        info["state"] = self.current_state.value
        info["loop_count"] = self.loop_count
        info["evidence_count"] = len(self.evidence_stack)
        info["history_length"] = len(self.state_history)
        return info

    def transition_to(self, next_state: WorkflowState, reason: str = "") -> bool:
        """Attempt to transition to a new state. Returns True if valid."""
        valid_transitions = self.TRANSITIONS.get(self.current_state, [])
        if next_state not in valid_transitions:
            logger.warning(
                f"Invalid workflow transition: {self.current_state} → {next_state}. "
                f"Valid: {[s.value for s in valid_transitions]}"
            )
            return False

        self.state_history.append({
            "from_state": self.current_state.value,
            "to_state": next_state.value,
            "reason": reason,
            "timestamp": datetime.utcnow().isoformat(),
            "loop_count": self.loop_count,
        })
        self.current_state = next_state
        return True

    def add_evidence(self, evidence: Dict[str, Any]):
        """Add a piece of clinical evidence to the stack."""
        evidence["added_at"] = datetime.utcnow().isoformat()
        evidence["state_at_collection"] = self.current_state.value
        self.evidence_stack.append(evidence)

    def validate_information_completeness(self, exam_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Validates that collected information is complete and consistent.
        Returns validation result with any missing fields.
        """
        required_fields = ["patient_id", "selected_region", "affected_side"]
        missing = [f for f in required_fields if not exam_data.get(f)]

        has_pain_mapping = bool(exam_data.get("selected_points") or exam_data.get("selected_point"))
        has_initial_info = bool(exam_data.get("patient_age") and exam_data.get("patient_gender"))
        has_responses = len(exam_data.get("step_responses", [])) > 0

        completeness_score = 0.0
        if has_pain_mapping:
            completeness_score += 0.3
        if has_initial_info:
            completeness_score += 0.2
        if has_responses:
            completeness_score += 0.3
        if not missing:
            completeness_score += 0.2

        is_valid = completeness_score >= 0.7 and not missing

        result = {
            "is_valid": is_valid,
            "completeness_score": completeness_score,
            "missing_fields": missing,
            "has_pain_mapping": has_pain_mapping,
            "has_initial_info": has_initial_info,
            "has_responses": has_responses,
            "recommendation": "PROCEED" if is_valid else "COLLECT_MORE_INFO",
        }
        return result

    def select_movement_protocol(
        self, region_id: str, pain_analysis: Optional[Dict[str, Any]] = None
    ) -> List[Dict[str, Any]]:
        """
        Selects appropriate movement protocols based on the identified body region
        and pain analysis results.
        """
        protocols = []

        region_upper = region_id.upper()

        # Map anatomical regions to movement protocols
        if any(k in region_upper for k in ["KNEE"]):
            protocols.extend([
                {"protocol_id": "BED_SLR", "title": "Straight Leg Raise (SLR)", "target_joint": "KNEE", "plane": "SAGITTAL"},
                {"protocol_id": "LEG_UP_DOWN", "title": "Active Knee Flexion/Extension", "target_joint": "KNEE", "plane": "SAGITTAL"},
            ])
        if any(k in region_upper for k in ["LUMBAR", "SPINE", "BACK", "PARASPINAL"]):
            protocols.extend([
                {"protocol_id": "LUMBAR_FLEXION", "title": "Lumbar Forward Flexion (Toe Touch)", "target_joint": "SPINE", "plane": "SAGITTAL"},
                {"protocol_id": "BED_SLR", "title": "Straight Leg Raise for Sciatica", "target_joint": "KNEE", "plane": "SAGITTAL"},
            ])
        if any(k in region_upper for k in ["CERVICAL", "NECK"]):
            protocols.extend([
                {"protocol_id": "NECK_ROTATION", "title": "Cervical Rotation", "target_joint": "SPINE", "plane": "AXIAL"},
            ])
        if any(k in region_upper for k in ["SHOULDER"]):
            protocols.extend([
                {"protocol_id": "SHOULDER_ABDUCTION", "title": "Shoulder Abduction & Overhead Reach", "target_joint": "SHOULDER", "plane": "CORONAL"},
            ])
        if any(k in region_upper for k in ["HIP", "GLUTEAL", "PELVIS"]):
            protocols.extend([
                {"protocol_id": "SPREAD_LEGS", "title": "Hip Abduction/Adduction", "target_joint": "HIP", "plane": "CORONAL"},
                {"protocol_id": "BED_SLR", "title": "Straight Leg Raise", "target_joint": "HIP", "plane": "SAGITTAL"},
            ])
        if any(k in region_upper for k in ["ANKLE", "FOOT", "CALF"]):
            protocols.extend([
                {"protocol_id": "LEG_UP_DOWN", "title": "Ankle Dorsiflexion/Plantarflexion", "target_joint": "ANKLE", "plane": "SAGITTAL"},
            ])
        if any(k in region_upper for k in ["THIGH"]):
            protocols.extend([
                {"protocol_id": "MOVE_FORWARD", "title": "Gait Analysis - Walk Forward & Stop", "target_joint": "KNEE", "plane": "SAGITTAL"},
                {"protocol_id": "BED_SLR", "title": "Straight Leg Raise", "target_joint": "KNEE", "plane": "SAGITTAL"},
            ])

        # If pain analysis specifies recommended physical movements, include them
        if pain_analysis and isinstance(pain_analysis, dict):
            recommended = pain_analysis.get("recommended_physical_movements", [])
            for rec in recommended:
                if rec.get("test_id") and not any(p["protocol_id"] == rec["test_id"] for p in protocols):
                    protocols.append({
                        "protocol_id": rec.get("test_id", "CUSTOM"),
                        "title": rec.get("title", "Custom Movement Test"),
                        "target_joint": rec.get("target_joint", "SPINE"),
                        "plane": "SAGITTAL",
                    })

        # Default protocol if nothing specific matched
        if not protocols:
            protocols.append({
                "protocol_id": "MOVE_FORWARD",
                "title": "General Gait & Mobility Assessment",
                "target_joint": "SPINE",
                "plane": "SAGITTAL",
            })

        return protocols

    def evaluate_quality(self, measurement_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Evaluates the quality of a movement measurement.
        Returns quality assessment with score and recommendation.
        """
        tracking_confidence = measurement_data.get("tracking_confidence_mean", 0.0)
        frames_total = measurement_data.get("frames_total", 0)
        frames_tracked = measurement_data.get("frames_tracked", 0)
        occlusion_detected = measurement_data.get("occlusion_detected", False)
        quality_rating = measurement_data.get("quality_rating", "UNRELIABLE")

        # Calculate composite quality score
        confidence_score = min(tracking_confidence, 1.0)
        coverage_score = (frames_tracked / max(frames_total, 1))
        occlusion_penalty = 0.3 if occlusion_detected else 0.0
        rating_bonus = {"HIGH": 0.2, "ACCEPTABLE": 0.1, "POOR_OCCLUDED": -0.1, "UNRELIABLE": -0.3}.get(quality_rating, 0.0)

        quality_score = max(0.0, min(1.0, 
            (confidence_score * 0.4 + coverage_score * 0.3 + 0.3 + rating_bonus - occlusion_penalty)
        ))

        warnings = measurement_data.get("quality_warnings", []) or []

        if quality_score >= 0.75:
            recommendation = "ACCEPT"
            quality_label = "HIGH"
        elif quality_score >= 0.5:
            recommendation = "REVIEW"
            quality_label = "ACCEPTABLE"
        elif quality_score >= 0.3:
            recommendation = "RE_CAPTURE"
            quality_label = "POOR_OCCLUDED"
        else:
            recommendation = "REJECT"
            quality_label = "UNRELIABLE"

        result = {
            "quality_score": round(quality_score, 3),
            "quality_label": quality_label,
            "recommendation": recommendation,
            "tracking_confidence": tracking_confidence,
            "frame_coverage": round(coverage_score, 3),
            "occlusion_detected": occlusion_detected,
            "quality_warnings": warnings,
            "passes_threshold": quality_score >= 0.5,
        }
        self.quality_scores.append(result)
        return result

    def process_operator_validation(
        self, decision: str, reason: str = "", corrections: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Process operator's validation decision (Accept/Reject/Uncertain).
        Returns the next workflow action.
        """
        validation_record = {
            "decision": decision,
            "reason": reason,
            "corrections": corrections,
            "timestamp": datetime.utcnow().isoformat(),
        }
        self.validation_results.append(validation_record)

        if decision == OperatorValidationResult.ACCEPT.value:
            self.transition_to(WorkflowState.ASSESSMENT_DECISION, f"Operator accepted: {reason}")
            return {
                "action": "PROCEED_TO_ASSESSMENT",
                "next_state": WorkflowState.ASSESSMENT_DECISION.value,
                "message": "Measurement accepted. Analyzing for next clinical step.",
            }
        elif decision == OperatorValidationResult.CORRECT.value:
            self.loop_count += 1
            self.transition_to(WorkflowState.CV_ANALYSIS, f"Practitioner correction requested: {reason}")
            return {
                "action": "REPROCESS_VIDEO",
                "next_state": WorkflowState.CV_ANALYSIS.value,
                "message": f"Reprocessing recorded video with corrections ({reason}).",
            }
        elif decision == OperatorValidationResult.REJECT.value:
            self.transition_to(WorkflowState.VIDEO_CAPTURE, f"Operator rejected: {reason}")
            return {
                "action": "RE_RECORD",
                "next_state": WorkflowState.VIDEO_CAPTURE.value,
                "message": f"Measurement rejected. Reason: {reason}. Please re-record the movement.",
            }
        else:  # UNCERTAIN
            self.loop_count += 1
            if self.loop_count >= self.max_loops:
                self.transition_to(WorkflowState.ASSESSMENT_DECISION, "Max loops reached, proceeding with available evidence")
                return {
                    "action": "FORCE_ASSESSMENT",
                    "next_state": WorkflowState.ASSESSMENT_DECISION.value,
                    "message": "Maximum re-measurement attempts reached. Proceeding with available evidence.",
                }
            self.transition_to(WorkflowState.MOVEMENT_PROTOCOL_SELECTION, f"Operator uncertain: {reason}")
            return {
                "action": "NEW_MEASUREMENT",
                "next_state": WorkflowState.MOVEMENT_PROTOCOL_SELECTION.value,
                "message": f"Measurement uncertain. Selecting new measurement protocol. Attempt {self.loop_count}/{self.max_loops}.",
            }

    def evaluate_assessment_decision(
        self, 
        findings: List[Dict[str, Any]], 
        measurements: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """
        Evaluates all collected evidence to make an assessment decision:
        - RELIABLE: Evidence is consistent and sufficient → Continue to report
        - CONFLICTING: Evidence conflicts → Need more questions/measurements
        - UNSAFE: Patient condition appears dangerous → Escalate immediately
        """
        # Check for safety/unsafe conditions
        unsafe_flags = []
        for f in findings:
            severity = f.get("severity", "NORMAL")
            source = f.get("source_category", "")
            if severity == "CRITICAL" and source == "RED_FLAG_ALERT":
                unsafe_flags.append(f.get("title", "Critical finding"))
            # Check for specific danger keywords
            desc = (f.get("description", "") + f.get("title", "")).upper()
            danger_keywords = [
                "CAUDA EQUINA", "CORD COMPRESSION", "VASCULAR COMPROMISE",
                "ACUTE FRACTURE", "SEPTIC", "MALIGNANCY", "TUMOR",
                "CARDIAC", "STROKE", "HEMORRHAGE", "DVT",
            ]
            if any(kw in desc for kw in danger_keywords):
                unsafe_flags.append(f.get("title", "Dangerous condition"))

        if unsafe_flags:
            return {
                "decision": AssessmentDecisionResult.UNSAFE.value,
                "confidence": 0.95,
                "reason": f"Unsafe conditions detected: {'; '.join(unsafe_flags)}",
                "action": "ESCALATE",
                "next_state": WorkflowState.ESCALATED.value,
                "unsafe_flags": unsafe_flags,
                "recommendation": "Immediate referral to specialist or emergency department required.",
            }

        # Check for conflicting evidence
        conflicts = self._detect_evidence_conflicts(findings, measurements)
        if conflicts:
            self.loop_count += 1
            if self.loop_count >= self.max_loops:
                # Force a decision with available evidence
                return {
                    "decision": AssessmentDecisionResult.RELIABLE.value,
                    "confidence": 0.6,
                    "reason": "Conflicting evidence present but max assessment loops reached. Proceeding with best available evidence.",
                    "action": "CONTINUE",
                    "next_state": WorkflowState.STRUCTURED_REPORT.value,
                    "conflicts": conflicts,
                    "recommendation": "Practitioner should carefully review conflicting findings.",
                }
            return {
                "decision": AssessmentDecisionResult.CONFLICTING.value,
                "confidence": 0.5,
                "reason": f"Conflicting evidence detected: {'; '.join(conflicts)}",
                "action": "MORE_QUESTIONS",
                "next_state": WorkflowState.ADAPTIVE_QUESTIONS.value,
                "conflicts": conflicts,
                "loop_count": self.loop_count,
                "recommendation": "Additional questions and measurements needed to resolve conflicts.",
            }

        # Reliable evidence
        return {
            "decision": AssessmentDecisionResult.RELIABLE.value,
            "confidence": 0.85,
            "reason": "Evidence is consistent and sufficient for clinical assessment.",
            "action": "CONTINUE",
            "next_state": WorkflowState.STRUCTURED_REPORT.value,
            "conflicts": [],
            "recommendation": "Proceed to structured report generation.",
        }

    def _detect_evidence_conflicts(
        self, findings: List[Dict[str, Any]], measurements: List[Dict[str, Any]]
    ) -> List[str]:
        """Detect conflicting evidence between findings and measurements."""
        conflicts = []

        # Check for severity inconsistencies
        severities = [f.get("severity", "NORMAL") for f in findings]
        if "CRITICAL" in severities and "NORMAL" in severities:
            critical_finding = next(f for f in findings if f.get("severity") == "CRITICAL")
            normal_finding = next(f for f in findings if f.get("severity") == "NORMAL")
            conflicts.append(
                f"Severity conflict: {critical_finding.get('title', 'Critical')} vs "
                f"{normal_finding.get('title', 'Normal')}"
            )

        # Check for ROM measurement inconsistencies
        if len(measurements) >= 2:
            roms = [m.get("range_of_motion_deg", 0) for m in measurements if m.get("range_of_motion_deg")]
            if roms and max(roms) - min(roms) > 40:
                conflicts.append(
                    f"ROM measurement inconsistency: {min(roms):.1f}° to {max(roms):.1f}° "
                    f"(difference: {max(roms) - min(roms):.1f}°)"
                )

        # Check quality issues
        for qs in self.quality_scores:
            if qs.get("quality_label") == "UNRELIABLE":
                conflicts.append("At least one measurement has UNRELIABLE tracking quality")

        # Check if patient-reported severity conflicts with objective measurements
        patient_reports = [f for f in findings if f.get("source_category") == "PATIENT_REPORTED"]
        cv_observations = [f for f in findings if f.get("source_category") == "CV_OBSERVATION"]

        for pr in patient_reports:
            pr_sev = pr.get("severity", "NORMAL")
            if pr_sev in ["CRITICAL", "SEVERE"]:
                # Check if CV observations show minimal abnormality
                for cv in cv_observations:
                    if cv.get("severity") == "NORMAL":
                        conflicts.append(
                            f"Patient reports {pr_sev} symptoms but CV observation shows normal movement"
                        )
                        break

        return conflicts

    def generate_adaptive_questions(
        self,
        pain_mapping: Dict[str, Any],
        existing_responses: List[Dict[str, Any]],
        region_id: str
    ) -> List[Dict[str, Any]]:
        """
        Generates dynamic adaptive follow-up questions via DynamicQuestionEngine
        based on pain mapping, anatomical structures, and prior answers.
        """
        from app.services.dynamic_question_engine import dynamic_question_engine

        qa_history = [
            {
                "step_id": r.get("step_id"),
                "title": r.get("title") or r.get("step_id"),
                "question_en": r.get("question_en") or "",
                "answer_summary": r.get("response_choice") or r.get("answer_summary") or "",
                "response_text": r.get("response_text"),
            }
            for r in existing_responses
        ]
        structs = pain_mapping.get("anatomical_structures") if isinstance(pain_mapping, dict) else None
        side = pain_mapping.get("side") or pain_mapping.get("affected_side") or "RIGHT"

        dyn = dynamic_question_engine.generate_next_followup_step(
            region_name=region_id,
            side=side,
            patient_age=None,
            patient_gender=None,
            qa_history=qa_history,
            measurements=[],
            anatomical_structures=structs,
        )
        if not dyn or not dyn.get("needs_more_question") or not dyn.get("question_en"):
            return []

        act = dyn.get("action_type", "QUESTION_CHOICE")
        if act == "VIDEO_MOVEMENT":
            act = "QUESTION_CHOICE" if len(dyn.get("choices") or []) >= 2 else "QUESTION_BOOLEAN"
        return [{
            "step_id": f"ADAPTIVE_DYN_{len(existing_responses) + 1}",
            "phase": "LOCALIZATION",
            "title": dyn.get("title") or "Dynamic Clinical Follow-Up",
            "action_type": act,
            "patient_question": dyn["question_en"],
            "patient_question_hi": dyn.get("question_hi"),
            "operator_instruction": dyn.get("operator_instruction") or "Ask patient this dynamic follow-up question.",
            "input_config": {"choices": dyn.get("choices", [])} if act == "QUESTION_CHOICE" else {},
        }]

    def to_dict(self) -> Dict[str, Any]:
        """Serialize the workflow state for storage and API response."""
        return {
            "current_state": self.current_state.value,
            "state_display": self.get_state_display(),
            "loop_count": self.loop_count,
            "max_loops": self.max_loops,
            "evidence_count": len(self.evidence_stack),
            "validation_results": self.validation_results,
            "quality_scores": self.quality_scores,
            "state_history": self.state_history[-10:],  # Last 10 transitions
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "ClinicalWorkflowManager":
        """Restore workflow state from stored data."""
        manager = cls()
        if data:
            state_str = data.get("current_state", "PAIN_MAPPING")
            try:
                manager.current_state = WorkflowState(state_str)
            except ValueError:
                manager.current_state = WorkflowState.PAIN_MAPPING
            manager.loop_count = data.get("loop_count", 0)
            manager.state_history = data.get("state_history", [])
            manager.validation_results = data.get("validation_results", [])
            manager.quality_scores = data.get("quality_scores", [])
            manager.evidence_stack = data.get("evidence_stack", [])
        return manager


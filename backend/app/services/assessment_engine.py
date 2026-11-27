"""
Assessment & Decision Engine
Provides evidence aggregation, conflict detection, safety assessment,
follow-up scheduling, and practitioner verification logic.
"""

import logging
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional

logger = logging.getLogger(__name__)


class AssessmentEngine:
    """
    Clinical assessment engine that:
    1. Aggregates evidence from multiple measurement sources
    2. Detects conflicts between measurements
    3. Performs safety assessment (unsafe condition escalation)
    4. Generates follow-up assessment schedule
    5. Manages practitioner verification workflow
    """

    def aggregate_evidence(
        self,
        findings: List[Dict[str, Any]],
        measurements: List[Dict[str, Any]],
        pain_mapping: Optional[Dict[str, Any]] = None,
        step_responses: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """
        Aggregates all clinical evidence into a structured assessment summary.
        """
        # Categorize findings
        patient_reported = [f for f in findings if f.get("source_category") == "PATIENT_REPORTED"]
        cv_observations = [f for f in findings if f.get("source_category") == "CV_OBSERVATION"]
        calculated = [f for f in findings if f.get("source_category") == "CALCULATED_MEASUREMENT"]
        red_flags = [f for f in findings if f.get("source_category") == "RED_FLAG_ALERT"]
        clinician_confirmed = [f for f in findings if f.get("source_category") == "CLINICIAN_CONFIRMED"]

        # Determine overall severity
        all_severities = [f.get("severity", "NORMAL") for f in findings]
        severity_order = {"CRITICAL": 5, "SEVERE": 4, "MODERATE": 3, "MILD": 2, "NORMAL": 1}
        max_severity = max(all_severities, key=lambda s: severity_order.get(s, 0)) if all_severities else "NORMAL"

        # Calculate average measurement quality
        quality_ratings = [m.get("quality_rating", "ACCEPTABLE") for m in measurements]
        quality_scores = [m.get("tracking_confidence_mean", 0.0) for m in measurements]
        avg_quality = sum(quality_scores) / len(quality_scores) if quality_scores else 0.0

        # ROM analysis
        rom_values = [m.get("range_of_motion_deg", 0) for m in measurements if m.get("range_of_motion_deg")]
        avg_rom = sum(rom_values) / len(rom_values) if rom_values else None

        # Count evidence types
        evidence_summary = {
            "total_findings": len(findings),
            "patient_reported_count": len(patient_reported),
            "cv_observation_count": len(cv_observations),
            "calculated_measurement_count": len(calculated),
            "red_flag_count": len(red_flags),
            "clinician_confirmed_count": len(clinician_confirmed),
            "total_measurements": len(measurements),
            "overall_severity": max_severity,
            "average_tracking_quality": round(avg_quality, 3),
            "average_rom": round(avg_rom, 1) if avg_rom is not None else None,
            "has_red_flags": len(red_flags) > 0,
            "red_flags_cleared": all(
                f.get("severity") != "CRITICAL" for f in red_flags
            ) if red_flags else True,
            "quality_ratings": quality_ratings,
            "evidence_complete": len(patient_reported) > 0 and len(measurements) > 0,
        }

        # Pain mapping summary
        if pain_mapping:
            evidence_summary["pain_mapping"] = {
                "total_points": pain_mapping.get("total_points", 0),
                "primary_region": pain_mapping.get("primary_region", ""),
                "is_radiation_line": pain_mapping.get("is_radiation_line", False),
                "pattern_title": pain_mapping.get("pattern_title_en", ""),
            }

        return evidence_summary

    def detect_conflicts(
        self,
        findings: List[Dict[str, Any]],
        measurements: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """
        Detects conflicts between clinical evidence sources.
        Returns list of conflict descriptions with severity.
        """
        conflicts = []

        # 1. Severity inconsistency
        patient_severities = [
            f for f in findings 
            if f.get("source_category") == "PATIENT_REPORTED" and f.get("severity") in ["CRITICAL", "SEVERE"]
        ]
        cv_normals = [
            f for f in findings
            if f.get("source_category") == "CV_OBSERVATION" and f.get("severity") == "NORMAL"
        ]
        if patient_severities and cv_normals:
            conflicts.append({
                "type": "SEVERITY_MISMATCH",
                "severity": "MODERATE",
                "description": "Patient reports severe symptoms but computer vision shows normal movement patterns",
                "resolution": "Consider functional overlay or repeat measurement with better positioning",
            })

        # 2. ROM inconsistency across measurements
        roms = [m.get("range_of_motion_deg", 0) for m in measurements if m.get("range_of_motion_deg")]
        if len(roms) >= 2 and (max(roms) - min(roms)) > 30:
            conflicts.append({
                "type": "ROM_INCONSISTENCY",
                "severity": "MODERATE",
                "description": f"ROM measurements vary significantly: {min(roms):.0f}° to {max(roms):.0f}° (Δ{max(roms)-min(roms):.0f}°)",
                "resolution": "Repeat measurement under standardized conditions",
            })

        # 3. Quality concerns
        poor_quality = [
            m for m in measurements 
            if m.get("quality_rating") in ["POOR_OCCLUDED", "UNRELIABLE"]
        ]
        if poor_quality:
            conflicts.append({
                "type": "QUALITY_CONCERN",
                "severity": "MILD",
                "description": f"{len(poor_quality)} measurement(s) have poor tracking quality",
                "resolution": "Re-record with better lighting and camera angle",
            })

        # 4. Bilateral asymmetry (if applicable)
        left_measurements = [m for m in measurements if "LEFT" in m.get("joint_name", "")]
        right_measurements = [m for m in measurements if "RIGHT" in m.get("joint_name", "")]
        if left_measurements and right_measurements:
            left_rom = left_measurements[0].get("range_of_motion_deg", 0) or 0
            right_rom = right_measurements[0].get("range_of_motion_deg", 0) or 0
            asymmetry = abs(left_rom - right_rom)
            if asymmetry > 20:
                conflicts.append({
                    "type": "BILATERAL_ASYMMETRY",
                    "severity": "MODERATE",
                    "description": f"Significant bilateral ROM asymmetry: Left {left_rom:.0f}° vs Right {right_rom:.0f}° (Δ{asymmetry:.0f}°)",
                    "resolution": "Clinically significant; include in report",
                })

        return conflicts

    def assess_safety(
        self,
        findings: List[Dict[str, Any]],
        patient_age: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Safety assessment check. Identifies conditions requiring immediate escalation.
        """
        unsafe_conditions = []
        all_text = " ".join([
            (f.get("title", "") + " " + f.get("description", "")).upper() for f in findings
        ])

        # Critical escalation keywords
        emergency_patterns = {
            "CAUDA EQUINA SYNDROME": "Loss of bowel/bladder control with saddle anesthesia",
            "SPINAL CORD COMPRESSION": "Progressive bilateral weakness or myelopathy signs",
            "ACUTE VASCULAR COMPROMISE": "Absent pulse, cold/pale limb, compartment syndrome",
            "SEPTIC ARTHRITIS": "Hot swollen joint with fever — suspect sepsis",
            "ACUTE FRACTURE": "Visible deformity, crepitus, inability to bear weight",
            "CARDIAC EMERGENCY": "Chest pain radiating to arm/jaw with shortness of breath",
            "STROKE": "Sudden weakness, speech difficulty, facial drooping",
            "DVT": "Unilateral calf swelling with warmth and tenderness",
            "MALIGNANCY": "Unexplained weight loss, night pain, progressive symptoms",
        }

        for condition, description in emergency_patterns.items():
            keywords = condition.replace("_", " ").split()
            if any(kw in all_text for kw in keywords):
                unsafe_conditions.append({
                    "condition": condition,
                    "description": description,
                    "urgency": "EMERGENCY_IMMEDIATE",
                })

        # Age-specific red flags
        if patient_age:
            if patient_age > 60 and "FRACTURE" in all_text:
                unsafe_conditions.append({
                    "condition": "OSTEOPOROTIC_FRACTURE_RISK",
                    "description": f"Patient age {patient_age} with possible fracture — high osteoporosis risk",
                    "urgency": "URGENT_24H",
                })
            if patient_age < 18 and "DEFORMITY" in all_text:
                unsafe_conditions.append({
                    "condition": "PEDIATRIC_GROWTH_PLATE",
                    "description": "Pediatric patient with possible growth plate injury",
                    "urgency": "URGENT_24H",
                })

        is_safe = len(unsafe_conditions) == 0

        return {
            "is_safe": is_safe,
            "unsafe_conditions": unsafe_conditions,
            "urgency_level": unsafe_conditions[0]["urgency"] if unsafe_conditions else None,
            "recommendation": (
                "Patient cleared for continued examination"
                if is_safe
                else f"IMMEDIATE ACTION: {unsafe_conditions[0]['description']}"
            ),
        }

    def generate_follow_up_plan(
        self,
        diagnosis: str,
        severity: str,
        region: str,
        measurements: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """
        Generates a follow-up assessment plan based on diagnosis and severity.
        """
        now = datetime.utcnow()

        # Determine follow-up interval based on severity
        if severity in ["CRITICAL", "SEVERE"]:
            follow_up_days = 3
            follow_up_type = "URGENT_REVIEW"
            instructions = "Patient requires urgent follow-up within 3 days. Monitor for worsening symptoms."
        elif severity == "MODERATE":
            follow_up_days = 7
            follow_up_type = "STANDARD_REVIEW"
            instructions = "Standard follow-up in 1 week to assess treatment response and progression."
        else:
            follow_up_days = 14
            follow_up_type = "ROUTINE_CHECK"
            instructions = "Routine follow-up in 2 weeks. Continue prescribed treatment protocol."

        follow_up_date = now + timedelta(days=follow_up_days)

        # Determine what to re-assess
        reassessment_items = ["Pain level (NRS 0-10)", "Functional status"]
        if measurements:
            reassessment_items.append("Repeat ROM measurement for comparison")
            if any(m.get("quality_rating") in ["POOR_OCCLUDED", "UNRELIABLE"] for m in measurements):
                reassessment_items.append("Re-capture movement video with improved conditions")

        return {
            "follow_up_type": follow_up_type,
            "follow_up_date": follow_up_date.isoformat(),
            "follow_up_days": follow_up_days,
            "instructions": instructions,
            "instructions_hi": self._translate_follow_up_instructions(follow_up_days, severity),
            "reassessment_items": reassessment_items,
            "diagnosis_to_track": diagnosis,
            "region_to_monitor": region,
            "created_at": now.isoformat(),
        }

    def _translate_follow_up_instructions(self, days: int, severity: str) -> str:
        """Hindi follow-up instructions for village patients."""
        if severity in ["CRITICAL", "SEVERE"]:
            return f"{days} दिन बाद फिर से जांच जरूरी है। अगर दर्द बढ़े या नई तकलीफ हो तो तुरंत आएं।"
        elif severity == "MODERATE":
            return f"{days} दिन बाद दोबारा आएं। दवाई नियमित लें और कसरत करें।"
        else:
            return f"{days} दिन बाद दोबारा जांच करवाएं। दवाई का कोर्स पूरा करें।"

    def create_practitioner_verification_record(
        self,
        clinician_name: str,
        clinician_license: str,
        diagnostic_impression: str,
        recommended_plan: str,
        verified_findings: Optional[List[str]] = None,
        modifications: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Creates a formal practitioner verification record for the clinical report.
        """
        return {
            "verification_status": "VERIFIED",
            "clinician_name": clinician_name,
            "clinician_license": clinician_license,
            "diagnostic_impression": diagnostic_impression,
            "recommended_plan": recommended_plan,
            "verified_findings": verified_findings or [],
            "modifications": modifications,
            "verified_at": datetime.utcnow().isoformat(),
            "legal_attestation": (
                f"I, {clinician_name} (License: {clinician_license}), have reviewed the AI-assisted "
                f"examination findings, objective computer vision measurements, and patient-reported "
                f"symptoms. Based on my clinical judgment, I confirm the diagnostic impression: "
                f"{diagnostic_impression}. Treatment plan: {recommended_plan}."
            ),
        }


# Singleton instance
assessment_engine = AssessmentEngine()


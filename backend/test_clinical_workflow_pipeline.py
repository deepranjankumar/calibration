"""
Integration tests for the full Hospital Clinical Workflow Pipeline:
- 3D Pain Mapping -> Adaptive Question Engine -> Information Validation
- Movement Protocol Selection -> CV Analysis -> Quality Control
- Operator Validation (ACCEPT / REJECT / UNCERTAIN branching)
- Assessment Decision (RELIABLE / CONFLICTING -> adaptive loop / UNSAFE -> escalate)
- Structured Report -> Practitioner Verification -> Approved Clinical Decision -> Follow-Up Assessment
"""

import sys
from pathlib import Path

backend_dir = Path(__file__).resolve().parent
sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from app.main import app
from app.database import init_db


def test_full_clinical_workflow_pipeline():
    print("\n=======================================================")
    print("RUNNING FULL CLINICAL WORKFLOW PIPELINE TEST SUITE")
    print("=======================================================\n")

    init_db()
    client = TestClient(app)

    # 1. Create examination with 3D pain mapping
    res = client.post(
        "/api/v1/examinations",
        json={
            "patient_id": "PT-WORKFLOW-001",
            "patient_name": "Asha Devi",
            "patient_age": 48,
            "patient_gender": "Female",
            "selected_region": "RIGHT_KNEE",
            "affected_side": "RIGHT",
            "selected_point": {"x": -0.09, "y": -0.40, "z": 0.05},
        },
    )
    assert res.status_code == 200, res.text
    exam = res.json()
    exam_id = exam["id"]
    assert exam["workflow_state"]["current_state"] == "ADAPTIVE_QUESTIONS"
    print(f"[PASS] 1. Exam initialized with workflow_state={exam['workflow_state']['current_state']}")

    # 2. Complete questions up to first VIDEO_MOVEMENT step
    while exam["status"] == "ACTIVE" and exam["current_step"]["action_type"] != "VIDEO_MOVEMENT":
        step = exam["current_step"]
        payload = {}
        if step["action_type"] == "QUESTION_BOOLEAN":
            payload["response_boolean"] = False
        elif step["action_type"] == "QUESTION_CHOICE":
            choices = (step.get("input_config") or {}).get("choices") or []
            payload["response_choice"] = choices[0]["value"] if choices else "MODERATE"
        elif step["action_type"] == "PALPATION_SCORE":
            payload["response_numeric"] = 5.0
        r = client.post(f"/api/v1/examinations/{exam_id}/steps/{step['step_id']}/submit-json", json=payload)
        assert r.status_code == 200, r.text
        exam = r.json()

    assert exam["current_step"]["action_type"] == "VIDEO_MOVEMENT"
    video_step_id = exam["current_step"]["step_id"]
    print(f"[PASS] 2. Reached Movement Protocol Step: {video_step_id}")

    # 3. Submit Movement Video (Synthetic Kinematic Demo -> CV -> Quality Control -> Operator Validation)
    r = client.post(
        f"/api/v1/examinations/{exam_id}/steps/{video_step_id}/submit-json",
        json={"use_synthetic_kinematic_demo": True},
    )
    assert r.status_code == 200, r.text
    exam = r.json()
    assert len(exam["measurements"]) >= 1
    assert len(exam["workflow_state"]["quality_scores"]) >= 1
    print(f"[PASS] 3. Movement analyzed & QC scored: {exam['workflow_state']['quality_scores'][-1]['quality_label']}")

    # 4. Test Operator Validation -> REJECT (triggers re-record loop)
    r = client.post(
        f"/api/v1/examinations/{exam_id}/validate-measurement",
        json={"decision": "REJECT", "reason": "Lighting too dim, please re-record"},
    )
    assert r.status_code == 200, r.text
    val_res = r.json()
    assert val_res["action_result"]["action"] == "RE_RECORD"
    assert val_res["examination"]["current_step_id"] == video_step_id
    print("[PASS] 4. Operator Validation REJECT correctly reopened video step for re-record")

    # 5. Re-record video, then Operator Validation -> UNCERTAIN (selects new measurement protocol)
    r = client.post(
        f"/api/v1/examinations/{exam_id}/steps/{video_step_id}/submit-json",
        json={"use_synthetic_kinematic_demo": True},
    )
    assert r.status_code == 200, r.text
    r = client.post(
        f"/api/v1/examinations/{exam_id}/validate-measurement",
        json={"decision": "UNCERTAIN", "reason": "Unclear ROM arc"},
    )
    assert r.status_code == 200, r.text
    val_unc = r.json()
    assert val_unc["action_result"]["action"] == "NEW_MEASUREMENT"
    new_video_step_id = val_unc["examination"]["current_step_id"]
    assert "REMEASURE" in new_video_step_id
    print(f"[PASS] 5. Operator Validation UNCERTAIN added new measurement step: {new_video_step_id}")

    # Complete remaining steps (including the new re-measure step)
    exam = val_unc["examination"]
    while exam["status"] == "ACTIVE":
        step = exam["current_step"]
        payload = {}
        if step["action_type"] == "QUESTION_BOOLEAN":
            payload["response_boolean"] = False
        elif step["action_type"] == "QUESTION_CHOICE":
            choices = (step.get("input_config") or {}).get("choices") or []
            payload["response_choice"] = choices[0]["value"] if choices else "MODERATE"
        elif step["action_type"] == "VIDEO_MOVEMENT":
            payload["use_synthetic_kinematic_demo"] = True
        elif step["action_type"] == "PALPATION_SCORE":
            payload["response_numeric"] = 6.0
        r = client.post(f"/api/v1/examinations/{exam_id}/steps/{step['step_id']}/submit-json", json=payload)
        assert r.status_code == 200, r.text
        exam = r.json()

    # 6. Operator Validation -> ACCEPT
    r = client.post(
        f"/api/v1/examinations/{exam_id}/validate-measurement",
        json={"decision": "ACCEPT", "reason": "Clean sagittal knee kinematics"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["action_result"]["action"] == "PROCEED_TO_ASSESSMENT"
    print("[PASS] 6. Operator Validation ACCEPT -> Valid Evidence")

    # 7. Assessment Decision -> CONFLICTING (loops back to Adaptive Question Engine)
    r = client.post(
        f"/api/v1/examinations/{exam_id}/assessment-decision",
        json={"force_decision": "CONFLICTING", "notes": "Clarify guarding vs ROM"},
    )
    assert r.status_code == 200, r.text
    dec_conf = r.json()
    assert dec_conf["assessment_decision"]["decision"] == "CONFLICTING"
    assert dec_conf["examination"]["status"] == "ACTIVE"
    adaptive_step_id = dec_conf["examination"]["current_step_id"]
    print(f"[PASS] 7. Assessment CONFLICTING triggered adaptive follow-up question: {adaptive_step_id}")

    # Answer the adaptive question
    step = dec_conf["examination"]["current_step"]
    payload = {}
    if step["action_type"] == "QUESTION_BOOLEAN":
        payload["response_boolean"] = False
    else:
        choices = (step.get("input_config") or {}).get("choices") or []
        payload["response_choice"] = choices[0]["value"] if choices else "MODERATE"
    r = client.post(f"/api/v1/examinations/{exam_id}/steps/{step['step_id']}/submit-json", json=payload)
    assert r.status_code == 200, r.text

    # 8. Assessment Decision -> RELIABLE -> Structured Report
    r = client.post(
        f"/api/v1/examinations/{exam_id}/assessment-decision",
        json={"force_decision": "RELIABLE"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["assessment_decision"]["decision"] == "RELIABLE"
    assert r.json()["examination"]["status"] == "COMPLETED"
    print("[PASS] 8. Assessment Decision RELIABLE -> Structured Report ready")

    # 9. Practitioner Verification -> Approved Clinical Decision + Auto Follow-Up
    r = client.post(
        f"/api/v1/examinations/{exam_id}/practitioner-verify",
        json={
            "clinician_name": "Dr. Meera Verma, MS (Ortho)",
            "clinician_license": "MCI-BR-44120",
            "diagnostic_impression": "Right knee patellofemoral strain with mild effusion",
            "recommended_plan": "Quad sets, Zerodol-SP 5 days, Pan-40, follow-up in 7 days",
            "approved": True,
        },
    )
    assert r.status_code == 200, r.text
    ver_res = r.json()
    assert ver_res["practitioner_verification"]["verification_status"] == "VERIFIED"
    assert ver_res["follow_up_plan"]["follow_up_days"] > 0
    print("[PASS] 9. Practitioner Verification -> Approved Clinical Decision & Auto Follow-Up created")

    # 10. Verify report contains clinician_attestation & follow-up customization
    r = client.get(f"/api/v1/examinations/{exam_id}/report")
    assert r.status_code == 200, r.text
    report = r.json()
    assert report["clinician_attestation"] is not None
    assert report["clinician_attestation"]["clinician_name"] == "Dr. Meera Verma, MS (Ortho)"

    r = client.post(
        f"/api/v1/examinations/{exam_id}/follow-up",
        json={"follow_up_days": 14, "notes": "Check stair descent pain"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["follow_up_plan"]["follow_up_days"] == 14
    print("[PASS] 10. Structured report attestation & 14-day Follow-Up Assessment verified")

    # 11. Assessment Decision -> UNSAFE Escalation check
    r_unsafe = client.post(
        f"/api/v1/examinations/{exam_id}/assessment-decision",
        json={"force_decision": "UNSAFE", "notes": "Sudden distal pulse loss detected"},
    )
    assert r_unsafe.status_code == 200, r_unsafe.text
    assert r_unsafe.json()["assessment_decision"]["action"] == "ESCALATE"
    assert r_unsafe.json()["examination"]["status"] == "URGENT_REFERRAL"
    assert r_unsafe.json()["examination"]["urgent_referral"] is True
    print("[PASS] 11. Assessment Decision UNSAFE -> Immediate Escalation verified")

    print("\n=======================================================")
    print("ALL CLINICAL WORKFLOW PIPELINE TESTS PASSED (100%)")
    print("=======================================================\n")


if __name__ == "__main__":
    test_full_clinical_workflow_pipeline()


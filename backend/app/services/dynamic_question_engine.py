"""
Dynamic Clinical Question Engine
Generates context-aware, non-hardcoded diagnostic questions, movement prompts,
and adaptive follow-up questions in English and Devanagari Hindi using local Ollama LLM,
grounded on the patient's 3D pain coordinates, prior answers, spoken transcript, and CV video angles.
"""

import json
import logging
import re
import urllib.request
from typing import Any, Dict, List, Optional

from app.config import settings

logger = logging.getLogger(__name__)

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")


def _has_devanagari(text: Optional[str]) -> bool:
    return bool(text and _DEVANAGARI_RE.search(text))


def _call_ollama_json(
    system_prompt: str,
    user_prompt: str,
    timeout: float = 18.0,
    num_predict: int = 480,
) -> Optional[Dict[str, Any]]:
    """
    Calls Ollama /api/chat expecting strict JSON output.
    Returns parsed dict on success, or None if unavailable/invalid.
    """
    base_url = getattr(settings, "OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
    model_name = getattr(settings, "OLLAMA_MODEL", "gemma3:1b")
    api_key = getattr(settings, "OLLAMA_CLOUD_API", "")
    is_local = "localhost" in base_url or "127.0.0.1" in base_url

    if not is_local and not api_key:
        return None

    req_data = {
        "model": model_name,
        "keep_alive": "30m",
        "options": {"num_predict": num_predict, "temperature": 0.35},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "format": "json",
        "stream": False,
    }
    headers = {"Content-Type": "application/json"}
    if api_key and not is_local:
        headers["Authorization"] = f"Bearer {api_key}"

    try:
        req = urllib.request.Request(
            f"{base_url}/api/chat",
            data=json.dumps(req_data).encode("utf-8"),
            headers=headers,
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp_json = json.loads(resp.read().decode("utf-8"))
        content = resp_json.get("message", {}).get("content", "").strip()
        if "```json" in content:
            content = content.split("```json", 1)[1].split("```", 1)[0]
        elif "```" in content:
            content = content.split("```", 1)[1].split("```", 1)[0]
        parsed = json.loads(content.strip())
        return parsed if isinstance(parsed, dict) else None
    except Exception as exc:
        logger.info(f"[DynamicQuestionEngine] Ollama call skipped/fallback ({exc})")
        return None


def _sanitize_choices(raw_choices: Any) -> List[Dict[str, str]]:
    """Normalizes LLM-returned choices into [{value, label}, ...]."""
    cleaned: List[Dict[str, str]] = []
    if not isinstance(raw_choices, list):
        return cleaned
    for i, item in enumerate(raw_choices[:4]):
        if isinstance(item, dict) and (item.get("label") or item.get("value")):
            label = str(item.get("label") or item.get("value")).strip()
            val = str(item.get("value") or f"OPT_{i+1}").upper().replace(" ", "_")[:48]
            cleaned.append({"value": val, "label": label})
        elif isinstance(item, str) and item.strip():
            label = item.strip()
            val = re.sub(r"[^A-Z0-9_]", "_", label.upper())[:36].strip("_") or f"OPT_{i+1}"
            cleaned.append({"value": val, "label": label})
    return cleaned


class DynamicQuestionEngine:
    """Synthesizes dynamic clinical interview questions & follow-ups from live session state."""

    @staticmethod
    def generate_initial_clinical_questions(
        region_name: str,
        side: str,
        anatomical_structures: Dict[str, Any],
        points_summary: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Generates dynamic initial diagnostic questions + recommended movement
        for a selected 3D point or pain radiation line.
        """
        system_prompt = (
            "You are a senior orthopedic doctor interviewing a patient in second person ('Do you...'). "
            "Never ask about X-rays, MRI, or medicine. Only ask symptom & physical movement questions. "
            "Write prompt_hi in real everyday Devanagari Hindi. Output valid JSON only."
        )
        muscle = anatomical_structures.get("primary_muscle", region_name)
        nerve = anatomical_structures.get("innervation", "Local sensory nerve")
        user_prompt = (
            f"Target body region: {side} {region_name} (Tissue: {muscle}, Nerve: {nerve}). "
            f"{'Pain trajectory: ' + points_summary if points_summary else ''}\n"
            "Ask 1 focused clinical symptom question directly to the patient (with 3 short choices).\n"
            "Example JSON format:\n"
            '{"diagnostic_questions": [{"id": "Q1", "prompt_en": "Does twisting or squatting trigger a sharp catch?", '
            '"prompt_hi": "क्या पैर मोड़ने या बैठने पर घुटने के अंदर तेज चुभन या अटकन होती है?", '
            '"choices": [{"value": "SHARP_CATCH", "label": "Yes, sharp catch on twisting"}, '
            '{"value": "MILD_ACHE", "label": "Mild dull ache only"}, '
            '{"value": "NO_PAIN", "label": "No pain on movement"}]}]}'
        )

        parsed = _call_ollama_json(system_prompt, user_prompt, timeout=30.0, num_predict=650)
        if not parsed:
            return None

        raw_qs = parsed.get("diagnostic_questions") or parsed.get("questions") or []
        valid_qs: List[Dict[str, Any]] = []
        for idx, q in enumerate(raw_qs[:3], 1):
            if not isinstance(q, dict):
                continue
            p_en = str(q.get("prompt_en") or q.get("question_en") or "").strip()
            p_hi = str(q.get("prompt_hi") or q.get("question_hi") or "").strip()
            if not p_en:
                continue
            choices = _sanitize_choices(q.get("choices"))
            if len(choices) < 2:
                choices = [
                    {"value": "YES_SEVERE", "label": "Yes, severe pain / limitation (हाँ, तेज दर्द है)"},
                    {"value": "MODERATE_INTERMITTENT", "label": "Moderate or comes and goes (हल्का या बीच-बीच में)"},
                    {"value": "NO_ABSENT", "label": "No / not present (नहीं, ऐसा नहीं है)"},
                ]
            valid_qs.append({
                "id": str(q.get("id") or f"Q_DYN_{idx}"),
                "prompt_en": p_en,
                "prompt_hi": p_hi if _has_devanagari(p_hi) else None,
                "choices": choices,
            })

        parsed["diagnostic_questions"] = valid_qs
        return parsed if valid_qs else None

    @staticmethod
    def generate_next_followup_step(
        region_name: str,
        side: str,
        patient_age: Optional[int],
        patient_gender: Optional[str],
        qa_history: List[Dict[str, Any]],
        measurements: List[Dict[str, Any]],
        anatomical_structures: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Generates a dynamic context-aware follow-up question OR video movement test
        based on what the patient just answered (including voice transcript) and/or CV video metrics.
        """
        history_lines = []
        for item in qa_history[-6:]:
            ans = item.get("answer_summary") or item.get("response_choice") or item.get("response_boolean")
            txt = item.get("response_text")
            line = f"- Q ({item.get('title')}): {item.get('question_en')} -> Answer: {ans}"
            if txt:
                line += f" (Patient said: \"{txt}\")"
            history_lines.append(line)

        meas_lines = []
        for m in measurements[-2:]:
            meas_lines.append(
                f"- Video CV ({m.get('joint_name')}): ROM={m.get('range_of_motion_deg')}deg, "
                f"MaxFlex={m.get('maximum_flexion_deg')}deg, TermExt={m.get('terminal_extension_deg')}deg, "
                f"Quality={m.get('quality_rating')}"
            )

        muscle = (anatomical_structures or {}).get("primary_muscle", region_name)

        system_prompt = (
            "You are a senior orthopedic doctor conducting a live examination. "
            "Ask ONE sharp, non-repetitive clinical follow-up question to the patient in second person "
            "based strictly on their previous answers and video measurements. "
            "Do NOT ask about X-rays, scans, or prescriptions. Write natural Devanagari Hindi in question_hi. "
            "Output valid JSON only."
        )
        user_prompt = (
            f"Patient: {patient_age or 'Adult'}y {patient_gender or ''}, Pain Region: {side} {region_name} ({muscle}).\n"
            f"Prior Q&A History:\n" + ("\n".join(history_lines) or "None") + "\n"
            f"Video Movement Measurements:\n" + ("\n".join(meas_lines) or "No video recorded yet") + "\n\n"
            "Decide the next dynamic step and return JSON:\n"
            "{\n"
            "  \"needs_more_question\": true or false,\n"
            "  \"action_type\": \"QUESTION_CHOICE\" or \"VIDEO_MOVEMENT\",\n"
            "  \"title\": \"Short step title\",\n"
            "  \"operator_instruction\": \"Instruction for operator\",\n"
            "  \"question_en\": \"Direct question or movement instruction for patient\",\n"
            "  \"question_hi\": \"Natural Devanagari Hindi translation\",\n"
            "  \"target_joint\": \"KNEE|HIP|SPINE|CERVICAL|SHOULDER|ANKLE|ELBOW|WRIST\",\n"
            "  \"choices\": [{\"value\": \"CODE\", \"label\": \"Option label\"}]\n"
            "}"
        )

        parsed = _call_ollama_json(system_prompt, user_prompt, timeout=28.0, num_predict=600)
        if not parsed:
            return None

        if parsed.get("needs_more_question") is False:
            return {"needs_more_question": False}

        q_en = str(parsed.get("question_en") or "").strip()
        if not q_en:
            return None

        # Avoid repeating an already asked question
        prior_qs = {str(h.get("question_en") or "").strip().lower() for h in qa_history}
        if q_en.lower() in prior_qs:
            return None

        q_hi = str(parsed.get("question_hi") or "").strip()
        action_type = str(parsed.get("action_type") or "QUESTION_CHOICE").upper()
        if action_type not in ("QUESTION_CHOICE", "VIDEO_MOVEMENT", "QUESTION_BOOLEAN"):
            action_type = "QUESTION_CHOICE"

        choices = _sanitize_choices(parsed.get("choices"))
        if action_type == "QUESTION_CHOICE" and len(choices) < 2:
            choices = [
                {"value": "YES_REPRODUCED", "label": "Yes, symptom reproduced clearly (हाँ, साफ तौर पर महसूस हुआ)"},
                {"value": "MILD_UNCERTAIN", "label": "Mild or occasional sensation (हल्का या कभी-कभी)"},
                {"value": "NO_NOT_FELT", "label": "No, did not feel this (नहीं, ऐसा नहीं लगा)"},
            ]

        return {
            "needs_more_question": True,
            "action_type": action_type,
            "title": str(parsed.get("title") or "Dynamic Clinical Follow-Up"),
            "operator_instruction": str(
                parsed.get("operator_instruction")
                or "Ask the patient this dynamic follow-up question and record their response."
            ),
            "question_en": q_en,
            "question_hi": q_hi if _has_devanagari(q_hi) else None,
            "target_joint": str(parsed.get("target_joint") or "SPINE").upper(),
            "choices": choices,
        }


dynamic_question_engine = DynamicQuestionEngine()


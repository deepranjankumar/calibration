"""
Dynamic Clinical Question Engine
Generates context-aware, non-hardcoded diagnostic questions, red-flag safety screens,
movement prompts, and adaptive follow-up questions in English and Devanagari Hindi
using Ollama LLM, grounded on the patient's 3D pain coordinates, prior answers,
spoken transcript, and CV video angles.
"""

import json
import logging
import re
import urllib.request
from typing import Any, Dict, List, Optional

from app.config import settings

logger = logging.getLogger(__name__)

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_LATIN_RE = re.compile(r"[A-Za-z]")
_PLACEHOLDER_VALUES = {
    "CODE", "VALUE", "OPTION", "OPT", "CHOICE", "ANSWER", "SHORT_CODE",
    "SNAKE_CASE", "MEANINGFUL_SNAKE_CASE", "SHORT_SNAKE_CASE_ID",
    "UPPER_SNAKE_KEY", "PATIENT_FACING_OPTION", "DOCTORS_OBSERVATION",
    "KEY_1", "KEY_2", "KEY_3", "KEY_4",
}
_PLACEHOLDER_LABELS = {
    "patient-facing option",
    "patient facing option",
    "option label",
    "clear patient-facing answer option",
    "doctor's observation",
    "doctors observation",
    "option 1",
    "option 2",
    "short answer option",
}


def _has_devanagari(text: Optional[str]) -> bool:
    return bool(text and _DEVANAGARI_RE.search(text))


def _is_valid_english(text: Optional[str]) -> bool:
    if not text:
        return False
    return bool(_LATIN_RE.search(text)) and not _has_devanagari(text)


def _normalize_question(text: str) -> str:
    return re.sub(r"[^a-z0-9\s]", "", text.lower()).strip()


def _is_duplicate_question(candidate_en: str, qa_history: List[Dict[str, Any]]) -> bool:
    """Checks both exact and high-containment similarity against previously asked questions."""
    cand_norm = _normalize_question(candidate_en)
    if not cand_norm:
        return True
    cand_tokens = {w for w in cand_norm.split() if len(w) > 3}

    for h in qa_history:
        prev_q = str(h.get("question_en") or "").strip()
        prev_norm = _normalize_question(prev_q)
        if not prev_norm:
            continue
        if cand_norm == prev_norm or cand_norm in prev_norm or prev_norm in cand_norm:
            return True
        if cand_tokens:
            prev_tokens = {w for w in prev_norm.split() if len(w) > 3}
            if prev_tokens:
                containment = len(cand_tokens & prev_tokens) / min(len(cand_tokens), len(prev_tokens))
                if containment >= 0.70:
                    return True
    return False


def _call_ollama_json(
    system_prompt: str,
    user_prompt: str,
    timeout: float = 45.0,
    num_predict: int = 450,
    retries: int = 1,
) -> Optional[Dict[str, Any]]:
    """
    Calls Ollama /api/chat expecting strict JSON output.
    Retries on transient timeout or malformed JSON. Returns parsed dict or None.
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
        "options": {"num_predict": num_predict, "temperature": 0.3},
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

    for attempt in range(retries + 1):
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
            if isinstance(parsed, dict):
                return parsed
        except Exception as exc:
            logger.info(
                f"[DynamicQuestionEngine] Ollama attempt {attempt + 1}/{retries + 1} failed ({exc})"
            )
    return None


def _sanitize_choices(raw_choices: Any) -> List[Dict[str, str]]:
    """Normalizes LLM-returned choices into [{value, label, label_hi?}, ...] rejecting placeholder text."""
    cleaned: List[Dict[str, str]] = []
    seen_vals = set()
    seen_labels = set()
    if not isinstance(raw_choices, list):
        return cleaned

    for i, item in enumerate(raw_choices[:4]):
        label = ""
        label_hi = ""
        raw_val = ""
        if isinstance(item, dict):
            label = str(item.get("label") or item.get("text") or item.get("value") or "").strip()
            label_hi = str(item.get("label_hi") or "").strip()
            raw_val = str(item.get("value") or "").strip()
        elif isinstance(item, str):
            label = item.strip()

        if not label or label.upper() in _PLACEHOLDER_VALUES or label.lower() in _PLACEHOLDER_LABELS:
            continue
        if label.lower() in seen_labels:
            continue

        val = re.sub(r"[^A-Z0-9_]", "_", raw_val.upper()).strip("_")[:48]
        if not val or val in _PLACEHOLDER_VALUES or val in seen_vals:
            val = re.sub(r"[^A-Z0-9_]", "_", label.upper()).strip("_")[:36] or f"CHOICE_{i + 1}"
            if val in seen_vals:
                val = f"{val[:32]}_{i + 1}"

        seen_vals.add(val)
        seen_labels.add(label.lower())
        entry: Dict[str, str] = {"value": val, "label": label}
        if _has_devanagari(label_hi):
            entry["label_hi"] = label_hi
        cleaned.append(entry)

    return cleaned


class DynamicQuestionEngine:
    """Synthesizes dynamic clinical interview questions & follow-ups from live session state."""

    @staticmethod
    def generate_initial_clinical_questions(
        region_name: str,
        side: str,
        anatomical_structures: Dict[str, Any],
        points_summary: Optional[str] = None,
        point_coords: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Dynamically generates the initial clinical interview for a selected 3D point
        or pain trajectory:
        - red_flag: Region-specific emergency safety screen (English + Hindi)
        - diagnostic_questions: Targeted symptom/onset question with dynamic choices
        """
        system_prompt = (
            "You are a senior orthopedic doctor interviewing a patient in second person ('Do you...'). "
            "Questions MUST be strictly specific to the target body region and tissue — "
            "NEVER ask about unrelated body parts (e.g. never ask about bowel/bladder for knee/shoulder/arm pain). "
            "Never ask about X-rays, MRI, or medicine. "
            "Write question_en and prompt_en in ENGLISH only. "
            "Write question_hi and prompt_hi in simple everyday HINDI (Devanagari, NOT Marathi). "
            "Output compact valid JSON only."
        )

        muscle = anatomical_structures.get("primary_muscle", region_name)
        nerve = anatomical_structures.get("innervation", "Local sensory nerve")
        coord_str = ""
        if point_coords and isinstance(point_coords, dict):
            coord_str = (
                f" Point=[{float(point_coords.get('x', 0)):.2f}, "
                f"{float(point_coords.get('y', 0)):.2f}, "
                f"{float(point_coords.get('z', 0)):.2f}]."
            )

        user_prompt = (
            f"Target: {side} {region_name} (Tissue: {muscle}, Nerve: {nerve}).{coord_str}\n"
            f"{'Pain path: ' + points_summary + chr(10) if points_summary else ''}"
            "Return JSON with exactly these keys:\n"
            "{\n"
            '  "red_flag": {"condition": "<emergency condition for this region>", "question_en": "<English yes/no safety question>", "question_hi": "<Hindi Devanagari translation>"},\n'
            '  "diagnostic_questions": [{"id": "Q1", "prompt_en": "<English symptom question for this region>", "prompt_hi": "<Hindi Devanagari translation>", "choices": [{"value": "<KEY_1>", "label": "<English choice 1>", "label_hi": "<Hindi choice 1>"}, {"value": "<KEY_2>", "label": "<English choice 2>", "label_hi": "<Hindi choice 2>"}, {"value": "<KEY_3>", "label": "<English choice 3>", "label_hi": "<Hindi choice 3>"}]}]\n'
            "}"
        )

        parsed = _call_ollama_json(system_prompt, user_prompt, timeout=25.0, num_predict=280, retries=0) or {}

        # Normalize diagnostic questions
        raw_qs = parsed.get("diagnostic_questions") or parsed.get("questions") or []
        valid_qs: List[Dict[str, Any]] = []
        for idx, q in enumerate(raw_qs[:2], 1):
            if not isinstance(q, dict):
                continue
            p_en = str(q.get("prompt_en") or q.get("question_en") or "").strip()
            p_hi = str(q.get("prompt_hi") or q.get("question_hi") or "").strip()
            if not _is_valid_english(p_en) or len(p_en.split()) < 4:
                continue
            choices = _sanitize_choices(q.get("choices"))
            valid_qs.append({
                "id": str(q.get("id") or f"Q_DYN_{idx}"),
                "prompt_en": p_en,
                "prompt_hi": p_hi if _has_devanagari(p_hi) else None,
                "choices": choices if len(choices) >= 2 else [],
            })

        # Normalize red_flag
        rf_raw = parsed.get("red_flag")
        valid_rf: Optional[Dict[str, Any]] = None
        if isinstance(rf_raw, dict):
            rf_en = str(rf_raw.get("question_en") or "").strip()
            rf_hi = str(rf_raw.get("question_hi") or "").strip()
            if _is_valid_english(rf_en):
                valid_rf = {
                    "condition": str(rf_raw.get("condition") or f"Acute {region_name} Emergency").strip(),
                    "question_en": rf_en,
                    "question_hi": rf_hi if _has_devanagari(rf_hi) else None,
                    "alert_reason": str(rf_raw.get("alert_reason") or f"Positive red flag screen for {side} {region_name}.").strip(),
                }

        # If either diagnostic_questions or red_flag was omitted or invalid, do one focused call for the missing piece
        if not valid_qs:
            q_prompt = (
                f"Target: {side} {region_name} (Tissue: {muscle}, Nerve: {nerve}).{coord_str}\n"
                f"{'Path: ' + points_summary + chr(10) if points_summary else ''}"
                "Ask 1 focused symptom question in ENGLISH only (prompt_en), everyday HINDI in prompt_hi, and 3 distinct English choices.\n"
                'Return JSON: {"id": "Q1", "prompt_en": "...", "prompt_hi": "...", "choices": [{"value": "...", "label": "...", "label_hi": "..."}, {"value": "...", "label": "...", "label_hi": "..."}, {"value": "...", "label": "...", "label_hi": "..."}]}'
            )
            q_parsed = _call_ollama_json(system_prompt, q_prompt, timeout=18.0, num_predict=180, retries=0)
            if isinstance(q_parsed, dict):
                q_obj = (q_parsed.get("diagnostic_questions") or [q_parsed])[0] if isinstance(q_parsed.get("diagnostic_questions"), list) and q_parsed.get("diagnostic_questions") else q_parsed
                if isinstance(q_obj, dict):
                    p_en = str(q_obj.get("prompt_en") or q_obj.get("question_en") or "").strip()
                    p_hi = str(q_obj.get("prompt_hi") or q_obj.get("question_hi") or "").strip()
                    choices = _sanitize_choices(q_obj.get("choices"))
                    if _is_valid_english(p_en) and len(p_en.split()) >= 4:
                        valid_qs.append({
                            "id": str(q_obj.get("id") or "Q_DYN_1"),
                            "prompt_en": p_en,
                            "prompt_hi": p_hi if _has_devanagari(p_hi) else None,
                            "choices": choices if len(choices) >= 2 else [],
                        })

        if not valid_rf:
            rf_prompt = (
                f"Target: {side} {region_name} (Tissue: {muscle}, Nerve: {nerve}).{coord_str}\n"
                "Ask 1 urgent yes/no red-flag safety question specific to this region in ENGLISH (question_en) and everyday HINDI (question_hi).\n"
                'Return JSON: {"condition": "...", "question_en": "...", "question_hi": "..."}'
            )
            rf_parsed = _call_ollama_json(system_prompt, rf_prompt, timeout=15.0, num_predict=140, retries=0)
            if isinstance(rf_parsed, dict):
                rf_obj = rf_parsed.get("red_flag") if isinstance(rf_parsed.get("red_flag"), dict) else rf_parsed
                rf_en = str(rf_obj.get("question_en") or "").strip()
                rf_hi = str(rf_obj.get("question_hi") or "").strip()
                if _is_valid_english(rf_en):
                    valid_rf = {
                        "condition": str(rf_obj.get("condition") or f"Acute {region_name} Emergency").strip(),
                        "question_en": rf_en,
                        "question_hi": rf_hi if _has_devanagari(rf_hi) else None,
                        "alert_reason": str(rf_obj.get("alert_reason") or f"Positive red flag screen for {side} {region_name}.").strip(),
                    }

        result: Dict[str, Any] = {
            "diagnostic_questions": valid_qs,
            "red_flag": valid_rf,
            "differential_diagnosis": parsed.get("differential_diagnosis"),
            "clinical_pearl": parsed.get("clinical_pearl"),
        }

        return result if (valid_qs or valid_rf) else None

    @staticmethod
    def generate_next_followup_step(
        region_name: str,
        side: str,
        patient_age: Optional[int],
        patient_gender: Optional[str],
        qa_history: List[Dict[str, Any]],
        measurements: List[Dict[str, Any]],
        anatomical_structures: Optional[Dict[str, Any]] = None,
        selected_point: Optional[Dict[str, Any]] = None,
        conflict_notes: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Generates a dynamic context-aware follow-up question OR video movement test
        strictly based on what the patient answered (including voice transcript),
        selected 3D coordinates, CV video metrics, and any conflicting clinical findings.
        Returns None or {"needs_more_question": False} when no further question is needed.
        """
        history_lines = []
        for item in qa_history[-8:]:
            ans = item.get("answer_summary") or item.get("response_choice") or item.get("response_boolean")
            txt = item.get("response_text")
            line = f"- Q ({item.get('title')}): {item.get('question_en')} -> Answer: {ans}"
            if txt:
                line += f" (Patient said: \"{txt}\")"
            history_lines.append(line)

        meas_lines = []
        for m in measurements[-2:]:
            base_line = (
                f"- Video CV ({m.get('joint_name')}): ROM={m.get('range_of_motion_deg')}deg, "
                f"MaxFlex={m.get('maximum_flexion_deg')}deg, TermExt={m.get('terminal_extension_deg')}deg, "
                f"Quality={m.get('quality_rating')}"
            )
            kp = m.get("kinematic_profile") or {}
            active_moves = [
                f"{mv.get('label')}({mv.get('rom_deg')}deg)"
                for mv in (kp.get("body_movements") or [])
                if mv.get("is_active_movement")
            ][:5]
            if active_moves:
                base_line += f" | Active Body Movements: {', '.join(active_moves)}"
            meas_lines.append(base_line)

        muscle = (anatomical_structures or {}).get("primary_muscle", region_name)
        nerve = (anatomical_structures or {}).get("innervation", "")
        coord_info = ""
        if selected_point and isinstance(selected_point, dict):
            coord_info = (
                f", 3D Point=[{float(selected_point.get('x', 0)):.2f}, "
                f"{float(selected_point.get('y', 0)):.2f}, {float(selected_point.get('z', 0)):.2f}]"
            )

        system_prompt = (
            "You are a senior orthopedic doctor conducting a live examination loop (Questions <-> Movement Video Recording <-> Follow-up). "
            "Based strictly on the selected body region/points, prior Q&A answers, and all recorded body movements, decide ONE next step: "
            "(1) set action_type='VIDEO_MOVEMENT' if you need the operator to record a specific body movement video right now, "
            "(2) set action_type='QUESTION_CHOICE' or 'QUESTION_BOOLEAN' if you need a sharp non-repetitive clinical follow-up question "
            "(if video measurements exist, ask specifically what happened during the observed body movements), "
            "OR (3) set needs_more_question=false when evidence is sufficient to reach an accurate final decision. "
            "NEVER repeat or rephrase any question in Prior Q&A History. "
            "Write question_en and choice labels in ENGLISH only. Write question_hi in simple everyday HINDI (Devanagari, NOT Marathi). "
            "Output valid JSON only."
        )

        conflict_block = (
            f"Clinical Conflict to Clarify (you MUST set needs_more_question=true and ask a clarifying question): {conflict_notes}\n"
            if conflict_notes
            else ""
        )
        user_prompt = (
            f"Patient: {patient_age or 'Adult'}y {patient_gender or ''}, Pain Region: {side} {region_name} ({muscle}{', ' + nerve if nerve else ''}){coord_info}.\n"
            f"{conflict_block}"
            f"Prior Q&A History:\n" + ("\n".join(history_lines) or "None") + "\n"
            f"Video Movement Measurements:\n" + ("\n".join(meas_lines) or "No video recorded yet") + "\n\n"
            "Return JSON:\n"
            "{\n"
            '  "needs_more_question": true,\n'
            '  "action_type": "QUESTION_CHOICE",\n'
            '  "title": "<short step title>",\n'
            '  "operator_instruction": "<instruction for operator>",\n'
            '  "question_en": "<original English follow-up question tailored to this patient>",\n'
            '  "question_hi": "<Hindi Devanagari translation>",\n'
            '  "target_joint": "KNEE|HIP|SPINE|CERVICAL|SHOULDER|ANKLE|ELBOW|WRIST",\n'
            '  "choices": [{"value": "<CHOICE_A>", "label": "<specific English answer 1>", "label_hi": "<Hindi Devanagari translation 1>"}, {"value": "<CHOICE_B>", "label": "<specific English answer 2>", "label_hi": "<Hindi Devanagari translation 2>"}, {"value": "<CHOICE_C>", "label": "<specific English answer 3>", "label_hi": "<Hindi Devanagari translation 3>"}]\n'
            "}"
        )

        parsed = _call_ollama_json(system_prompt, user_prompt, timeout=24.0, num_predict=240, retries=0)
        if not parsed and not conflict_notes:
            return None

        if parsed and parsed.get("needs_more_question") is False and not conflict_notes:
            return {"needs_more_question": False}

        def _extract_valid_followup(obj: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
            if not isinstance(obj, dict):
                return None
            q_en = str(obj.get("question_en") or "").strip()
            if not _is_valid_english(q_en) or len(q_en.split()) < 4 or _is_duplicate_question(q_en, qa_history):
                return None
            q_hi = str(obj.get("question_hi") or "").strip()
            action_type = str(obj.get("action_type") or "QUESTION_CHOICE").upper()
            if action_type not in ("QUESTION_CHOICE", "VIDEO_MOVEMENT", "QUESTION_BOOLEAN"):
                action_type = "QUESTION_CHOICE"
            choices = _sanitize_choices(obj.get("choices"))
            if action_type == "QUESTION_CHOICE" and len(choices) < 2:
                if q_en.lower().startswith(("do ", "did ", "does ", "is ", "are ", "can ", "have ", "has ", "were ", "was ")):
                    action_type = "QUESTION_BOOLEAN"
                    choices = []
                else:
                    return None
            return {
                "needs_more_question": True,
                "action_type": action_type,
                "title": str(obj.get("title") or "Dynamic Clinical Follow-Up"),
                "operator_instruction": str(
                    obj.get("operator_instruction")
                    or "Ask the patient this dynamic follow-up question and record their response."
                ),
                "question_en": q_en,
                "question_hi": q_hi if _has_devanagari(q_hi) else None,
                "target_joint": str(obj.get("target_joint") or "KNEE").upper(),
                "choices": choices,
            }

        extracted = _extract_valid_followup(parsed)
        if extracted:
            return extracted

        # If a clinical conflict MUST be clarified, do one focused retry for a yes/no or choice question
        if conflict_notes:
            retry_prompt = (
                f"Region: {side} {region_name}. Conflict: {conflict_notes}.\n"
                "Ask ONE new clarifying yes/no or multiple-choice question in ENGLISH (question_en) and HINDI (question_hi) to resolve this discrepancy.\n"
                'Return JSON: {"title": "Conflict Clarification", "action_type": "QUESTION_BOOLEAN", "question_en": "...", "question_hi": "..."}'
            )
            retry_parsed = _call_ollama_json(system_prompt, retry_prompt, timeout=30.0, num_predict=250, retries=0)
            return _extract_valid_followup(retry_parsed)

        return None


dynamic_question_engine = DynamicQuestionEngine()

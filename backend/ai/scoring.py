from typing import List, Dict, Any
import re
import math

from core.exceptions import PipelineError


# ---------------------------------------------------------
# VIRALITY SIGNAL DICTIONARIES
# ---------------------------------------------------------
EMOTION_HIGH_INTENSITY = {
    "shocking", "insane", "crazy", "unbelievable", "wild",
    "secret", "exposed", "truth", "mistake", "warning"
}

ENGAGEMENT_PHRASES = {
    "you need to", "you should", "never do", "always do",
    "here's why", "what happens", "the reason"
}

POWER_WORDS = {
    "best", "worst", "top", "ultimate", "easy", "fast",
    "free", "proven", "guaranteed", "instant"
}


# ---------------------------------------------------------
# TEXT NORMALIZATION
# ---------------------------------------------------------
def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


# ---------------------------------------------------------
# FEATURE EXTRACTION
# ---------------------------------------------------------
def _extract_features(text: str) -> Dict[str, float]:
    """
    Extracts lightweight NLP features for scoring.
    """

    text_n = _normalize(text)
    words = text_n.split()

    if not words:
        return {
            "length": 0,
            "emotion": 0,
            "engagement": 0,
            "power": 0,
            "question": 0
        }

    emotion_score = sum(1 for w in words if w in EMOTION_HIGH_INTENSITY)
    power_score = sum(1 for w in words if w in POWER_WORDS)

    engagement_score = sum(
        1 for phrase in ENGAGEMENT_PHRASES
        if phrase in text_n
    )

    question_score = 1 if "?" in text else 0

    return {
        "length": len(words),
        "emotion": emotion_score,
        "engagement": engagement_score,
        "power": power_score,
        "question": question_score
    }


# ---------------------------------------------------------
# NORMALIZATION FUNCTION
# ---------------------------------------------------------
def _normalize_score(raw: float) -> float:
    return round(max(0.0, min(raw, 10.0)), 4)


# ---------------------------------------------------------
# MAIN SCORING ENGINE
# ---------------------------------------------------------
def score_segment(segment: Dict[str, Any]) -> float:
    """
    Computes virality score for a single transcript segment.
    Input:
        {
            "start": float,
            "end": float,
            "text": str
        }
    """

    try:
        text = segment.get("text", "")
        duration = segment.get("end", 0) - segment.get("start", 0)

        features = _extract_features(text)

        # -------------------------------------------------
        # BASE SIGNALS
        # -------------------------------------------------
        emotion_weight = features["emotion"] * 2.5
        engagement_weight = features["engagement"] * 3.0
        power_weight = features["power"] * 1.8
        question_weight = features["question"] * 1.2

        # -------------------------------------------------
        # DURATION OPTIMIZATION CURVE
        # Ideal clips: 5–45 seconds
        # -------------------------------------------------
        if duration < 3:
            duration_penalty = 2.0
        elif duration > 60:
            duration_penalty = 1.5
        else:
            duration_penalty = 0.0

        # -------------------------------------------------
        # LENGTH NORMALIZATION
        # -------------------------------------------------
        length_factor = math.log1p(features["length"]) / 3.0

        # -------------------------------------------------
        # FINAL SCORE COMPUTATION
        # -------------------------------------------------
        raw_score = (
            emotion_weight +
            engagement_weight +
            power_weight +
            question_weight +
            length_factor -
            duration_penalty
        )

        return _normalize_score(raw_score)

    except Exception as e:
        raise PipelineError(
            message=f"Scoring failed: {str(e)}",
            stage="scoring"
        )


# ---------------------------------------------------------
# BATCH SCORING ENGINE (WORKER OPTIMIZED)
# ---------------------------------------------------------
def score_segments(
    segments: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """
    Scores multiple transcript segments efficiently.
    Used in GPU/CPU worker pipelines.
    """

    try:
        results = []

        for seg in segments:
            score = score_segment(seg)

            results.append({
                **seg,
                "score": score
            })

        # Sort by virality potential (descending)
        results.sort(key=lambda x: x["score"], reverse=True)

        return results

    except Exception as e:
        raise PipelineError(
            message=f"Batch scoring failed: {str(e)}",
            stage="scoring"
        )


# ---------------------------------------------------------
# VIRAL CLIP RANKING STRATEGY (ADVANCED LAYER)
# ---------------------------------------------------------
def rank_for_virality(
    scored_segments: List[Dict[str, Any]],
    top_k: int = 5
) -> List[Dict[str, Any]]:
    """
    Final ranking layer for clipping pipeline.
    Applies:
    - score threshold filtering
    - top-K selection
    - stability bias for mid-length clips
    """

    try:
        filtered = [
            s for s in scored_segments
            if s.get("score", 0) > 1.5
        ]

        # stability bias: prefer mid-length clips
        for s in filtered:
            duration = s["end"] - s["start"]

            if 8 <= duration <= 40:
                s["score"] *= 1.1

        filtered.sort(key=lambda x: x["score"], reverse=True)

        return filtered[:top_k]

    except Exception as e:
        raise PipelineError(
            message=f"Ranking failed: {str(e)}",
            stage="scoring"
        )

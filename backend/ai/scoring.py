from typing import List, Dict, Any
import re
import math
import copy

from core.exceptions import PipelineError

# ---------------------------------------------------------
# VIRALITY SIGNAL DICTIONARIES & REGEX COMPILATION
# ---------------------------------------------------------
EMOTION_HIGH_INTENSITY = {
    "shocking", "insane", "crazy", "unbelievable", "wild",
    "secret", "exposed", "truth", "mistake", "warning",
    "hacks", "exposed", "unfiltered", "fail", "win"
}

# Pre-compiled word-boundary regular expressions to prevent substring leakage
ENGAGEMENT_REGEXES = [
    re.compile(r"\byou\s+need\s+to\b"),
    re.compile(r"\byou\s+should\b"),
    re.compile(r"\bnever\s+do\b"),
    re.compile(r"\balways\s+do\b"),
    re.compile(r"\bhere\s*s\s+why\b"), # Captures "here's why", "heres why", and "here s why"
    re.compile(r"\bwhat\s+happens\b"),
    re.compile(r"\bthe\s+reason\b")
]

POWER_WORDS = {
    "best", "worst", "top", "ultimate", "easy", "fast",
    "free", "proven", "guaranteed", "instant", "massive",
    "validated", "critical", "insider", "banned"
}


def _normalize(text: str) -> str:
    if not text:
        return ""
    # Strip non-alphanumeric chars except spaces and single quote boundaries
    clean_chars = re.sub(r"[^\w\s\']", "", text.strip().lower())
    return re.sub(r"\s+", " ", clean_chars)


def _extract_features(text: str) -> Dict[str, float]:
    """
    Extracts type-safe word boundary features for metric scoring pipelines.
    """
    text_n = _normalize(text)
    words = text_n.split()

    if not words:
        return {
            "length": 0.0,
            "emotion": 0.0,
            "engagement": 0.0,
            "power": 0.0,
            "question": 0.0
        }

    emotion_score = sum(1.0 for w in words if w in EMOTION_HIGH_INTENSITY)
    power_score = sum(1.0 for w in words if w in POWER_WORDS)
    engagement_score = sum(1.0 for rx in ENGAGEMENT_REGEXES if rx.search(text_n))
    
    # Check for original character flags before normalization wipes punctuation tags
    question_score = 1.0 if "?" in text else 0.0

    return {
        "length": float(len(words)),
        "emotion": emotion_score,
        "engagement": engagement_score,
        "power": power_score,
        "question": question_score
    }


def _normalize_score(raw: float) -> float:
    """
    Normalizes scores to fit a 0.0 - 100.0 dashboard scale contract.
    """
    return round(max(0.0, min(raw, 100.0)), 1)


def score_segment(segment: Dict[str, Any]) -> float:
    """
    Computes a composite virality score for a single transcript segment block.
    """
    try:
        text = segment.get("text", "")
        start = float(segment.get("start", 0.0))
        end = float(segment.get("end", 0.0))
        duration = end - start

        features = _extract_features(text)

        # Base Weight Calculations scaled to a 100-point max baseline
        emotion_weight = features["emotion"] * 25.0
        engagement_weight = features["engagement"] * 30.0
        power_weight = features["power"] * 18.0
        question_weight = features["question"] * 12.0

        # Logarithmic text length padding factor
        length_factor = (math.log1p(features["length"]) / 3.0) * 10.0

        # Duration Curve Penalization Matrix
        if duration < 4.0:
            duration_penalty = 20.0
        elif duration > 60.0:
            duration_penalty = 15.0
        else:
            duration_penalty = 0.0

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
            message=f"Segment structural scoring computation failure: {str(e)}",
            stage="scoring"
        )


def score_segments(segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Processes and scores raw batch segment arrays.
    """
    try:
        results = []
        for seg in segments:
            score = score_segment(seg)
            # Create a shallow dictionary copy to prevent mutation pollution
            scored_item = copy.copy(seg)
            scored_item["score"] = score
            results.append(scored_item)

        results.sort(key=lambda x: x["score"], reverse=True)
        return results

    except Exception as e:
        raise PipelineError(
            message=f"Batch processing pipeline score failure: {str(e)}",
            stage="scoring"
        )


def rank_for_virality(scored_segments: List[Dict[str, Any]], top_k: int = 5) -> List[Dict[str, Any]]:
    """
    Filters, biases, and orders top performing media frames without corrupting root references.
    """
    try:
        # Enforce threshold limits matching the updated 100-point scale limits
        filtered = [
            copy.copy(s) for s in scored_segments 
            if float(s.get("score", 0.0)) >= 15.0
        ]

        # Apply a non-destructive stability bias to preferred short-form duration ranges
        for s in filtered:
            duration = float(s.get("end", 0.0)) - float(s.get("start", 0.0))
            if 8.0 <= duration <= 40.0:
                s["score"] = _normalize_score(s["score"] * 1.1)

        filtered.sort(key=lambda x: x["score"], reverse=True)
        return filtered[:top_k]

    except Exception as e:
        raise PipelineError(
            message=f"Virality ranking optimization filter dropping: {str(e)}",
            stage="scoring"
        )

from typing import List, Dict, Any, Optional
import math
import re

from core.constants import MAX_CLIPS_PER_JOB
from core.exceptions import PipelineError


# ---------------------------------------------------------
# KEYWORD SIGNAL ENGINE (LIGHTWEIGHT HEURISTICS)
# ---------------------------------------------------------
HIGH_INTENT_PATTERNS = [
    r"\b(important|key|crucial|secret|hack|tip|strategy)\b",
    r"\b(you should|you must|never|always)\b",
    r"\b(this is why|the reason|what happens)\b",
    r"\b(shocking|insane|crazy|unbelievable)\b"
]


# ---------------------------------------------------------
# SENTENCE NORMALIZATION
# ---------------------------------------------------------
def _clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


# ---------------------------------------------------------
# INTENT SCORE (HEURISTIC VIRALITY ESTIMATOR)
# ---------------------------------------------------------
def _score_segment(text: str, duration: float) -> float:
    """
    Lightweight virality scoring function.
    Combines:
    - keyword intensity
    - text density
    - duration normalization
    """

    text_clean = _clean_text(text)

    keyword_score = 0

    for pattern in HIGH_INTENT_PATTERNS:
        if re.search(pattern, text_clean):
            keyword_score += 1.5

    # Avoid extremely short or long segments
    length_penalty = 0

    if duration < 2:
        length_penalty = 1.0
    elif duration > 60:
        length_penalty = 0.5

    # Text richness heuristic
    word_count = len(text_clean.split())
    richness = min(word_count / 20, 2.0)

    score = (keyword_score + richness) - length_penalty

    return round(max(score, 0.0), 4)


# ---------------------------------------------------------
# SEGMENT MERGING (SMOOTH CLIP BOUNDARIES)
# ---------------------------------------------------------
def _merge_segments(segments: List[Dict[str, Any]], max_gap: float = 1.5) -> List[Dict[str, Any]]:
    if not segments:
        return []

    merged = [segments[0].copy()]

    for seg in segments[1:]:
        last = merged[-1]

        gap = seg["start"] - last["end"]

        if gap <= max_gap:
            last["end"] = seg["end"]
            last["text"] += " " + seg["text"]
        else:
            merged.append(seg.copy())

    return merged


# ---------------------------------------------------------
# MAIN HIGHLIGHT ENGINE
# ---------------------------------------------------------
def extract_highlights(
    transcript: Dict[str, Any],
    max_clips: Optional[int] = None,
    min_score: float = 1.0
) -> List[Dict[str, Any]]:
    """
    Converts transcript into ranked highlight clips.
    Input:
        transcript:
            {
                "segments": [...],
                "text": "...",
                "language": "en"
            }
    Output:
        List of clip candidates sorted by score
    """

    try:
        segments = transcript.get("segments", [])

        if not segments:
            raise PipelineError(
                message="No transcript segments found",
                stage="highlight_detection"
            )

        scored_segments = []

        # -------------------------------------------------
        # SCORE EACH SEGMENT
        # -------------------------------------------------
        for seg in segments:
            duration = seg["end"] - seg["start"]

            score = _score_segment(seg["text"], duration)

            if score >= min_score:
                scored_segments.append({
                    "start": seg["start"],
                    "end": seg["end"],
                    "text": seg["text"],
                    "score": score,
                    "duration": duration
                })

        # -------------------------------------------------
        # SORT BY VIRAL POTENTIAL
        # -------------------------------------------------
        scored_segments.sort(key=lambda x: x["score"], reverse=True)

        # -------------------------------------------------
        # LIMIT CLIPS
        # -------------------------------------------------
        limit = max_clips or MAX_CLIPS_PER_JOB
        top_segments = scored_segments[:limit]

        # -------------------------------------------------
        # MERGE CLOSE SEGMENTS (NARRATIVE CONTINUITY)
        # -------------------------------------------------
        merged = _merge_segments(top_segments)

        # -------------------------------------------------
        # FINAL NORMALIZATION
        # -------------------------------------------------
        highlights = []

        for seg in merged:
            highlights.append({
                "start": round(seg["start"], 2),
                "end": round(seg["end"], 2),
                "score": seg.get("score", 0.0),
                "text": seg["text"],
                "duration": round(seg["end"] - seg["start"], 2)
            })

        return highlights

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Highlight extraction failed: {str(e)}",
            stage="highlight_detection"
        )


# ---------------------------------------------------------
# TIMED WINDOW HIGHLIGHTING (ALTERNATIVE STRATEGY)
# ---------------------------------------------------------
def sliding_window_highlights(
    transcript: Dict[str, Any],
    window_size: float = 30.0,
    step: float = 10.0
) -> List[Dict[str, Any]]:
    """
    Generates time-window based highlights.
    Useful for podcasts / long-form interviews.
    """

    try:
        segments = transcript.get("segments", [])

        if not segments:
            return []

        results = []

        max_time = max(seg["end"] for seg in segments)

        t = 0.0

        while t < max_time:

            window_segments = [
                s for s in segments
                if s["start"] >= t and s["start"] <= t + window_size
            ]

            if window_segments:
                combined_text = " ".join(s["text"] for s in window_segments)

                score = _score_segment(combined_text, window_size)

                results.append({
                    "start": round(t, 2),
                    "end": round(t + window_size, 2),
                    "score": score,
                    "text": combined_text
                })

            t += step

        results.sort(key=lambda x: x["score"], reverse=True)

        return results

    except Exception as e:
        raise PipelineError(
            message=f"Sliding window highlight failed: {str(e)}",
            stage="highlight_detection"
        )

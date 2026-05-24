from typing import List, Dict, Any, Optional

from core.exceptions import PipelineError
from core.constants import MAX_CLIPS_PER_JOB


# ---------------------------------------------------------
# SEGMENT CONFIGURATION
# ---------------------------------------------------------
MIN_CLIP_DURATION = 5.0
MAX_CLIP_DURATION = 60.0
MERGE_GAP_THRESHOLD = 1.2


# ---------------------------------------------------------
# UTILITY: DURATION CALCULATION
# ---------------------------------------------------------
def _duration(seg: Dict[str, Any]) -> float:
    return float(seg["end"]) - float(seg["start"])


# ---------------------------------------------------------
# UTILITY: SAFE TEXT CHECK
# ---------------------------------------------------------
def _is_valid_segment(seg: Dict[str, Any]) -> bool:
    return (
        seg.get("text") is not None and
        seg.get("start") is not None and
        seg.get("end") is not None
    )


# ---------------------------------------------------------
# MERGE CLOSE SEGMENTS (PRESERVE CONTEXT)
# ---------------------------------------------------------
def _merge_segments(segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if not segments:
        return []

    merged = [segments[0].copy()]

    for seg in segments[1:]:
        last = merged[-1]

        gap = seg["start"] - last["end"]

        # merge if close enough
        if gap <= MERGE_GAP_THRESHOLD:
            last["end"] = seg["end"]
            last["text"] += " " + seg["text"]
            last["score"] = max(last.get("score", 0), seg.get("score", 0))
        else:
            merged.append(seg.copy())

    return merged


# ---------------------------------------------------------
# SCORE-BASED SEGMENT FILTER
# ---------------------------------------------------------
def _filter_low_quality(segments: List[Dict[str, Any]], min_score: float = 1.0):
    return [
        s for s in segments
        if s.get("score", 0) >= min_score
    ]


# ---------------------------------------------------------
# CLIP BOUNDARY ENFORCEMENT
# ---------------------------------------------------------
def _enforce_duration_bounds(segment: Dict[str, Any]) -> Dict[str, Any]:
    duration = _duration(segment)

    if duration < MIN_CLIP_DURATION:
        segment["end"] = segment["start"] + MIN_CLIP_DURATION

    if duration > MAX_CLIP_DURATION:
        segment["end"] = segment["start"] + MAX_CLIP_DURATION

    return segment


# ---------------------------------------------------------
# MAIN SEGMENTATION ENGINE
# ---------------------------------------------------------
def generate_segments(
    scored_segments: List[Dict[str, Any]],
    max_clips: Optional[int] = None,
    min_score: float = 1.0
) -> List[Dict[str, Any]]:
    """
    Converts scored transcript segments into final clip boundaries.
    Input:
        [
            {
                "start": float,
                "end": float,
                "text": str,
                "score": float
            }
        ]
    Output:
        [
            {
                "start": float,
                "end": float,
                "text": str,
                "score": float,
                "duration": float
            }
        ]
    """

    try:
        if not scored_segments:
            raise PipelineError(
                message="No segments provided",
                stage="segmentation"
            )

        # -------------------------------------------------
        # VALIDATION FILTER
        # -------------------------------------------------
        valid_segments = [
            s for s in scored_segments
            if _is_valid_segment(s)
        ]

        # -------------------------------------------------
        # FILTER LOW QUALITY
        # -------------------------------------------------
        filtered = _filter_low_quality(valid_segments, min_score)

        if not filtered:
            return []

        # -------------------------------------------------
        # SORT BY VIRAL POTENTIAL
        # -------------------------------------------------
        filtered.sort(key=lambda x: x.get("score", 0), reverse=True)

        # -------------------------------------------------
        # LIMIT NUMBER OF CLIPS
        # -------------------------------------------------
        limit = max_clips or MAX_CLIPS_PER_JOB
        top_segments = filtered[:limit]

        # -------------------------------------------------
        # MERGE CONTEXTUAL SEGMENTS
        # -------------------------------------------------
        merged = _merge_segments(top_segments)

        # -------------------------------------------------
        # ENFORCE DURATION RULES
        # -------------------------------------------------
        final_segments = []

        for seg in merged:
            seg = _enforce_duration_bounds(seg)

            seg["duration"] = round(_duration(seg), 2)

            final_segments.append({
                "start": round(seg["start"], 2),
                "end": round(seg["end"], 2),
                "text": seg["text"],
                "score": round(seg.get("score", 0), 4),
                "duration": seg["duration"]
            })

        # -------------------------------------------------
        # FINAL SORTING BY QUALITY + LENGTH BALANCE
        # -------------------------------------------------
        final_segments.sort(
            key=lambda x: (x["score"] * 0.8 + min(x["duration"] / 30, 1.0) * 0.2),
            reverse=True
        )

        return final_segments

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Segmentation failed: {str(e)}",
            stage="segmentation"
        )


# ---------------------------------------------------------
# TIME-BASED FALLBACK SEGMENTER
# ---------------------------------------------------------
def fallback_time_segmentation(
    transcript: Dict[str, Any],
    window: float = 30.0
) -> List[Dict[str, Any]]:
    """
    Fallback segmentation when scoring is weak or unavailable.
    Uses simple time-window slicing.
    """

    try:
        segments = transcript.get("segments", [])

        if not segments:
            return []

        max_time = max(s["end"] for s in segments)

        output = []

        t = 0.0

        while t < max_time:

            window_segments = [
                s for s in segments
                if t <= s["start"] <= t + window
            ]

            if window_segments:
                text = " ".join(s["text"] for s in window_segments)

                output.append({
                    "start": round(t, 2),
                    "end": round(t + window, 2),
                    "text": text,
                    "score": 0.0,
                    "duration": window
                })

            t += window / 2

        return output

    except Exception as e:
        raise PipelineError(
            message=f"Fallback segmentation failed: {str(e)}",
            stage="segmentation"
        )

from typing import List, Dict, Any, Optional
import math
import re

from core.constants import MAX_CLIPS_PER_JOB
from core.exceptions import PipelineError


# ---------------------------------------------------------
# KEYWORD SIGNAL ENGINE (REFINED HEURISTICS)
# ---------------------------------------------------------
HIGH_INTENT_PATTERNS = [
    r"\b(important|key|crucial|secret|hack|tip|strategy|framework)\b",
    r"\b(you should|you must|never|always|stop doing)\b",
    r"\b(this is why|the reason|what happens|how I built)\b",
    r"\b(shocking|insane|crazy|unbelievable|mind-blowing)\b"
]


def _clean_text(text: str) -> str:
    if not text:
        return ""
    return re.sub(r"\s+", " ", text.strip().lower())


def _score_segment(text: str, duration: float) -> Dict[str, float]:
    """
    Computes a multi-dimensional virality matrix to fulfill frontend schema contracts.
    Returns composite metrics mapping from 0.0 to 100.0.
    """
    text_clean = _clean_text(text)
    if not text_clean:
        return {"viral": 0.0, "hook": 0.0, "emotion": 0.0, "retention": 0.0}

    keyword_matches = 0
    for pattern in HIGH_INTENT_PATTERNS:
        if re.search(pattern, text_clean):
            keyword_matches += 1

    # Text structural density tracking
    word_count = len(text_clean.split())
    words_per_second = word_count / max(duration, 0.1)
    
    # Base structural scoring calculations (Clamped normalized limits)
    hook_score = min(50.0 + (keyword_matches * 15.0), 100.0)
    emotion_score = min(40.0 + (keyword_matches * max(1.0, words_per_second)), 100.0)
    
    # Pace performance scoring penalty parameters
    retention_score = 90.0
    if words_per_second > 3.5 or words_per_second < 1.2:
        retention_score -= 25.0  # Penalize speech that is too fast or features dead space

    # Context length optimization penalties
    length_penalty = 0.0
    if duration < 5.0:
        length_penalty = 20.0
    elif duration > 65.0:
        length_penalty = 15.0

    composite_viral = ((hook_score * 0.4) + (emotion_score * 0.3) + (retention_score * 0.3)) - length_penalty
    composite_viral = max(0.0, min(100.0, composite_viral))

    return {
        "viral": round(composite_viral, 2),
        "hook": round(hook_score, 2),
        "emotion": round(emotion_score, 2),
        "retention": round(retention_score, 2)
    }


def _merge_segments(segments: List[Dict[str, Any]], max_gap: float = 2.0) -> List[Dict[str, Any]]:
    """
    Merges chronologically sequential elements to protect sentence integrity.
    """
    if not segments:
        return []

    # CRITICAL FIX: Re-sort segments chronologically to resolve the boundary overlap bug
    chronological_segments = sorted(segments, key=lambda x: x["start"])
    
    merged: List[Dict[str, Any]] = []
    
    for seg in chronological_segments:
        if not merged:
            merged.append(seg.copy())
            continue
            
        last = merged[-1]
        gap = seg["start"] - last["end"]

        # Enforce narrative merging rules and cap the total video clip size to 60 seconds
        if gap <= max_gap and (seg["end"] - last["start"]) <= 60.0:
            last["end"] = max(last["end"], seg["end"])
            last["text"] = f"{last['text'].strip()} {seg['text'].strip()}"
            # Average out the sub-metrics across merged clusters
            last["viral_scores"].append(seg["score_matrix"]["viral"])
        else:
            merged.append(seg.copy())

    return merged


def extract_highlights(
    transcript: Dict[str, Any],
    max_clips: Optional[int] = None,
    min_score: float = 40.0
) -> List[Dict[str, Any]]:
    """
    Extracts high-performing, chronologically stable highlights from video transcripts.
    """
    try:
        segments = transcript.get("segments", [])
        if not segments:
            raise PipelineError(message="No transcript segments found", stage="highlight_detection")

        candidates = []

        # Step 1: Initial pass to rank and evaluate independent track boundaries
        for seg in segments:
            start = float(seg["start"])
            end = float(seg["end"])
            duration = end - start
            
            if duration <= 0:
                continue

            metrics = _score_segment(seg["text"], duration)

            if metrics["viral"] >= min_score:
                candidates.append({
                    "start": start,
                    "end": end,
                    "text": seg["text"],
                    "score_matrix": metrics,
                    "viral_scores": [metrics["viral"]] # Seed array for composite tracking
                })

        if not candidates:
            return []

        # Step 2: Merge overlapping timelines using chronological sequencing
        merged_segments = _merge_segments(candidates)

        # Step 3: Map properties back to schema definitions
        highlights = []
        for seg in merged_segments:
            avg_viral = sum(seg["viral_scores"]) / len(seg["viral_scores"])
            duration = seg["end"] - seg["start"]
            
            # Recalculate context maps for merged text arrays
            final_metrics = _score_segment(seg["text"], duration)

            highlights.append({
                "start_time_seconds": round(seg["start"], 2),
                "end_time_seconds": round(seg["end"], 2),
                "duration_seconds": round(duration, 2),
                "title": f"Highlight Extraction ({int(seg['start'])}s - {int(seg['end'])}s)",
                "text": seg["text"].strip(),
                "viral_score": round(max(avg_viral, final_metrics["viral"]), 1),
                "hook_score": round(final_metrics["hook"], 1),
                "emotion_score": round(final_metrics["emotion"], 1),
                "retention_score": round(final_metrics["retention"], 1),
                "subtitle_density_pct": min(100, int(len(seg["text"].split()) * 1.2))
            })

        # Step 4: Sort descending by final viral potential and enforce allocation caps
        highlights.sort(key=lambda x: x["viral_score"], reverse=True)
        limit = max_clips or MAX_CLIPS_PER_JOB
        
        return highlights[:limit]

    except PipelineError:
        raise
    except Exception as e:
        raise PipelineError(
            message=f"Highlight extraction cluster drop: {str(e)}",
            stage="highlight_detection"
        )


def sliding_window_highlights(
    transcript: Dict[str, Any],
    window_size: float = 45.0,
    step: float = 15.0
) -> List[Dict[str, Any]]:
    """
    Generates time-window based highlights with built-in execution safeguards.
    """
    try:
        segments = transcript.get("segments", [])
        if not segments:
            return []

        results = []
        max_time = max(float(seg["end"]) for seg in segments)

        # Loop protection guard: Check step parameters to eliminate zero-division risks
        if step <= 0:
            step = 10.0

        t = 0.0
        while t < max_time:
            current_window_end = t + window_size
            
            window_segments = [
                s for s in segments
                if float(s["start"]) >= t and float(s["start"]) <= current_window_end
            ]

            if window_segments:
                combined_text = " ".join(s["text"].strip() for s in window_segments)
                metrics = _score_segment(combined_text, window_size)

                results.append({
                    "start_time_seconds": round(t, 2),
                    "end_time_seconds": round(current_window_end, 2),
                    "duration_seconds": round(window_size, 2),
                    "text": combined_text,
                    "viral_score": metrics["viral"],
                    "hook_score": metrics["hook"],
                    "emotion_score": metrics["emotion"],
                    "retention_score": metrics["retention"]
                })

            t += step

        results.sort(key=lambda x: x["viral_score"], reverse=True)
        return results

    except Exception as e:
        raise PipelineError(
            message=f"Sliding window pipeline crash: {str(e)}",
            stage="highlight_detection"
        )

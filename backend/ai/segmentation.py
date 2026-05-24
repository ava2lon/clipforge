from typing import List, Dict, Any, Optional
import copy

from core.exceptions import PipelineError
from core.constants import MAX_CLIPS_PER_JOB

# ---------------------------------------------------------
# METRIC BOUNDARIES & CONFIGURATIONS
# ---------------------------------------------------------
MIN_CLIP_DURATION = 5.0
MAX_CLIP_DURATION = 60.0
MERGE_GAP_THRESHOLD = 2.0  # Increased slightly to capture natural conversation pauses safely


def _duration(seg: Dict[str, Any]) -> float:
    return float(seg["end"]) - float(seg["start"])


def _is_valid_segment(seg: Dict[str, Any]) -> bool:
    try:
        return (
            seg.get("text") is not None and
            float(seg.get("start", -1)) >= 0 and
            float(seg.get("end", -1)) > float(seg.get("start", 0))
        )
    except (ValueError, TypeError):
        return False


def _merge_segments(segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Merges chronologically sequential tracking blocks to ensure narrative continuity.
    """
    if not segments:
        return []

    # CRITICAL FIX: Explicitly sort chronologically prior to grouping blocks
    chronological_segments = sorted(segments, key=lambda x: float(x["start"]))
    merged = [copy.deepcopy(chronological_segments[0])]

    for seg in chronological_segments[1:]:
        last = merged[-1]
        gap = float(seg["start"]) - float(last["end"])
        potential_duration = float(seg["end"]) - float(last["start"])

        # Merge segments if they fall within the threshold and don't exceed the max video duration
        if gap <= MERGE_GAP_THRESHOLD and potential_duration <= MAX_CLIP_DURATION:
            last["end"] = float(seg["end"])
            last["text"] = f"{last['text'].strip()} {seg['text'].strip()}".strip()
            # Calculate a rolling weighted average for the combined viral score
            last["score"] = round(max(float(last.get("score", 0.0)), float(seg.get("score", 0.0))), 2)
        else:
            merged.append(copy.deepcopy(seg))

    return merged


def _filter_low_quality(segments: List[Dict[str, Any]], min_score: float) -> List[Dict[str, Any]]:
    return [s for s in segments if float(s.get("score", 0.0)) >= min_score]


def _extend_boundaries_safely(
    segment: Dict[str, Any], 
    all_raw_segments: List[Dict[str, Any]]
) -> Dict[str, Any]:
    """
    CRITICAL FIX: Gracefully expands sub-optimal durations by absorbing 
    surrounding sentence blocks to protect transcription and timeline alignment.
    """
    seg_copy = copy.deepcopy(segment)
    duration = _duration(seg_copy)
    
    if duration >= MIN_CLIP_DURATION:
        return seg_copy

    needed_seconds = MIN_CLIP_DURATION - duration
    
    # Sort the source timeline array chronologically to safely locate neighbors
    timeline = sorted(all_raw_segments, key=lambda x: float(x["start"]))
    
    try:
        current_idx = next(
            i for i, s in enumerate(timeline) 
            if float(s["start"]) == float(seg_copy["start"])
        )
    except StopIteration:
        # Fallback to a basic safe padded offset if matching indexes aren't found
        seg_copy["end"] = float(seg_copy["start"]) + MIN_CLIP_DURATION
        return seg_copy

    # Attempt to consume the trailing context block first
    if current_idx + 1 < len(timeline):
        next_seg = timeline[current_idx + 1]
        seg_copy["end"] = float(next_seg["end"])
        seg_copy["text"] = f"{seg_copy['text'].strip()} {next_seg['text'].strip()}".strip()
        
    # If still too short, attempt to prepend the leading context block
    duration = _duration(seg_copy)
    if duration < MIN_CLIP_DURATION and current_idx - 1 >= 0:
        prev_seg = timeline[current_idx - 1]
        seg_copy["start"] = float(prev_seg["start"])
        seg_copy["text"] = f"{prev_seg['text'].strip()} {seg_copy['text'].strip()}".strip()

    # Ultimate fallback safety rail if the source video itself is too short
    if _duration(seg_copy) < MIN_CLIP_DURATION:
        seg_copy["end"] = float(seg_copy["start"]) + MIN_CLIP_DURATION

    return seg_copy


# ---------------------------------------------------------
# MAIN SEGMENTATION ROUTINE
# ---------------------------------------------------------
def generate_segments(
    scored_segments: List[Dict[str, Any]],
    max_clips: Optional[int] = None,
    min_score: float = 1.0
) -> List[Dict[str, Any]]:
    """
    Converts raw scored transcript segments into final, production-ready clip boundaries.
    """
    try:
        if not scored_segments:
            raise PipelineError(message="No segments provided", stage="segmentation")

        valid_segments = [s for s in scored_segments if _is_valid_segment(s)]
        filtered = _filter_low_quality(valid_segments, min_score)

        if not filtered:
            return []

        # Step 1: Isolate top-performing candidates based on raw viral score
        filtered.sort(key=lambda x: float(x.get("score", 0.0)), reverse=True)
        limit = max_clips or MAX_CLIPS_PER_JOB
        top_candidates = filtered[:limit]

        # Step 2: Merge contextual neighbors safely using chronological ordering
        merged = _merge_segments(top_candidates)

        # Step 3: Enforce duration boundaries and clean up text tracks
        final_segments = []
        for seg in merged:
            # Pass the complete valid collection map down to handle neighbor boundary extensions safely
            seg = _extend_boundaries_safely(seg, valid_segments)
            
            # Clamp the max duration limit cleanly
            if _duration(seg) > MAX_CLIP_DURATION:
                seg["end"] = float(seg["start"]) + MAX_CLIP_DURATION

            current_duration = _duration(seg)
            final_segments.append({
                "start": round(float(seg["start"]), 2),
                "end": round(float(seg["end"]), 2),
                "text": seg["text"].strip(),
                "score": round(float(seg.get("score", 0.0)), 1),
                "duration": round(current_duration, 2)
            })

        # Step 4: Re-sort based on a balanced quality-to-length ratio
        final_segments.sort(
            key=lambda x: (x["score"] * 0.8 + min(x["duration"] / 30.0, 1.0) * 0.2),
            reverse=True
        )

        return final_segments

    except PipelineError:
        raise
    except Exception as e:
        raise PipelineError(
            message=f"Segmentation pipeline engine drop: {str(e)}",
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
    Slices transcripts into uniform time blocks if scores are missing or flat.
    """
    try:
        segments = transcript.get("segments", [])
        if not segments:
            return []

        valid_segs = [s for s in segments if _is_valid_segment(s)]
        if not valid_segs:
            return []

        max_time = max(float(s["end"]) for s in valid_segs)
        output = []

        # CRITICAL FIX: Loop protection safety wall against zero-division errors
        local_window = max(MIN_CLIP_DURATION, window)
        step = local_window / 2.0

        t = 0.0
        while t < max_time:
            window_end = t + local_window
            
            window_segments = [
                s for s in valid_segs
                if t <= float(s["start"]) <= window_end
            ]

            if window_segments:
                combined_text = " ".join(s["text"].strip() for s in window_segments)

                output.append({
                    "start": round(t, 2),
                    "end": round(window_end, 2),
                    "text": combined_text.strip(),
                    "score": 0.0,
                    "duration": round(local_window, 2)
                })

            t += step

        return output

    except Exception as e:
        raise PipelineError(
            message=f"Fallback time window segmentation failed: {str(e)}",
            stage="segmentation"
        )

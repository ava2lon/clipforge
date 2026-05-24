import re
import logging
from typing import List, Dict, Any, Optional

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.subtitles")


# =========================================================
# OPERATIONAL TEXT METADATA CLEANING
# =========================================================
def _clean_text(text: str) -> str:
    """
    Sanitizes transcript text for subtitle rendering.
    """
    if not text:
        return ""
    text = re.sub(r"\s+", " ", text.strip())
    # Strip out non-printable ASCII characters and control blocks
    text = re.sub(r"[\x00-\x1F\x7F]", "", text)
    return text


# =========================================================
# STANDARD SRT TIMESTAMP CONVERSION FACTOR
# =========================================================
def _format_timestamp(seconds: float) -> str:
    """
    Converts floating point seconds into standard SRT layout: HH:MM:SS,mmm
    """
    seconds = max(0.0, seconds)
    millis = int(round((seconds - int(seconds)) * 1000))
    if millis >= 1000:
        seconds += 1
        millis = 0
        
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)

    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


# =========================================================
# DYNAMIC NATIVE ASS TIMESTAMP CONVERSION FACTOR
# =========================================================
def _ass_time(seconds: float) -> str:
    """
    Converts floating point seconds into ASS layout: H:MM:SS.cs
    """
    seconds = max(0.0, seconds)
    cs = int(round((seconds - int(seconds)) * 100))
    if cs >= 100:
        seconds += 1
        cs = 0
        
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)

    return f"{h}:{m:02}:{s:02}.{cs:02}"


# =========================================================
# HIGH ACCURACY SRT GENERATOR
# =========================================================
def generate_srt(segments: List[Dict[str, Any]]) -> str:
    """
    Generates standard sequentially indexed SRT file blocks out of 
    pre-split time matrices.
    """
    try:
        if not segments:
            return ""

        srt_blocks = []
        index = 1

        for seg in segments:
            # Check if granular word-level items are available
            words = seg.get("words", [])
            
            if words:
                # Group words into clean 4-word max blocks for dynamic caption display
                max_words_per_line = 4
                for i in range(0, len(words), max_words_per_line):
                    chunk_words = words[i:i + max_words_per_line]
                    start_time = _format_timestamp(chunk_words[0]["start"])
                    end_time = _format_timestamp(chunk_words[-1]["end"])
                    chunk_text = " ".join([w["word"] for w in chunk_words])
                    
                    srt_blocks.append(f"{index}\n{start_time} --> {end_time}\n{_clean_text(chunk_text)}\n")
                    index += 1
            else:
                # Fall back to standard segment boundaries if word arrays are missing
                start_time = _format_timestamp(seg["start"])
                end_time = _format_timestamp(seg["end"])
                text = _clean_text(seg.get("text", ""))
                
                if text:
                    srt_blocks.append(f"{index}\n{start_time} --> {end_time}\n{text}\n")
                    index += 1

        return "\n".join(srt_blocks)

    except Exception as exc:
        logger.error(f"Failed to generate compliant SRT stream payload: {str(exc)}")
        raise PipelineError(message=f"SRT generation failed: {str(exc)}", stage="subtitles")


# =========================================================
# DYNAMIC KINETIC ASS SUBTITLE GENERATOR
# =========================================================
def generate_ass(segments: List[Dict[str, Any]], highlight_color: str = "&H0000FFFF&") -> str:
    """
    Compiles Advanced SubStation Alpha scripts. Generates dynamic karaoke-style active 
    word highlights for short-form platforms (TikTok, Reels, Shorts).
    """
    try:
        header = (
            "[Script Info]\n"
            "Title: ClipForge AI Kinetic Subtitles\n"
            "ScriptType: v4.00+\n"
            "PlayResX: 1080\n"
            "PlayResY: 1920\n\n"
            "[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, "
            "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
            "Style: Default,Arial,24,&H00FFFFFF,&H00000000,&H00000000,1,3,0,2,10,10,250,1\n\n"
            "[Events]\n"
            "Format: Layer, Start, End, Style, Text\n"
        )

        events = []

        for seg in segments:
            words = seg.get("words", [])
            
            if not words:
                # Fallback layout: standard static positioning lines
                start = _ass_time(seg["start"])
                end = _ass_time(seg["end"])
                text = _clean_text(seg.get("text", ""))
                if text:
                    events.append(f"Dialogue: 0,{start},{end},Default,{text}")
                continue

            # Process word-level tracks to create custom highlighted subtitle blocks
            for target_idx, active_word in enumerate(words):
                start = _ass_time(active_word["start"])
                end = _ass_time(active_word["end"])
                
                line_assembly = []
                for current_idx, w in enumerate(words):
                    cleaned_word = _clean_text(w["word"])
                    # If this word is currently active, apply the custom highlight color tags
                    if current_idx == target_idx:
                        line_assembly.append(f"{{\\c{highlight_color}}}{cleaned_word}{{\\c}}")
                    else:
                        line_assembly.append(cleaned_word)

                text_payload = " ".join(line_assembly)
                events.append(f"Dialogue: 0,{start},{end},Default,{text_payload}")

        return header + "\n".join(events)

    except Exception as exc:
        logger.error(f"ASS generation tracking intercept caught an unexpected crash: {str(exc)}")
        raise PipelineError(message=f"ASS script execution generation failed: {str(exc)}", stage="subtitles")


# =========================================================
# REAL WORD-LEVEL TIMESTAMP EXTRACTION ENGINE
# =========================================================
def generate_word_level_subtitles(segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Extracts explicit, actual word-level timestamp data generated 
    directly by the Whisper audio model layer.
    """
    try:
        output_matrix = []

        for seg in segments:
            words = seg.get("words", [])
            
            if words:
                # Pull verified structural data records out of our models
                for w in words:
                    cleaned_word = _clean_text(w.get("word", or_word := w.get("text", "")))
                    if cleaned_word:
                        output_matrix.append({
                            "word": cleaned_word,
                            "start": round(float(w["start"]), 3),
                            "end": round(float(w["end"]), 3),
                            "probability": round(float(w.get("probability", 1.0)), 2)
                        })
            else:
                # Structural Fallback: linear division calculation loop
                text = _clean_text(seg.get("text", ""))
                words_list = text.split()
                
                if not words_list:
                    continue
                    
                seg_duration = max(0.1, float(seg["end"]) - float(seg["start"]))
                step = seg_duration / len(words_list)
                
                for idx, word in enumerate(words_list):
                    w_start = float(seg["start"]) + (idx * step)
                    w_end = w_start + step
                    output_matrix.append({
                        "word": word,
                        "start": round(w_start, 3),
                        "end": round(w_end, 3),
                        "probability": 1.0
                    })

        return output_matrix

    except Exception as exc:
        logger.critical(f"Word-level timing extraction pass hit a fatal exception: {str(exc)}")
        raise PipelineError(message=f"Word tracking array split extraction failure: {str(exc)}", stage="subtitles")

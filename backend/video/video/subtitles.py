from typing import List, Dict, Any, Optional
import re

from core.exceptions import PipelineError


# ---------------------------------------------------------
# TEXT CLEANING
# ---------------------------------------------------------
def _clean_text(text: str) -> str:
    """
    Sanitizes transcript text for subtitle rendering.
    Removes excessive whitespace and unsafe characters.
    """

    if not text:
        return ""

    text = re.sub(r"\s+", " ", text.strip())

    # remove unsupported control characters
    text = re.sub(r"[\x00-\x1F\x7F]", "", text)

    return text


# ---------------------------------------------------------
# TIME FORMATTER (SRT STANDARD)
# ---------------------------------------------------------
def _format_timestamp(seconds: float) -> str:
    """
    Converts seconds to SRT timestamp format:
    HH:MM:SS,mmm
    """

    millis = int((seconds - int(seconds)) * 1000)
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)

    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


# ---------------------------------------------------------
# WORD SEGMENT SPLITTER (READABILITY OPTIMIZER)
# ---------------------------------------------------------
def _split_long_text(text: str, max_words: int = 12) -> List[str]:
    """
    Splits long text into readable subtitle chunks.
    """

    words = text.split()

    if len(words) <= max_words:
        return [text]

    chunks = []
    for i in range(0, len(words), max_words):
        chunks.append(" ".join(words[i:i + max_words]))

    return chunks


# ---------------------------------------------------------
# SUBTITLE SEGMENT NORMALIZER
# ---------------------------------------------------------
def _normalize_segments(segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Ensures transcript segments are safe and consistent.
    """

    normalized = []

    for seg in segments:
        normalized.append({
            "start": float(seg["start"]),
            "end": float(seg["end"]),
            "text": _clean_text(seg.get("text", ""))
        })

    return normalized


# ---------------------------------------------------------
# SRT GENERATOR (CORE OUTPUT)
# ---------------------------------------------------------
def generate_srt(segments: List[Dict[str, Any]]) -> str:
    """
    Converts transcript segments into SRT subtitle format.
    """

    try:
        if not segments:
            return ""

        segments = _normalize_segments(segments)

        srt_blocks = []
        index = 1

        for seg in segments:

            start = _format_timestamp(seg["start"])
            end = _format_timestamp(seg["end"])

            chunks = _split_long_text(seg["text"])

            for chunk in chunks:

                block = f"{index}\n{start} --> {end}\n{chunk}\n"
                srt_blocks.append(block)

                index += 1

        return "\n".join(srt_blocks)

    except Exception as e:
        raise PipelineError(
            message=f"SRT generation failed: {str(e)}",
            stage="subtitles"
        )


# ---------------------------------------------------------
# ASS SUBTITLE GENERATOR (FOR STYLIZED RENDERING)
# ---------------------------------------------------------
def generate_ass(segments: List[Dict[str, Any]]) -> str:
    """
    Generates ASS subtitles (Advanced SubStation Alpha)
    for stylized TikTok / Shorts rendering.
    """

    try:
        if not segments:
            return ""

        segments = _normalize_segments(segments)

        header = """[Script Info]
Title: ClipForge AI Subtitles
ScriptType: v4.00+
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H00000000,1,2,0,2,10,10,30,1
[Events]
Format: Layer, Start, End, Style, Text
"""

        events = []

        for seg in segments:

            start = _ass_time(seg["start"])
            end = _ass_time(seg["end"])

            text = seg["text"]

            events.append(
                f"Dialogue: 0,{start},{end},Default,{text}"
            )

        return header + "\n".join(events)

    except Exception as e:
        raise PipelineError(
            message=f"ASS generation failed: {str(e)}",
            stage="subtitles"
        )


# ---------------------------------------------------------
# ASS TIME FORMATTER
# ---------------------------------------------------------
def _ass_time(seconds: float) -> str:
    """
    ASS format: H:MM:SS.cs (centiseconds)
    """

    cs = int((seconds - int(seconds)) * 100)
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)

    return f"{h}:{m:02}:{s:02}.{cs:02}"


# ---------------------------------------------------------
# WORD-LEVEL SUBTITLE GENERATOR (FUTURE SHORT-FORM MODE)
# ---------------------------------------------------------
def generate_word_level_subtitles(
    segments: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """
    Breaks subtitles into word-level timing units.
    Useful for:
    - karaoke-style captions
    - TikTok kinetic typography
    """

    try:
        output = []

        for seg in segments:

            text = _clean_text(seg.get("text", ""))
            words = text.split()

            if not words:
                continue

            duration = seg["end"] - seg["start"]
            word_duration = duration / len(words)

            for i, word in enumerate(words):

                start = seg["start"] + (i * word_duration)
                end = start + word_duration

                output.append({
                    "word": word,
                    "start": round(start, 3),
                    "end": round(end, 3)
                })

        return output

    except Exception as e:
        raise PipelineError(
            message=f"Word-level subtitle generation failed: {str(e)}",
            stage="subtitles"
        )

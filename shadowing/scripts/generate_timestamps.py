#!/usr/bin/env python3
"""
Generate word-aligned sentence and question timestamps for Windy TOEIC audio files.

Reads test data from ../../Data/<test>.txt (UTF-8 with BOM), aligns the official
transcripts of Part 1, Part 2, Part 3, and Part 4 against local MP3 files using
faster-whisper word timestamps + semi-global dynamic programming, and outputs
compact static JSON files into ../timestamps/<test>.json.

Zero modifications are made to any existing website files.
"""

from __future__ import annotations

import argparse
import glob
import html
import json
import os
import re
import ssl
import subprocess
import sys
import time
from difflib import SequenceMatcher
from typing import Any

import httpx2
import huggingface_hub
from faster_whisper import WhisperModel


def _configure_hf_http_client() -> None:
    """Avoid truststore SSLContext recursion on Windows Python 3.11."""
    def factory() -> httpx2.Client:
        return httpx2.Client(
            verify=ssl.create_default_context(),
            event_hooks={"request": [huggingface_hub.utils._http.hf_request_event_hook]},
            follow_redirects=True,
            timeout=None,
        )

    huggingface_hub.set_client_factory(factory)


# Common English abbreviations that must not trigger sentence splits
_ABBREVIATIONS = (
    "Mr", "Mrs", "Ms", "Dr", "Jr", "Sr", "Prof", "Inc", "Ltd", "Co", "Corp",
    "St", "Ave", "Rd", "Blvd", "vs", "etc", "No", "Fig", "Dept", "Est",
    "Jan", "Feb", "Mar", "Apr", "Aug", "Sept", "Sep", "Oct", "Nov", "Dec",
    "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun",
    "U.S", "U.K", "a.m", "p.m", "A.M", "P.M",
)

# Words/digits helpers for normalizing spoken vs written text
_SMALL_NUMS = {
    "zero": 0, "oh": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11,
    "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
    "seventeen": 17, "eighteen": 18, "nineteen": 19,
}
_TENS_NUMS = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50,
    "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
}
_ORDINALS = {
    "first": "1st", "second": "2nd", "third": "3rd", "fourth": "4th",
    "fifth": "5th", "sixth": "6th", "seventh": "7th", "eighth": "8th",
    "ninth": "9th", "tenth": "10th", "eleventh": "11th", "twelfth": "12th",
    "thirteenth": "13th", "fourteenth": "14th", "fifteenth": "15th",
    "twentieth": "20th", "thirtieth": "30th",
}
_HOMOPHONE_EQUIV = {
    "flour": "flower",
    "flower": "flower",
    "email": "email",
    "website": "website",
    "ok": "okay",
    "okay": "okay",
    "per": "per",
    "percent": "percent",
    "am": "am",
    "pm": "pm",
    "ms": "ms",
    "mr": "mr",
    "mrs": "mrs",
    "dr": "dr",
    "focal": "local",  # known OCR typo in ETS 2024 Test 3 (80-82)
}


def strip_tags(raw_html: str) -> str:
    text = re.sub(r"<[^>]+>", "", raw_html)
    text = html.unescape(text)
    text = text.replace("\xa0", " ")
    return re.sub(r"\s+", " ", text).strip()


def normalize_speaker_tag(raw_tag: str) -> str:
    tag = raw_tag.strip().rstrip(":")
    if "-" in tag:
        left, right = tag.split("-", 1)
        if len(right) <= 3:
            return f"{left.upper()}-{right.capitalize()}"
    return tag


def get_audio_duration(audio_path: str) -> float | None:
    try:
        out = subprocess.check_output(
            [
                "ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", audio_path,
            ],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return float(out)
    except Exception:
        return None


def _collapse_number_words(tokens: list[str]) -> list[str]:
    """Convert simple English number phrases ('thirty two', 'two hundred') to digits."""
    out: list[str] = []
    i = 0
    n = len(tokens)
    while i < n:
        w = tokens[i]
        if w in _ORDINALS:
            out.append(_ORDINALS[w])
            i += 1
            continue
        if w in _TENS_NUMS:
            val = _TENS_NUMS[w]
            if i + 1 < n and tokens[i + 1] in _SMALL_NUMS and 1 <= _SMALL_NUMS[tokens[i + 1]] <= 9:
                val += _SMALL_NUMS[tokens[i + 1]]
                i += 2
            else:
                i += 1
            out.append(str(val))
            continue
        if w in _SMALL_NUMS:
            val = _SMALL_NUMS[w]
            if i + 1 < n and tokens[i + 1] == "hundred":
                val *= 100
                i += 2
                if i < n and tokens[i] in _TENS_NUMS:
                    val += _TENS_NUMS[tokens[i]]
                    i += 1
                    if i < n and tokens[i] in _SMALL_NUMS and 1 <= _SMALL_NUMS[tokens[i]] <= 9:
                        val += _SMALL_NUMS[tokens[i]]
                        i += 1
                elif i < n and tokens[i] in _SMALL_NUMS:
                    val += _SMALL_NUMS[tokens[i]]
                    i += 1
                out.append(str(val))
                continue
            if i + 1 < n and tokens[i + 1] == "thousand":
                val *= 1000
                i += 2
                out.append(str(val))
                continue
            out.append(str(val))
            i += 1
            continue
        out.append(w)
        i += 1
    return out


def normalize_for_alignment(text: str, *, fix_ocr_l: bool = False) -> list[str]:
    """Normalize text into alignable lowercase word tokens."""
    t = html.unescape(text).replace("\xa0", " ")
    t = t.replace("\u2018", "'").replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    # Fix OCR typo where lowercase 'l' stands for pronoun 'I' or "I'm"/"It's"
    if fix_ocr_l:
        t = re.sub(r"\blt(['’]s)\b", r"it\1", t)
        t = re.sub(r"(^|[\s(>])l(\s+[a-z])", r"\1i\2", t)

    # Normalize common patterns before tokenization
    t = re.sub(r"\b([AaPp])\.\s*([Mm])\.", lambda m: f" {m.group(1).lower()}{m.group(2).lower()} ", t)
    t = re.sub(r"\be-mail\b", "email", t, flags=re.I)
    t = re.sub(r"\bWeb\s+site\b", "website", t, flags=re.I)
    t = t.replace("%", " percent ").replace("$", " dollars ")
    # Remove thousands comma inside numbers: 2,000 -> 2000
    t = re.sub(r"(?<=\d),(?=\d{3}\b)", "", t)
    # Handle hyphenated & slash compounds by splitting
    t = re.sub(r"[-/—–]", " ", t)
    # Strip possessives/contractions punctuation consistently, keeping apostrophe inside words first
    raw_words = re.findall(r"[A-Za-z0-9']+", t.lower())

    tokens: list[str] = []
    for rw in raw_words:
        rw = rw.strip("'")
        if not rw:
            continue
        rw = _HOMOPHONE_EQUIV.get(rw, rw)
        # Split apostrophes cleanly only for common suffixes? Actually keeping "don't" -> "dont" matches Whisper "don't" -> "dont"!
        clean_w = rw.replace("'", "")
        if clean_w:
            tokens.append(clean_w)

    tokens = _collapse_number_words(tokens)
    return tokens


def _protect_abbreviations(text: str) -> str:
    """Replace periods in abbreviations and decimals with a sentinel before sentence splitting."""
    dot_tok = "\uE000"
    # Protect 'a. m.' / 'p. m.' with space
    text = re.sub(r"\b([AaPp])\.\s+([Mm])\.", rf"\1{dot_tok} \2{dot_tok}", text)
    for abbr in _ABBREVIATIONS:
        escaped = re.escape(abbr).replace(r"\.", dot_tok)
        pattern = r"\b" + re.escape(abbr) + r"\."
        text = re.sub(pattern, abbr.replace(".", dot_tok) + dot_tok, text)
    # Protect decimals like 6.30 or 3.5
    text = re.sub(r"(\d)\.(\d)", rf"\1{dot_tok}\2", text)
    # Protect ellipsis '...'
    text = text.replace("...", dot_tok * 3)
    return text


def _restore_abbreviations(text: str) -> str:
    return text.replace("\uE000", ".")


def split_sentences_preserving_bold(turn_html: str) -> list[str]:
    """
    Split a dialogue turn HTML (containing optional <strong>...</strong> and <<Q:NN>> sentinels)
    into individual sentence HTML fragments while keeping <strong> tags balanced per sentence.
    """
    # Normalize <span> wrappers around <strong>
    h = re.sub(r"</?span[^>]*>", "", turn_html).strip()
    h = re.sub(r"<\s*b\b[^>]*>", "<strong>", h, flags=re.I)
    h = re.sub(r"<\s*/\s*b\s*>", "</strong>", h, flags=re.I)
    h = re.sub(r"<\s*strong\b[^>]*>", "<strong>", h, flags=re.I)
    h = re.sub(r"<\s*/\s*strong\s*>", "</strong>", h, flags=re.I)

    # Protect abbreviations only outside HTML tags
    parts = re.split(r"(<[^>]+>)", h)
    for idx in range(0, len(parts), 2):
        parts[idx] = _protect_abbreviations(parts[idx])
    protected = "".join(parts)

    # Walk text and split at sentence boundaries outside tags
    # Match [.!?]+ followed by optional closing quote/paren and optional </strong>, then whitespace or end
    sentences: list[str] = []
    cur: list[str] = []
    in_bold = False
    i = 0
    n = len(protected)

    while i < n:
        if protected[i] == "<":
            close_gt = protected.find(">", i)
            if close_gt == -1:
                cur.append(protected[i:])
                break
            tag = protected[i : close_gt + 1]
            if tag == "<strong>":
                if not in_bold:
                    in_bold = True
                    cur.append(tag)
            elif tag == "</strong>":
                if in_bold:
                    in_bold = False
                    cur.append(tag)
            else:
                cur.append(tag)
            i = close_gt + 1
            continue

        ch = protected[i]
        cur.append(ch)
        if ch in ".!?":
            # Consume consecutive .!? and optional closing quote/paren
            j = i + 1
            while j < n and protected[j] in '.!?"\u201d\u2019\')':
                cur.append(protected[j])
                j += 1
            # Peek past any immediate </strong> tag
            after_close = j
            consumed_close_bold = False
            if protected.startswith("</strong>", after_close):
                if in_bold:
                    cur.append("</strong>")
                    in_bold = False
                    consumed_close_bold = True
                after_close += len("</strong>")

            # Check if followed by whitespace or end-of-string
            if after_close == n or protected[after_close].isspace():
                # Ensure sentence actually has at least one spoken letter/digit (not just a stray symbol)
                raw_chunk = "".join(cur)
                if re.search(r"[A-Za-z0-9]", re.sub(r"<<Q:\d+>>|<[^>]+>", "", raw_chunk)):
                    if in_bold:
                        raw_chunk += "</strong>"
                    sentences.append(_restore_abbreviations(raw_chunk).strip())
                    cur = ["<strong>"] if in_bold else []
                    i = after_close
                    while i < n and protected[i].isspace():
                        i += 1
                    continue
                elif consumed_close_bold:
                    i = after_close
                    continue
            i = after_close if consumed_close_bold else j
            continue
        i += 1

    rem = "".join(cur).strip()
    if rem and re.search(r"[A-Za-z0-9]", re.sub(r"<<Q:\d+>>|<[^>]+>", "", rem)):
        if in_bold:
            rem += "</strong>"
        sentences.append(_restore_abbreviations(rem).strip())

    # Clean empty <strong></strong> tags
    cleaned = []
    for s in sentences:
        s = re.sub(r"<strong>\s*</strong>", "", s).strip()
        if s:
            cleaned.append(s)
    return cleaned


def parse_part1_segments(group: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str]]:
    sq = group["sub_questions"][0]
    q_num = re.search(r"\d+", sq["title"]).group(0)
    right_choice = next((c["choice"] for c in sq["choices"] if c.get("choice_right_answer")), None)

    exp = sq["explanation"]
    ps = re.findall(r"<p>(.*?)</p>", exp, flags=re.S | re.I)
    eng_block = ps[0] if ps else exp
    raw_lines = [ln.strip() for ln in re.split(r"<br\s*/?>", eng_block, flags=re.I) if ln.strip()]

    segments: list[dict[str, Any]] = []
    for ln in raw_lines:
        plain = strip_tags(ln)
        if re.fullmatch(r"\d+\.?", plain):
            continue
        m = re.match(r"^\(?([A-Da-d])\)?\.?\s*(.+)$", plain)
        if not m:
            continue
        letter = m.group(1).upper()
        body_text = m.group(2).strip()
        # Keep original bold/span styling but remove duplicate "(A) " inside HTML if rendered with label,
        # OR keep the full line HTML nicely formatted. Let's extract inner content after (A) cleanly:
        inner_html = re.sub(r"</?span[^>]*>", "", ln).strip()
        segments.append({
            "id": len(segments),
            "label": f"({letter})",
            "text": body_text,
            "html": inner_html,
            "qNums": [int(q_num)] if letter == right_choice else [],
            "isAnswer": letter == right_choice,
        })
    return segments, [q_num]


def parse_part2_segments(group: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str]]:
    sq = group["sub_questions"][0]
    q_num = re.search(r"\d+", sq["title"]).group(0)
    right_choice = next((c["choice"] for c in sq["choices"] if c.get("choice_right_answer")), None)

    exp = sq["explanation"]
    ps = re.findall(r"<p>(.*?)</p>", exp, flags=re.S | re.I)
    eng_block = ps[0] if ps else exp
    raw_lines = [ln.strip() for ln in re.split(r"<br\s*/?>", eng_block, flags=re.I) if ln.strip()]

    segments: list[dict[str, Any]] = []
    for idx_ln, ln in enumerate(raw_lines):
        plain = strip_tags(ln)
        inner_html = re.sub(r"</?span[^>]*>", "", ln).strip()
        if idx_ln == 0:
            body_text = re.sub(rf"^\s*{re.escape(q_num)}\.?\s*", "", plain).strip()
            segments.append({
                "id": len(segments),
                "label": f"{q_num}.",
                "text": body_text,
                "html": inner_html,
                "qNums": [int(q_num)],
                "isQuestion": True,
                "isAnswer": False,
            })
        else:
            m = re.match(r"^\(?([A-Ca-c])\)?\.?\s*(.+)$", plain)
            if not m:
                continue
            letter = m.group(1).upper()
            body_text = m.group(2).strip()
            segments.append({
                "id": len(segments),
                "label": f"({letter})",
                "text": body_text,
                "html": inner_html,
                "qNums": [int(q_num)] if letter == right_choice else [],
                "isQuestion": False,
                "isAnswer": letter == right_choice,
            })
    return segments, [q_num]


def parse_part34_segments(group: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str]]:
    sqs = group["sub_questions"]
    q_nums = [re.search(r"\d+", sq["title"]).group(0) for sq in sqs]
    last_exp = sqs[-1].get("explanation", "")

    # Exact same transcript extraction logic as thi.html
    clean = re.sub(r"(<br\s*/?>)\s*(?:>|&gt;)\s*", r"\1", last_exp, flags=re.I)
    clean = re.sub(r"(^|\n)\s*(?:>|&gt;)\s*", r"\1", clean)
    clean = re.sub(r"(</[a-zA-Z]+>)\s*(?:>|&gt;)\s*", r"\1", clean)

    m = re.search(r"(?:\([Dd]\)|[Dd]\.).*?(?:<br\s*/?>|</p>|</div>|\n|$)", clean, flags=re.I)
    trans = clean[m.end() :].strip() if m else ""
    ld = re.search(r"Lời dịch|Bản dịch", trans, flags=re.I)
    eng = trans[: ld.start()].strip() if ld else trans

    # Remove leading range header like <p><strong> 32-34</strong><br /> or <strong> 62-64</strong></p><p>
    eng = re.sub(
        r"^(?:<p[^>]*>)?\s*(?:<span[^>]*>)?\s*(?:<(?:strong|b)[^>]*>)?\s*\d+\s*[-–]\s*\d+\s*(?:</(?:strong|b)>)?\s*(?:</span>)?\s*(?:</p>|<br\s*/?>)*",
        "",
        eng,
        count=1,
        flags=re.I,
    )
    # Strip trailing empty <p> tags
    eng = re.sub(r"(?:</?p[^>]*>|\s)+$", "", eng, flags=re.I)
    eng = re.sub(r"^(?:<p[^>]*>|\s)+", "", eng, flags=re.I)

    # Split into speaker turns
    turns = [t.strip() for t in re.split(r"<br\s*/?>|</p>\s*<p[^>]*>", eng, flags=re.I) if t.strip()]

    q_alt = "|".join(re.escape(q) for q in q_nums)
    segments: list[dict[str, Any]] = []

    for turn in turns:
        t_clean = re.sub(r"</?span[^>]*>", "", turn).strip()
        t_clean = re.sub(r"</?p[^>]*>", "", t_clean).strip()
        if not t_clean:
            continue

        # Extract speaker tag if present (may appear right before or right inside <strong>)
        speaker = ""
        sp_match = re.match(
            r"^(\s*(?:<(?:strong|b)[^>]*>\s*)?)(M-[A-Za-z]{2}|W-[A-Za-z]{2}|Man\s*\d*|Woman\s*\d*)(?::|\s+)",
            t_clean,
            flags=re.I,
        )
        if sp_match:
            prefix_tags = sp_match.group(1)
            speaker = normalize_speaker_tag(sp_match.group(2)) + ":"
            t_clean = prefix_tags + t_clean[sp_match.end() :].lstrip()

        # Replace ONLY evidence question markers (from q_nums) with sentinel <<Q:NN>>
        # 1) Comma-separated markers like "95, 96 " inside <strong> or after opening tag / start
        def _replace_multi_marker(match: re.Match[str]) -> str:
            nums_raw = re.findall(rf"\b(?:{q_alt})\b", match.group(0))
            return "".join(f"<<Q:{nr}>>" for nr in nums_raw) + " "

        t_marked = re.sub(
            rf"(?:(?<=<strong>)|(?<=<b>)|(?<=^)|(?<=\s))\(?(?:{q_alt})\)?(?:\s*,\s*\(?(?:{q_alt})\)?)+\s*",
            _replace_multi_marker,
            t_clean,
        )
        # 2) Single evidence markers right after <strong>/<b>, inside (...), or glued before a word like "62Have", "63l", "80The"
        t_marked = re.sub(
            rf"(?:(?<=<strong>)|(?<=<b>))\s*\(?({q_alt})\)?(?=\s|[A-Za-z&#])",
            lambda m: f"<<Q:{m.group(1)}>>",
            t_marked,
        )
        t_marked = re.sub(
            rf"(?<!\d)\(({q_alt})\)\s*",
            lambda m: f"<<Q:{m.group(1)}>>",
            t_marked,
        )
        # Also catch mid-<strong> markers after punctuation/space like "...and<strong> 89 prices" or "... 81After"
        t_marked = re.sub(
            rf"(?<=\s)\s*({q_alt})(?=[A-Z]|l\b|lt['’]|we['’])",
            lambda m: f"<<Q:{m.group(1)}>>",
            t_marked,
        )
        t_marked = re.sub(
            rf"(?<=\s)\s*({q_alt})(?=\s+(?:the|a|an|to|i\b|it|we|you|they|my|our|why|how|what|when|where|if|for|in|on|at|with|let|please|there|this|that|many|price|prices|all|one|before|after|since|because))",
            lambda m: f"<<Q:{m.group(1)}>>",
            t_marked,
            flags=re.I,
        )

        sent_htmls = split_sentences_preserving_bold(t_marked)
        active_bold_q: list[int] = []

        for s_idx, sh in enumerate(sent_htmls):
            markers_here = [int(x) for x in re.findall(r"<<Q:(\d+)>>", sh)]
            if markers_here:
                seg_qnums = sorted(set(markers_here))
                active_bold_q = seg_qnums if "<strong>" in sh and sh.rstrip().endswith("</strong>") else seg_qnums
            elif sh.lstrip().startswith("<strong>") and active_bold_q:
                seg_qnums = list(active_bold_q)
            else:
                seg_qnums = []
                active_bold_q = []

            # Reset bold propagation if sentence doesn't end bold
            if not sh.rstrip().endswith("</strong>"):
                active_bold_q = []

            # Build display HTML with clean evidence badge pill
            disp_html = re.sub(
                r"<<Q:(\d+)>>\s*",
                lambda m: f'<span class="q-ev-badge">{m.group(1)}</span> ',
                sh,
            )
            # Build clean plain spoken text for alignment
            plain_no_marker = re.sub(r"<<Q:\d+>>\s*", "", sh)
            plain_text = strip_tags(plain_no_marker)
            # Clean known OCR typo in display only? Keep display faithful or clean 'lt’s' -> keep display clean?
            # We only fix OCR typo in alignment tokens; display stays faithful to original!

            segments.append({
                "id": len(segments),
                "speaker": speaker if s_idx == 0 else "",
                "text": plain_text,
                "html": disp_html,
                "qNums": seg_qnums,
            })

    return segments, q_nums


def transcribe_words(model: WhisperModel, audio_path: str) -> tuple[list[dict[str, Any]], float]:
    segs, info = model.transcribe(
        audio_path,
        language="en",
        word_timestamps=True,
        vad_filter=False,
        condition_on_previous_text=False,
    )
    words: list[dict[str, Any]] = []
    for seg in segs:
        if not seg.words:
            continue
        for w in seg.words:
            raw = w.word.strip()
            if not raw:
                continue
            norms = normalize_for_alignment(raw, fix_ocr_l=False)
            if not norms:
                continue
            s_t = float(w.start)
            e_t = max(s_t + 0.01, float(w.end))
            step = (e_t - s_t) / len(norms)
            for k, nw in enumerate(norms):
                words.append({
                    "w": nw,
                    "raw": raw,
                    "start": round(s_t + k * step, 3),
                    "end": round(s_t + (k + 1) * step, 3),
                })

    # Post-pass to collapse multi-word spoken numbers across adjacent Whisper words (e.g., "thirty" "two" -> "32")
    collapsed: list[dict[str, Any]] = []
    i = 0
    n = len(words)
    while i < n:
        w = words[i]["w"]
        if w in _ORDINALS:
            item = dict(words[i])
            item["w"] = _ORDINALS[w]
            collapsed.append(item)
            i += 1
            continue
        if w in _TENS_NUMS and i + 1 < n and words[i + 1]["w"] in _SMALL_NUMS and 1 <= _SMALL_NUMS[words[i + 1]["w"]] <= 9:
            val = _TENS_NUMS[w] + _SMALL_NUMS[words[i + 1]["w"]]
            collapsed.append({
                "w": str(val),
                "raw": f"{words[i]['raw']} {words[i+1]['raw']}",
                "start": words[i]["start"],
                "end": words[i + 1]["end"],
            })
            i += 2
            continue
        if w in _SMALL_NUMS and i + 1 < n and words[i + 1]["w"] == "hundred":
            val = _SMALL_NUMS[w] * 100
            end_t = words[i + 1]["end"]
            raw_s = f"{words[i]['raw']} {words[i+1]['raw']}"
            j = i + 2
            if j < n and words[j]["w"] in _TENS_NUMS:
                val += _TENS_NUMS[words[j]["w"]]
                end_t = words[j]["end"]
                raw_s += " " + words[j]["raw"]
                j += 1
                if j < n and words[j]["w"] in _SMALL_NUMS and 1 <= _SMALL_NUMS[words[j]["w"]] <= 9:
                    val += _SMALL_NUMS[words[j]["w"]]
                    end_t = words[j]["end"]
                    raw_s += " " + words[j]["raw"]
                    j += 1
            elif j < n and words[j]["w"] in _SMALL_NUMS:
                val += _SMALL_NUMS[words[j]["w"]]
                end_t = words[j]["end"]
                raw_s += " " + words[j]["raw"]
                j += 1
            collapsed.append({"w": str(val), "raw": raw_s, "start": words[i]["start"], "end": end_t})
            i = j
            continue
        if w in _SMALL_NUMS and i + 1 < n and words[i + 1]["w"] == "thousand":
            val = _SMALL_NUMS[w] * 1000
            collapsed.append({
                "w": str(val),
                "raw": f"{words[i]['raw']} {words[i+1]['raw']}",
                "start": words[i]["start"],
                "end": words[i + 1]["end"],
            })
            i += 2
            continue
        if w in _SMALL_NUMS or w in _TENS_NUMS:
            val = _SMALL_NUMS.get(w, _TENS_NUMS.get(w))
            item = dict(words[i])
            item["w"] = str(val)
            collapsed.append(item)
            i += 1
            continue
        collapsed.append(words[i])
        i += 1

    return collapsed, float(info.duration)


def trim_intro_outro(
    words: list[dict[str, Any]],
    part_type: str,
    q_nums: list[str],
    duration: float,
) -> list[dict[str, Any]]:
    """Slice Whisper words to remove TOEIC spoken intro and trailing Part 3/4 questions."""
    if not words:
        return words

    start_idx = 0
    end_idx = len(words)

    if part_type == "Part 1":
        # Skip "Number X. Look at the picture marked number X in your testbook."
        for i in range(min(22, len(words))):
            if words[i]["start"] > 12.0:
                break
            if words[i]["w"] in ("testbook", "book"):
                start_idx = i + 1
                break
        if start_idx == 0:
            for i in range(min(15, len(words) - 1)):
                if words[i]["w"] == "number" and words[i + 1]["w"] in q_nums:
                    start_idx = i + 2
    elif part_type == "Part 2":
        # Skip "Number X."
        for i in range(min(8, len(words) - 1)):
            if words[i]["start"] > 6.5:
                break
            if words[i]["w"] == "number" and (words[i + 1]["w"] in q_nums or words[i + 1]["w"].isdigit()):
                start_idx = i + 2
                break
        if start_idx == 0 and words[0]["w"] == "number":
            start_idx = 2 if len(words) > 2 else 1
    else:
        # Part 3 or Part 4
        # Intro ends after "refer to the following <noun> [and <noun>]." followed by a pause >= 0.40s
        for i in range(min(20, len(words))):
            if words[i]["start"] > 15.0:
                break
            if words[i]["w"] == "following":
                # Advance past noun(s) until a clear pause or sentence-ending punctuation
                j = i + 1
                while j < min(i + 8, len(words) - 1):
                    raw_end = words[j]["raw"].endswith((".", "!", "?"))
                    gap = words[j + 1]["start"] - words[j]["end"]
                    if raw_end or gap >= 0.35:
                        start_idx = j + 1
                        break
                    j += 1
                if start_idx == 0:
                    start_idx = min(i + 2, len(words))
                break

        # Outro starts at "Number <q1>" after at least 25% of audio duration (and pause >= 0.5s or matching q1)
        q_set = set(q_nums)
        min_outro_t = max(12.0, duration * 0.25)
        for i in range(start_idx, len(words) - 1):
            if words[i]["start"] < min_outro_t:
                continue
            if words[i]["w"] == "number" and words[i + 1]["w"] in q_set:
                end_idx = i
                break
        # Secondary check: "Number <any_digit>" after 35% duration preceded by a >= 0.6s pause
        if end_idx == len(words):
            for i in range(max(start_idx + 1, 1), len(words) - 1):
                if words[i]["start"] < duration * 0.35:
                    continue
                gap = words[i]["start"] - words[i - 1]["end"]
                if words[i]["w"] == "number" and words[i + 1]["w"].isdigit() and gap >= 0.6:
                    end_idx = i
                    break

    return words[start_idx:end_idx]


def _word_similarity_score(gt_w: str, wh_w: str) -> float:
    if gt_w == wh_w:
        return 3.0
    if len(gt_w) >= 3 and len(wh_w) >= 3 and (gt_w.startswith(wh_w) or wh_w.startswith(gt_w)):
        return 2.0
    ratio = SequenceMatcher(None, gt_w, wh_w).ratio()
    if ratio >= 0.72:
        return 2.0 * ratio
    return -1.5


def align_segments(
    segments: list[dict[str, Any]],
    words: list[dict[str, Any]],
    part_type: str,
    duration: float,
) -> tuple[list[dict[str, Any]], float]:
    """Semi-global Needleman-Wunsch DP alignment between GT tokens and Whisper words."""
    gt_tokens: list[tuple[str, int]] = []
    for seg in segments:
        toks = normalize_for_alignment(seg["text"], fix_ocr_l=True)
        for t in toks:
            gt_tokens.append((t, seg["id"]))

    m = len(gt_tokens)
    n = len(words)

    if m == 0 or n == 0:
        # Proportional fallback
        step = duration / max(1, len(segments))
        out = []
        for idx, s in enumerate(segments):
            ns = dict(s)
            ns["start"] = round(idx * step, 2)
            ns["end"] = round((idx + 1) * step, 2)
            out.append(ns)
        return out, 0.0

    # Tag isolated option markers ("a.", "b.", "c.", "d.") in Part 1/2 so skipping them costs 0
    is_option_letter = [False] * n
    if part_type in ("Part 1", "Part 2"):
        for j, w in enumerate(words):
            if w["w"] in ("a", "b", "c", "d") and re.fullmatch(r"[A-Da-d]\.?", w["raw"].strip()):
                is_option_letter[j] = True

    # DP tables: dp[i][j] = max score aligning gt[:i] with whisper[:j] (free leading gap in whisper)
    neg_inf = -1e9
    dp = [[neg_inf] * (n + 1) for _ in range(m + 1)]
    bt = [[0] * (n + 1) for _ in range(m + 1)]  # 1: diag, 2: up (skip gt), 3: left (skip whisper)

    for j in range(n + 1):
        dp[0][j] = 0.0

    gap_gt = -1.8
    gap_wh = -0.8

    for i in range(1, m + 1):
        dp[i][0] = dp[i - 1][0] + gap_gt
        bt[i][0] = 2
        gw = gt_tokens[i - 1][0]
        for j in range(1, n + 1):
            ww = words[j - 1]["w"]
            match_sc = -3.0 if is_option_letter[j - 1] else _word_similarity_score(gw, ww)
            s_diag = dp[i - 1][j - 1] + match_sc
            s_up = dp[i - 1][j] + gap_gt
            s_left = dp[i][j - 1] + (0.0 if is_option_letter[j - 1] else gap_wh)

            if s_diag >= s_up and s_diag >= s_left:
                dp[i][j] = s_diag
                bt[i][j] = 1
            elif s_up >= s_left:
                dp[i][j] = s_up
                bt[i][j] = 2
            else:
                dp[i][j] = s_left
                bt[i][j] = 3

    # Free trailing gap in whisper: pick best j in row m
    best_j = max(range(n + 1), key=lambda j: dp[m][j])

    # Backtrack
    seg_words: dict[int, list[dict[str, Any]]] = {s["id"]: [] for s in segments}
    matched_count = 0
    i, j = m, best_j
    while i > 0:
        move = bt[i][j]
        if move == 1:
            gw, seg_id = gt_tokens[i - 1]
            w_obj = words[j - 1]
            if _word_similarity_score(gw, w_obj["w"]) > 0:
                matched_count += 1
            seg_words[seg_id].append(w_obj)
            i -= 1
            j -= 1
        elif move == 2:
            i -= 1
        else:
            j -= 1

    match_ratio = matched_count / max(1, m)

    # Convert matched Whisper words per segment into clean monotonic [start, end]
    raw_bounds: list[tuple[float, float] | None] = []
    for s in segments:
        ws = sorted(seg_words[s["id"]], key=lambda x: x["start"])
        if ws:
            raw_bounds.append((ws[0]["start"], ws[-1]["end"]))
        else:
            raw_bounds.append(None)

    # Interpolate any missing segment bounds inside neighbor bounds
    min_bound = words[0]["start"]
    max_bound = words[-1]["end"]
    filled: list[list[float]] = [[0.0, 0.0] for _ in segments]

    for idx in range(len(segments)):
        if raw_bounds[idx] is not None:
            filled[idx] = [raw_bounds[idx][0], raw_bounds[idx][1]]
            continue
        # Find previous known end (including already-interpolated neighbors) and next known start
        prev_e = filled[idx - 1][1] if idx > 0 else min_bound
        next_s = max_bound
        nxt_idx = len(segments)
        for q in range(idx + 1, len(segments)):
            if raw_bounds[q] is not None:
                next_s = raw_bounds[q][0]
                nxt_idx = q
                break
        gap_count = max(1, nxt_idx - idx)
        span = max(0.3, next_s - prev_e)
        slice_dur = span / gap_count
        st = prev_e + 0.03
        en = min(next_s - 0.02, st + slice_dur)
        if en <= st:
            en = st + 0.25
        filled[idx] = [st, en]

    # Apply padding without causing overlaps
    padded: list[list[float]] = []
    for idx, (st, en) in enumerate(filled):
        prev_end = padded[-1][1] if idx > 0 else 0.0
        next_start = filled[idx + 1][0] if idx + 1 < len(filled) else duration
        new_st = max(prev_end, st - 0.06)
        new_en = min(duration, min(next_start - 0.02 if next_start > en + 0.04 else next_start, en + 0.14))
        if new_en <= new_st:
            new_en = min(duration, new_st + 0.2)
        padded.append([round(new_st, 2), round(new_en, 2)])

    out_segments: list[dict[str, Any]] = []
    for idx, s in enumerate(segments):
        ns = dict(s)
        ns["start"] = padded[idx][0]
        ns["end"] = padded[idx][1]
        out_segments.append(ns)

    return out_segments, match_ratio


def process_test(test_slug: str, root_dir: str, out_dir: str, model: WhisperModel) -> dict[str, Any]:
    data_path = os.path.join(root_dir, "Data", f"{test_slug}.txt")
    if not os.path.exists(data_path):
        raise FileNotFoundError(f"Data file not found: {data_path}")

    with open(data_path, encoding="utf-8-sig") as f:
        data = json.load(f)

    questions = data["data"]["data"]["questions"]
    groups_out: dict[str, Any] = {}
    qa_stats: list[tuple[int, str, float, int, float]] = []

    t0 = time.time()
    for group_idx, group in enumerate(questions):
        sqs = group.get("sub_questions") or []
        if not sqs:
            continue
        term = (sqs[0].get("term_name") or "").strip()
        if term not in ("Part 1", "Part 2", "Part 3", "Part 4"):
            continue

        audio_url = (group.get("audio_url") or "").strip()
        if not audio_url:
            continue
        rel_audio = audio_url.lstrip("./").replace("/", os.sep)
        audio_path = os.path.join(root_dir, rel_audio)
        if not os.path.exists(audio_path):
            print(f"[WARN] Missing audio for group {group_idx}: {audio_path}")
            continue

        if term == "Part 1":
            segments, q_nums = parse_part1_segments(group)
        elif term == "Part 2":
            segments, q_nums = parse_part2_segments(group)
        else:
            segments, q_nums = parse_part34_segments(group)

        words, duration = transcribe_words(model, audio_path)
        ff_dur = get_audio_duration(audio_path)
        if ff_dur:
            duration = ff_dur

        trimmed_words = trim_intro_outro(words, term, q_nums, duration)
        aligned_segments, match_ratio = align_segments(segments, trimmed_words, term, duration)

        # Build questionTimestamps map
        q_timestamps: dict[str, Any] = {}
        if term == "Part 1":
            qn = q_nums[0]
            ans_segs = [s for s in aligned_segments if s.get("isAnswer")]
            target = ans_segs[0] if ans_segs else aligned_segments[0]
            q_timestamps[qn] = {
                "start": target["start"],
                "end": target["end"],
                "segIds": [target["id"]],
            }
        elif term == "Part 2":
            qn = q_nums[0]
            q_seg = aligned_segments[0]
            ans_segs = [s for s in aligned_segments if s.get("isAnswer")]
            ans_seg = ans_segs[0] if ans_segs else aligned_segments[-1]
            q_timestamps[qn] = {
                "start": q_seg["start"],
                "end": q_seg["end"],
                "segIds": [q_seg["id"]],
                "answerStart": ans_seg["start"],
                "answerEnd": ans_seg["end"],
                "answerSegId": ans_seg["id"],
            }
        else:
            for idx_q, qn in enumerate(q_nums):
                q_int = int(qn)
                ev_segs = [s for s in aligned_segments if q_int in s.get("qNums", [])]
                if not ev_segs:
                    # Proportional fallback if marker missing
                    pos = min(len(aligned_segments) - 1, int((idx_q + 0.5) * len(aligned_segments) / max(1, len(q_nums))))
                    ev_segs = [aligned_segments[pos]]
                q_timestamps[qn] = {
                    "start": ev_segs[0]["start"],
                    "end": ev_segs[-1]["end"],
                    "segIds": [s["id"] for s in ev_segs],
                }

        groups_out[str(group_idx)] = {
            "part": term,
            "title": group.get("title", ""),
            "duration": round(duration, 2),
            "matchRatio": round(match_ratio, 3),
            "segments": aligned_segments,
            "questionTimestamps": q_timestamps,
        }
        qa_stats.append((group_idx, group.get("title", ""), match_ratio, len(aligned_segments), duration))
        print(
            f"  [{len(qa_stats):02d}] group={group_idx:02d} {term:<6} "
            f"segs={len(aligned_segments):2d} dur={duration:5.1f}s match={match_ratio*100:5.1f}% | {group.get('title', '')}"
        )

    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"{test_slug}.json")
    payload = {
        "test": test_slug,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "model": "base.en",
        "groupCount": len(groups_out),
        "groups": groups_out,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    elapsed = time.time() - t0
    avg_match = sum(x[2] for x in qa_stats) / max(1, len(qa_stats))
    worst = sorted(qa_stats, key=lambda x: x[2])[:5]
    total_segs = sum(x[3] for x in qa_stats)

    print("\n================ QA SUMMARY ================")
    print(f"Test: {test_slug} | Output: {out_path}")
    print(f"Groups aligned: {len(groups_out)} | Total segments: {total_segs} | Elapsed: {elapsed:.1f}s")
    print(f"Average word match ratio: {avg_match * 100:.1f}%")
    print("Worst 5 groups by match ratio:")
    for g_id, g_title, mr, sc, dur in worst:
        print(f"  - group={g_id} ({g_title}): {mr * 100:.1f}% ({sc} segs, {dur:.1f}s)")

    # Print sample detail dumps
    sample_keys = []
    for k, v in groups_out.items():
        if v["title"].endswith(("Part 1.1", "Part 2.7", "Part 3.32-34", "Part 3.62-64", "Part 4.71-73")):
            sample_keys.append(k)
    for k in sample_keys:
        g = groups_out[k]
        print(f"\n--- SAMPLE DUMP: group={k} {g['title']} (dur={g['duration']}s, match={g['matchRatio']*100:.1f}%) ---")
        for seg in g["segments"]:
            sp = f"[{seg['speaker']}] " if seg.get("speaker") else (f"[{seg['label']}] " if seg.get("label") else "")
            print(f"  #{seg['id']:02d} {seg['start']:6.2f}s -> {seg['end']:6.2f}s q={seg.get('qNums',[])} | {sp}{seg['text']}")
        print("  questionTimestamps:", g["questionTimestamps"])

    return payload


def main() -> None:
    script_dir = os.path.dirname(os.path.abspath(__file__))
    default_root = os.path.abspath(os.path.join(script_dir, "..", ".."))
    default_out = os.path.abspath(os.path.join(script_dir, "..", "timestamps"))

    parser = argparse.ArgumentParser(description="Generate synced timestamps for Windy TOEIC audio.")
    parser.add_argument("--test", default="ets-2024-test-3", help="Test slug (without .txt)")
    parser.add_argument("--root", default=default_root, help="Website root folder containing Data/ and Media/")
    parser.add_argument("--out", default=default_out, help="Output folder for timestamp JSON files")
    parser.add_argument("--model", default="base.en", help="faster-whisper model name")
    parser.add_argument("--all", action="store_true", help="Process all tests in Data/")
    args = parser.parse_args()

    _configure_hf_http_client()
    print(f"Loading faster-whisper model '{args.model}' (CPU int8, threads=8)...")
    try:
        model = WhisperModel(args.model, device="cpu", compute_type="int8", cpu_threads=8, local_files_only=True)
    except Exception:
        model = WhisperModel(args.model, device="cpu", compute_type="int8", cpu_threads=8)

    if args.all:
        data_files = sorted(glob.glob(os.path.join(args.root, "Data", "*.txt")))
        for fp in data_files:
            slug = os.path.splitext(os.path.basename(fp))[0]
            if slug == "grammar":
                continue
            print(f"\n=== Processing {slug} ===")
            process_test(slug, args.root, args.out, model)
    else:
        process_test(args.test, args.root, args.out, model)


if __name__ == "__main__":
    main()

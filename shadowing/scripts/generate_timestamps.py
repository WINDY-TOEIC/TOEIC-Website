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
import concurrent.futures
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


_VN_CHAR_RE = re.compile(
    r"[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]",
    re.I,
)
_VN_STRICT_RE = re.compile(
    r"[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳýỷỹỵ]",
    re.I,
)
_VN_STOPWORD_RE = re.compile(
    r"\b(?:là|của|và|đang|những|người|không|một|được|cho|này|trong|đã|sẽ|có|bạn|tôi|họ|chúng|làm|nói|về|với|khi|nào|ở|đây|đó|nên|vì|tại|sao|bao|nhiêu|vâng|chào|cảm|ơn|cô|anh|ông|bà|ngày|tháng|giờ|tới|đến|đi|hãy|xem|từ|lời dịch|bản dịch|tóm tắt)\b",
    re.I,
)


def is_vietnamese_line(plain: str) -> bool:
    if re.match(r"^(?:Lời dịch|Bản dịch|Tóm\s*tắt)\b", plain, flags=re.I):
        return True
    if len(_VN_CHAR_RE.findall(plain)) >= 2 and (_VN_STRICT_RE.search(plain) or _VN_STOPWORD_RE.search(plain)):
        return True
    if _VN_STRICT_RE.search(plain) and _VN_STOPWORD_RE.search(plain):
        return True
    return False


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
    tag = re.sub(r"\s+", "", raw_tag).rstrip(":")
    m = re.match(r"^([MWmw])[-–—]?([A-Za-z]{2,3})$", tag)
    if m:
        return f"{m.group(1).upper()}-{m.group(2).capitalize()}"
    return tag.upper() if len(tag) <= 2 else tag


def normalize_term_name(raw_term: str) -> str:
    m = re.match(r"^\s*part\s*([1-7])\s*$", raw_term or "", flags=re.I)
    if m:
        return f"Part {m.group(1)}"
    return (raw_term or "").strip()


def get_audio_duration(audio_path: str) -> float | None:
    try:
        import av
        with av.open(audio_path) as container:
            if container.duration:
                return float(container.duration) / 1_000_000.0
    except Exception:
        pass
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


def _extract_part12_eng_lines(exp: str) -> list[str]:
    ps = re.findall(r"<p[^>]*>(.*?)</p>", exp, flags=re.S | re.I)
    if ps:
        eng_ps: list[str] = []
        for p in ps:
            if is_vietnamese_line(strip_tags(p)):
                break
            eng_ps.append(p)
        eng_block = "<br />".join(eng_ps) if eng_ps else ps[0]
    else:
        eng_block = exp

    raw_lines = [ln.strip() for ln in re.split(r"<br\s*/?>", eng_block, flags=re.I) if ln.strip()]
    # Handle single-<p> EN+VN blocks and missing <br /> before (A)
    expanded: list[str] = []
    for idx_ln, ln in enumerate(raw_lines):
        plain = strip_tags(ln)
        if idx_ln > 0 and is_vietnamese_line(plain):
            break
        # If question + "(A) ..." got glued on line 0 without <br />, split cleanly before (A)
        m_glued = re.search(r"\s+(?=(?:<(?:strong|b)[^>]*>\s*)?\([Aa]\))", ln)
        if m_glued and not re.match(r"^\s*(?:<(?:strong|b)[^>]*>\s*)?\([Aa]\)", ln):
            expanded.append(ln[: m_glued.start()].strip())
            expanded.append(ln[m_glued.end() :].strip())
        else:
            expanded.append(ln)
    return expanded


def _extract_q_num(sq: dict[str, Any], group: dict[str, Any]) -> str:
    idx = sq.get("index")
    if isinstance(idx, int) and 1 <= idx <= 100:
        return str(idx)
    m = re.search(r"\d+", sq.get("title") or "")
    if m:
        return m.group(0)
    gt = group.get("title") or ""
    mg = re.search(r"\.(\d+)\s*$", gt)
    if mg:
        return mg.group(1)
    if idx:
        return str(idx)
    return "0"


def parse_part1_segments(group: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str]]:
    sq = group["sub_questions"][0]
    q_num = _extract_q_num(sq, group)
    right_choice = next((c["choice"] for c in sq["choices"] if c.get("choice_right_answer")), None)

    raw_lines = _extract_part12_eng_lines(sq["explanation"])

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
    q_num = _extract_q_num(sq, group)
    right_choice = next((c["choice"] for c in sq["choices"] if c.get("choice_right_answer")), None)

    raw_lines = [ln for ln in _extract_part12_eng_lines(sq["explanation"]) if not re.fullmatch(r"\d+\.?", strip_tags(ln))]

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
            m = re.match(r"^\(?([A-Da-d0])\)?\.?\s*(.+)$", plain)
            if not m:
                continue
            raw_let = m.group(1).upper()
            letter = "C" if raw_let == "0" else raw_let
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
    q_nums = [_extract_q_num(sq, group) for sq in sqs]
    last_exp = sqs[-1].get("explanation", "")

    # Exact same transcript extraction logic as thi.html, broadened for (Đ) / ( D)
    clean = re.sub(r"(<br\s*/?>)\s*(?:>|&gt;)\s*", r"\1", last_exp, flags=re.I)
    clean = re.sub(r"(^|\n)\s*(?:>|&gt;)\s*", r"\1", clean)
    clean = re.sub(r"(</[a-zA-Z]+>)\s*(?:>|&gt;)\s*", r"\1", clean)

    m = re.search(r"(?:\(\s*[DdĐđ]\s*\)|[DdĐđ]\.).*?(?:<br\s*/?>|</p>|</div>|\n|$)", clean, flags=re.I)
    trans = clean[m.end() :].strip() if m else ""
    ld = re.search(r"Lời dịch|Bản dịch", trans, flags=re.I)
    if ld:
        eng = trans[: ld.start()].strip()
    else:
        chunks = re.split(r"<br\s*/?>|</p>\s*<p[^>]*>|</div>\s*<div[^>]*>", trans, flags=re.I)
        eng_chunks: list[str] = []
        for ch in chunks:
            plain = strip_tags(ch)
            if not plain:
                continue
            if is_vietnamese_line(plain):
                break
            eng_chunks.append(ch)
        # Drop trailing bare range header like "32-34" that immediately precedes VN translation
        while eng_chunks and re.fullmatch(r"\d+\s*[-–]\s*\d+", strip_tags(eng_chunks[-1])):
            eng_chunks.pop()
        eng = "<br />".join(eng_chunks)

    # Remove leading range header like <p><strong> 32-34</strong><br /> or <div><strong>32-34</strong></div>
    eng = re.sub(
        r"^(?:\s|&nbsp;|<p[^>]*>|<div[^>]*>|<span[^>]*>|<(?:strong|b)[^>]*>)*\d+\s*[-–]\s*\d+(?:\s|&nbsp;|</p>|</div>|</span>|</(?:strong|b)>|<br\s*/?>)*",
        "",
        eng,
        count=1,
        flags=re.I,
    )
    eng = re.sub(r"(?:</?(?:p|div)[^>]*>|\s|&nbsp;)+$", "", eng, flags=re.I)
    eng = re.sub(r"^(?:</?(?:p|div)[^>]*>|\s|&nbsp;)+", "", eng, flags=re.I)

    # Deduplicate accidentally pasted identical <p> blocks (e.g. ets-2024-test-2 g=37)
    p_blocks = re.findall(r"<p[^>]*>.*?</p>", f"<p>{eng}</p>", flags=re.S | re.I)
    if len(p_blocks) >= 2:
        deduped_ps: list[str] = []
        seen_plains: set[str] = set()
        for pb in p_blocks:
            norm_pb = re.sub(r"^(?:\d+\s*[-–]\s*\d+\s*)+", "", strip_tags(pb)).strip().lower()
            if norm_pb and norm_pb in seen_plains:
                continue
            if norm_pb:
                seen_plains.add(norm_pb)
            deduped_ps.append(pb)
        if len(deduped_ps) < len(p_blocks):
            eng = "".join(deduped_ps)
            eng = re.sub(r"(?:</?(?:p|div)[^>]*>|\s)+$", "", eng, flags=re.I)
            eng = re.sub(r"^(?:</?(?:p|div)[^>]*>|\s)+", "", eng, flags=re.I)

    # Split into speaker turns
    turns = [t.strip() for t in re.split(r"<br\s*/?>|</p>\s*<p[^>]*>|</div>\s*<div[^>]*>", eng, flags=re.I) if t.strip()]

    q_alt = "|".join(re.escape(q) for q in q_nums)
    segments: list[dict[str, Any]] = []

    sp_re = re.compile(
        r"^(\s*(?:<(?:strong|b)[^>]*>\s*)*)([MW]\s*[-–—]\s*[A-Za-z]{2,4}\s*:?|[MW][1-3]?\s*:|[MW][1-3]?(?=\s*<|\s+[A-Z0-9\"'\u201c\u2018(\[])|[MW]\s+(?:Au|Am|Br|Cn)\s*:?|Man\s*\d*\s*:|Woman\s*\d*\s*:)"
    )

    for turn in turns:
        t_clean = re.sub(r"</?(?:span|p|div)[^>]*>", "", turn).replace("&nbsp;", " ").strip()
        # Strip stray leading closing bold tags when <strong> crossed <br />
        t_clean = re.sub(r"^(?:\s*</(?:strong|b)>\s*)+", "", t_clean, flags=re.I).strip()
        # Strip stray trailing opening bold tags if any
        t_clean = re.sub(r"(?:\s*<(?:strong|b)>\s*)+$", "", t_clean, flags=re.I).strip()
        plain_turn = strip_tags(t_clean)
        if not t_clean or not plain_turn or re.fullmatch(r"\d+\s*[-–]\s*\d+", plain_turn):
            continue

        # Extract speaker tag if present (handles M-Cn:, W:, W, M, M1, M<strong>, etc.)
        speaker = ""
        while True:
            sp_match = sp_re.match(t_clean)
            if not sp_match:
                break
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


def transcribe_words(
    model: WhisperModel,
    audio_path: str,
    beam_size: int = 1,
    stop_q_nums: list[str] | None = None,
    vad_filter: bool = False,
    relaxed: bool = False,
) -> tuple[list[dict[str, Any]], float]:
    extra_kw: dict[str, Any] = {}
    if relaxed:
        extra_kw = {
            "no_speech_threshold": 0.95,
            "log_prob_threshold": -2.5,
            "compression_ratio_threshold": 3.0,
        }
    else:
        extra_kw = {"temperature": 0.0}
    segs, info = model.transcribe(
        audio_path,
        language="en",
        beam_size=beam_size,
        word_timestamps=True,
        vad_filter=vad_filter,
        vad_parameters={"min_silence_duration_ms": 300, "speech_pad_ms": 250} if vad_filter else None,
        condition_on_previous_text=False,
        **extra_kw,
    )
    stop_q_set = set(stop_q_nums) if stop_q_nums else None
    words: list[dict[str, Any]] = []
    for seg in segs:
        if seg.words:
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
        # Early exit once Part 3/4 outro questions ("Number <q1>") start
        if stop_q_set and seg.start >= 16.0:
            seg_toks = normalize_for_alignment(seg.text, fix_ocr_l=False)
            hit_outro = False
            for idx_tok in range(len(seg_toks) - 1):
                if seg_toks[idx_tok] == "number" and seg_toks[idx_tok + 1] in stop_q_set:
                    hit_outro = True
                    break
            if hit_outro:
                break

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


_WORKER_MODEL: WhisperModel | None = None
_WORKER_BEAM: int = 1
_WORKER_VAD: bool = True


def _load_whisper_model(model_name: str, threads: int) -> WhisperModel:
    _configure_hf_http_client()
    try:
        return WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=threads, local_files_only=True)
    except Exception:
        return WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=threads)


def _init_worker(model_name: str, threads: int, beam_size: int, use_vad: bool) -> None:
    global _WORKER_MODEL, _WORKER_BEAM, _WORKER_VAD
    os.environ["OMP_NUM_THREADS"] = str(threads)
    os.environ["MKL_NUM_THREADS"] = str(threads)
    os.environ["OPENBLAS_NUM_THREADS"] = str(threads)
    _WORKER_BEAM = beam_size
    _WORKER_VAD = use_vad
    _WORKER_MODEL = _load_whisper_model(model_name, threads)


def _align_part2_by_spoken_markers(
    segments: list[dict[str, Any]],
    words: list[dict[str, Any]],
    duration: float,
) -> list[dict[str, Any]] | None:
    """Fallback for Part 2 when source EN transcript mismatches the audio completely."""
    if len(segments) != 4 or len(words) < 6:
        return None
    marker_idx: dict[str, int] = {}
    for j, w in enumerate(words):
        raw = w["raw"].strip()
        if w["w"] in ("a", "b", "c") and re.fullmatch(r"[A-Ca-c]\.?", raw):
            gap = (w["start"] - words[j - 1]["end"]) if j > 0 else 1.0
            if gap >= 0.45 or raw.endswith("."):
                marker_idx.setdefault(w["w"], j)
    if not all(k in marker_idx for k in ("a", "b", "c")):
        return None
    ia, ib, ic = marker_idx["a"], marker_idx["b"], marker_idx["c"]
    if not (0 < ia < ib < ic < len(words)):
        return None
    slices = [
        words[:ia],
        words[ia + 1 : ib] or [words[ia]],
        words[ib + 1 : ic] or [words[ib]],
        words[ic + 1 :] or [words[ic]],
    ]
    out: list[dict[str, Any]] = []
    prev_end = 0.0
    for idx, s in enumerate(segments):
        ws = slices[idx]
        st = max(prev_end, ws[0]["start"] - 0.06)
        en = min(duration, ws[-1]["end"] + 0.14)
        if en <= st:
            en = min(duration, st + 0.3)
        prev_end = en
        ns = dict(s)
        ns["start"] = round(st, 2)
        ns["end"] = round(en, 2)
        out.append(ns)
    return out


def _align_group_task(task: dict[str, Any]) -> tuple[int, dict[str, Any], tuple[int, str, float, int, float]]:
    assert _WORKER_MODEL is not None
    group_idx = task["group_idx"]
    term = task["term"]
    title = task["title"]
    audio_path = task["audio_path"]
    segments = task["segments"]
    q_nums = task["q_nums"]

    stop_q = q_nums if term in ("Part 3", "Part 4") else None
    words, duration = transcribe_words(
        _WORKER_MODEL,
        audio_path,
        beam_size=_WORKER_BEAM,
        stop_q_nums=stop_q,
        vad_filter=_WORKER_VAD,
    )
    ff_dur = get_audio_duration(audio_path)
    if ff_dur:
        duration = ff_dur

    trimmed_words = trim_intro_outro(words, term, q_nums, duration)
    aligned_segments, match_ratio = align_segments(segments, trimmed_words, term, duration)
    best_trimmed = trimmed_words

    if match_ratio < 0.78:
        words_novad, dur_novad = transcribe_words(
            _WORKER_MODEL,
            audio_path,
            beam_size=max(5, _WORKER_BEAM),
            stop_q_nums=stop_q,
            vad_filter=False,
            relaxed=True,
        )
        if not ff_dur:
            duration = dur_novad
        trimmed_novad = trim_intro_outro(words_novad, term, q_nums, duration)
        aligned_novad, ratio_novad = align_segments(segments, trimmed_novad, term, duration)
        if ratio_novad > match_ratio:
            aligned_segments, match_ratio, best_trimmed = aligned_novad, ratio_novad, trimmed_novad

    if term == "Part 2" and match_ratio < 0.35:
        spoken_p2 = _align_part2_by_spoken_markers(segments, best_trimmed, duration)
        if spoken_p2 is not None:
            aligned_segments = spoken_p2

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
                pos = min(len(aligned_segments) - 1, int((idx_q + 0.5) * len(aligned_segments) / max(1, len(q_nums))))
                ev_segs = [aligned_segments[pos]]
            q_timestamps[qn] = {
                "start": ev_segs[0]["start"],
                "end": ev_segs[-1]["end"],
                "segIds": [s["id"] for s in ev_segs],
            }

    group_entry = {
        "part": term,
        "title": title,
        "duration": round(duration, 2),
        "matchRatio": round(match_ratio, 3),
        "segments": aligned_segments,
        "questionTimestamps": q_timestamps,
    }
    stat = (group_idx, title, match_ratio, len(aligned_segments), duration)
    return group_idx, group_entry, stat


def collect_test_tasks(test_slug: str, root_dir: str) -> list[dict[str, Any]]:
    data_path = os.path.join(root_dir, "Data", f"{test_slug}.txt")
    if not os.path.exists(data_path):
        raise FileNotFoundError(f"Data file not found: {data_path}")

    with open(data_path, encoding="utf-8-sig") as f:
        data = json.load(f)

    questions = data["data"]["data"]["questions"]
    tasks: list[dict[str, Any]] = []
    for group_idx, group in enumerate(questions):
        sqs = group.get("sub_questions") or []
        if not sqs:
            continue
        term = normalize_term_name(sqs[0].get("term_name") or "")
        if term not in ("Part 1", "Part 2", "Part 3", "Part 4"):
            continue

        audio_url = (group.get("audio_url") or "").strip()
        if not audio_url:
            continue
        rel_audio = audio_url.lstrip("./").replace("/", os.sep)
        audio_path = os.path.join(root_dir, rel_audio)
        if not os.path.exists(audio_path):
            print(f"[WARN] Missing audio for {test_slug} group {group_idx}: {audio_path}")
            continue

        if term == "Part 1":
            segments, q_nums = parse_part1_segments(group)
        elif term == "Part 2":
            segments, q_nums = parse_part2_segments(group)
        else:
            segments, q_nums = parse_part34_segments(group)

        tasks.append({
            "group_idx": group_idx,
            "term": term,
            "title": group.get("title", ""),
            "audio_path": audio_path,
            "segments": segments,
            "q_nums": q_nums,
        })
    return tasks


def process_test(
    test_slug: str,
    root_dir: str,
    out_dir: str,
    executor: concurrent.futures.Executor | None = None,
    model: WhisperModel | None = None,
    beam_size: int = 1,
    model_name: str = "base.en",
    use_vad: bool = True,
    verbose_groups: bool = False,
) -> dict[str, Any]:
    tasks = collect_test_tasks(test_slug, root_dir)
    t0 = time.time()

    if executor is not None:
        results = list(executor.map(_align_group_task, tasks))
    else:
        global _WORKER_MODEL, _WORKER_BEAM, _WORKER_VAD
        _WORKER_MODEL = model
        _WORKER_BEAM = beam_size
        _WORKER_VAD = use_vad
        results = [_align_group_task(tk) for tk in tasks]

    results.sort(key=lambda x: x[0])
    groups_out: dict[str, Any] = {}
    qa_stats: list[tuple[int, str, float, int, float]] = []
    for idx_pos, (group_idx, group_entry, stat) in enumerate(results, 1):
        groups_out[str(group_idx)] = group_entry
        qa_stats.append(stat)
        if verbose_groups:
            _, title, mr, sc, dur = stat
            print(
                f"  [{idx_pos:02d}] group={group_idx:02d} {group_entry['part']:<6} "
                f"segs={sc:2d} dur={dur:5.1f}s match={mr*100:5.1f}% | {title}"
            )

    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"{test_slug}.json")
    payload = {
        "test": test_slug,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "model": model_name,
        "groupCount": len(groups_out),
        "groups": groups_out,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    elapsed = time.time() - t0
    avg_match = sum(x[2] for x in qa_stats) / max(1, len(qa_stats))
    worst = sorted(qa_stats, key=lambda x: x[2])[:3]
    total_segs = sum(x[3] for x in qa_stats)

    print(
        f"[DONE] {test_slug:<18} | groups={len(groups_out)} segs={total_segs:3d} "
        f"avg_match={avg_match*100:5.1f}% min_match={worst[0][2]*100:5.1f}% ({elapsed:5.1f}s)"
    )
    if verbose_groups:
        print("Worst 3 groups:")
        for g_id, g_title, mr, sc, dur in worst:
            print(f"  - group={g_id} ({g_title}): {mr * 100:.1f}% ({sc} segs, {dur:.1f}s)")
    return payload


def resolve_test_slugs(args: argparse.Namespace, root_dir: str) -> list[str]:
    if args.all:
        files = sorted(glob.glob(os.path.join(root_dir, "Data", "*.txt")))
        return [os.path.splitext(os.path.basename(fp))[0] for fp in files if os.path.basename(fp) != "grammar.txt"]
    if args.series:
        prefixes = [p.strip().lower() for p in args.series.split(",") if p.strip()]
        slugs: list[str] = []
        for pref in prefixes:
            for t in range(1, 11):
                cand = f"{pref}-test-{t}"
                if os.path.exists(os.path.join(root_dir, "Data", f"{cand}.txt")):
                    slugs.append(cand)
        return slugs
    if args.tests:
        return [t.strip() for t in args.tests.split(",") if t.strip()]
    return [args.test]


def main() -> None:
    script_dir = os.path.dirname(os.path.abspath(__file__))
    default_root = os.path.abspath(os.path.join(script_dir, "..", ".."))
    default_out = os.path.abspath(os.path.join(default_root, "timestamps"))

    parser = argparse.ArgumentParser(description="Generate synced timestamps for Windy TOEIC audio.")
    parser.add_argument("--test", default="ets-2024-test-3", help="Single test slug (without .txt)")
    parser.add_argument("--tests", default="", help="Comma-separated test slugs")
    parser.add_argument("--series", default="", help="Comma-separated prefixes, e.g. ets-2026,ets-2024,ets-2023")
    parser.add_argument("--root", default=default_root, help="Website root folder containing Data/ and Media/")
    parser.add_argument("--out", default=default_out, help="Output folder for timestamp JSON files")
    parser.add_argument("--model", default="base.en", help="faster-whisper model name")
    parser.add_argument("--workers", type=int, default=4, help="Parallel worker processes")
    parser.add_argument("--threads", type=int, default=2, help="CPU threads per worker")
    parser.add_argument("--beam-size", type=int, default=1, help="Whisper beam size (1=greedy fast)")
    parser.add_argument("--vad", dest="vad", action="store_true", default=True, help="Enable Silero VAD filter (default: enabled)")
    parser.add_argument("--no-vad", dest="vad", action="store_false", help="Disable Silero VAD filter")
    parser.add_argument("--skip-existing", action="store_true", help="Skip tests whose output JSON already exists")
    parser.add_argument("--parse-only", action="store_true", help="Dry-run transcript parser audit without running Whisper")
    parser.add_argument("--all", action="store_true", help="Process all tests in Data/")
    args = parser.parse_args()

    slugs = resolve_test_slugs(args, args.root)
    if args.parse_only:
        total_groups = 0
        anomalies: list[str] = []
        for slug in slugs:
            tasks = collect_test_tasks(slug, args.root)
            total_groups += len(tasks)
            for tk in tasks:
                segs = tk["segments"]
                expected_min = 4 if tk["term"] in ("Part 1", "Part 2") else 3
                tot_chars = sum(len(s["text"]) for s in segs)
                if len(segs) < expected_min or tot_chars < 40:
                    anomalies.append(f"{slug} g={tk['group_idx']} ({tk['title']}): segs={len(segs)} chars={tot_chars}")
        print(f"Parse audit across {len(slugs)} tests: {total_groups} groups parsed, {len(anomalies)} anomalies.")
        for a in anomalies[:20]:
            print("  ANOMALY:", a)
        return

    pending: list[str] = []
    for slug in slugs:
        out_fp = os.path.join(args.out, f"{slug}.json")
        if args.skip_existing and os.path.exists(out_fp):
            print(f"[SKIP] {slug} (already exists)")
            continue
        pending.append(slug)

    if not pending:
        print("Nothing to generate; all selected tests already exist.")
        return

    print(
        f"Generating {len(pending)} tests with model={args.model}, workers={args.workers}, "
        f"threads={args.threads}, beam={args.beam_size}, vad={args.vad}..."
    )
    verbose_groups = (len(pending) == 1)

    if args.workers > 1:
        with concurrent.futures.ProcessPoolExecutor(
            max_workers=args.workers,
            initializer=_init_worker,
            initargs=(args.model, args.threads, args.beam_size, args.vad),
        ) as ex:
            for slug in pending:
                process_test(
                    slug, args.root, args.out,
                    executor=ex, beam_size=args.beam_size,
                    model_name=args.model, use_vad=args.vad, verbose_groups=verbose_groups,
                )
    else:
        os.environ["OMP_NUM_THREADS"] = str(args.threads)
        os.environ["MKL_NUM_THREADS"] = str(args.threads)
        os.environ["OPENBLAS_NUM_THREADS"] = str(args.threads)
        model = _load_whisper_model(args.model, args.threads)
        for slug in pending:
            process_test(
                slug, args.root, args.out,
                model=model, beam_size=args.beam_size,
                model_name=args.model, use_vad=args.vad, verbose_groups=verbose_groups,
            )


if __name__ == "__main__":
    main()

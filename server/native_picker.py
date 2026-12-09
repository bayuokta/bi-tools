"""Dialog pemilih berkas Windows milik proses server.

Browser tidak memberi path asli dari ``<input type=file>``, jadi dialog
dibuka di komputer yang menjalankan server (hanya ``127.0.0.1``). Bila dialog
tidak tersedia (platform lain, sesi tanpa desktop, atau dialog lain sedang
terbuka), ``fallback`` dikembalikan supaya UI memakai penjelajah halaman.
"""

from __future__ import annotations

import ctypes
import os
import threading
from pathlib import Path
from typing import Any

MAX_PATH_CHARS = 32768

# Satu dialog pada satu waktu; permintaan kedua memakai penjelajah halaman.
_LOCK = threading.Lock()

FILE_LABELS = {
    ".pbix": "Power BI report",
    ".xlsx": "Excel workbook",
    ".xlsm": "Excel workbook",
    ".html": "HTML document",
    ".json": "JSON file",
    ".db": "SQLite database",
    ".zip": "Backup archive",
}


def _result(
    path: str = "",
    *,
    cancelled: bool = False,
    fallback: bool = False,
    reason: str = "",
) -> dict[str, Any]:
    """Payload seragam untuk endpoint ``/api/files/pick``."""
    return {
        "path": str(path or ""),
        "cancelled": bool(cancelled),
        "fallback": bool(fallback),
        "reason": str(reason or ""),
    }


def _fallback(reason: str) -> dict[str, Any]:
    return _result(cancelled=True, fallback=True, reason=reason)


def _supported() -> bool:
    """Dialog native hanya dipakai di Windows."""
    return os.name == "nt"


def filter_text(ext: str) -> str:
    """Filter ``GetOpenFileNameW``: pasangan label/pola diakhiri dua NUL."""
    suffix = str(ext or "").strip()
    if suffix and not suffix.startswith("."):
        suffix = "." + suffix
    if not suffix:
        return "All files (*.*)\x00*.*\x00\x00"
    label = FILE_LABELS.get(suffix.lower(), "Files")
    return f"{label} (*{suffix})\x00*{suffix}\x00All files (*.*)\x00*.*\x00\x00"


def initial_location(start: str) -> tuple[str, str]:
    """Folder dan nama berkas awal dari path yang mungkin berkas atau folder."""
    text = str(start or "").strip().strip('"')
    if not text:
        return "", ""
    try:
        target = Path(text).expanduser()
    except (OSError, ValueError):
        return "", ""
    try:
        if target.is_file():
            return str(target.parent), target.name
        if target.is_dir():
            return str(target), ""
    except OSError:
        pass
    return str(target.parent), target.name


def pick_file(
    *, ext: str = "", start: str = "", title: str = ""
) -> dict[str, Any]:
    """Buka dialog Open File Windows dan kembalikan path yang dipilih."""
    if not _supported():
        return _fallback("The native file dialog is only available on Windows.")
    if not _LOCK.acquire(blocking=False):
        return _fallback("A file dialog is already open.")
    try:
        return _pick_windows(ext=ext, start=start, title=title)
    except Exception as exc:  # noqa: BLE001 - UI memakai penjelajah halaman
        return _fallback(f"Windows dialog failed: {exc}")
    finally:
        _LOCK.release()


def _pick_windows(*, ext: str, start: str, title: str) -> dict[str, Any]:
    from ctypes import wintypes

    class _OpenFileName(ctypes.Structure):
        _fields_ = [
            ("lStructSize", wintypes.DWORD),
            ("hwndOwner", wintypes.HWND),
            ("hInstance", wintypes.HINSTANCE),
            ("lpstrFilter", wintypes.LPCWSTR),
            ("lpstrCustomFilter", wintypes.LPWSTR),
            ("nMaxCustFilter", wintypes.DWORD),
            ("nFilterIndex", wintypes.DWORD),
            ("lpstrFile", wintypes.LPWSTR),
            ("nMaxFile", wintypes.DWORD),
            ("lpstrFileTitle", wintypes.LPWSTR),
            ("nMaxFileTitle", wintypes.DWORD),
            ("lpstrInitialDir", wintypes.LPCWSTR),
            ("lpstrTitle", wintypes.LPCWSTR),
            ("Flags", wintypes.DWORD),
            ("nFileOffset", wintypes.WORD),
            ("nFileExtension", wintypes.WORD),
            ("lpstrDefExt", wintypes.LPCWSTR),
            ("lCustData", wintypes.LPARAM),
            ("lpfnHook", ctypes.c_void_p),
            ("lpTemplateName", wintypes.LPCWSTR),
            ("pvReserved", ctypes.c_void_p),
            ("dwReserved", wintypes.DWORD),
            ("FlagsEx", wintypes.DWORD),
        ]

    folder, name = initial_location(start)
    buffer = ctypes.create_unicode_buffer(MAX_PATH_CHARS)
    if name:
        buffer.value = name

    ofn = _OpenFileName()
    ofn.lStructSize = ctypes.sizeof(_OpenFileName)
    user32 = ctypes.windll.user32
    user32.GetForegroundWindow.restype = wintypes.HWND
    ofn.hwndOwner = user32.GetForegroundWindow()
    ofn.lpstrFilter = filter_text(ext)
    ofn.nFilterIndex = 1
    ofn.lpstrFile = ctypes.cast(buffer, wintypes.LPWSTR)
    ofn.nMaxFile = len(buffer)
    ofn.lpstrInitialDir = folder or None
    ofn.lpstrTitle = title or (f"Choose file {ext}" if ext else "Choose file")
    ofn.Flags = (
        0x00000004  # OFN_HIDEREADONLY
        | 0x00000008  # OFN_NOCHANGEDIR
        | 0x00000800  # OFN_PATHMUSTEXIST
        | 0x00001000  # OFN_FILEMUSTEXIST
        | 0x00080000  # OFN_EXPLORER
    )
    ofn.lpstrDefExt = str(ext).lstrip(".") or None

    comdlg32 = ctypes.WinDLL("comdlg32", use_last_error=True)
    comdlg32.GetOpenFileNameW.argtypes = [ctypes.POINTER(_OpenFileName)]
    comdlg32.GetOpenFileNameW.restype = wintypes.BOOL
    comdlg32.CommDlgExtendedError.restype = wintypes.DWORD
    if comdlg32.GetOpenFileNameW(ctypes.byref(ofn)):
        return _result(buffer.value)
    code = int(comdlg32.CommDlgExtendedError() or 0)
    if code:
        return _fallback(f"Windows dialog error 0x{code:04X}.")
    return _result(cancelled=True)

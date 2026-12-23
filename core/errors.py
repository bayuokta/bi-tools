"""Exception yang ditampilkan ke pengguna (CLI dan GUI)."""

from __future__ import annotations

APPLICATION_CONTROL_WINERROR = 4551


class ExtractionError(Exception):
    """Kesalahan yang bisa dijelaskan ke pengguna tanpa traceback."""


def is_application_control_error(exc: BaseException) -> bool:
    """Apakah OSError berasal dari blokir Application Control Windows."""
    return (
        isinstance(exc, OSError)
        and getattr(exc, "winerror", None) == APPLICATION_CONTROL_WINERROR
    )


def application_control_message(executable: str) -> str:
    """Pesan jelas saat Smart App Control memblokir executable anak."""
    target = str(executable or "the worker executable")
    return (
        "Windows Application Control (Smart App Control) blocked "
        f"'{target}'. The executable is not signed with a trusted "
        "code-signing certificate. Use a signed build, or ask IT to allow "
        "this app or disable Smart App Control. Unblock-File does not fix "
        "Smart App Control blocks."
    )

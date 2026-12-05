"""Pabrik aplikasi FastAPI untuk antarmuka web BI Tools."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Callable, Sequence

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from core.errors import ExtractionError
from core.paths import frontend_dist
from core.version import APP_NAME, __version__

from .api import (
    analysis,
    backup,
    catalog,
    compare,
    files,
    jobs,
    lineage,
    logs,
    metadata,
    partitions,
    settings,
    system,
    tsd,
)
from .config import web_dir
from .jobs import JobManager, JobNotFound
from .logs import RequestLogMiddleware, SessionLog
from .security import LocalGuard
from .settings_store import SettingsError, SettingsStore

CLIENT_DISCONNECT_ERRORS = (
    ConnectionResetError,
    ConnectionAbortedError,
    BrokenPipeError,
)


def is_client_disconnect(context: dict[str, Any]) -> bool:
    """True for normal browser/socket disconnects logged by asyncio."""
    return isinstance(context.get("exception"), CLIENT_DISCONNECT_ERRORS)


def install_client_disconnect_handler(loop: Any) -> None:
    """Jangan cetak traceback Windows Proactor saat client menutup koneksi.

    ``_ProactorBasePipeTransport._call_connection_lost`` memanggil
    ``sock.shutdown`` setelah peer reset, sehingga Windows membalas
    ``WinError 10054``. Itu disconnect normal (refresh/tutup tab/SSE selesai),
    bukan kegagalan job, jadi cukup diteruskan ke handler default untuk error
    lain.
    """
    previous = loop.get_exception_handler()

    def handler(current_loop: Any, context: dict[str, Any]) -> None:
        if is_client_disconnect(context):
            return
        if previous is not None:
            previous(current_loop, context)
        else:
            current_loop.default_exception_handler(context)

    loop.set_exception_handler(handler)


ROUTERS = (
    system.router,
    settings.router,
    catalog.router,
    backup.router,
    metadata.router,
    tsd.router,
    analysis.router,
    compare.router,
    lineage.router,
    partitions.router,
    files.router,
    jobs.router,
    logs.router,
)


class NoCacheStatic:
    """Bungkus mount statis agar browser tidak memakai aset basi.

    Starlette hanya mengirim ``ETag``/``Last-Modified``. Tanpa
    ``Cache-Control`` Chrome memakai heuristic caching sehingga file lama bisa
    dipakai berhari-hari setelah aplikasi diperbarui. Hanya respons mount
    statis yang diubah; endpoint ``/api/*`` tidak disentuh.
    """

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        async def send_no_cache(message: dict[str, Any]) -> None:
            if message.get("type") == "http.response.start":
                headers = [
                    (name, value)
                    for name, value in message.get("headers", [])
                    if name.lower() != b"cache-control"
                ]
                headers.append((b"cache-control", b"no-store"))
                message = dict(message, headers=headers)
            await send(message)

        await self.app(scope, receive, send_no_cache)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    install_client_disconnect_handler(asyncio.get_running_loop())
    yield


def create_app(
    *,
    settings_store: SettingsStore | None = None,
    job_manager: JobManager | None = None,
    token: str = "",
    allowed_hosts: Sequence[str] = (),
    allowed_origins: Sequence[str] = (),
    shutdown: Callable[[], None] | None = None,
    web_root: Path | str | None = None,
    frontend_root: Path | str | None = None,
) -> FastAPI:
    """Bangun aplikasi; parameter eksplisit dipakai uji tanpa jaringan."""
    app = FastAPI(
        title=APP_NAME,
        version=__version__,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=_lifespan,
    )
    app.state.settings = settings_store or SettingsStore()
    app.state.jobs = job_manager or JobManager()
    app.state.logs = SessionLog()
    app.state.shutdown = shutdown
    app.state.web_root = Path(web_root) if web_root else web_dir()
    app.state.frontend_root = (
        Path(frontend_root) if frontend_root else frontend_dist()
    )

    for router in ROUTERS:
        app.include_router(router)

    @app.exception_handler(ExtractionError)
    async def _extraction_error(_request: Request, exc: ExtractionError) -> JSONResponse:
        return JSONResponse(status_code=400, content={"detail": str(exc)})

    @app.exception_handler(SettingsError)
    async def _settings_error(_request: Request, exc: SettingsError) -> JSONResponse:
        return JSONResponse(status_code=500, content={"detail": str(exc)})

    @app.exception_handler(JobNotFound)
    async def _job_missing(_request: Request, exc: JobNotFound) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={"detail": f"Job not found: {exc.args[0] if exc.args else ''}"},
        )

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon() -> Response:
        return Response(status_code=204)

    if app.state.frontend_root.is_dir():
        app.mount(
            "/next",
            NoCacheStatic(
                StaticFiles(directory=str(app.state.frontend_root), html=True)
            ),
            name="next",
        )
    else:

        def frontend_missing() -> JSONResponse:
            return JSONResponse(
                status_code=404,
                content={
                    "detail": (
                        "Frontend build not found: "
                        f"{app.state.frontend_root}. Run npm run build in frontend."
                    )
                },
            )

        @app.get("/next", include_in_schema=False)
        def missing_frontend() -> JSONResponse:
            return frontend_missing()

        @app.get("/next/{path:path}", include_in_schema=False)
        def missing_frontend_path(path: str) -> JSONResponse:
            return frontend_missing()

    if app.state.web_root.is_dir():
        app.mount(
            "/",
            NoCacheStatic(StaticFiles(directory=str(app.state.web_root), html=True)),
            name="web",
        )
    else:

        @app.get("/", include_in_schema=False)
        def missing_ui() -> JSONResponse:
            return JSONResponse(
                status_code=503,
                content={
                    "detail": f"Web asset not found: {app.state.web_root}",
                },
            )

    if token:
        app.add_middleware(
            LocalGuard,
            token=token,
            allowed_hosts=allowed_hosts,
            allowed_origins=allowed_origins,
        )
    app.add_middleware(RequestLogMiddleware, log=app.state.logs)

    return app

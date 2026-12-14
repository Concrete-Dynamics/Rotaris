"""Windows Roslyn provisioning in the bundled runtime (R-160, REQ-MCP-118)."""

import logging
import re
import shutil
from pathlib import Path

from filelock import FileLock
from solidlsp.ls_exceptions import SolidLSPException
from solidlsp.ls_utils import FileUtils


def _clear(path):
    if path.is_symlink() or path.is_junction():
        raise SolidLSPException("Unexpected link in the C# installation cache.")
    if path.exists():
        shutil.rmtree(path)


def install(provider, dependency, server_dir, server_dll):
    root = Path(provider._ls_resources_dir)
    if (server_dir.parent != root or not re.fullmatch(r"roslyn-language-server\.win-(x64|arm64)\.[\w.-]+", server_dir.name)
            or server_dll.parent != server_dir or not dependency.url):
        raise SolidLSPException("Invalid C# language server package.")
    root.mkdir(parents=True, exist_ok=True)
    # Discovery and project setup share this cache. A killed process releases the lock;
    # the next owner clears only the abandoned staging area, never a published server.
    stage = root / ".rs"
    with FileLock(str(root / ".rs.lock"), timeout=120):
        _clear(stage)
        if server_dll.is_file():
            return str(server_dll)
        legacy = root / "temp_downloads"
        if not legacy.is_symlink() and not legacy.is_junction():
            _clear(legacy / server_dir.name)
        _clear(server_dir)
        for attempt in range(2):
            try:
                FileUtils.download_and_extract_archive_verified(
                    dependency.url, str(stage / "p"), "zip",
                    expected_sha256=dependency.sha256, allowed_hosts=dependency.allowed_hosts,
                )
                ready = stage / "s"
                provider._extract_language_server(dependency, stage / "p", ready)
                if not (ready / dependency.binary_name).is_file():
                    raise SolidLSPException("Missing C# language server after extraction.")
                ready.rename(server_dir)
                return str(server_dll)
            except (OSError, SolidLSPException) as error:
                if attempt:
                    raise SolidLSPException("Roslyn installation failed after retry.") from error
                logging.getLogger(__name__).warning("Retrying Roslyn installation: %s", error)
            finally:
                _clear(stage)

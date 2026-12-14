"""Offline Windows build check against the actual bundled provider."""

from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from solidlsp.language_servers.csharp_language_server import CSharpLanguageServer, FileUtils, SolidLSPException

provider = CSharpLanguageServer.DependencyProvider
dep = SimpleNamespace(package_name="roslyn-language-server.win-x64", package_version="5.5.0-2.26078.4",
                      binary_name="server.dll", extract_path="tools/net10.0/win-x64",
                      url="https://example.invalid/test", sha256="fixture", allowed_hosts=("example.invalid",))
member = Path("BuildHost-net472/Microsoft.CodeAnalysis.Workspaces.MSBuild.BuildHost.exe")

with TemporaryDirectory() as tmp:
    root = Path(tmp) / ("r" * max(1, 105 - len(tmp)))
    instance = object.__new__(provider)
    instance._ls_resources_dir = str(root)
    package = f"{dep.package_name}.{dep.package_version}"
    legacy = root / "temp_downloads" / package
    legacy.mkdir(parents=True)
    (legacy / "partial").touch()
    assert len(str(legacy / dep.extract_path / member)) >= 260

    def download(url, target, kind, *, expected_sha256, allowed_hosts):
        assert (url, kind, expected_sha256, allowed_hosts) == (dep.url, "zip", dep.sha256, dep.allowed_hosts)
        folder = Path(target) / dep.extract_path
        assert not folder.exists() and len(str(folder / member)) < 260
        (folder / member).parent.mkdir(parents=True)
        (folder / member).touch()
        if fetch.call_count == 1:
            raise SolidLSPException("interrupted")
        (folder / dep.binary_name).touch()

    with patch.object(FileUtils, "download_and_extract_archive_verified", side_effect=download) as fetch:
        dll = instance._ensure_language_server(dep)
        assert Path(dll).is_file() and (root / package / member).is_file()
        assert instance._ensure_language_server(dep) == dll and fetch.call_count == 2
        assert not legacy.exists() and not (root / ".rs").exists()
    Path(dll).unlink()
    with patch.object(FileUtils, "download_and_extract_archive_verified", side_effect=SolidLSPException("offline")) as fetch:
        try:
            instance._ensure_language_server(dep)
        except SolidLSPException as error:
            assert "after retry" in str(error) and fetch.call_count == 2
        else:
            raise AssertionError("failed download reported success")
        assert not (root / package).exists() and not (root / ".rs").exists()

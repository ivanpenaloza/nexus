"""Nexus without Nexus, for the tests of the mirror and of the door."""

from nexus_editor.nexus import Refused


class FakeNexus:
    """The rules of api/nexus_api/making/workspace.py that matter here."""

    def __init__(self, **files: str) -> None:
        self.count, self.kept, self.said = 0, {}, []
        self.workspace = 1
        self.down: Exception | None = None
        for path, text in files.items():
            self.write(path.replace("__", "/").replace("_py", ".py"), text)

    def write(self, path: str, text: str) -> int:
        """As another person does from Nexus."""
        self.count += 1
        self.kept[path] = (self.count, text)
        return self.count

    def texts(self) -> dict[str, str]:
        return {path: text for path, (_, text) in self.kept.items()}

    def _up(self) -> None:
        if self.down:
            raise self.down

    def files(self):
        self._up()
        files = [{"path": p, "version": v} for p, (v, _) in self.kept.items()]
        return {"workspace": self.workspace, "files": files}

    def text(self, path):
        self._up()
        version, text = self.kept[path]
        return {"path": path, "version": version, "text": text}

    def save(self, path, text, version):
        self._up()
        self.said.append(("save", path))
        if " " in path:
            raise Refused(422, "bad-name", "Use letters, numbers, . - and _ in names.")
        if version is None and path in self.kept:
            raise Refused(409, "name-taken", "That name is already used here.")
        if version is not None and path not in self.kept:
            raise Refused(409, "file-gone", "Someone deleted this file.")
        if version is not None and self.kept[path][0] != version:
            raise Refused(409, "changed", "Someone saved this file.")
        return self.write(path, text)

    def remove(self, path, version):
        self._up()
        self.said.append(("remove", path))
        if len(self.kept) == 1:
            raise Refused(409, "last-file", "A model needs one file or more.")
        if self.kept[path][0] != version:
            raise Refused(409, "changed", "Someone saved this file.")
        del self.kept[path]

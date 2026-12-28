"""The corrections of VS Code. That the image has them is checked in container.sh."""

import json
import shutil

import pytest

from fix_vscode import FIXES, WORKBENCH, fix

TEXTS = [one for _, texts in FIXES for one in texts]
COMMIT = "65ea9ef6762a592e3cf1bf0d5ca810d8d86b86f4"


@pytest.fixture
def vscode(tmp_path):
    def write(name, text):
        file = tmp_path / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")

    write("product.json", json.dumps({"commit": COMMIT, "quality": "stable"}))
    write(WORKBENCH, f"é;{';'.join(before for before, _ in TEXTS)};commit='{COMMIT}'")
    write("out/server-main.js", f"commit='{COMMIT}'")
    write("bin/remote-cli/code-server", f"COMMIT={COMMIT}")
    write("extensions/other/main.js", COMMIT)
    return tmp_path


def test_each_text_is_changed(vscode):
    fix(vscode)
    text = (vscode / WORKBENCH).read_text(encoding="utf-8")
    assert text.startswith("é;")
    for before, after in TEXTS:
        assert after in text
        assert before in after or before not in text


def test_browsers_ask_for_the_new_files(vscode):
    mark = fix(vscode)
    assert len(mark) == 40 and mark != COMMIT
    for name in ("product.json", WORKBENCH, "out/server-main.js", "bin/remote-cli/code-server"):
        text = (vscode / name).read_text(encoding="utf-8")
        assert mark in text and COMMIT not in text, name


def test_other_corrections_have_another_mark(vscode, tmp_path_factory):
    again = tmp_path_factory.mktemp("again")
    shutil.copytree(vscode, again, dirs_exist_ok=True)
    assert fix(vscode) != fix(again, FIXES[:1])


@pytest.mark.parametrize("times", [0, 2])
def test_a_vscode_that_changed_is_not_built(vscode, times):
    (vscode / WORKBENCH).write_text(
        TEXTS[0][0] * times + ";".join(before for before, _ in TEXTS[1:]), encoding="utf-8"
    )
    with pytest.raises(SystemExit, match="VS Code changed"):
        fix(vscode)
    assert COMMIT in (vscode / "product.json").read_text()

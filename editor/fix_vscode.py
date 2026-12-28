"""Corrects in VS Code, while the image is built, what has no setting and does not work in a page.

Each correction says what is wrong, the texts of VS Code and those that take their place. If a new
version does not have each text exactly once, the image is not built: look at whether VS Code
corrected it (then take it out of here) or only wrote it in another way.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

WORKBENCH = "out/vs/code/browser/workbench/workbench.js"

Fix = tuple[str, tuple[tuple[str, str], ...]]

# Each one: what is wrong, and the texts that change, as (before, after).
FIXES = (
    (
        "New File, New Folder and Rename did nothing, and stayed so until the page was loaded "
        "again. The Explorer makes its list again each time that the window gets the keyboard. In "
        "a page inside another, that comes just after the click, and the box for the name belongs "
        "to the list of before. It cannot be taken out: a folder made inside another new one is "
        "not always announced. So it waits a little, never comes while there is a box, and who "
        "asks for a box waits for it.",
        (
            (
                "f&&(this.editable?this.shouldRefreshAfterEditing=!0:this.refresh(!1))",
                "f&&(clearTimeout(this.nexusLater),this.nexusLater=setTimeout(()=>{"
                "this.editable?this.shouldRefreshAfterEditing=!0:this.refresh(!1)},1500))",
            ),
            (
                "async refresh(o=!0){if(!this.view?.hasPhantomElements()&&(",
                "refresh(o=!0){return this.nexusRefresh=this.nexusRefreshNow(o)}"
                "async nexusRefreshNow(o=!0){if(!this.view?.hasPhantomElements()&&(",
            ),
            (
                "f=await a.openView(h,!0);if(g&&await Po(500),!f)",
                "f=await a.openView(h,!0);if(g&&await Po(500),"
                "await Promise.resolve(e.nexusRefresh).catch(()=>{}),!f)",
            ),
        ),
    ),
    (
        "If that box cannot be shown for another reason, the next click has to work.",
        (
            (
                "try{await this.view.setEditable(o,t)}catch{return}",
                "try{await this.view.setEditable(o,t)}"
                "catch{this.editable?.stat===o&&(this.editable=void 0);return}",
            ),
        ),
    ),
    (
        "When its server starts again, VS Code asks to load the window again. Who says no goes on "
        "writing in a window that saves nothing, and who says yes loses what they had just "
        "written. So it tells Nexus, with what is not saved, and Nexus opens it again "
        "(portal/src/making/editor/vscode-frame.tsx). Only the page around it is told.",
        (
            (
                "constructor(e,t,i,n,r,a,c,l){super();this._reloadWindowShown=!1;",
                "constructor(e,t,i,n,r,a,c,l,nexusFiles){super();this._reloadWindowShown=!1;",
            ),
            ("m(6,xt),m(7,_e)],EYe)", "m(6,xt),m(7,_e),m(8,vr)],EYe)"),
            (
                "i.confirm({type:li.Error,message:d(22905,null),",
                "nexusTell(nexusFiles)||i.confirm({type:li.Error,message:d(22905,null),",
            ),
            (
                'var vr=fe("textFileService")',
                "function nexusTell(files){try{"
                "const to=window.parent!==window&&(location.ancestorOrigins?.[0]"
                "||new URL(document.referrer).origin);if(!to)return!1;"
                'const folder=new URLSearchParams(location.search).get("folder")+"/";'
                'window.parent.postMessage({event:"nexus.gone",unsaved:files.files.models'
                ".filter(one=>one.isDirty()&&one.resource.path.startsWith(folder))"
                ".map(one=>({path:one.resource.path.slice(folder.length),"
                'text:one.textEditorModel?.getValue()??"",'
                "seen:one.lastResolvedFileStat?.mtime??0}))},to);return!0}catch{return!1}}"
                'var vr=fe("textFileService")',
            ),
        ),
    ),
    (
        "Signing out of code-server leaves a page that asks for a password that nobody has. "
        "People sign out of Nexus.",
        (
            (
                "this.productService.logoutEndpoint"
                "&&this.addLogoutCommand(this.productService.logoutEndpoint)",
                "void 0",
            ),
        ),
    ),
)


def fix(vscode: Path, fixes: tuple[Fix, ...] = FIXES) -> str:
    """Corrects the files, and gives VS Code another mark. Returns the mark."""
    workbench = vscode / WORKBENCH
    text = workbench.read_text(encoding="utf-8")
    for why, texts in fixes:
        for before, after in texts:
            if (times := text.count(before)) != 1:
                raise SystemExit(f"VS Code changed: {times} times, not 1.\n{why}\n{before}")
            text = text.replace(before, after)
    workbench.write_text(text, encoding="utf-8")

    # Browsers keep these files for a long time, by an address that has the mark (commit) of VS
    # Code. With the same mark, people would go on using the file of before. It is written in
    # several files, and the page and the server compare it, so it changes in all of them.
    old = json.loads((vscode / "product.json").read_text(encoding="utf-8"))["commit"]
    new = hashlib.sha1((old + repr([texts for _, texts in fixes])).encode()).hexdigest()
    for file in [vscode / "product.json", *_files(vscode / "out"), *_files(vscode / "bin")]:
        code = file.read_bytes()
        if old.encode() in code:
            file.write_bytes(code.replace(old.encode(), new.encode()))
    return new


def _files(folder: Path) -> list[Path]:
    return [one for one in folder.rglob("*") if one.is_file() and not one.is_symlink()]


if __name__ == "__main__":
    print("VS Code is corrected. Its mark is now", fix(Path(sys.argv[1])))

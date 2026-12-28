# VS Code in the browser, for the files of a model. Build from the repository root.
#   --build-arg KIRO=no   without Kiro CLI, where the company has no licence for it yet
FROM python:3.12-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git less nano procps unzip && rm -rf /var/lib/apt/lists/*

# Everything that is downloaded has an exact version and, when its author gives it, its sha256.
# Copilot comes inside code-server, part of it with a licence of GitHub, so it is taken out. What
# is left, @microsoft/copilot-sdk, is MIT and does nothing alone; the server of VS Code imports it.
# So the log says once that "Agent Host" cannot start: it is the AI of VS Code, and it stays off.
FROM base AS code
ARG CODE_SERVER=4.151.0
COPY editor/extensions.txt /extensions.txt
RUN set -eu; arch=$(dpkg --print-architecture); \
    case "$arch" in \
      amd64) sha=e1b6f213383e0c5021ee5652a68769b99879fbdcc01cc0eac01a16967143be01 ;; \
      arm64) sha=a7bfacea27dd6540399102df2f4e82197090e933081212d1187b170a809466f2 ;; \
    esac; \
    curl -fsSL -o /code.deb "https://github.com/coder/code-server/releases/download/v$CODE_SERVER/code-server_${CODE_SERVER}_$arch.deb"; \
    echo "$sha  /code.deb" | sha256sum --check --quiet; \
    dpkg -i /code.deb >/dev/null; \
    cd /usr/lib/code-server/lib/vscode; \
    rm -rf extensions/copilot node_modules/@vscode/copilot-api node_modules/@microsoft/copilot-sdk-linux-*
# They go with the ones that VS Code brings, so they change only with this image. What a person
# installs goes to their own folder.
RUN set -eu; \
    grep -v '^#' /extensions.txt | sed 's/^/--install-extension=/' \
      | xargs code-server --extensions-dir /extensions; \
    for one in $(grep -v '^#' /extensions.txt | cut -d@ -f1 | tr '[:upper:]' '[:lower:]'); do \
      ls -d /extensions/"$one"-* >/dev/null; \
    done; \
    rm -f /extensions/extensions.json /extensions/.obsolete
# The debugger writes in its own folder, which cannot change here (see __main__.py).
RUN set -eu; for one in /extensions/ms-python.debugpy-*; do \
      ln -s /tmp/debugpy "$one/.noConfigDebugAdapterEndpoints"; \
    done; \
    cp -r /extensions/. /usr/lib/code-server/lib/vscode/extensions/
# What does not work in a page and has no setting, as New File. It stops here if VS Code changed.
COPY editor/fix_vscode.py /fix_vscode.py
RUN python /fix_vscode.py /usr/lib/code-server/lib/vscode

FROM base AS kiro
ARG KIRO=yes KIRO_VERSION=3.14.0
RUN set -eu; mkdir -p /kiro/bin; [ "$KIRO" = yes ] || exit 0; \
    case "$(uname -m)" in \
      x86_64) sha=71ff4460f103fc482eb5e4a44906e8355b95b3ce6594f26e62f1c93744360c40 ;; \
      aarch64) sha=e13f4ccd2465034688186ef92f06ff12779227a557e1cd18a8229f3d75f34d4b ;; \
    esac; \
    curl -fsSL -o /kiro.zip "https://prod.download.cli.kiro.dev/stable/$KIRO_VERSION/kirocli-$(uname -m)-linux.zip"; \
    echo "$sha  /kiro.zip" | sha256sum --check --quiet; \
    unzip -q /kiro.zip -d /unpacked; cp /unpacked/kirocli/bin/* /kiro/bin/

FROM base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /opt/nexus
# The same libraries that a training has, so what VS Code completes is what will run.
COPY runner/pyproject.toml runner/pyproject.toml
RUN mkdir runner/nexus_runner && touch runner/nexus_runner/__init__.py \
    && pip install --extra-index-url https://download.pytorch.org/whl/cpu \
        ./runner pytest ipykernel ruff && pip uninstall -y nexus-runner
COPY --from=code /usr/lib/code-server /usr/lib/code-server
RUN ln -s /usr/lib/code-server/bin/code-server /usr/bin/code-server
COPY --from=kiro /kiro/bin/ /usr/local/bin/
# The folders of a model have the same icons as in the pages of Nexus.
RUN python -c "import json, pathlib; \
    file = next(pathlib.Path('/usr/lib/code-server/lib/vscode/extensions').glob('pkief.*/dist/material-icons.json')); \
    icons = json.loads(file.read_text()); own = {'training': 'folder-robot', 'inference': 'folder-target'}; \
    icons['folderNames'].update(own); \
    icons['folderNamesExpanded'].update({name: icon + '-open' for name, icon in own.items()}); \
    file.write_text(json.dumps(icons))"
# Browsers keep the files of an extension for a year, by their address. So its folder has a name
# that changes with what is inside, or people would go on seeing the icon of before.
COPY editor/extension /tmp/extension
RUN set -eu; cd /tmp/extension; \
    mark=$(find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-12); \
    cp -r /tmp/extension "/usr/lib/code-server/lib/vscode/extensions/nexus-$mark"; \
    rm -rf /tmp/extension
COPY editor/nexus_editor nexus_editor
COPY editor/kiro.md kiro.md

RUN useradd --create-home --uid 1000 --shell /bin/bash nexus
USER nexus
ENV HOME=/home/nexus PYTHONPATH=/opt/nexus SHELL=/bin/bash LANG=C.UTF-8
EXPOSE 8080 8090
CMD ["python", "-m", "nexus_editor"]

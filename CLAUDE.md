# Nexus

The project instructions are shared with GitHub Copilot and live in one file, imported here:

@.github/copilot-instructions.md

## When a commit is asked

Follow the whole path in the Git section of the file above, never only a part: a new branch from the latest `aws/develop`, commit, push, pull request into `develop`, wait for the tests, merge.

## Keep the GitHub Copilot file up to date

This project will be continued with GitHub Copilot, which reads `.github/copilot-instructions.md` at the start of every request and knows nothing about Claude's memory or earlier conversations.

Every time you finish a task, before saying it is done:

1. Read `.github/copilot-instructions.md` again and compare it with what you changed: folders, commands, ports, rules, ways to extend, conventions.
2. Correct whatever is no longer true, and add what someone without this conversation would need. If the user gave a lasting rule about the project, write it there too, not only in memory.
3. If nothing needs to change, leave the file alone. It is not a changelog; keep it under about two pages.
4. Say in your last message whether you updated it, and what changed.

Write project instructions only in that file, never here, so the two tools always follow the same rules. This file is only for what concerns Claude Code alone. Never put secrets, account numbers or personal details in either one.

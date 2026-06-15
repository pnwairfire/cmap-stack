---
name: user-agnostic-paths
description: Instructs agents to use user-agnostic relative paths in documentation, comments, and references to avoid local absolute paths.
---

# User-Agnostic Relative Paths Skill

When writing documentation, markdown files, source code comments, implementation plans, tasks, or walkthroughs, always refer to files and directories using **user-agnostic relative paths** instead of absolute paths or paths specific to a particular user's environment.

## Why This Matters
- **Portability**: Code, comments, and documentation should be sharing-ready and not fail or break when read on another user's machine or environment.
- **Privacy & Security**: Absolute paths often leak local usernames (e.g., `/mnt/c/Users/username/...` or `/home/username/...`), which is bad practice and leaks environment structure.
- **Consistency**: Keeping paths relative to the repository/workspace root ensures they remain valid regardless of where the repository is cloned.

## Guidelines

1. **Avoid Absolute Paths**: Never use paths starting with system prefixes (like `/mnt/c/Users/`, `/home/`, `C:\Users\`, `/Users/`, etc.) in files committed to the repository.
2. **Use Workspace-Relative Paths**: Write paths relative to the repository root (e.g., `docs/architecture.md` or `./src/main.js`).
3. **Format Markdown Links**: When linking to files in markdown documents, use relative links like `[architecture.md](docs/architecture.md)` or `[architecture.md](../docs/architecture.md)` depending on the location of the document.
4. **Clean up generated artifacts/comments**: If a tool or script generates absolute paths, rewrite them to use relative paths before finalizing files.

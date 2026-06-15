---
name: venv-first
description: Ensures that the first action is always to create a Python virtual environment (.venv) for the project, and that all subsequent actions use the virtual environment. It is a "safety net" that should be applied to all tasks and projects.
---

# Python Virtual Environment

Python applications should never rely on system python installations. Always use a virtual environment. If one does not exist, create one using `uv init .` and install all dependencies using `uv add` and `uv sync`. The `.venv` directory will be created automatically by `uv`. When using a virtual environment, the `python` executable is located at `{project_root}/.venv/bin/python`. It is not necessary to activate the virtual environment, just to use the full path to the python executable.

## Rules

- Always use the project's virtual environment (`.venv`).
- Never run `pip` or `python` commands without checking if the venv is active or providing the full path.
- The environment is located at: `{project_root}/.venv`

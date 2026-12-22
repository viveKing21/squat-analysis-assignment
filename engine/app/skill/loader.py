from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

from ..config import settings

REQUIRED_TOP_LEVEL = ("skill", "verdicts", "quality_rules", "global_rules", "assumptions", "criteria")
REQUIRED_CRITERION_FIELDS = (
    "id",
    "title",
    "source",
    "standard",
    "observability",
    "evaluation",
    "coaching_cues",
)
EVALUATION_MODES = {"deterministic", "agent", "not_assessable"}
OBSERVABILITY_VALUES = {"yes", "partial", "no"}
OPERATORS = {">=", "<=", ">", "<", "=="}


class SkillError(ValueError):
    """Raised when the document-derived skill is missing or malformed."""


def skill_paths(skill_dir: Path | None = None) -> tuple[Path, Path]:
    base = skill_dir or settings.skill_dir
    return base / "criteria.yaml", base / "SKILL.md"


def _parse_frontmatter(markdown: str) -> tuple[dict[str, Any], str]:
    if not markdown.startswith("---"):
        return {}, markdown
    match = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", markdown, flags=re.DOTALL)
    if not match:
        return {}, markdown
    try:
        front = yaml.safe_load(match.group(1)) or {}
    except yaml.YAMLError:
        front = {}
    return front, match.group(2).lstrip("\n")


def load_skill(skill_dir: Path | None = None) -> dict[str, Any]:
    """Read criteria.yaml + SKILL.md from disk.

    Loaded fresh for each analysis so editing a rule in criteria.yaml changes the
    very next run without a code change or restart.
    """
    criteria_file, instructions_file = skill_paths(skill_dir)
    if not criteria_file.exists() or not instructions_file.exists():
        raise SkillError(f"Skill files not found in {criteria_file.parent}")

    with criteria_file.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    if not isinstance(data, dict):
        raise SkillError("criteria.yaml must contain a mapping at the top level")

    for key in REQUIRED_TOP_LEVEL:
        if key not in data:
            raise SkillError(f"criteria.yaml is missing required section '{key}'")

    criteria = data.get("criteria") or []
    if not isinstance(criteria, list) or not criteria:
        raise SkillError("criteria.yaml must define at least one criterion")

    seen_ids: set[str] = set()
    for criterion in criteria:
        for field in REQUIRED_CRITERION_FIELDS:
            if field not in criterion:
                raise SkillError(
                    f"Criterion '{criterion.get('id', '?')}' is missing required field '{field}'"
                )
        cid = criterion["id"]
        if cid in seen_ids:
            raise SkillError(f"Duplicate criterion id '{cid}'")
        seen_ids.add(cid)
        if criterion["evaluation"] not in EVALUATION_MODES:
            raise SkillError(f"Criterion '{cid}' has invalid evaluation mode")
        observability = criterion["observability"] or {}
        if observability.get("from_side_view") not in OBSERVABILITY_VALUES:
            raise SkillError(f"Criterion '{cid}' has invalid observability.from_side_view")
        if criterion["evaluation"] == "deterministic":
            measurement = criterion.get("measurement") or {}
            for required in ("metric", "operator", "threshold", "claim"):
                if required not in measurement:
                    raise SkillError(
                        f"Deterministic criterion '{cid}' is missing measurement.{required}"
                    )
            if measurement["operator"] not in OPERATORS:
                raise SkillError(f"Criterion '{cid}' has unsupported operator")
            if not isinstance(measurement["threshold"], (int, float)):
                raise SkillError(f"Criterion '{cid}' threshold must be numeric")

    instructions_raw = instructions_file.read_text(encoding="utf-8")
    frontmatter, instructions_body = _parse_frontmatter(instructions_raw)

    assumptions_by_id = {a["id"]: a for a in data.get("assumptions", []) if "id" in a}
    for criterion in criteria:
        measurement = criterion.get("measurement") or {}
        for assumption_id in measurement.get("assumption_ids", []) or []:
            if assumption_id not in assumptions_by_id:
                raise SkillError(
                    f"Criterion '{criterion['id']}' references unknown assumption '{assumption_id}'"
                )

    stat = criteria_file.stat()
    return {
        **data,
        "instructions_markdown": instructions_body,
        "instructions_frontmatter": frontmatter,
        "assumptions_by_id": assumptions_by_id,
        "criteria_by_id": {c["id"]: c for c in criteria},
        "meta": {
            "criteria_sha": _short_hash(criteria_file.read_text(encoding="utf-8")),
            "instructions_sha": _short_hash(instructions_raw),
            "modified_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            "criteria_file": "criteria.yaml",
            "instructions_file": "SKILL.md",
        },
    }


def _short_hash(text: str) -> str:
    import hashlib

    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def public_skill(skill: dict[str, Any]) -> dict[str, Any]:
    """Shape returned by GET /api/skill (everything except internal helper maps)."""
    return {
        "skill": skill["skill"],
        "verdicts": skill["verdicts"],
        "quality_rules": skill["quality_rules"],
        "global_rules": skill["global_rules"],
        "assumptions": skill["assumptions"],
        "criteria": skill["criteria"],
        "instructions_markdown": skill["instructions_markdown"],
        "instructions_frontmatter": skill["instructions_frontmatter"],
        "meta": skill["meta"],
    }

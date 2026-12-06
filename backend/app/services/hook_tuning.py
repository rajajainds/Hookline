from dataclasses import dataclass
from decimal import Decimal

from app.models.enums import HookVoteKind


@dataclass(frozen=True)
class HookUpdateResult:
    """Result of applying a hook vote to a song."""

    start_sec: Decimal
    end_sec: Decimal
    needs_tuning: bool


def apply_vote(
    *,
    current_start: Decimal,
    current_end: Decimal,
    current_needs_tuning: bool,
    new_start: Decimal,
    new_end: Decimal,
    kind: HookVoteKind,
) -> HookUpdateResult:
    """Compute updated hook bounds and tuning flag for a single vote."""
    if kind == HookVoteKind.REJECT:
        return HookUpdateResult(
            start_sec=current_start,
            end_sec=current_end,
            needs_tuning=True,
        )
    if kind == HookVoteKind.CONFIRM:
        return HookUpdateResult(
            start_sec=new_start,
            end_sec=new_end,
            needs_tuning=False,
        )
    return HookUpdateResult(
        start_sec=new_start,
        end_sec=new_end,
        needs_tuning=current_needs_tuning,
    )


def aggregate_hook_votes(
    votes: list[tuple[Decimal, Decimal, HookVoteKind]],
) -> tuple[Decimal, Decimal] | None:
    """Aggregate hook votes into a single (start, end) window.

    v1 uses the latest drag or click vote; isolated so multi-user median voting
    can replace this function without touching callers.
    """
    for start_sec, end_sec, kind in reversed(votes):
        if kind in (HookVoteKind.DRAG, HookVoteKind.CLICK):
            return (start_sec, end_sec)
    return None

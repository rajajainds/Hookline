from decimal import Decimal

from app.models.enums import HookVoteKind
from app.services.hook_tuning import aggregate_hook_votes, apply_vote


def test_apply_vote_drag_and_confirm_and_reject() -> None:
    """apply_vote updates timestamps on drag/click/confirm and toggles needs_tuning."""
    drag_result = apply_vote(
        current_start=Decimal("20.00"),
        current_end=Decimal("80.00"),
        current_needs_tuning=True,
        new_start=Decimal("35.50"),
        new_end=Decimal("95.50"),
        kind=HookVoteKind.DRAG,
    )
    assert drag_result.start_sec == Decimal("35.50")
    assert drag_result.end_sec == Decimal("95.50")
    assert drag_result.needs_tuning is True

    confirm_result = apply_vote(
        current_start=Decimal("35.50"),
        current_end=Decimal("95.50"),
        current_needs_tuning=True,
        new_start=Decimal("35.50"),
        new_end=Decimal("95.50"),
        kind=HookVoteKind.CONFIRM,
    )
    assert confirm_result.needs_tuning is False

    reject_result = apply_vote(
        current_start=Decimal("35.50"),
        current_end=Decimal("95.50"),
        current_needs_tuning=False,
        new_start=Decimal("35.50"),
        new_end=Decimal("95.50"),
        kind=HookVoteKind.REJECT,
    )
    assert reject_result.start_sec == Decimal("35.50")
    assert reject_result.needs_tuning is True


def test_aggregate_hook_votes_uses_latest_drag_or_click() -> None:
    """v1 aggregation picks the latest drag/click vote."""
    votes = [
        (Decimal("10.00"), Decimal("70.00"), HookVoteKind.DRAG),
        (Decimal("40.00"), Decimal("100.00"), HookVoteKind.CLICK),
        (Decimal("40.00"), Decimal("100.00"), HookVoteKind.CONFIRM),
    ]
    assert aggregate_hook_votes(votes) == (Decimal("40.00"), Decimal("100.00"))

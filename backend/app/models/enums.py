from enum import StrEnum


class HookVoteKind(StrEnum):
    """How a hook vote was submitted."""

    CONFIRM = "confirm"
    REJECT = "reject"
    DRAG = "drag"
    CLICK = "click"


class PlayEventKind(StrEnum):
    """Events recorded during a live playback session."""

    START = "start"
    HOOK_OUT = "hook_out"
    SKIP = "skip"
    FULL = "full"
    ERROR = "error"
    REMOVE = "remove"


class RequestStatus(StrEnum):
    """Triage state for requested missing songs."""

    OPEN = "open"
    ADDED = "added"
    DISMISSED = "dismissed"

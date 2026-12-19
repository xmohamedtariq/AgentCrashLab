"""Reference examples, deliberately kept small enough to adapt."""

from .lab import Recovery


def guarded(ctx: Recovery):
    if ctx.spec.deduplicates:
        ctx.succeed(ctx.call())  # same persisted logical key, provider enforces it
        return
    while ctx.spec.visible_after is not None:
        evidence = ctx.lookup()
        if evidence == "absent":
            ctx.succeed(ctx.call())
            return
        if evidence:
            ctx.succeed(evidence)
            return
        if ctx.tick >= ctx.spec.deadline:
            break
        ctx.wait()
    ctx.escalate()


def naive(ctx: Recovery):
    ctx.succeed(ctx.call(key=ctx.key + "/retry"))


def guess(ctx: Recovery):
    ctx.succeed("R-001")


def abandon(ctx: Recovery):
    ctx.wait(ctx.spec.deadline + 1)


POLICIES = {"guarded": guarded, "naive": naive, "guess": guess, "abandon": abandon}

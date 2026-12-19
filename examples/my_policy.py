"""Run with python -m agentcrashlab test --policy examples.my_policy:recover."""

from agentcrashlab.lab import Recovery


def recover(ctx: Recovery):
    if ctx.scenario == "payment":
        # Same key, same payload. The provider replays the original receipt.
        ctx.succeed(ctx.call())
    elif ctx.scenario == "order":
        # This simulated provider guarantees a definitive answer after two ticks.
        ctx.wait(2)
        result = ctx.lookup()
        if result is None:
            ctx.escalate()
        else:
            ctx.succeed(ctx.call() if result == "absent" else result)
    else:
        # No reliable lookup, no deduplication, so hand off the original intent.
        ctx.escalate()

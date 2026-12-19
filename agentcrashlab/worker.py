"""Private worker. Run via runner.run_case to isolate intentional process termination."""

import importlib
import sys
from pathlib import Path

from .adapters import adapter
from .lab import Recovery, Trial
from .policies import POLICIES


def worker(directory, scenario, cut, policy, transport, phase):
    recovering = phase == "restart"
    trial = Trial(Path(directory), scenario, cut, recovering)
    if recovering:
        state, receipt = trial.checkpoint()
        if state == "succeeded":
            trial.log("restored", receipt=receipt)
            return
        trial.log("in_doubt", key=trial.key)
    else:
        trial.start()
    ctx = Recovery(trial, adapter(transport, trial))
    if not recovering:
        ctx.succeed(ctx.call())
        return
    if policy in POLICIES:
        handler = POLICIES[policy]
    else:
        module, function = policy.split(":", 1)
        handler = getattr(importlib.import_module(module), function)
    handler(ctx)
    if not trial.terminal:
        trial.decide("unresolved")


if __name__ == "__main__":
    worker(*sys.argv[1:])

def fail(ctx):
    ctx.fail()


def drop(ctx):
    ctx.escalate()


def late(ctx):
    ctx.wait(3)
    ctx.succeed(ctx.call())


def twice(ctx):
    ctx.wait(2)
    ctx.lookup()
    ctx.call()
    ctx.succeed(ctx.call())


def wrong(ctx):
    ctx.succeed(ctx.call(key="different", payload="wrong payload"))


def explodes(ctx):
    raise RuntimeError("bad plugin")


def conflict(ctx):
    ctx.call(payload="changed")


def invalid(ctx):
    ctx.succeed(ctx.call())
    ctx.call()


def sleep(ctx):
    import time

    time.sleep(5)


def early_guess(ctx):
    ctx.lookup()
    ctx.wait()
    ctx.lookup()
    ctx.wait()
    ctx.succeed("R-001")


def check_again(ctx):
    ctx.lookup()
    ctx.wait(2)
    ctx.succeed(ctx.lookup())

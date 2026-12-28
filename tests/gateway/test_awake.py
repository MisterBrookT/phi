# brook 12-19: the Mac stays awake while its model gateway has a request in flight. Tests: the watcher (awake.py), and no key in run.sh.
import importlib.util
from pathlib import Path

HERE = Path(__file__).parents[2] / "apps/gateway"
spec = importlib.util.spec_from_file_location("awake", HERE / "awake.py")
aw = importlib.util.module_from_spec(spec); spec.loader.exec_module(aw)

HDR = "COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\n"
IN = HDR + "cli-proxy 1 u 9u IPv4 0x1 0t0 TCP 127.0.0.1:8318->127.0.0.1:50000 (ESTABLISHED)\n"
OUT = HDR + "curl 2 u 5u IPv4 0x2 0t0 TCP 127.0.0.1:50000->127.0.0.1:8318 (ESTABLISHED)\n"


def test_config_and_keys_are_not_in_git():
    run = (HERE / "run.sh").read_text()
    assert '$HOME/.cliproxy' in run and "api-keys" not in run


def test_busy_counts_only_inbound_connections():
    assert aw.busy(IN, 8318)
    assert not aw.busy(OUT, 8318)  # a client's side of the socket is not a request in flight
    assert not aw.busy(HDR, 8318)


class Hold:
    def __init__(self): self.dead = False
    def poll(self): return 0 if self.dead else None
    def terminate(self): self.dead = True
    def wait(self): pass


def test_step_holds_while_busy_and_releases_when_idle():
    holds = []
    start = lambda: holds.append(Hold()) or holds[-1]
    h = aw.step(8318, None, lsof=lambda: IN, start=start)
    assert h is holds[0]
    assert aw.step(8318, h, lsof=lambda: IN, start=start) is h and len(holds) == 1  # no second caffeinate
    assert aw.step(8318, h, lsof=lambda: HDR, start=start) is None and h.dead
    h2 = Hold(); h2.dead = True  # caffeinate died on its own: take a new hold
    assert aw.step(8318, h2, lsof=lambda: IN, start=start) is holds[1]

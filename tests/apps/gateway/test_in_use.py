# brook 2026-12-28: turning the gateway off needs an in-use check that refuses when it cannot tell. The traps: records are up to 20 s
# late, a client can be idle between requests, clients of a second gateway connect there, some jobs must not be cut off.
import json, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[3] / "apps/gateway"))
import in_use as iu

NOW = 1798450000.0
LISTEN = "cli-proxy 1 u 8u IPv4 0x1 0t0 TCP 127.0.0.1:8318 (LISTEN)\n"
CLIENT = LISTEN + "cli-proxy 1 u 9u IPv4 0x1 0t0 TCP 127.0.0.1:8318->127.0.0.1:50000 (ESTABLISHED)\n"


def answers(code, out="", err=""):
    return lambda cmd, timeout=0: subprocess.CompletedProcess(cmd, code, out, err)


def raises(*_):
    raise iu.Unknown("x")


def look(**k):
    waited = []
    base = dict(job=lambda: False, connected=lambda: False, last=lambda: None, second=lambda: 0, sleep=waited.append, now=lambda: NOW)
    return iu.look(**{**base, **k})[0]


def test_off_only_when_every_look_says_nobody():
    assert look() == 0
    assert look(last=lambda: NOW - 15 * 60) == 0
    assert look(job=lambda: True) == 1
    assert look(connected=lambda: True) == 1
    assert look(last=lambda: NOW - 14 * 60) == 1  # idle between two requests
    assert look(second=lambda: 1) == 1


def test_one_look_that_cannot_tell_is_never_nobody():
    for one in ("job", "connected", "last", "second"):
        assert look(**{one: raises}) == 2, one


def test_a_health_check_is_not_a_client():
    seen = [True, False]
    assert look(connected=lambda: seen.pop(0)) == 0 and seen == []


def test_connections_need_the_gateways_own_line():
    assert iu.connected(answers(0, CLIENT)) is True
    assert iu.connected(answers(0, LISTEN + "curl 2 u 5u IPv4 0x2 0t0 TCP 127.0.0.1:50000->127.0.0.1:8318 (ESTABLISHED)\n")) is False
    unknown(lambda: iu.connected(answers(1, "", "lsof: no permission")))


def test_a_job_that_must_not_be_cut_off_is_seen(tmp_path):
    job = tmp_path / "some_job.py"; job.write_text("import time; time.sleep(30)")
    pattern = f"{tmp_path.name}/some_job"
    assert iu.job_runs(pattern) is False  # the look does not find itself
    p = subprocess.Popen([sys.executable, str(job)])
    try:
        assert iu.job_runs(pattern) is True
    finally:
        p.kill(); p.wait()
    unknown(lambda: iu.job_runs("x", answers(3, "a")))
    unknown(lambda: iu.job_runs("x", answers(0, "")))
    unknown(lambda: iu.job_runs("("))


def test_the_second_machine_must_give_a_whole_answer():
    ask = lambda a: iu.second_clients("h", "c", a)
    assert ask(answers(0, "0\nok\n")) == 0 and ask(answers(0, "3\nok\n")) == 3
    for a in (answers(255), answers(0, ""), answers(0, "0\n"), answers(1, "0\nok\n"), answers(0, "x\nok\n")):
        unknown(lambda: ask(a))


def test_the_far_script_counts_and_fails_whole(tmp_path):
    (tmp_path / "config.yaml").write_text("server:\n  port: 8317\naccess: x\n")
    ss = tmp_path / "ss"

    def ask(body, config="~/config.yaml"):
        ss.write_text("#!/bin/sh\n" + body); ss.chmod(0o755)
        env = {"PATH": f"{tmp_path}:/usr/bin:/bin", "HOME": str(tmp_path)}
        far = lambda cmd, timeout: subprocess.run(["bash", "-c", cmd[-1]], capture_output=True, text=True, env=env)
        return iu.second_clients("h", config, far)
    assert ask("exit 0\n") == 0
    assert ask('echo "$*" | grep -q "sport = :8317" && printf "a\\nb\\n"\n') == 2
    unknown(lambda: ask("exit 1\n"))
    unknown(lambda: ask("exit 0\n", "~/none.yaml"))


def test_without_options_only_this_mac_is_looked_at():
    assert iu.look(connected=lambda: False, last=lambda: None)[0] == 0


# mackit 2026-12-30: the service list is public, so the other machine's name comes from a private file.
def test_the_private_file_gives_the_second_gateway_and_the_job(tmp_path):
    f, seen = tmp_path / "in-use.json", {}

    def look(**k):
        seen.update(k)
        return 0, "not in use"
    f.write_text(json.dumps({"second": ["h", "~/c.yaml"], "not_while": "some_job"}))
    assert iu.main(["--private", str(f)], look)[0] == 0
    assert seen["second"].args == ("h", "~/c.yaml") and seen["job"].args == ("some_job",)
    f.write_text("{}")
    assert iu.main(["--private", str(f)], look)[0] == 0 and seen == {"second": None, "job": None}


def test_a_private_file_that_cannot_be_read_is_never_nobody(tmp_path):
    f, nobody = tmp_path / "in-use.json", lambda **_: (0, "not in use")
    assert iu.main(["--private", str(f)], nobody)[0] == 2
    for bad in ("{ half", "[]", '{"second": "h"}', '{"second": ["h"]}', '{"not_while": 1}', '{"not_while": ""}', '{"secnod": ["h", "c"]}'):
        f.write_text(bad)
        assert iu.main(["--private", str(f)], nobody)[0] == 2, bad


class Gateway:
    def __init__(self, queue=(), on=True):
        self.queue, self.on, self.asked = list(queue), on, []

    def __call__(self, path, key, body=None):
        self.asked.append((path, body))
        if path == "usage-statistics-enabled":
            return {"usage-statistics-enabled": self.on}
        got, self.queue = self.queue, []
        return got


def last(dest, gw):
    return iu.last_request(dest, "mk", gw, lambda s: None)


def test_a_request_still_in_the_queue_counts_and_its_length_too(tmp_path):
    late = {"timestamp": "2026-12-28T18:46:45.070977123+08:00", "latency_ms": 6000, "model": "m"}
    assert last(tmp_path / "usage", Gateway([late])) == 1798454811.0
    assert last(tmp_path / "usage", Gateway()) == 1798454811.0  # kept: the queue hands a record out once
    assert last(tmp_path / "none", Gateway()) is None


def test_no_record_kept_or_not_readable_is_cannot_tell(tmp_path):
    off = Gateway(on=False)
    unknown(lambda: last(tmp_path, off))
    assert off.asked == [("usage-statistics-enabled", None)]  # only asked, not switched on
    (tmp_path / "2026-12-28.jsonl").write_text("{ half")
    unknown(lambda: last(tmp_path, Gateway()))

    def down(*_):
        raise OSError("refused")
    unknown(lambda: last(tmp_path, down))


def unknown(f):
    try:
        f()
    except iu.Unknown:
        return
    assert False, "it must say that it cannot tell"

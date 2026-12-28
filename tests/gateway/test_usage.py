# brook 12-21: "the real token use of everything that goes through the model gateway, so he can decide how to spend
# quota. Count it, and make it countable from now on." (via desk, 2026-12-21)
# Tests: the gateway's usage queue is drained to ~/.cliproxy/usage/<day>.jsonl without secrets; the report adds it up.
import importlib.util, json, stat
from pathlib import Path

HERE = Path(__file__).parents[2] / "apps/gateway"
spec = importlib.util.spec_from_file_location("usage", HERE / "usage.py")
us = importlib.util.module_from_spec(spec); spec.loader.exec_module(us)


def rec(model="claude-haiku-5-5", source="a@x.io", ts="2026-12-21T00:35:39+08:00", out=100, failed=False, q7="0.05"):
    return {"timestamp": ts, "model": model, "provider": "claude", "source": source, "endpoint": "POST /v1/messages",
            "failed": failed, "latency_ms": 900, "request_id": "r1", "user_agent": "claude-cli/2.1 (sdk-py)",
            "api_key": "client-secret", "access_token_sha256": "hash-secret", "auth_index": "idx",
            "tokens": {"input_tokens": 2, "output_tokens": out, "reasoning_tokens": 7, "cache_read_tokens": 30,
                       "cache_creation_tokens": 40, "cached_tokens": 30, "total_tokens": 172 + out},
            "fail": {"status_code": 429 if failed else 200, "body": "secret body"},
            "response_headers": {"Anthropic-Ratelimit-Unified-5h-Utilization": ["0.27"],
                                 "Anthropic-Ratelimit-Unified-7d-Utilization": [q7],
                                 "Anthropic-Ratelimit-Unified-Overage-Status": ["rejected"], "Cf-Ray": ["x"]}}


class Gateway:
    """The management API as checked on 8.1.31: the queue hands each record out once."""
    def __init__(self, queue, enabled=True):
        self.queue, self.enabled, self.puts = list(queue), enabled, []

    def __call__(self, path, key, body=None):
        assert key == "mk"
        if path == "usage-statistics-enabled":
            if body is not None:
                self.puts.append(body); self.enabled = body["value"]; return {"status": "ok"}
            return {"usage-statistics-enabled": self.enabled}
        n = int(path.split("count=")[1])
        got, self.queue = self.queue[:n], self.queue[n:]
        return [json.dumps(x) for x in got]  # records may arrive as JSON strings


def test_slim_keeps_tokens_login_and_quota_but_no_secret():
    line = us.slim(rec())
    assert line["model"] == "claude-haiku-5-5" and line["source"] == "a@x.io" and line["status"] == 200
    assert (line["input_tokens"], line["output_tokens"], line["cache_read_tokens"], line["cache_creation_tokens"]) \
        == (2, 100, 30, 40)
    assert line["quota_5h"] == "0.27" and line["quota_7d"] == "0.05" and line["overage"] == "rejected"
    text = json.dumps(line)
    assert "secret" not in text and "api_key" not in text and "Cf-Ray" not in text and "auth_index" not in text


def test_collect_drains_the_queue_into_day_files_0600(tmp_path):
    gw = Gateway([rec(out=i) for i in range(1, 701)] + [rec(ts="2026-12-22T01:00:00+08:00")])
    assert us.collect(tmp_path / "usage", "mk", gw) == 701 and gw.queue == [] and gw.puts == []
    f = tmp_path / "usage/2026-12-21.jsonl"
    assert len(f.read_text().splitlines()) == 700 and (tmp_path / "usage/2026-12-22.jsonl").exists()
    assert stat.S_IMODE(f.stat().st_mode) == 0o600 and stat.S_IMODE(f.parent.stat().st_mode) == 0o700
    assert us.collect(tmp_path / "usage", "mk", gw) == 0  # nothing new: files untouched
    assert len(f.read_text().splitlines()) == 700


def test_collect_switches_usage_statistics_back_on(tmp_path):
    gw = Gateway([], enabled=False)
    us.collect(tmp_path / "usage", "mk", gw)
    assert gw.puts == [{"value": True}] and gw.enabled is True


def test_report_totals_per_model_and_login_with_latest_quota(tmp_path):
    us.append(tmp_path, [us.slim(r) for r in (
        rec(out=100), rec(out=50, failed=True, ts="2026-12-21T02:00:00+08:00", q7="0.09"),
        rec(model="gpt-6-luna", source="b@y.ai", out=7), rec(ts="2026-12-19T09:00:00+08:00", out=9999))])
    lines = us.report(tmp_path, since="2026-12-21")
    assert "| claude-haiku-5-5 | 2 | 1 | 4 | 150 | 60 | 80 |" in lines
    assert "| gpt-6-luna | 1 | 0 | 2 | 7 | 30 | 40 |" in lines
    assert not any("9,999" in x for x in lines)  # before --since
    assert "| a@x.io | 2026-12-21T02:00 | 27% | 9% |" in lines
    by_login = us.report(tmp_path, since="2026-12-21", by="login")
    assert "| a@x.io | 2 | 1 | 4 | 150 | 60 | 80 |" in by_login
    assert any(x.startswith("| claude-cli | 4 |") for x in us.report(tmp_path, by="agent"))

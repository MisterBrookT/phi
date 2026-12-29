# gateway

The Mac's model gateway: [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) on `127.0.0.1:8318`. svkit, the supervisor, runs these
files. The program, its config, keys and what it may use are in `~/.cliproxy`, never in this repo.

| File | What |
|---|---|
| `run.sh` | starts the gateway, with `awake.py`: the Mac stays awake while a request runs |
| `usage.py` | every 20 s: one line per request in `~/.cliproxy/usage/<day>.jsonl`. `usage.py report --by model` adds them up |
| `in_use.py` | asked before it is turned off: exit 0 nobody uses it, 1 in use, 2 cannot tell. Only 0 lets it go off |

- A request record leaves the gateway's queue once and is gone after 60 s: nothing but `usage.py` may read that queue.
- A second gateway that sends requests on to this one: `in_use.py --second SSH_HOST CONFIG` also asks for its clients.
- On and off: Settings > Accounts, or `svkit on|off cliproxy`. Both change the same choice, which holds after a restart.

Plain `/usr/bin/python3` (3.9), no packages. Tests: `python3 tests/apps/gateway/run.py`.

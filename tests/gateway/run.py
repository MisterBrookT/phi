"""Runs the test_*.py files here with the Mac's own python3, which has no pytest: every test_ function, a new folder for `tmp_path`."""
import importlib.util, inspect, sys, tempfile, traceback
from pathlib import Path

sys.dont_write_bytecode = True
ran = failed = 0
for f in sorted(Path(__file__).parent.glob("test_*.py")):
    spec = importlib.util.spec_from_file_location(f.stem, f)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    for name, test in list(vars(module).items()):
        if not name.startswith("test_"):
            continue
        ran += 1
        with tempfile.TemporaryDirectory() as d:
            try:
                test(**({"tmp_path": Path(d)} if "tmp_path" in inspect.signature(test).parameters else {}))
            except BaseException:
                failed += 1
                print(f"FAIL {f.name} {name}\n{traceback.format_exc()}")
print(f"{ran} ran, {failed} failed")
sys.exit(1 if failed or not ran else 0)

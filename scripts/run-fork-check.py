"""Run one approved synthetic check on a fresh local chain-97 Anvil fork.

Start scripts/archive-rpc-proxy.py separately before invoking this script.
The selected check and any generated credentials are synthetic. Anvil sends
fork reads to the local read-only proxy; transactions stay in the local fork.
"""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import json
from urllib.request import Request, urlopen

CHECKS = {
    'test-fork-pins.js',
    'test-recovery-runner-fork.js',
    'test-launch-recovery-fork.js',
    'test-journaled-launch-fork.js',
    'test-intent-dispatch-fork.js',
}

if len(sys.argv) != 2 or sys.argv[1] not in CHECKS:
    raise SystemExit('Select an approved synthetic fork check')
anvil = os.environ.get('ANVIL_BIN') or shutil.which('anvil')
if not anvil or not Path(anvil).is_file():
    raise SystemExit('Set ANVIL_BIN to the pinned Anvil executable')
request = Request('http://127.0.0.1:18554', data=json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'eth_chainId', 'params': []}).encode(), headers={'Content-Type': 'application/json'})
with urlopen(request, timeout=30) as response:
    if json.load(response).get('result') != '0x61':
        raise SystemExit('Fork upstream is not BSC Testnet')
with socket.socket() as probe:
    probe.bind(('127.0.0.1', 0))
    port = probe.getsockname()[1]
process = subprocess.Popen(
    [anvil, '--fork-url', 'http://127.0.0.1:18554', '--chain-id', '97', '--host', '127.0.0.1', '--port', str(port), '--block-time', '1', '--silent'],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)
try:
    for _ in range(480):
        if process.poll() is not None:
            raise RuntimeError('Anvil exited during startup')
        try:
            with socket.create_connection(('127.0.0.1', port), timeout=0.2):
                break
        except OSError:
            time.sleep(0.25)
    else:
        raise RuntimeError('Anvil did not start')
    environment = dict(os.environ, CONVENE_ANVIL_RPC=f'http://127.0.0.1:{port}')
    subprocess.run(['node', str(Path('scripts') / sys.argv[1])], env=environment, check=True)
finally:
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()

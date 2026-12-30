"""Check that the local fork proxy rejects writes without contacting upstream."""
import importlib.util
import json
import sys
from http.server import HTTPServer
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('archive_proxy', 'scripts/archive-rpc-proxy.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
server = HTTPServer(('127.0.0.1', 0), module.Handler)
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
try:
    url = f'http://127.0.0.1:{server.server_port}'
    bad = {'jsonrpc': '2.0', 'id': 1, 'method': 'eth_sendRawTransaction', 'params': ['0x00']}
    for data in (bad, [{'jsonrpc': '2.0', 'id': 2, 'method': 'eth_chainId', 'params': []}, bad]):
        request = Request(url, data=json.dumps(data).encode(), headers={'Content-Type': 'application/json'})
        try:
            urlopen(request, timeout=5)
            raise AssertionError('A write method was accepted')
        except HTTPError as error:
            assert error.code == 403
    print('PASS: fork proxy rejects individual and batched write requests')
finally:
    server.shutdown()
    server.server_close()
    thread.join()

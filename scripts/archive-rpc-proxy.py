"""Read-only PublicNode proxy for local chain-97 fork tests.

The proxy forwards only explicit JSON-RPC read methods and refuses an entire
batch if any method is not allowed. It never forwards public-chain broadcasts.
It does not make the upstream provider honest or independently administered.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import subprocess
import sys

UPSTREAMS = {
    'publicnode': 'https://bsc-testnet-rpc.publicnode.com',
    'bnb': 'https://bsc-prebsc-dataseed.bnbchain.org',
}
provider = os.environ.get('CONVENE_ARCHIVE_PROVIDER', 'publicnode')
if provider not in UPSTREAMS:
    raise SystemExit('Unknown Testnet upstream')
UPSTREAM = UPSTREAMS[provider]
CURL_ENV = {key: os.environ[key] for key in ('PATH', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'SSL_CERT_FILE', 'CURL_CA_BUNDLE') if key in os.environ}
try:
    port = int(os.environ.get('CONVENE_ARCHIVE_PORT', '18554'))
except ValueError:
    raise SystemExit('Invalid local port')
if not 1024 <= port <= 65535:
    raise SystemExit('Invalid local port')
READ_METHODS = {
    'eth_chainId', 'net_version', 'web3_clientVersion', 'eth_blockNumber',
    'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getBalance',
    'eth_getTransactionCount', 'eth_getCode', 'eth_getStorageAt', 'eth_getProof', 'eth_getAccountInfo', 'anvil_nodeInfo',
    'eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_getLogs',
    'eth_call', 'eth_estimateGas', 'eth_gasPrice', 'eth_feeHistory',
}


class Handler(BaseHTTPRequestHandler):
    def reject(self, code):
        try:
            self.send_error(code)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if size <= 0 or size > 2_000_000:
                self.reject(413)
                return
            data = self.rfile.read(size)
            decoded = json.loads(data)
            requests = decoded if isinstance(decoded, list) else [decoded]
            if not requests or any(not isinstance(row, dict) or row.get('method') not in READ_METHODS for row in requests):
                if os.environ.get('CONVENE_PROXY_METHOD_AUDIT') == '1':
                    names = [row.get('method') if isinstance(row, dict) else None for row in requests]
                    safe = [name if isinstance(name, str) and re.fullmatch(r'[A-Za-z0-9_]{1,80}', name) else 'invalid' for name in names]
                    print('Rejected RPC methods: ' + ', '.join(safe), file=sys.stderr, flush=True)
                self.reject(403)
                return
        except (ValueError, TypeError, json.JSONDecodeError):
            self.reject(400)
            return
        result = subprocess.run(
            ['curl', '-q', '-fsS', '--max-time', '30', '-H', 'Content-Type: application/json', '--data-binary', '@-', UPSTREAM],
            input=data, capture_output=True, check=False, env=CURL_ENV,
        )
        try:
            self.send_response(200 if result.returncode == 0 else 502)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(result.stdout)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *_args):
        pass


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()

#!/usr/bin/env python3
"""Read-only RPC observations; no account, transactions, or secret inputs."""
import json
import os
import subprocess
import sys

rpc_url = os.environ.get('BSC_TESTNET_RPC', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545')
portal = '0x000042108465206185a077edc3f3fd2b49060000'
implementation_slot = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'

def rpc(method, params):
    request = json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})
    response = subprocess.run(['curl', '-fsS', '--max-time', '20', '-H', 'content-type: application/json', '--data', request, rpc_url], check=True, capture_output=True, text=True)
    payload = json.loads(response.stdout)
    if 'error' in payload:
        raise RuntimeError(f"{method}: {payload['error']}")
    return payload['result']

try:
    chain = int(rpc('eth_chainId', []), 16)
    if chain != 97:
        raise RuntimeError(f'refusing wrong chain: {chain}')
    block = rpc('eth_blockNumber', [])
    code = rpc('eth_getCode', [portal, block])
    if code == '0x':
        raise RuntimeError('no runtime code at expected portal')
    implementation_word = rpc('eth_getStorageAt', [portal, implementation_slot, block])
    impl = '0x' + implementation_word[-40:]
    impl_code = rpc('eth_getCode', [impl, block]) if int(impl, 16) else '0x'
    def call(signature, encoded_args=''):
        selector = rpc('web3_sha3', ['0x' + signature.encode().hex()])[:10]
        return rpc('eth_call', [{'to': portal, 'data': selector + encoded_args}, block])

    # Return raw ABI words for quote configuration: decoding must be checked
    # against verified live source, not inferred from an example repository.
    observations = {}
    for name, signature, args in [
        ('featureFlags', 'featureFlags()', ''),
        ('saltLockFeeWei', 'SALT_LOCK_FEE()', ''),
        ('nativeQuoteConfigRaw', 'launchQuoteConfig(uint8,address)', '0' * 128),
    ]:
        try:
            value = call(signature, args)
            observations[name] = int(value, 16) if name != 'nativeQuoteConfigRaw' and value != '0x' else value
        except RuntimeError as exc:
            observations[name] = {'error': str(exc)}
    out = {'chainId': chain, 'block': int(block, 16), 'portal': portal,
           'portalRuntimeBytes': (len(code)-2)//2, 'portalRuntimeKeccak256': rpc('web3_sha3', [code]),
           'eip1967Implementation': impl, 'implementationRuntimeBytes': (len(impl_code)-2)//2,
           'implementationRuntimeKeccak256': rpc('web3_sha3', [impl_code]) if impl_code != '0x' else None,
           'viewCalls': observations}
    print(json.dumps(out, indent=2))
except (RuntimeError, ValueError, KeyError, subprocess.CalledProcessError) as exc:
    print(f'inspection failed: {exc}', file=sys.stderr)
    sys.exit(1)

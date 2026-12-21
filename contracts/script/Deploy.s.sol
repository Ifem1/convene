// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ConveneFactory} from "../src/ConveneFactory.sol";
import {Convene, Verifier, IPoseidon2} from "../src/Convene.sol";
import {PORTAL, Token, F, Policy} from "../src/Partner.sol";
import {Poseidon2Yul_BN254} from "poseidon2-evm/src/bn254/yul/Poseidon2Yul.sol";
import {HonkVerifier as Enrollment} from "../src/generated/enroll.sol";
import {HonkVerifier as Consent} from "../src/generated/consent.sol";
import {HonkVerifier as Decision} from "../src/generated/decision.sol";
import {HonkVerifier as Reclaim} from "../src/generated/reclaim.sol";
import {HonkVerifier as Redeem} from "../src/generated/redeem.sol";
import {HonkVerifier as Disclose} from "../src/generated/disclose.sol";

interface ScriptHost {
    function startBroadcast() external;
    function stopBroadcast() external;
    function load(address account, bytes32 slot) external view returns (bytes32);
}

/// Chain-97 only. The deployer supplies the independently vetted legacy
/// contract and authority. Use zero for both to disable the successor class.
contract Deploy {
    ScriptHost constant vm = ScriptHost(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 constant IMPLEMENTATION_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    function run(address asset, address authority) external returns (ConveneFactory factory) {
        require(block.chainid == 97);
        require(address(PORTAL).codehash == 0xf5a9ead14a31547414737df131df22891bd5f2ddd144196d8c99b6c2c5cb8a73);
        address impl = address(uint160(uint256(vm.load(address(PORTAL), IMPLEMENTATION_SLOT))));
        require(impl.codehash == 0x0daea055c1425bf1cc579ad62fcb8520463a6aff73163f5322916d4f544cbbe9);
        vm.startBroadcast();
        IPoseidon2 hasher = IPoseidon2(address(new Poseidon2Yul_BN254()));
        Verifier[6] memory verifiers = [
            Verifier(address(new Enrollment())),
            Verifier(address(new Consent())),
            Verifier(address(new Decision())),
            Verifier(address(new Reclaim())),
            Verifier(address(new Redeem())),
            Verifier(address(new Disclose()))
        ];
        factory = new ConveneFactory(hasher, verifiers, asset, authority);
        vm.stopBroadcast();
        require(address(factory.hasher()) == address(hasher));
        for (uint256 i; i < 6; i++) require(address(factory.suite(i)) == address(verifiers[i]));
    }
}
